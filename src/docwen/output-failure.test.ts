import { lstat, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { atomicCommitBundle, preflightOutputDirectory } from "./output-transaction.js";
import { oneArtifactBundle } from "./test-fixtures.js";
import type * as PublishPathModule from "./publish-path.js";
import type * as OutputLockModule from "./output-lock.js";

const injected = vi.hoisted(() => ({ mode: "probe" as "probe" | "commit" | "lost_lock", calls: 0 }));
vi.mock("./output-lock.js", async (original) => {
  const actual = await original<typeof OutputLockModule>();
  return {
    ...actual,
    acquireOutputLock: async (destination: string) => {
      const lock = await actual.acquireOutputLock(destination);
      let checks = 0;
      return {
        ...lock,
        assertHeld: () => {
          checks++;
          if (injected.mode === "lost_lock" && checks === 2)
            throw Object.assign(new Error("output lock lost"), { code: "ELOCKLOST" });
          lock.assertHeld();
        },
      };
    },
  };
});
vi.mock("./publish-path.js", async (original) => {
  const actual = await original<typeof PublishPathModule>();
  return {
    ...actual,
    publishPathNoReplace: async (...args: Parameters<typeof actual.publishPathNoReplace>) => {
      injected.calls++;
      if (injected.mode === "probe")
        throw Object.assign(new Error("unsupported filesystem"), { code: "ENOTSUP" });
      await actual.publishPathNoReplace(...args);
      if (injected.mode === "commit" && injected.calls === 1)
        throw Object.assign(new Error("publication acknowledgement lost"), { code: "EIO" });
    },
  };
});
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function input() {
  injected.calls = 0;
  const root = await mkdtemp(path.join(tmpdir(), "docwen-output-failure-"));
  roots.push(root);
  const destination = path.join(root, "result");
  return { root, destination, bundle: await oneArtifactBundle(root, "failure", "new") };
}

describe("uncertain filesystem results", () => {
  it("publishes nothing when the lock is lost before commit", async () => {
    injected.mode = "lost_lock";
    const { root, destination, bundle } = await input();
    await expect(atomicCommitBundle(bundle, destination)).rejects.toMatchObject({
      publication: { state: "not_published" },
    });
    expect(await readdir(root)).toEqual(["staging-failure"]);
  });

  it("rejects an unsupported filesystem during preflight without leaving output", async () => {
    injected.mode = "probe";
    const { root, destination } = await input();
    await expect(preflightOutputDirectory(destination)).rejects.toMatchObject({
      code: "docwen_output_filesystem_unsupported",
      publication: { state: "not_published" },
    });
    expect(await readdir(root)).toEqual(["staging-failure"]);
    expect(injected.calls).toBe(1);
  });

  it("keeps the result and recovery directory if publication loses acknowledgement", async () => {
    injected.mode = "commit";
    const { destination, bundle } = await input();
    const failure = await atomicCommitBundle(bundle, destination).catch((error: unknown) => error);
    expect(failure).toMatchObject({ publication: { state: "unconfirmed", retry: "do_not_retry" } });
    const recovery = (failure as { publication: { recovery: { staging: string } } }).publication.recovery;
    expect((await lstat(recovery.staging)).isDirectory()).toBe(true);
    expect(await readFile(path.join(destination, "result.md"), "utf8")).toBe("new");
    expect(injected.calls).toBe(1);
  });
});
