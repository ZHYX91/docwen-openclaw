import { constants as fsConstants } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp } from "node:fs/promises";
import * as path from "node:path";

import { DocWenMachineError, type ValidatedArtifactBundle } from "./machine-client.js";
import { assertCopiedArtifact } from "./file-integrity.js";
import { isFullyQualifiedHostPath } from "./path.js";
import { acquireOutputLock } from "./output-lock.js";
import { preflightPublication } from "./output-preflight.js";
import { assertDirectoryPublicationSupported, publishPathNoReplace } from "./publish-path.js";
import {
  cleanupPublicationPath,
  errorMessage,
  isErrno,
  newPublication,
  publicationFailure,
  type Publication,
} from "./publication.js";

type CommitHooks = Readonly<{
  beforeSwap?: () => Promise<void> | void;
  cleanupStaging?: (staging: string) => Promise<void>;
  signal?: AbortSignal;
}>;

type BundlePaths = { artifactPaths: string[]; preferredArtifactPath: string | null };
export type Published<T> = { value: T; publication: Publication };

export async function preflightOutputDirectory(destination: string, signal?: AbortSignal): Promise<void> {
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
  await preflightPublication(destination, "directory", signal);
}

export async function atomicCommitBundle(
  bundle: ValidatedArtifactBundle,
  destination: string,
  hooks: CommitHooks = {},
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
  await mkdir(path.dirname(destination), { recursive: true });
  return withDestinationLock(destination, async (publication, assertHeld) => {
    const root = await mkdtemp(path.join(path.dirname(destination), ".docwen-"));
    const candidate = path.join(root, "candidate");
    let publishing = false;
    try {
      await mkdir(candidate);
      for (const [index, artifact] of bundle.artifacts.entries()) {
        hooks.signal?.throwIfAborted();
        const target = path.join(candidate, ...paths[index]!.split("/"));
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(artifact.absolutePath, target, fsConstants.COPYFILE_EXCL);
        await assertCopiedArtifact(target, artifact.size_bytes, artifact.sha256, hooks.signal);
      }
      await hooks.beforeSwap?.();
      hooks.signal?.throwIfAborted();
      assertHeld();
      publishing = true;
      await publishPathNoReplace(candidate, destination, "directory");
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
        await cleanupPublicationPath(root, publication, "staging_cleanup_failed", hooks.cleanupStaging);
      }
    }
  });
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
  body: (publication: Publication, assertHeld: () => void) => Promise<T>,
): Promise<Published<T>> {
  const publication = newPublication();
  let lock;
  try {
    lock = await acquireOutputLock(destination);
  } catch (error) {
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
