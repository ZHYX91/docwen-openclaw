import { createReadStream, type BigIntStats } from "node:fs";
import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { addAbortSignal } from "node:stream";
import { DocWenMachineError } from "./machine-client.js";

export type PathIdentity = Readonly<{
  dev: bigint;
  ino: bigint;
  mode: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}>;

export async function assertCopiedArtifact(
  file: string,
  expectedSize: number,
  expectedSha256: string,
  signal?: AbortSignal,
): Promise<PathIdentity> {
  const before = await lstat(file, { bigint: true });
  if (
    !before.isFile() ||
    before.nlink !== 1n ||
    before.isSymbolicLink() ||
    before.size !== BigInt(expectedSize)
  ) {
    throw new DocWenMachineError(
      "docwen_machine_integrity_error",
      "Copied artifact does not match its validated size.",
    );
  }
  const digest = await hashFile(file, signal);
  const after = await lstat(file, { bigint: true });
  if (!samePathIdentity(after, pathIdentity(before)) || digest !== expectedSha256) {
    throw new DocWenMachineError(
      "docwen_machine_integrity_error",
      "Copied artifact does not match its validated identity.",
    );
  }
  return pathIdentity(after);
}

export function pathIdentity(metadata: BigIntStats): PathIdentity {
  return {
    dev: metadata.dev,
    ino: metadata.ino,
    mode: metadata.mode,
    size: metadata.size,
    mtimeNs: metadata.mtimeNs,
    ctimeNs: metadata.ctimeNs,
  };
}

export function samePathIdentity(metadata: BigIntStats, expected: PathIdentity): boolean {
  return (
    metadata.dev === expected.dev &&
    metadata.ino === expected.ino &&
    metadata.mode === expected.mode &&
    metadata.size === expected.size &&
    metadata.mtimeNs === expected.mtimeNs &&
    metadata.ctimeNs === expected.ctimeNs
  );
}

export async function hashFile(file: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const hash = createHash("sha256");
  const stream = createReadStream(file);
  if (signal) addAbortSignal(signal, stream);
  try {
    for await (const chunk of stream) {
      signal?.throwIfAborted();
      hash.update(chunk as Buffer);
    }
    signal?.throwIfAborted();
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  }
  return hash.digest("hex");
}
