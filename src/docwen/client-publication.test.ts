import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validReport from "../../contracts/docwen/fixtures/valid/proofread-report.empty.json" with { type: "json" };
import obsoleteReport from "../../contracts/docwen/fixtures/invalid/proofread-report.old-version-field.json" with { type: "json" };
import sourceWord from "../../contracts/docwen/fixtures/valid/machine.source-proofread-capability.response.json" with { type: "json" };
import { executeDocWenTool } from "./client.js";
import { validateArtifactBundle } from "./test-fixtures.js";
import { DocWenMachineError, type MachineTaskCompleted } from "./machine-client.js";
import type * as MachineClientModule from "./machine-client.js";
import type * as OutputTransactionModule from "./output-transaction.js";
import * as publisher from "./publish-path.js";
import peerBundle from "../../contracts/docwen/fixtures/valid/artifact-bundle.pdf-split.json" with { type: "json" };
import imageBundle from "../../contracts/docwen/fixtures/valid/artifact-bundle.image-md.json" with { type: "json" };

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  task: vi.fn(),
  hooks: {} as {
    beforeSwap?: () => Promise<void>;
    cleanupStaging?: (staging: string) => Promise<void>;
  },
}));
vi.mock(import("./path.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  resolveDocWenBinary: async () => process.execPath,
}));
vi.mock("./machine-client.js", async (original) => ({
  ...(await original<typeof MachineClientModule>()),
  runDocWenMachineQuery: mocks.query,
  runDocWenMachineQueries: async (
    options: Parameters<typeof MachineClientModule.runDocWenMachineQueries>[0],
  ) => {
    const results = [];
    let initialize = {};
    for (const query of options.queries) {
      const response = await mocks.query({ ...options, ...query });
      initialize = response.initialize;
      results.push(response.result);
    }
    return { initialize, results };
  },
  runDocWenMachineTask: async (options: Parameters<typeof MachineClientModule.runDocWenMachineTask>[0]) =>
    mocks.task({
      ...options,
      request:
        typeof options.request === "function"
          ? await options.request(
              async (method, params) => (await mocks.query({ ...options, method, params })).result,
            )
          : options.request,
    }),
}));
vi.mock("./output-transaction.js", async (original) => {
  const actual = await original<typeof OutputTransactionModule>();
  return {
    ...actual,
    atomicCommitBundle: (...args: Parameters<typeof actual.atomicCommitBundle>) => {
      const [bundle, destination, hooks] = args;
      return actual.atomicCommitBundle(bundle, destination, { ...hooks, ...mocks.hooks });
    },
  };
});

