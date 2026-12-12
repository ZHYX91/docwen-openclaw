import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { DocWenMachineError } from "./machine-client.js";
import { publishPathNoReplace } from "./publish-path.js";
import {
  assertDirectoryIdentity,
  cleanupPublicationPath,
  isErrno,
  newPublication,
  publicationFailure,
  readDirectoryIdentity,
  type DirectoryIdentity,
} from "./publication.js";

export async function findOutputParent(
  destination: string,
  signal?: AbortSignal,
): Promise<DirectoryIdentity> {
  let parent = path.dirname(destination);
  while (true) {
    try {
      return await readDirectoryIdentity(parent, signal);
    } catch (error) {
      if (!isErrno(error, "ENOENT") || path.dirname(parent) === parent) throw error;
      parent = path.dirname(parent);
    }
  }
}

/** Test the real filesystem with private entries before starting expensive work.
 * Commit-time publication and identity checks remain authoritative. */
export async function preflightPublication(
  destination: string,
  kind: "file" | "directory",
  signal?: AbortSignal,
): Promise<DirectoryIdentity> {
  const publication = newPublication();
  let root: string | undefined;
  let identity: DirectoryIdentity | undefined;
  let parent: DirectoryIdentity | undefined;
  let failure: unknown;
  try {
    signal?.throwIfAborted();
    parent = await findOutputParent(destination, signal);
    signal?.throwIfAborted();
    root = await mkdtemp(path.join(parent.canonicalPath, ".docwen-preflight-"));
    identity = await readDirectoryIdentity(root);
    const source = path.join(root, "source");
    const target = path.join(root, "target");
    if (kind === "directory") await mkdir(source);
    else await writeFile(source, "", { flag: "wx" });
    await publishPathNoReplace(source, target, kind);
    if (kind === "directory") await mkdir(source);
    try {
      await publishPathNoReplace(source, target, kind);
      throw Object.assign(new Error("The filesystem did not prevent replacement."), { code: "ENOTSUP" });
    } catch (error) {
      if (!isErrno(error, "EEXIST") && !isErrno(error, "ENOTEMPTY")) throw error;
    }
    await assertDirectoryIdentity(parent);
    signal?.throwIfAborted();
  } catch (error) {
    const unsupported = ["ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EINVAL", "EXDEV"].some((code) =>
      isErrno(error, code),
    );
    failure = unsupported
      ? new DocWenMachineError(
          "docwen_output_filesystem_unsupported",
          "This filesystem cannot safely publish the output. Choose another folder; in WSL, try a native Linux filesystem.",
          { system_code: (error as NodeJS.ErrnoException).code },
        )
      : error;
  } finally {
    if (root) await cleanupPublicationPath(identity, publication);
  }
  if (!parent || failure || publication.warnings.length > 0) {
    throw publicationFailure(
      failure ??
        new DocWenMachineError(
          "docwen_output_preflight_failed",
          "Output probe cleanup failed. Check the selected output folder.",
        ),
      publication,
    );
  }
  return parent;
}
