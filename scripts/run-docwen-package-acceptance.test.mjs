import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  expectedBinaryName,
  runPackageAcceptance,
  validateDocWenPackageCandidate,
} from "./run-docwen-package-acceptance.mjs";
import * as releaseWork from "./release-work.mjs";
import { makeCandidate } from "./testing/candidate-fixtures.mjs";

const ownedDirectories = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(ownedDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe("plugin archive used by the acceptance wrapper", () => {
  it("refuses an omitted, relative or tampered plugin candidate", async () => {
    const environment = await candidateEnvironment();
    await expect(runPackageAcceptance(environment)).rejects.toThrow("DOCWEN_PLUGIN_CANDIDATE_DIR_required");
    await expect(
      runPackageAcceptance({ ...environment, DOCWEN_PLUGIN_CANDIDATE_DIR: "relative" }),
    ).rejects.toThrow("plugin_candidate_directory_must_be_absolute");
    const plugin = join(dirname(environment.DOCWEN_TEST_BINARY), "plugin");
    makeCandidate(plugin);
    await writeFile(join(plugin, "SHA256SUMS"), "changed");
    await expect(
      runPackageAcceptance({ ...environment, DOCWEN_PLUGIN_CANDIDATE_DIR: plugin }),
    ).rejects.toThrow("candidate_checksum_mismatch");
  });

  it("resolves declared runtime dependencies outside the checkout", async () => {
    // This is a wrapper test with an inert binary and a deliberately synthetic client,
    // not evidence that the actual DocWen product accepts this package.
    const environment = await candidateEnvironment();
    const root = dirname(environment.DOCWEN_TEST_BINARY);
    const plugin = join(root, "plugin");
    const workspace = join(root, ".workspace");
    const governedRepository = join(root, "repos", "plugin");
    await mkdir(governedRepository, { recursive: true });
    await mkdir(join(workspace, "temp"), { recursive: true });
    await writeFile(
      join(workspace, "workspace.json"),
      JSON.stringify({ schema: "docwen.workspace.v1", repositories: ["repos/plugin"] }),
    );
    const createWork = releaseWork.createReleaseWork;
    vi.spyOn(releaseWork, "createReleaseWork").mockImplementation(() => createWork(governedRepository));
    const marker = join(root, "archive-client.json");
    const source = [
      'import { Buffer } from "node:buffer";',
      'import { createHash } from "node:crypto";',
      'import { readFileSync, writeFileSync } from "node:fs";',
      'import { basename, join } from "node:path";',
      'import process from "node:process";',
      'const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");',
      'const version = stage => process.env.ARCHIVE_MISMATCH_STAGE === stage ? "0.24.3" : "0.24.2";',
      'export async function runDocWenMachineQuery() { return { initialize: {server:{version:version("initialize")}}, result: { capabilities: [{operation:"convert",input_shape:{slots:[{role:"source",media_types:["text/markdown"]}]}}] } }; }',
      "export async function runDocWenMachineTask({ request }) {",
      "  writeFileSync(process.env.ARCHIVE_CLIENT_TEST_MARKER, JSON.stringify({ module: import.meta.url, profile: process.env.DOCWEN_DATA_DIR, config: process.env.DOCWEN_CONFIG_DIR ?? null }));",
      '  const markdown = request.capability_id === "convert.docx.to_markdown";',
      '  const docx = Buffer.from("synthetic DOCX for wrapper test");',
      "  if (markdown) {",
      "    const input = request.inputs[0];",
      '    if (basename(input.locator.path) !== "round-trip.docx" || !readFileSync(input.locator.path).equals(docx) || input.sha256 !== hash(docx) || input.size_bytes !== docx.length) throw new Error("DOCX round trip needs the verified bytes under a DOCX filename");',
      "  } else {",
      "    const neutral = JSON.parse(readFileSync(request.inputs[0].locator.path));",
      "    for (const resource of neutral.document.resources) {",
      '      if (hash(Buffer.from(resource.content_base64, "base64")) !== resource.sha256) throw Object.assign(new Error("resource integrity mismatch"), {code:"docwen_machine_remote:docwen.resolved_document.invalid", details:{phase:"task/failed"}});',
      "    }",
      "  }",
      '  const bytes = markdown ? Buffer.from("Architecture ^h-7f3a\\nFigure: System overview ^system-overview") : docx;',
      '  const locator = markdown ? "output.md" : "output.docx";',
      '  const absolutePath = join(request.output.staging_root.path, "capture-synthetic");',
      "  writeFileSync(absolutePath, bytes);",
      '  return { progress: [{}], bundle: { producer: { product_version: version(markdown ? "markdown" : "docx") }, artifacts: [{ kind: "document", media_type: markdown ? "text/markdown" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document", locator, absolutePath, size_bytes: bytes.length, sha256: hash(bytes) }] } };',
      "}",
    ].join("\n");
    const contentsByPath = new Map([
      ["dist/docwen/machine-client.js", Buffer.from(source)],
      [
        "dist/docwen/client.js",
        Buffer.from(
          'import {Check} from "typebox/schema"; import {createRequire} from "node:module"; const installed = createRequire(import.meta.url).resolve("typebox/schema"); if (!installed || !Check({type:"string"}, "text/markdown")) throw Error("invalid runtime dependency"); export const clientTesting = {inputMediaTypes:{".md":"text/markdown"},parseCapability: value => value};',
        ),
      ],
    ]);
    const undeclared = join(root, "undeclared");
    makeCandidate(undeclared, { contentsByPath });
    makeCandidate(plugin, { contentsByPath, packageOverrides: { dependencies: { typebox: "1.3.8" } } });
    const runnerEnvironment = {
      ...process.env,
      ...environment,
      DOCWEN_PLUGIN_CANDIDATE_DIR: plugin,
      ARCHIVE_CLIENT_TEST_MARKER: marker,
      DOCWEN_DATA_DIR: join(root, "ambient-profile"),
      docwen_config_dir: join(root, "ambient-config"),
      DOCWEN_PLUGIN_D2_ROOT: join(root, "untrusted-client"),
    };
    await expect(
      runPackageAcceptance({ ...runnerEnvironment, DOCWEN_PLUGIN_CANDIDATE_DIR: undeclared }),
    ).rejects.toThrow("plugin_acceptance_runtime_dependencies_mismatch");
    await expect(readFile(marker)).rejects.toMatchObject({ code: "ENOENT" });
    for (const stage of ["initialize", "docx", "markdown"]) {
      await expect(
        runPackageAcceptance({ ...runnerEnvironment, ARCHIVE_MISMATCH_STAGE: stage }),
      ).rejects.toThrow("docwen_acceptance_failed:1");
    }
    await runPackageAcceptance(runnerEnvironment);
    const observed = JSON.parse(await readFile(marker, "utf8"));
    const archivedModule = fileURLToPath(observed.module);
    expect(archivedModule.startsWith(await realpath(join(workspace, "temp")))).toBe(true);
    expect(archivedModule.endsWith(join("plugin", "dist", "docwen", "machine-client.js"))).toBe(true);
    expect(observed.profile).not.toBe(join(root, "ambient-profile"));
    expect(observed.config).toBeNull();
    await expect(readFile(archivedModule)).rejects.toMatchObject({ code: "ENOENT" });
  }, 30_000);
});

async function candidateEnvironment() {
  const directory = await mkdtemp(join(tmpdir(), "openclaw-docwen-acceptance-"));
  ownedDirectories.push(directory);
  const binaryPath = join(directory, expectedBinaryName());
  const contents = Buffer.from("exact packaged DocWen candidate", "utf8");
  await writeFile(binaryPath, contents, { mode: 0o700 });
  return {
    DOCWEN_TEST_BINARY: binaryPath,
    DOCWEN_TEST_SHA256: createHash("sha256").update(contents).digest("hex"),
    DOCWEN_TEST_SIZE_BYTES: String(contents.length),
    DOCWEN_TEST_VERSION: "0.24.2",
  };
}

describe("packaged DocWen acceptance identity", () => {
  it("accepts only an exact regular candidate and returns its canonical path", async () => {
    const environment = await candidateEnvironment();
    const candidate = await validateDocWenPackageCandidate(environment);

    expect(candidate.binaryPath).toBe(await realpath(environment.DOCWEN_TEST_BINARY));
    expect(candidate.sha256).toBe(environment.DOCWEN_TEST_SHA256);
    expect(candidate.sizeBytes).toBe(Number(environment.DOCWEN_TEST_SIZE_BYTES));
    expect(candidate.productVersion).toBe("0.24.2");
  });

  it.each([
    ["DOCWEN_TEST_SHA256", "0".repeat(64), "docwen_acceptance_sha256_mismatch"],
    ["DOCWEN_TEST_SIZE_BYTES", "1", "docwen_acceptance_size_mismatch"],
    ["DOCWEN_TEST_VERSION", "0.10.0", "docwen_acceptance_version_invalid"],
    ["DOCWEN_TEST_VERSION", "0.11.99", "docwen_acceptance_version_invalid"],
    ["DOCWEN_TEST_VERSION", "0.24.2-rc1", "docwen_acceptance_version_invalid"],
    ["DOCWEN_TEST_VERSION", "9007199254740992.0.0", "docwen_acceptance_version_invalid"],
  ])("rejects a mismatched %s", async (name, value, message) => {
    const environment = await candidateEnvironment();
    environment[name] = value;

    await expect(validateDocWenPackageCandidate(environment)).rejects.toThrow(message);
  });
});
