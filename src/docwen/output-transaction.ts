import { createReadStream } from "node:fs";
import { lstat, mkdir, mkdtemp, stat, readdir, rmdir, open, unlink } from "node:fs/promises";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";

import { DocWenMachineError, type ValidatedArtifactBundle } from "./machine-client.js";
import { assertCopiedArtifact, samePathIdentity, pathIdentity, type PathIdentity } from "./file-integrity.js";
import { isFullyQualifiedHostPath, readPathMetadata } from "./path.js";
import { acquireOutputLock } from "./output-lock.js";
import { findOutputParent, preflightPublication } from "./output-preflight.js";
import { assertDirectoryPublicationSupported, publishPathNoReplace } from "./publish-path.js";
import {
  assertDirectoryIdentity,
  cleanupPublicationPath,
  errorMessage,
  isErrno,
  newPublication,
  outputDirectoryChanged,
  publicationFailure,
  readDirectoryIdentity,
  retainPublicationPath,
  rethrowDirectoryChange,
  type DirectoryIdentity,
  type Publication,
} from "./publication.js";

type CommitOptions = Readonly<{
  parentAtPreflight?: DirectoryIdentity;
  beforeSwap?: () => Promise<void> | void;
  cleanupStaging?: (staging: string) => Promise<void>;
  signal?: AbortSignal;
}>;

type BundlePaths = { artifactPaths: string[]; preferredArtifactPath: string | null };
export type Published<T> = { value: T; publication: Publication };

export async function preflightOutputDirectory(
  destination: string,
  signal?: AbortSignal,
): Promise<DirectoryIdentity> {
  assertSafeDestination(destination);
  assertDirectoryPublicationSupported();
  let existing;
  try {
    existing = await readPathMetadata(signal, () => lstat(destination));
  } catch (error) {
    if (!isErrno(error, "ENOENT")) throw error;
  }
  if (existing) {
    throw new DocWenMachineError("docwen_output_exists", "Choose a new output directory.");
  }
  return preflightPublication(destination, "directory", signal);
}

// Record only directories we created. Check the complete inventory, including
// empty directories and siblings outside candidate, before the single rename.
class CandidateTree {
  readonly directories = new Map<string, { identity: DirectoryIdentity; children: Set<string> }>();
  readonly files = new Map<
    string,
    { identity: PathIdentity; verified: boolean; size: number; sha256: string }
  >();
  constructor(root: DirectoryIdentity) {
    this.directories.set(root.canonicalPath, { identity: root, children: new Set() });
  }
  async directory(name: string) {
    if (this.directories.has(name)) return;
    const parent = this.directories.get(path.dirname(name))!;
    await assertDirectoryIdentity(parent.identity);
    await mkdir(name);
    this.directories.set(name, { identity: await readDirectoryIdentity(name), children: new Set() });
    parent.children.add(path.basename(name));
  }
  async target(candidate: string, relative: string) {
    const parts = relative.split("/");
    const leaf = parts.pop()!;
    let parent = candidate;
    for (const part of parts) {
      parent = path.join(parent, part);
      await this.directory(parent);
    }
    await assertDirectoryIdentity(this.directories.get(parent)!.identity);
    return path.join(parent, leaf);
  }
  async copy(target: string, artifact: ValidatedArtifactBundle["artifacts"][number], signal?: AbortSignal) {
    const { mode } = await stat(artifact.absolutePath);
    signal?.throwIfAborted();
    const file = await open(target, "wx", mode & 0o777);
    try {
      const created = pathIdentity(await file.stat({ bigint: true }));
      const entry = {
        identity: created,
        verified: false,
        size: artifact.size_bytes,
        sha256: artifact.sha256,
      };
      this.files.set(target, entry);
      this.directories.get(path.dirname(target))!.children.add(path.basename(target));
      await pipeline(createReadStream(artifact.absolutePath), file.createWriteStream(), { signal }).catch(
        (error: unknown) => {
          signal?.throwIfAborted();
          throw error;
        },
      );
      const checked = await assertCopiedArtifact(target, entry.size, entry.sha256, signal);
      if (checked.dev !== created.dev || checked.ino !== created.ino) throw outputDirectoryChanged();
      entry.identity = checked;
      entry.verified = true;
    } finally {
      await file.close();
    }
  }
  async verifyFile(target: string) {
    const { identity, verified } = this.files.get(target)!;
    const current = await lstat(target, { bigint: true });
    if (
      !current.isFile() ||
      current.nlink !== 1n ||
      current.dev !== identity.dev ||
      current.ino !== identity.ino ||
      (verified && !samePathIdentity(current, identity))
    )
      throw outputDirectoryChanged();
  }
  async discard() {
    // Never recursively remove a candidate: a late foreign entry must survive.
    for (const name of this.files.keys()) {
      await assertDirectoryIdentity(this.directories.get(path.dirname(name))!.identity);
      await this.verifyFile(name);
      await unlink(name);
    }
    for (const { identity } of [...this.directories.values()].reverse()) {
      await assertDirectoryIdentity(identity);
      await rmdir(identity.canonicalPath);
    }
  }
  async verify() {
    for (const { identity, children } of this.directories.values()) {
      await assertDirectoryIdentity(identity);
      const names = await readdir(identity.canonicalPath);
      if (names.length !== children.size || names.some((name) => !children.has(name)))
        throw outputDirectoryChanged();
    }
    for (const target of this.files.keys()) await this.verifyFile(target);
  }
  async verifyForCommit(signal?: AbortSignal) {
    await this.verify();
    for (const [target, { size, sha256 }] of this.files) {
      signal?.throwIfAborted();
      await assertCopiedArtifact(target, size, sha256, signal);
    }
    await this.verify();
  }
}

