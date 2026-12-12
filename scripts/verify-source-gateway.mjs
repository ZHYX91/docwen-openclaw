import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import process from "node:process";
import { packAndVerify } from "./release-package-lib.mjs";

// Source integration is a test, not candidate approval. It emits no CANDIDATE,
// attestation, publication record or credential, and does not change audit gates.
const [directory, core, version, evidence, sourceCore] = process.argv.slice(2);
if (!directory || !core || !version || !evidence) throw new Error("source_gateway_arguments_missing");
const root = process.cwd();
const result = packAndVerify(root, resolve(directory), process.env.npm_execpath, process.env);
writeFileSync(
  join(directory, "SOURCE_PACKAGE.json"),
  JSON.stringify({
    kind: "source-integration-package",
    commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    tree: execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim(),
    version: JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
    package: { name: basename(result.tarballPath), sha256: result.sha256 },
  }),
  { flag: "wx" },
);
const run = spawnSync(
  process.platform === "win32" ? "python" : "python3",
  [
    "-B",
    "scripts/verify-gateway-roundtrip.py",
    "--source-integration",
    directory,
    core,
    version,
    evidence,
    ...(sourceCore ? [sourceCore] : []),
  ],
  { cwd: root, env: process.env, stdio: "inherit", timeout: 480_000 },
);
process.exitCode = run.status ?? 1;
