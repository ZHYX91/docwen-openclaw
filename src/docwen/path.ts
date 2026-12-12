import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { basename, normalize, posix } from "node:path";

import { DocWenMachineError } from "./machine-client.js";

export function isFullyQualifiedHostPath(value: string, platform = process.platform): boolean {
  if (platform !== "win32") return posix.isAbsolute(value);
  if (/^[a-z]:[\\/]/iu.test(value)) return true;

  const unc = /^[\\/]{2}([^\\/]+)[\\/]([^\\/]+)(?:[\\/]|$)/u.exec(value);
  if (!unc) return false;
  const [, server, share] = unc;
  return ![".", "..", "?"].includes(server!) && ![".", ".."].includes(share!);
}

// Only for metadata queries with no handles, writes or cleanup obligations.
// Node cannot cancel a pending stat on a remote share. Keep observing its late rejection.
export async function readPathMetadata<T>(
  signal: AbortSignal | undefined,
  read: () => Promise<T>,
): Promise<T> {
  if (!signal) return read();
  signal.throwIfAborted();
  let abort!: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([read(), interrupted]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function resolveDocWenBinary(binaryPath?: string, signal?: AbortSignal): Promise<string> {
  const raw = binaryPath?.trim() ?? "";
  if (!raw)
    throw new DocWenMachineError(
      "docwen_binary_path_required",
      "Set plugins.entries.docwen.config.binaryPath to the full path of DocWenCLI on the Gateway computer.",
    );
  if (!isFullyQualifiedHostPath(raw))
    throw new DocWenMachineError(
      "docwen_binary_path_must_be_absolute",
      "binaryPath must be a full absolute path to DocWenCLI on the Gateway computer.",
    );
  const resolved = normalize(raw);
  const name = basename(resolved);
  const nameIsValid =
    process.platform === "win32" ? name.toLowerCase() === "docwencli.exe" : name === "DocWenCLI";
  if (!nameIsValid)
    throw new DocWenMachineError(
      "docwen_binary_name_invalid",
      `Choose the ${process.platform === "win32" ? "DocWenCLI.exe" : "DocWenCLI"} executable in your DocWen installation.`,
    );
  try {
    if (!(await readPathMetadata(signal, () => stat(resolved))).isFile())
      throw new DocWenMachineError(
        "docwen_binary_not_file",
        "binaryPath points to a folder or another non-file entry. Choose the DocWenCLI executable itself.",
      );
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof DocWenMachineError) throw error;
    throw new DocWenMachineError(
      "docwen_binary_not_found",
      "Cannot find or read DocWenCLI at binaryPath. Check the installation path and file permissions on the Gateway computer.",
    );
  }
  if (process.platform !== "win32") {
    try {
      await readPathMetadata(signal, () => access(resolved, constants.X_OK));
    } catch {
      signal?.throwIfAborted();
      throw new DocWenMachineError(
        "docwen_binary_not_executable",
        "DocWenCLI does not have execute permission. Grant execute permission to the installed file, then try again.",
      );
    }
  }
  return resolved;
}