export async function atomicCommitBundle(
  bundle: ValidatedArtifactBundle,
  destination: string,
  options: CommitOptions = {},
): Promise<Published<BundlePaths>> {
  assertSafeDestination(destination);
  const preferred = preferredArtifact(bundle);
  const paths = bundle.artifacts.map(artifactCommitPath);
  const value = {
    artifactPaths: paths.map((relative) => path.join(destination, ...relative.split("/"))),
    preferredArtifactPath: preferred
      ? path.join(destination, ...artifactCommitPath(preferred).split("/"))
      : null,
  };
  const anchor = options.parentAtPreflight ?? (await findOutputParent(destination, options.signal));
  const parent = await prepareOutputParent(destination, anchor, options.signal);
  options.signal?.throwIfAborted();
  const finalPath = path.join(parent.canonicalPath, path.basename(destination));
  const assertParentUnchanged = async () => {
    await assertDirectoryIdentity(anchor);
    if (anchor !== parent) await assertDirectoryIdentity(parent);
  };
  return withDestinationLock(finalPath, assertParentUnchanged, async (publication, assertHeld) => {
    const root = await mkdtemp(path.join(parent.canonicalPath, ".docwen-")).catch(rethrowDirectoryChange);
    const candidate = path.join(root, "candidate");
    let staging: DirectoryIdentity | undefined;
    let publishing = false;
    let tree: CandidateTree | undefined;
    let changed = false;
    try {
      staging = await readDirectoryIdentity(root).catch(rethrowDirectoryChange);
      await assertParentUnchanged();
      tree = new CandidateTree(staging);
      await tree.directory(candidate);
      for (const [index, artifact] of bundle.artifacts.entries()) {
        options.signal?.throwIfAborted();
        const target = await tree.target(candidate, paths[index]!);
        await tree.copy(target, artifact, options.signal);
      }
      await options.beforeSwap?.();
      options.signal?.throwIfAborted();
      await assertDirectoryIdentity(staging);
      try {
        await tree.verifyForCommit(options.signal);
      } catch {
        options.signal?.throwIfAborted();
        changed = true;
        throw outputDirectoryChanged();
      }
      await assertParentUnchanged();
      options.signal?.throwIfAborted();
      assertHeld();
      publishing = true;
      await publishPathNoReplace(candidate, finalPath, "directory");
      publication.state = "published";
      publication.retry = "do_not_retry";
      return value;
    } catch (error) {
      if (publishing && !definiteNoWrite(error)) {
        publication.state = "unconfirmed";
        publication.retry = "do_not_retry";
        publication.recovery = { destination, staging: root };
      }
      throw publicationFailure(
        isErrno(error, "EEXIST") || isErrno(error, "ENOTEMPTY")
          ? new DocWenMachineError("docwen_output_exists", "The output target already exists.")
          : error,
        publication,
      );
    } finally {
      if (publication.state === "not_published" && staging && tree) {
        // A cancellation or a lost lock must not delete another writer's files.
        try {
          await assertDirectoryIdentity(staging);
          await tree.verify().catch(() => {
            changed = true;
          });
        } catch {
          // The normal cleanup guard records an unconfirmed location.
        }
      }
      if (changed && staging) await retainPublicationPath(staging, publication, "staging_changed");
      else if (publication.state !== "unconfirmed") {
        await cleanupPublicationPath(
          staging,
          publication,
          options.cleanupStaging ??
            (publication.state === "published" || !tree ? rmdir : tree.discard.bind(tree)),
        );
      }
    }
  });
}

