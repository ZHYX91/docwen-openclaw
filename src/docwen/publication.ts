import { lstat, realpath, rm } from "node:fs/promises";
import * as path from "node:path";
import { readPathMetadata } from "./path.js";

import {
  copyMachineCleanupFailure,
  DocWenMachineError,
  machineCleanupDetails,
  type JsonObject,
} from "./machine-client.js";

export type PublicationWarning = {
  code: "staging_cleanup_failed" | "lock_cleanup_failed" | "staging_cleanup_deferred" | "staging_changed";
  message: string;
  path?: string;
};

export type Publication = {
  state: "not_published" | "published" | "unconfirmed";
  retry: "review_before_retry" | "do_not_retry";
  warnings: PublicationWarning[];
  recovery?: { destination: string; staging: string };
};

export function newPublication(): Publication {
  return { state: "not_published", retry: "review_before_retry", warnings: [] };
}

export class OutputPublicationError extends DocWenMachineError {
  constructor(
    error: DocWenMachineError,
    readonly publication: Publication,
  ) {
    super(error.code, error.message, {
      ...error.details,
      ...(machineCleanupDetails(error) ? { process_cleanup: machineCleanupDetails(error) } : {}),
      publication,
    });
    copyMachineCleanupFailure(error, this);
  }
}

export function publicationFailure(error: unknown, publication: Publication): DocWenMachineError {
  const failure =
    error instanceof DocWenMachineError
      ? error
      : new DocWenMachineError(
          error instanceof Error && error.name === "AbortError"
            ? "docwen_machine_cancelled"
            : "docwen_output_failed",
          errorMessage(error),
          {
            system_code: error && typeof error === "object" && "code" in error ? error.code : undefined,
            ...(machineCleanupDetails(error) ? { process_cleanup: machineCleanupDetails(error) } : {}),
          },
        );
  if (failure !== error) copyMachineCleanupFailure(error, failure);
  return new OutputPublicationError(failure, publication);
}

export function publicationResult(publication: Publication): JsonObject {
  return {
    status:
      publication.state === "unconfirmed"
        ? "unconfirmed"
        : publication.state === "not_published"
          ? "failed"
          : publication.warnings.length > 0
            ? "warning"
            : "success",
    publication: {
      state: publication.state,
      retry: publication.retry,
      ...(publication.recovery ? { recovery: publication.recovery } : {}),
    },
    ...cleanupResult(publication.warnings),
  };
}

export function cleanupResult(warnings: PublicationWarning[]): JsonObject {
  const retained = warnings.filter((warning) => warning.code !== "lock_cleanup_failed");
  if (!retained.length) return {};
  const stagingPaths = [...new Set(retained.flatMap((warning) => warning.path ?? []))];
  return {
    cleanup: {
      staging_paths: stagingPaths,
      ...(retained.some((w) => w.code === "staging_cleanup_deferred") ? { release_pending: true } : {}),
      ...(retained.some((w) => w.code === "staging_changed") ? { external_changes: true } : {}),
      unconfirmed_location: retained.some((warning) => !warning.path),
    },
  };
}

export type DirectoryIdentity = Readonly<{
  path: string;
  canonicalPath: string;
  dev: bigint;
  ino: bigint;
}>;

export async function readDirectoryIdentity(
  directory: string,
  signal?: AbortSignal,
): Promise<DirectoryIdentity> {
  const stat = await readPathMetadata(signal, () => lstat(directory, { bigint: true }));
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new DocWenMachineError("docwen_output_not_directory", "Output parent must be a real directory.");
  }
  const canonicalPath = await readPathMetadata(signal, () => realpath(directory));
  const canonicalStat = await readPathMetadata(signal, () => lstat(canonicalPath, { bigint: true }));
  if (!canonicalStat.isDirectory() || stat.dev !== canonicalStat.dev || stat.ino !== canonicalStat.ino) {
    throw outputDirectoryChanged();
  }
  return { path: directory, canonicalPath, dev: stat.dev, ino: stat.ino };
}

export async function assertDirectoryIdentity(
  expected: DirectoryIdentity,
  signal?: AbortSignal,
): Promise<void> {
  const current = await readDirectoryIdentity(expected.path, signal).catch(rethrowDirectoryChange);
  if (
    current.dev !== expected.dev ||
    current.ino !== expected.ino ||
    path.relative(current.canonicalPath, expected.canonicalPath) !== ""
  ) {
    throw outputDirectoryChanged();
  }
}

export function rethrowDirectoryChange(error: unknown): never {
  if (
    ["ENOENT", "ENOTDIR", "ELOOP"].some((code) => isErrno(error, code)) ||
    (error instanceof DocWenMachineError && error.code === "docwen_output_not_directory")
  ) {
    throw outputDirectoryChanged();
  }
  throw error;
}

export function outputDirectoryChanged(): DocWenMachineError {
  return new DocWenMachineError(
    "docwen_output_changed",
    "The output directory changed. Check the destination.",
  );
}

export async function retainPublicationPath(
  identity: DirectoryIdentity,
  publication: Publication,
  code: "staging_cleanup_deferred" | "staging_changed",
) {
  publication.retry = "do_not_retry";
  const warning: PublicationWarning = { code, message: "Preserved workspace for owner review." };
  try {
    await assertDirectoryIdentity(identity);
    warning.path = identity.canonicalPath;
  } catch {
    // Never report a replacement directory as owned.
  }
  publication.warnings.push(warning);
}

export async function cleanupPublicationPath(
  identity: DirectoryIdentity | undefined,
  publication: Publication,
  cleanup: (target: string) => Promise<void> = (target) => rm(target, { recursive: true, force: true }),
): Promise<void> {
  try {
    if (!identity) throw new Error("Staging directory identity could not be confirmed.");
    await assertDirectoryIdentity(identity);
    await cleanup(identity.canonicalPath);
  } catch (error) {
    const warning: PublicationWarning = { code: "staging_cleanup_failed", message: errorMessage(error) };
    if (identity) {
      try {
        await assertDirectoryIdentity(identity);
        warning.path = identity.canonicalPath;
      } catch {
        // A moved or replaced staging directory has no verified location to report.
      }
    }
    publication.warnings.push(warning);
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isErrno(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === code);
}