const roots: string[] = [];
const disabledProofreading = {
  enableSymbolPairing: false,
  enableSymbolCorrection: false,
  enableTyposRule: false,
  enableSensitiveWord: false,
};
const capability = {
  capability_id: "transform.markdown.heading_numbering",
  operation: "transform",
  input_shape: {
    slots: [{ role: "source", kind: "document", media_types: ["text/markdown"], min_items: 1, max_items: 1 }],
    undeclared_roles: "reject",
  },
  output_media_types: ["text/markdown"],
  output_shape: { cardinality: "one", artifact_kinds: ["document"], relation_types: [], atomic_bundle: true },
  options_schema: {},
  availability: "available",
  dependencies: [],
  limitations: [],
};
const wordMediaType = sourceWord.result.capabilities[0]!.output_media_types[0]!;
const validateDocxCapability = {
  ...capability,
  capability_id: "validate.docx",
  operation: "validate",
  input_shape: {
    ...capability.input_shape,
    slots: [{ ...capability.input_shape.slots[0], media_types: [wordMediaType] }],
  },
  output_media_types: [wordMediaType],
};
beforeEach(() => {
  mocks.hooks = {};
  mocks.query.mockReset().mockResolvedValue({ initialize: {}, result: { capabilities: [capability] } });
  mocks.task.mockReset().mockImplementation(async ({ request }): Promise<MachineTaskCompleted> => {
    const file = path.join(request.output.staging_root.path, "result.md");
    const bytes = Buffer.from("# 1. Result\n");
    await writeFile(file, bytes);
    return {
      taskId: "task.number",
      plan: { capability_id: capability.capability_id },
      diagnostics: [],
      metrics: {},
      progress: [],
      bundle: {
        schema: "docwen.artifact_bundle.v3",
        bundle_id: "bundle.number",
        task_id: "task.number",
        producer: { name: "DocWen", product_version: "0.12.0", machine_protocol: "docwen.machine.v2" },
        layout_schema: "docwen.artifact_layout.v1",
        artifacts: [
          {
            artifact_id: "document.number",
            kind: "document",
            locator: "result.md",
            logical_path: "result.md",
            suggested_name: "result.md",
            media_type: "text/markdown",
            size_bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            absolutePath: file,
          },
        ],
        entries: [{ artifact_id: "document.number", role: "primary", ordinal: 0, preferred: true }],
        relations: [],
      },
    };
  });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function input() {
  const root = await mkdtemp(path.join(tmpdir(), "docwen-tool-publication-"));
  roots.push(root);
  const file = path.join(root, "source.md");
  await writeFile(file, "# Original\n");
  // Windows TEMP can use an 8.3 path even when no junction is under test.
  return realpath(file);
}

function returnBundle(source: typeof peerBundle | typeof imageBundle) {
  let staging = "";
  mocks.task.mockImplementationOnce(async ({ request }): Promise<MachineTaskCompleted> => {
    staging = request.output.staging_root.path;
    for (const artifact of source.artifacts) {
      const target = path.join(staging, artifact.locator);
      const bytes = Buffer.from(artifact.artifact_id);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
      artifact.sha256 = createHash("sha256").update(bytes).digest("hex");
      artifact.size_bytes = bytes.length;
    }
    return {
      taskId: source.task_id,
      plan: { capability_id: request.capability_id },
      diagnostics: [],
      metrics: {},
      progress: [],
      bundle: await validateArtifactBundle(source, staging, source.task_id),
    };
  });
  return () => readdir(staging);
}

describe("DocWen capability discovery", () => {
  const conversion = sourceWord.result.capabilities[0]!;
  const validation = {
    ...capability,
    capability_id: "validate.docx",
    operation: "validate",
    options_schema: { type: "object", properties: { enable_symbol_correction: { type: "boolean" } } },
    availability: "limited",
  };
  const initialize = {
    protocol: { name: "docwen.machine", major: 2, minor: 0 },
    artifact_bundle_schema: "docwen.artifact_bundle.v3",
    server: { name: "DocWen", version: "0.24.2" },
  };

  beforeEach(() => {
    mocks.query.mockImplementation(async ({ method }) => ({
      initialize,
      result:
        method === "health/check" ? { all_ok: true, checks: [] } : { capabilities: [conversion, validation] },
    }));
  });

  it("returns the complete compact index and keeps health and conversion targets", async () => {
    const result = await executeDocWenTool("docwen_info", {}, {});
    expect(result).toEqual({
      machine_protocol: initialize.protocol,
      artifact_bundle_schema: initialize.artifact_bundle_schema,
      server: initialize.server,
      health: { all_ok: true, checks: [] },
      conversion_targets: expect.arrayContaining(["md", "docx", "xlsx", "csv"]),
      capabilities: [
        {
          capability_id: conversion.capability_id,
          operation: conversion.operation,
          availability: conversion.availability,
        },
        { capability_id: "validate.docx", operation: "validate", availability: "limited" },
      ],
    });
    expect(mocks.query.mock.calls.map(([options]) => [options.method, options.params])).toEqual([
      ["health/check", {}],
      ["capability/list", {}],
    ]);
    expect(mocks.task).not.toHaveBeenCalled();
  });

  it("returns only the exact selected capability with its complete inputs and options", async () => {
    const result = await executeDocWenTool("docwen_info", { capabilityId: "validate.docx" }, {});
    expect(result).toMatchObject({
      capability: validation,
      health: { all_ok: true },
      conversion_targets: expect.arrayContaining(["docx"]),
    });
    expect(result).not.toHaveProperty("capabilities");
    expect(mocks.query.mock.calls.map(([options]) => [options.method, options.params])).toEqual([
      ["health/check", {}],
      ["capability/list", {}],
    ]);
    expect(mocks.task).not.toHaveBeenCalled();
  });

  it("returns a recoverable error for an unknown case-sensitive ID", async () => {
    const result = await executeDocWenTool("docwen_info", { capabilityId: "Validate.docx" }, {});
    expect(result).toMatchObject({
      status: "failed",
      error: { code: "docwen_capability_not_found" },
      diagnostic_summary: { recovery_action: "check_capabilities", publication_state: "not_applicable" },
    });
    expect(result).not.toHaveProperty("capability");
    expect(result).not.toHaveProperty("publication");
  });
});

describe("reading the completed Markdown validation report", () => {
  function returnReport(verified: Buffer, stored: Buffer = verified, afterWrite?: () => Promise<void>) {
    const originalTask = mocks.task.getMockImplementation()!;
    let staging = "";
    mocks.query.mockResolvedValue({
      result: {
        capabilities: [
          { ...capability, capability_id: "validate.markdown", output_media_types: ["application/json"] },
        ],
      },
    });
    mocks.task.mockImplementationOnce(async (options) => {
      const task: MachineTaskCompleted = await originalTask(options);
      const report = { ...task.bundle.artifacts[0]! };
      task.bundle.artifacts[0] = report;
      report.size_bytes = verified.length;
      report.sha256 = createHash("sha256").update(verified).digest("hex");
      report.media_type = "application/json";
      report.kind = "resource";
      task.bundle.entries[0]!.role = "supplementary";
      staging = path.dirname(report.absolutePath);
      await writeFile(report.absolutePath, stored);
      await afterWrite?.();
      return task;
    });
    return () => readdir(staging);
  }

  it.each(["unchanged", "changed", "grew", "cancelled", "expired"] as const)(
    "reads only the verified report and removes staging (%s)",
    async (mode) => {
      const file = await input();
      await writeFile(file, ""); // The pinned report describes an empty Markdown file.
      const controller = new AbortController();
      const verified = Buffer.from(JSON.stringify(validReport));
      const stored =
        mode === "changed"
          ? Buffer.from(verified.toString().replace("note.md", "next.md"))
          : mode === "grew"
            ? Buffer.concat([verified, Buffer.from(" ")])
            : verified;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const listStaging = returnReport(verified, stored, async () => {
        if (mode === "cancelled") controller.abort();
        if (mode === "expired") await vi.advanceTimersByTimeAsync(1000);
      });
      const result = await executeDocWenTool(
        "docwen_validate_markdown",
        { file },
        { writeTimeoutMs: 1000 },
        controller.signal,
      );
      if (mode === "unchanged")
        expect(result).toMatchObject({
          status: "success",
          checks_enabled: validReport.checks_enabled,
          issue_counts: { typo: 0, symbol_correct: 0, symbol_pair: 0, sensitive: 0 },
          diagnostic_summary: { diagnostic_count: 0 },
        });
      else {
        const code =
          mode === "cancelled"
            ? "docwen_machine_cancelled"
            : mode === "expired"
              ? "docwen_machine_timeout"
              : "docwen_machine_integrity_error";
        expect(result).toMatchObject({ status: "failed", error: { code } });
        expect(result).not.toHaveProperty("report");
      }
      await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(file, "utf8")).toBe("");
    },
  );

  it("reports that Markdown checks were skipped when the effective rules are all disabled", async () => {
    const file = await input();
    await writeFile(file, "");
    const checksEnabled = {
      symbol_pairing: false,
      symbol_correction: false,
      typos_rule: false,
      sensitive_word: false,
    };
    const report = { ...validReport, file, checks_enabled: checksEnabled };
    const listStaging = returnReport(Buffer.from(JSON.stringify(report)));
    const result = await executeDocWenTool("docwen_validate_markdown", { file }, {});
    expect(result).toMatchObject({
      status: "warning",
      checks_enabled: checksEnabled,
      issue_counts: { typo: 0, symbol_correct: 0, symbol_pair: 0, sensitive: 0 },
      diagnostic_summary: {
        outcome: "warning",
        publication_state: "not_applicable",
        diagnostic_count: 0,
        quality_warning_codes: ["markdown_proofread_skipped"],
        quality_warning_count: 1,
        recovery_action: "enable_proofreading_rules",
      },
    });
    expect(result).not.toHaveProperty("publication");
    expect(result).not.toHaveProperty("output");
    expect(result).not.toHaveProperty("report");
    expect(JSON.stringify(result)).not.toContain(file);
    await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(file, "utf8")).toBe("");
  });

  const fullwidthDigit = {
    matched_text: "１",
    error_text: "１",
    suggestion: "1",
    error_type: "symbol",
    source: "symbol",
    rule_key: "symbol_correct",
    range: { start: { offset: 0, line: 0, column: 0 }, end: { offset: 1, line: 0, column: 1 } },
    fix: { kind: "replace_text", replacement: "1", applicable: true },
  };

  it("counts a valid issue without exposing source, matched text, or a suggested fix", async () => {
    const file = await input();
    await writeFile(file, "１");
    const report = {
      ...validReport,
      source: { ...validReport.source, content_sha256: createHash("sha256").update("１").digest("hex") },
      issues: [fullwidthDigit],
      summary: { symbol_correct: 1 },
    };
    const listStaging = returnReport(Buffer.from(JSON.stringify(report)));
    const result = await executeDocWenTool("docwen_validate_markdown", { file }, {});
    expect(result).toMatchObject({
      issue_counts: { symbol_correct: 1 },
      diagnostic_summary: { diagnostic_count: 1 },
    });
    expect(result).not.toHaveProperty("report");
    expect(JSON.stringify(result)).not.toContain("１");
    expect(JSON.stringify(result)).not.toContain(file);

    await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each([
    ["incorrect summary count", { ...validReport, summary: { typo: 1 } }],
    ["JSON scalar", null],
    ["obsolete schema", obsoleteReport],
    ["invalid issue", { ...validReport, issues: [{}] }],
    ["invalid summary", { ...validReport, summary: { typo: -1 } }],
    [
      "invalid nested position",
      {
        ...validReport,
        issues: [
          {
            ...fullwidthDigit,
            range: { ...fullwidthDigit.range, start: { offset: -1, line: 0, column: 0 } },
          },
        ],
      },
    ],
    [
      "fix on a non-fixable issue",
      { ...validReport, issues: [{ ...fullwidthDigit, source: "pairing", rule_key: "symbol_pair" }] },
    ],
  ] as const)("rejects verified bytes that do not contain a v2 report (%s)", async (_name, report) => {
    const file = await input();
    await writeFile(file, "");
    const listStaging = returnReport(Buffer.from(JSON.stringify(report)));
    const result = await executeDocWenTool("docwen_validate_markdown", { file }, {});
    expect(result).toMatchObject({ status: "failed", error: { code: "docwen_validation_report_invalid" } });
    expect(result).not.toHaveProperty("report");
    await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each(["duplicate", "changed source", "different flags", "wrong match"])(
    "checks staged report semantics (%s)",
    async (mode) => {
      const file = await input();
      await writeFile(file, mode === "wrong match" ? "A" : "");
      const report =
        mode === "wrong match"
          ? {
              ...validReport,
              source: {
                ...validReport.source,
                content_sha256: createHash("sha256").update("A").digest("hex"),
              },
              issues: [fullwidthDigit],
              summary: { symbol_correct: 1 },
            }
          : validReport;
      const json = JSON.stringify(report);
      const bytes = Buffer.from(mode === "duplicate" ? json.replace("{", '{"file":"other.md",') : json);
      const listStaging = returnReport(bytes, bytes, async () => {
        if (mode === "changed source") await writeFile(file, "changed");
      });
      const params =
        mode === "different flags"
          ? { file, enableSymbolCorrection: !validReport.checks_enabled.symbol_correction }
          : { file };
      const result = await executeDocWenTool("docwen_validate_markdown", params, {});
      expect(result).toMatchObject({
        status: "failed",
        error: {
          code:
            mode === "changed source" ? "docwen_machine_integrity_error" : "docwen_validation_report_invalid",
        },
      });
      expect(result).not.toHaveProperty("report");
      await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
    },
  );

  it("rejects a valid report for different Markdown bytes", async () => {
    const file = await input();
    const listStaging = returnReport(Buffer.from(JSON.stringify(validReport)));
    const result = await executeDocWenTool("docwen_validate_markdown", { file }, {});
    expect(result).toMatchObject({ status: "failed", error: { code: "docwen_machine_integrity_error" } });
    expect(result).not.toHaveProperty("report");
    await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(file, "utf8")).toBe("# Original\n");
  });
});

describe("write tool publication results", () => {
  it("rejects a valid Markdown bundle for the validate.docx capability before publication", async () => {
    const folder = path.dirname(await input());
    const file = path.join(folder, "source.docx");
    const outputDir = path.join(folder, "result");
    await writeFile(file, "Word source fixture");
    mocks.query.mockResolvedValue({ result: { capabilities: [validateDocxCapability] } });
    const originalTask = mocks.task.getMockImplementation()!;
    let staging = "";
    mocks.task.mockImplementationOnce(async (options) => {
      const task: MachineTaskCompleted = await originalTask(options);
      const { absolutePath, ...artifact } = task.bundle.artifacts[0]!;
      staging = path.dirname(absolutePath);
      task.plan.capability_id = options.request.capability_id;
      task.bundle = await validateArtifactBundle(
        { ...task.bundle, artifacts: [artifact] },
        staging,
        task.taskId,
      );
      return task;
    });
    const result = await executeDocWenTool(
      "docwen_validate_docx",
      { file, outputDir },
      { writeTools: ["docwen_validate_docx"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      publication: { state: "not_published" },
      error: { code: "docwen_machine_integrity_error" },
    });
    expect(result).not.toHaveProperty("output");
    await expect(readdir(outputDir)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readdir(staging)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(file, "utf8")).resolves.toBe("Word source fixture");
  });

  it.each([true, false])(
    "does not publish a Word copy when all rules are off (explicit: %s)",
    async (explicit) => {
      const folder = path.dirname(await input());
      const file = path.join(folder, "source.docx");
      const outputDir = path.join(folder, "result");
      await writeFile(file, "Word source fixture");
      mocks.query.mockResolvedValue({
        result: { capabilities: [validateDocxCapability] },
      });
      let staging = "";
      mocks.task.mockImplementationOnce(async ({ request }) => {
        staging = request.output.staging_root.path;
        throw new DocWenMachineError("docwen_machine_remote:proofread_no_rules_enabled", file, {
          category: "invalid_request",
        });
      });

      const result = await executeDocWenTool(
        "docwen_validate_docx",
        {
          file,
          outputDir,
          ...(explicit ? disabledProofreading : {}),
        },
        { writeTools: ["docwen_validate_docx"] },
      );
      expect(result).toMatchObject({
        status: "failed",
        publication: { state: "not_published", retry: "review_before_retry" },
        error: { code: "docwen_proofread_no_rules_enabled" },
        diagnostic_summary: { outcome: "failed", recovery_action: "enable_proofreading_rules" },
      });
      expect(result).not.toHaveProperty("output");
      expect(JSON.stringify(result)).not.toContain(file);
      await expect(readdir(outputDir)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(file, "utf8")).toBe("Word source fixture");
      expect(mocks.task).toHaveBeenCalledTimes(explicit ? 0 : 1);
      if (staging) await expect(readdir(staging)).rejects.toMatchObject({ code: "ENOENT" });
    },
  );

  it.each(["dependencies", "limitations"] as const)(
    "allows omitted %s in a mixed capability catalog",
    async (field) => {
      const file = await input();
      const other = { ...sourceWord.result.capabilities[0] } as Record<string, unknown>;
      const selected = { ...capability } as Record<string, unknown>;
      delete other[field];
      delete selected[field];
      mocks.query.mockResolvedValue({ result: { capabilities: [other, selected] } });
      const result = await executeDocWenTool(
        "docwen_number_markdown",
        { file, operation: "add", outputDir: path.join(path.dirname(file), "out") },
        { writeTools: ["docwen_number_markdown"] },
      );
      expect(result).toMatchObject({ status: "success" });
    },
  );

  it.each(["added", "replaced", "modified", "directory"])(
    "preserves a candidate %s by another writer before rename",
    async (mode) => {
      const file = await input();
      const parent = path.dirname(file);
      const outputDir = path.join(parent, "result");
      let staging = "";
      mocks.hooks.beforeSwap = async () => {
        staging = path.join(parent, (await readdir(parent)).find((name) => name.startsWith(".docwen-"))!);
        const candidate = path.join(staging, "candidate");
        const target = path.join(candidate, "result.md");
        if (mode === "added") await writeFile(path.join(candidate, "foreign.txt"), "foreign");
        if (mode === "modified") await writeFile(target, "# 9. Result\n");
        if (mode === "replaced") {
          await rename(target, path.join(parent, "saved.md"));
          await writeFile(target, "# 1. Result\n");
        }
        if (mode === "directory") await mkdir(path.join(candidate, "empty"));
      };
      const result = await executeDocWenTool(
        "docwen_number_markdown",
        { file, operation: "add", outputDir },
        { writeTools: ["docwen_number_markdown"] },
      );
      expect(result).toMatchObject({
        status: "failed",
        error: { code: "docwen_output_changed" },
        publication: { state: "not_published", retry: "do_not_retry" },
        cleanup: { external_changes: true, staging_paths: [staging] },
      });
      await expect(readdir(outputDir)).rejects.toMatchObject({ code: "ENOENT" });
      const candidate = path.join(staging, "candidate");
      expect(await readFile(path.join(candidate, "result.md"), "utf8")).toBe(
        mode === "modified" ? "# 9. Result\n" : "# 1. Result\n",
      );
      if (mode === "added")
        expect(await readFile(path.join(candidate, "foreign.txt"), "utf8")).toBe("foreign");
      if (mode === "directory") expect(await readdir(path.join(candidate, "empty"))).toEqual([]);
    },
  );

  it.each(["dependencies", "limitations"])("still rejects null %s in discovery", async (field) => {
    const file = await input();
    mocks.query.mockResolvedValue({ result: { capabilities: [{ ...capability, [field]: null }] } });
    expect(
      await executeDocWenTool(
        "docwen_number_markdown",
        { file, operation: "add", outputDir: path.join(path.dirname(file), "out") },
        { writeTools: ["docwen_number_markdown"] },
      ),
    ).toMatchObject({ status: "failed", error: { code: "docwen_machine_protocol_error" } });
    expect(mocks.task).not.toHaveBeenCalled();
  });

  it("refuses an existing output directory before running Core", async () => {
    const file = await input();
    const outputDir = path.dirname(file);
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      error: { code: "docwen_output_exists" },
      publication: { state: "not_published" },
    });
    expect(mocks.task).not.toHaveBeenCalled();
    expect(await readFile(file, "utf8")).toBe("# Original\n");
  });

  it("creates missing parent directories after Core finishes and publishes the artifact", async () => {
    const file = await input();
    const firstParent = path.join(path.dirname(file), "new");
    const outputDir = path.join(firstParent, "nested", "result");
    const originalTask = mocks.task.getMockImplementation()!;
    mocks.task.mockImplementationOnce(async (options) => {
      await expect(readdir(firstParent)).rejects.toMatchObject({ code: "ENOENT" });
      return originalTask(options);
    });

    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({ status: "success", publication: { state: "published" } });
    await expect(readFile(path.join(outputDir, "result.md"), "utf8")).resolves.toBe("# 1. Result\n");
  });

  it("rejects a parent replaced while Core runs before creating lower directories", async () => {
    const file = await input();
    const parent = path.join(path.dirname(file), "parent");
    const displaced = path.join(path.dirname(file), "displaced");
    await mkdir(parent);
    await writeFile(path.join(parent, "original.txt"), "original directory");
    const originalTask = mocks.task.getMockImplementation()!;
    mocks.task.mockImplementationOnce(async (options) => {
      const result = await originalTask(options);
      await rename(parent, displaced);
      await mkdir(parent);
      await writeFile(path.join(parent, "foreign.txt"), "replacement directory");
      return result;
    });

    const outputDir = path.join(parent, "new", "nested", "result");
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      error: { code: "docwen_output_changed" },
      publication: { state: "not_published" },
    });
    expect(result).not.toHaveProperty("output");
    expect(await readdir(parent)).toEqual(["foreign.txt"]);
    expect(await readdir(displaced)).toEqual(["original.txt"]);
  });

  it("rejects a link inserted into the missing parent path while Core runs", async () => {
    const file = await input();
    const linked = path.join(path.dirname(file), "linked");
    const external = path.join(path.dirname(file), "elsewhere");
    await mkdir(external);
    const originalTask = mocks.task.getMockImplementation()!;
    mocks.task.mockImplementationOnce(async (options) => {
      const result = await originalTask(options);
      await symlink(external, linked, process.platform === "win32" ? "junction" : "dir");
      return result;
    });

    const outputDir = path.join(linked, "new", "result");
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      error: { code: "docwen_output_changed" },
      publication: { state: "not_published" },
    });
    expect(result).not.toHaveProperty("output");
    expect(await readdir(external)).toEqual([]);
  });

  it("rechecks a newly created parent and preserves a foreign staging directory before publication", async () => {
    const file = await input();
    const parent = path.join(path.dirname(file), "new-parent");
    const displaced = path.join(path.dirname(file), "displaced");
    const outputDir = path.join(parent, "result");
    let stagingName = "";
    mocks.hooks.beforeSwap = async () => {
      const entries = await readdir(parent);
      expect(entries).toHaveLength(1);
      stagingName = entries[0]!;
      await rename(parent, displaced);
      await mkdir(parent);
      await mkdir(path.join(parent, stagingName));
      await writeFile(path.join(parent, stagingName, "foreign.txt"), "leave this alone");
    };
    mocks.hooks.cleanupStaging = vi.fn(async () => {});

    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      error: { code: "docwen_output_changed" },
      publication: { state: "not_published" },
      diagnostic_summary: { warning_codes: ["staging_cleanup_failed"] },
      cleanup: { staging_paths: [], unconfirmed_location: true },
    });
    expect(result).not.toHaveProperty("output");
    expect(mocks.hooks.cleanupStaging).not.toHaveBeenCalled();
    expect(await readdir(parent)).toEqual([stagingName]);
    await expect(readFile(path.join(parent, stagingName, "foreign.txt"), "utf8")).resolves.toBe(
      "leave this alone",
    );
    await expect(readFile(path.join(displaced, stagingName, "candidate", "result.md"), "utf8")).resolves.toBe(
      "# 1. Result\n",
    );
  });

  it("does not remove an unrelated directory substituted for Core staging", async () => {
    const file = await input();
    const displaced = path.join(path.dirname(file), "displaced-core");
    const originalTask = mocks.task.getMockImplementation()!;
    let temporaryRoot = "";
    mocks.task.mockImplementationOnce(async (options) => {
      await originalTask(options);
      temporaryRoot = path.dirname(options.request.output.staging_root.path);
      await rename(temporaryRoot, displaced);
      await mkdir(temporaryRoot);
      roots.push(temporaryRoot);
      await writeFile(path.join(temporaryRoot, "foreign.txt"), "leave this alone");
      throw new DocWenMachineError("docwen_machine_protocol_error", "Core did not finish.");
    });

    const outputDir = path.join(path.dirname(file), "result");
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      publication: { state: "not_published" },
      diagnostic_summary: { warning_codes: ["staging_cleanup_failed"] },
    });
    await expect(readFile(path.join(temporaryRoot, "foreign.txt"), "utf8")).resolves.toBe("leave this alone");
  });

  it("rejects an unsupported filesystem before running Core", async () => {
    const file = await input();
    const outputDir = path.join(path.dirname(file), "result");
    vi.spyOn(publisher, "publishPathNoReplace").mockRejectedValue(
      Object.assign(new Error("unsupported"), { code: "ENOTSUP" }),
    );
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      error: { code: "docwen_output_filesystem_unsupported" },
    });
    expect(mocks.task).not.toHaveBeenCalled();
    expect(await readdir(path.dirname(file))).toEqual(["source.md"]);
  });

  const splitCapability = {
    capability_id: "split.pdf.partition",
    operation: "transform",
    input_shape: {
      slots: [
        {
          role: "source",
          kind: "resource",
          media_types: ["application/pdf"],
          min_items: 1,
          max_items: 1,
        },
      ],
      undeclared_roles: "reject",
    },
    output_media_types: ["application/pdf"],
    output_shape: {
      cardinality: "many",
      artifact_kinds: ["document"],
      relation_types: [],
      atomic_bundle: true,
    },
    options_schema: {},
    availability: "available",
    dependencies: [],
    limitations: [],
  };
  it("sends public PDF split inputs as resources before task planning", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "docwen-pdf-split-kind-"));
    roots.push(root);
    const file = path.join(root, "source.pdf");
    const outputDir = path.join(root, "split-output");
    await writeFile(file, Buffer.from("%PDF-1.4\n"));

    mocks.query.mockResolvedValue({ initialize: {}, result: { capabilities: [splitCapability] } });
    let plannedKind: unknown;
    mocks.task.mockImplementationOnce(async ({ request }) => {
      plannedKind = request.inputs[0]?.kind;
      throw new DocWenMachineError("probe_stop", "planned");
    });

    const result = await executeDocWenTool(
      "docwen_split_pdf",
      { file, pages: "1", outputDir },
      { writeTools: ["docwen_split_pdf"] },
    );

    expect(plannedKind).toBe("resource");
    expect(result).toMatchObject({ status: "failed", error: { code: "unknown" } });
    await expect(readdir(outputDir)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each([true, false])(
    "checks both PDF peers without a preferred entry (matching: %s)",
    async (matching) => {
      const directory = path.dirname(await input());
      const file = path.join(directory, "source.pdf");
      const outputDir = path.join(directory, "split");
      await writeFile(file, "original");
      mocks.query.mockResolvedValue({ result: { capabilities: [splitCapability] } });
      const source = structuredClone(peerBundle);
      if (!matching) source.artifacts[1]!.media_type = "text/markdown";
      const listStaging = returnBundle(source);
      const result = await executeDocWenTool(
        "docwen_split_pdf",
        { file, pages: "1,2", outputDir },
        { writeTools: ["docwen_split_pdf"] },
      );
      await expect(listStaging()).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(file, "utf8")).toBe("original");
      if (!matching) {
        expect(result).toMatchObject({
          status: "failed",
          error: { code: "docwen_machine_integrity_error" },
          publication: { state: "not_published" },
        });
        await expect(readdir(outputDir)).rejects.toMatchObject({ code: "ENOENT" });
        return;
      }
      const outputs = peerBundle.artifacts.map((artifact) => path.join(outputDir, artifact.logical_path));
      expect(result).toMatchObject({
        status: "success",
        output: { preferred_artifact: null, artifacts: outputs },
      });
      expect(await Promise.all(outputs.map((output) => readFile(output, "utf8")))).toEqual(
        peerBundle.artifacts.map((artifact) => artifact.artifact_id),
      );
    },
  );

  it("publishes linked images and supplementary audit resources with the requested Markdown", async () => {
    const directory = path.dirname(await input());
    const file = path.join(directory, "source.png");
    const outputDir = path.join(directory, "converted");
    await writeFile(file, "image input");
    const conversionCapability = {
      ...capability,
      capability_id: "convert.png.to_ocr_markdown",
      operation: "convert",
      input_shape: {
        ...capability.input_shape,
        slots: [{ ...capability.input_shape.slots[0], kind: "resource", media_types: ["image/png"] }],
      },
      output_shape: {
        cardinality: "many",
        artifact_kinds: ["document", "fragment", "resource"],
        relation_types: ["fragment_of", "resource_of", "derived_from"],
        atomic_bundle: true,
      },
    };
    mocks.query.mockResolvedValue({ result: { capabilities: [conversionCapability] } });
    const source = structuredClone(imageBundle);
    source.artifacts.push({
      artifact_id: "resource.audit",
      kind: "resource",
      locator: "audit.json",
      logical_path: "audit.json",
      suggested_name: "audit.json",
      media_type: "application/json",
      sha256: "",
      size_bytes: 0,
    });
    source.entries.push({
      artifact_id: "resource.audit",
      role: "supplementary",
      ordinal: 1,
      preferred: false,
    });
    returnBundle(source);
    const result = await executeDocWenTool(
      "docwen_convert",
      {
        inputs: [{ file, kind: "resource", role: "source", logicalPath: "source.png" }],
        to: "md",
        outputDir,
      },
      { writeTools: ["docwen_convert"] },
    );
    const outputs = source.artifacts.map((artifact) => path.join(outputDir, artifact.logical_path));
    expect(result).toMatchObject({
      status: "success",
      output: { preferred_artifact: outputs[0], artifacts: outputs },
    });
    expect(await Promise.all(outputs.map((output) => readFile(output, "utf8")))).toEqual(
      source.artifacts.map((artifact) => artifact.artifact_id),
    );
  });

  it("honors cancellation immediately before publishing a new output and releases staging", async () => {
    const file = await input();
    const outputDir = path.join(path.dirname(file), "result");
    const controller = new AbortController();
    mocks.hooks.beforeSwap = async () => controller.abort();
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
      controller.signal,
    );
    expect(result).toMatchObject({ status: "failed", publication: { state: "not_published" } });
    expect(await readFile(file, "utf8")).toBe("# Original\n");
    expect(await readdir(path.dirname(file))).toEqual(["source.md"]);
    expect(mocks.task).toHaveBeenCalledTimes(1);
  });

  it("preserves a destination created by another writer at the final directory commit", async () => {
    const file = await input();
    const outputDir = path.join(path.dirname(file), "result");
    mocks.hooks.beforeSwap = async () => {
      await mkdir(outputDir);
      await writeFile(path.join(outputDir, "other.txt"), "other writer");
    };
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({ status: "failed", publication: { state: "not_published" } });
    expect(await readFile(path.join(outputDir, "other.txt"), "utf8")).toBe("other writer");
    expect(await readdir(outputDir)).toEqual(["other.txt"]);
    expect((await readdir(path.dirname(file))).sort()).toEqual(["result", "source.md"]);
    expect(mocks.task).toHaveBeenCalledTimes(1);
  });
  it("returns a shareable read-failure summary without inventing a write or invoking a task", async () => {
    const secret = "private-path-and-token";
    mocks.query.mockRejectedValue(
      new DocWenMachineError(`docwen_machine_remote:${secret}`, secret, {
        category: "dependency",
        retryable: true,
        details: { path: secret, command: secret },
      }),
    );
    const result = await executeDocWenTool("docwen_info", {}, {});
    expect(result).toMatchObject({
      status: "failed",
      diagnostic_summary: {
        publication_state: "not_applicable",
        error_category: "dependency",
        error_code: "remote_error",
        recovery_action: "check_dependencies",
        reported_retryable: true,
      },
    });
    expect(result).not.toHaveProperty("publication");
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(mocks.task).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "keeps published conversion files and reports delivery quality (cleanup failure %s)",
    async (cleanupFailed) => {
      const file = await input();
      const outputDir = path.join(path.dirname(file), "result");
      const output = path.join(outputDir, "result.docx");
      const originalTask = mocks.task.getMockImplementation()!;
      const wordCapability = sourceWord.result.capabilities[0]!;
      const noteUpdate = "MD2DOCX-NOTE-FIELD-UPDATE-REQUIRED";
      const skipped = "POSTPROCESS_PROOFREAD_SKIPPED";
      const privateText = "PRODUCER-TEXT-C:/private/source";
      mocks.query.mockResolvedValue({ result: { capabilities: [wordCapability] } });
      mocks.task.mockImplementationOnce(async (options) => {
        const completed: MachineTaskCompleted = await originalTask(options);
        completed.plan.capability_id = wordCapability.capability_id;
        const artifact = { ...completed.bundle.artifacts[0]! };
        completed.bundle.artifacts[0] = artifact;
        artifact.logical_path = "result.docx";
        artifact.media_type = wordCapability.output_media_types[0]!;
        completed.diagnostics = [
          { severity: "warning", code: noteUpdate, message: privateText, source: { location: privateText } },
          { severity: "info", code: skipped, message: privateText },
          { severity: "warning", code: privateText },
        ];
        return completed;
      });
      if (cleanupFailed) {
        mocks.hooks.cleanupStaging = async () => {
          throw new Error(privateText);
        };
      }

      const result = await executeDocWenTool(
        "docwen_convert",
        {
          inputs: [{ file, kind: "document", role: "source", logicalPath: "source.md" }],
          to: "docx",
          outputDir,
          proofread: disabledProofreading,
        },
        { writeTools: ["docwen_convert"] },
      );
      expect(result).toMatchObject({
        status: "warning",
        publication: { state: "published", retry: "do_not_retry" },
        output: { preferred_artifact: output, artifacts: [output] },
        diagnostic_summary: {
          outcome: "warning",
          recovery_action: cleanupFailed ? "review_cleanup_keep_outputs" : "review_output_quality",
          diagnostic_count: 3,
          quality_warning_codes: [noteUpdate, skipped, "other_quality_warning"],
          quality_warning_count: 3,
          warning_codes: cleanupFailed ? ["staging_cleanup_failed"] : [],
          warning_count: cleanupFailed ? 1 : 0,
        },
      });
      expect(JSON.stringify(result)).not.toContain(privateText);
      await expect(readFile(output, "utf8")).resolves.toBe("# 1. Result\n");
      await expect(readFile(file, "utf8")).resolves.toBe("# Original\n");
      expect(mocks.task).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["docwen_info", "capability_unavailable", "docwen_capability_unavailable", "check_dependencies"],
    ["docwen_resources", "resource_unavailable", "docwen_resource_unavailable", "check_dependencies"],
    [
      "docwen_inspect",
      "input_integrity_mismatch",
      "docwen_input_integrity_mismatch",
      "prepare_current_source",
    ],
  ])(
    "explains %s Machine query failures without exposing raw details",
    async (tool, code, publicCode, action) => {
      const file = await input();
      mocks.query.mockRejectedValue(new DocWenMachineError(`docwen_machine_remote:${code}`, file));
      const result = await executeDocWenTool(tool, { file, kind: "formats" }, {});
      expect(result).toMatchObject({
        status: "failed",
        error: { code: publicCode },
        diagnostic_summary: { recovery_action: action, publication_state: "not_applicable" },
      });
      expect(JSON.stringify(result)).not.toContain(file);
      expect(mocks.task).not.toHaveBeenCalled();
    },
  );

  it("returns a usable published result and a cleanup warning without a second write", async () => {
    const file = await input();
    const outputDir = path.join(path.dirname(file), "result");
    const output = path.join(outputDir, "result.md");
    let staging = "";
    mocks.hooks.cleanupStaging = async (target) => {
      staging = target;
      throw new Error("private cleanup detail");
    };
    try {
      const result = await executeDocWenTool(
        "docwen_number_markdown",
        { file, operation: "add", outputDir },
        { writeTools: ["docwen_number_markdown"] },
      );
      expect(result).toMatchObject({
        status: "warning",
        publication: { state: "published", retry: "do_not_retry" },
        output: { preferred_artifact: output },
        cleanup: { staging_paths: [staging], unconfirmed_location: false },
        diagnostic_summary: {
          warning_codes: ["staging_cleanup_failed"],
          recovery_action: "review_cleanup_keep_outputs",
        },
      });
      expect(JSON.stringify(result)).not.toContain("private cleanup detail");
      expect(JSON.stringify((result as Record<string, unknown>).diagnostic_summary)).not.toContain(staging);
      expect(await readFile(output, "utf8")).toBe("# 1. Result\n");
      expect(await readFile(file, "utf8")).toBe("# Original\n");
      expect(mocks.task).toHaveBeenCalledTimes(1);
    } finally {
      if (staging) await rm(staging, { recursive: true, force: true });
    }
  });

  it("does not report a success when a read rejects without an Error object", async () => {
    mocks.query.mockRejectedValue(undefined);
    expect(await executeDocWenTool("docwen_info", {}, {})).toMatchObject({
      status: "failed",
      diagnostic_summary: { outcome: "failed", error_category: "unknown" },
    });
  });

  it("returns usable output paths without exposing Machine details", async () => {
    const file = await input();
    const outputDir = path.join(path.dirname(file), "result");
    const output = path.join(outputDir, "result.md");
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "success",
      publication: { state: "published", retry: "do_not_retry" },
      output: { preferred_artifact: output, artifacts: [output] },
    });
    expect(result).not.toHaveProperty("bundle");
    expect(result).not.toHaveProperty("diagnostics");
    expect(await readFile(output, "utf8")).toBe("# 1. Result\n");
    expect(await readFile(file, "utf8")).toBe("# Original\n");
    expect(mocks.task).toHaveBeenCalledTimes(1);
  });

  it("does not trust a producer's claimed publication state or retry the task", async () => {
    const file = await input();
    mocks.task.mockRejectedValue(
      new DocWenMachineError("producer_failure", "Task failed", { publication: { state: "published" } }),
    );
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file, operation: "add", outputDir: path.join(path.dirname(file), "result") },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      publication: { state: "not_published", retry: "review_before_retry" },
      error: { code: "unknown" },
      diagnostic_summary: { error_code: "unknown", publication_state: "not_published" },
    });
    expect(result).not.toHaveProperty("output");
    expect(await readFile(file, "utf8")).toBe("# Original\n");
    expect(mocks.task).toHaveBeenCalledTimes(1);
  });

  it("reports invalid write parameters as a known non-publication", async () => {
    const result = await executeDocWenTool(
      "docwen_number_markdown",
      { file: await input(), operation: "add" },
      { writeTools: ["docwen_number_markdown"] },
    );
    expect(result).toMatchObject({
      status: "failed",
      publication: { state: "not_published" },
      error: { code: "docwen_invalid_parameter" },
    });
    expect(mocks.task).not.toHaveBeenCalled();
  });
});

describe("request locale propagation", () => {
  it.each([true, false])(
    "passes Arabic only when the selected capability accepts locale (%s)",
    async (supportsLocale) => {
      const root = await mkdtemp(path.join(tmpdir(), "docwen-arabic-"));
      roots.push(root);
      const source = path.join(root, "عربي.md");
      await writeFile(source, "# مرحبا");
      mocks.query.mockResolvedValue({
        initialize: {},
        result: {
          capabilities: [
            {
              ...capability,
              capability_id: "validate.markdown",
              options_schema: {
                properties: supportsLocale ? { locale: { type: "string", enum: ["ar_SA"] } } : {},
              },
            },
          ],
        },
      });
      mocks.task.mockImplementation(async ({ request }) => {
        expect(request.options.locale).toBe(supportsLocale ? "ar_SA" : undefined);
        throw new Error("captured Arabic plan");
      });
      await executeDocWenTool("docwen_validate_markdown", { file: source }, { language: "ar_SA" });
      expect(mocks.task).toHaveBeenCalledOnce();
    },
  );
});