async function prepareOutputParent(
  destination: string,
  anchor: DirectoryIdentity,
  signal?: AbortSignal,
): Promise<DirectoryIdentity> {
  const relative = path.relative(anchor.path, path.dirname(destination));
  const names = relative ? relative.split(path.sep) : [];
  if (path.isAbsolute(relative) || names[0] === "..") throw outputDirectoryChanged();

  let parent = anchor;
  await assertDirectoryIdentity(anchor, signal);
  for (const name of names) {
    signal?.throwIfAborted();
    await assertDirectoryIdentity(parent, signal);
    signal?.throwIfAborted();
    const directory = path.join(parent.canonicalPath, name);
    try {
      await mkdir(directory);
    } catch (error) {
      if (!isErrno(error, "EEXIST")) rethrowDirectoryChange(error);
    }
    parent = await readDirectoryIdentity(directory).catch(rethrowDirectoryChange);
    if (path.relative(parent.canonicalPath, directory) !== "") throw outputDirectoryChanged();
  }
  return parent;
}

function definiteNoWrite(error: unknown): boolean {
  return [
    "EEXIST",
    "ENOTEMPTY",
    "EACCES",
    "EPERM",
    "EINVAL",
    "ENOTSUP",
    "ENOSYS",
    "EXDEV",
    "ENOENT",
    "ENOTDIR",
    "EISDIR",
    "EBUSY",
    "EROFS",
    "ENOSPC",
    "EDQUOT",
    "ENAMETOOLONG",
    "ELOOP",
    "EMLINK",
  ].some((code) => isErrno(error, code));
}

async function withDestinationLock<T>(
  destination: string,
  assertParentUnchanged: () => Promise<void>,
  body: (publication: Publication, assertHeld: () => void) => Promise<T>,
): Promise<Published<T>> {
  const publication = newPublication();
  let lock;
  try {
    lock = await acquireOutputLock(destination);
  } catch (error) {
    await assertParentUnchanged().catch((changed: unknown) => {
      throw publicationFailure(changed, publication);
    });
    throw publicationFailure(
      new DocWenMachineError(
        isErrno(error, "EADDRINUSE") ? "docwen_output_busy" : "docwen_output_lock_failed",
        isErrno(error, "EADDRINUSE")
          ? "Another DocWen write is already targeting this path."
          : "Unable to acquire the output lock.",
        { cause: errorMessage(error) },
      ),
      publication,
    );
  }
  try {
    lock.assertHeld();
    await assertParentUnchanged();
    return { value: await body(publication, () => lock.assertHeld()), publication };
  } catch (error) {
    throw publicationFailure(error, publication);
  } finally {
    try {
      await lock.close();
    } catch (error) {
      publication.warnings.push({ code: "lock_cleanup_failed", message: errorMessage(error) });
    }
  }
}

export function artifactCommitPath(artifact: ValidatedArtifactBundle["artifacts"][number]): string {
  if (artifact.logical_path === undefined) {
    throw new DocWenMachineError(
      "docwen_bundle_shape_invalid",
      "Artifact Bundle v3 is missing a validated logical path.",
    );
  }
  return artifact.logical_path;
}

export function preferredArtifact(bundle: ValidatedArtifactBundle) {
  const entry = bundle.entries.find((item) => item.preferred === true);
  if (!entry && bundle.entries.length > 0) return undefined;
  const artifact = bundle.artifacts.find((item) => item.artifact_id === entry?.artifact_id);
  if (!artifact)
    throw new DocWenMachineError("docwen_bundle_shape_invalid", "Bundle preferred entry is invalid.");
  return artifact;
}

function assertSafeDestination(destination: string): void {
  if (!isFullyQualifiedHostPath(destination))
    throw new DocWenMachineError("docwen_path_not_absolute", "Output path must be absolute.");
  const resolved = path.resolve(destination);
  if (resolved === path.parse(resolved).root)
    throw new DocWenMachineError("docwen_output_too_broad", "A filesystem root cannot be an output target.");
}
