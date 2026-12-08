import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, stat } from "node:fs/promises";
import * as path from "node:path";
import { pipeline } from "node:stream/promises";

import { DocWenMachineError, type ValidatedArtifactBundle } from "./machine-client.js";
import { assertCopiedArtifact } from "./file-integrity.js";
import { isFullyQualifiedHostPath } from "./path.js";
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
    existing = await lstat(destination);
  } catch (error) {
    if (!isErrno(error, "ENOENT")) throw error;
  }
  if (existing) {
    throw new DocWenMachineError("docwen_output_exists", "Choose a new output directory.");
  }
  return preflightPublication(destination, "directory", signal);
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
  const anchor = options.parentAtPreflight ?? (await findOutputParent(destination));
  const parent = await prepareOutputParent(destination, anchor, options.signal);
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
    try {
      staging = await readDirectoryIdentity(root).catch(rethrowDirectoryChange);
      await assertParentUnchanged();
      await mkdir(candidate);
      const candidateIdentity = await readDirectoryIdentity(candidate);
      for (const [index, artifact] of bundle.artifacts.entries()) {
        options.signal?.throwIfAborted();
        const target = path.join(candidate, ...paths[index]!.split("/"));
        await mkdir(path.dirname(target), { recursive: true });
        const { mode } = await stat(artifact.absolutePath);
        await pipeline(
          createReadStream(artifact.absolutePath),
          createWriteStream(target, { flags: "wx", mode: mode & 0o777 }),
          { signal: options.signal },
        ).catch((error: unknown) => {
          options.signal?.throwIfAborted();
          throw error;
        });
        await assertCopiedArtifact(target, artifact.size_bytes, artifact.sha256, options.signal);
      }
      await options.beforeSwap?.();
      options.signal?.throwIfAborted();
      await assertDirectoryIdentity(staging);
      await assertDirectoryIdentity(candidateIdentity);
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
      if (publication.state !== "unconfirmed") {
        await cleanupPublicationPath(staging, publication, options.cleanupStaging);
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
  await assertDirectoryIdentity(anchor);
  for (const name of names) {
    signal?.throwIfAborted();
    await assertDirectoryIdentity(parent);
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
