import { createHash } from "node:crypto";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import sourceWord from "../../contracts/docwen/fixtures/valid/machine.source-proofread-capability.response.json" with { type: "json" };
import listedTemplates from "../../contracts/docwen/fixtures/valid/machine.templates.response.json" with { type: "json" };
import type * as MachineClientModule from "./machine-client.js";
import type * as OutputTransactionModule from "./output-transaction.js";

const mocks = vi.hoisted(() => ({ query: vi.fn(), planned: vi.fn() }));
vi.mock(import("./path.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  resolveDocWenBinary: async () => process.execPath,
}));
vi.mock("./machine-client.js", async (original) => {
  const actual = await original<typeof MachineClientModule>();
  return {
    ...actual,
    runDocWenMachineQuery: mocks.query,
    runDocWenMachineTask: async (options: Parameters<typeof actual.runDocWenMachineTask>[0]) => {
      const request =
        typeof options.request === "function"
          ? await options.request(async (method, params) => (await mocks.query({ method, params })).result)
          : options.request;
      mocks.planned(request);
      throw new actual.DocWenMachineError("probe_stop", "Input reached task planning.");
    },
  };
});
vi.mock("./output-transaction.js", async (original) => ({
  ...(await original<typeof OutputTransactionModule>()),
  // These tests stop at planning; publication has its own filesystem tests.
  preflightOutputDirectory: vi.fn(async () => null),
}));

import { executeDocWenTool } from "./client.js";
import { EXACT_TWO_MARKDOWN_TO_DOCX_CAPABILITY } from "./test-fixtures.js";

const roots: string[] = [];
const sourceBytes = Buffer.from("format-routing fixture\n");
const formats = [
  ["doc", "document", "application/msword"],
  ["wps", "document", "application/vnd.ms-works"],
  ["rtf", "document", "application/rtf"],
  ["odt", "document", "application/vnd.oasis.opendocument.text"],
  ["html", "resource", "text/html"],
  ["htm", "resource", "text/html"],
  ["enex", "resource", "application/x-evernote"],
  ["ofd", "resource", "application/vnd.ofd"],
  ["xps", "resource", "application/vnd.ms-xpsdocument"],
] as const;

function conversionCapability(extension: string, kind: string, mediaType: string) {
  return {
    capability_id: `convert.${extension}.to_markdown`,
    operation: "convert",
    input_shape: {
      slots: [{ role: "source", kind, media_types: [mediaType], min_items: 1, max_items: 1 }],
      undeclared_roles: "reject",
    },
    output_media_types: ["text/markdown"],
    output_shape: {
      cardinality: "many",
      artifact_kinds: ["document", "fragment", "resource"],
      relation_types: ["fragment_of", "resource_of"],
      atomic_bundle: true,
    },
    options_schema: { type: "object", properties: {}, additionalProperties: false },
    availability: "available",
    dependencies: [],
    limitations: [],
  };
}

async function sourceFile(extension: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "docwen-input-format-"));
  roots.push(root);
  const file = path.join(root, extension ? `source.${extension.toUpperCase()}` : "source");
  await writeFile(file, sourceBytes);
  return file;
}

beforeEach(() => {
  mocks.query.mockReset();
  mocks.planned.mockReset();
});
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it.each([
  ["expression too long", "1".repeat(4097)],
  ["too many terms", Array(1025).fill("1").join(",")],
  ["page outside the split limit", "100001"],
  ["expanded ranges exceed the limit", "1-100000,1"],
  ["overlapping ranges", "1-3,3"],
])("rejects PDF page selection before Machine work when %s", async (_, pages) => {
  const result = await executeDocWenTool(
    "docwen_split_pdf",
    { file: "placeholder.pdf", pages },
    { writeTools: ["docwen_split_pdf"] },
  );
  expect(result).toMatchObject({
    error: { code: "docwen_invalid_pages" },
    diagnostic_summary: { recovery_action: "check_pdf_pages" },
    publication: { state: "not_published" },
  });
  expect(mocks.query).not.toHaveBeenCalled();
  expect(mocks.planned).not.toHaveBeenCalled();
});

describe("formats advertised by DocWen Machine capabilities", () => {
  it("suggests checking capabilities when no advertised route matches the inputs and output", async () => {
    const file = await sourceFile("png");
    mocks.query.mockResolvedValue({ result: { capabilities: [sourceWord.result.capabilities[0]] } });
    const result = await executeDocWenTool(
      "docwen_convert",
      {
        inputs: [{ file, kind: "resource", role: "source", logicalPath: "input.png" }],
        outputDir: path.join(path.dirname(file), "result"),
        to: "docx",
      },
      { writeTools: ["docwen_convert"] },
    );
    expect(result).toMatchObject({
      error: { code: "docwen_capability_unsupported" },
      diagnostic_summary: { recovery_action: "check_capabilities" },
    });
    expect(mocks.planned).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "uses ordinary Markdown and an explicit image only when the source capability is available (%s)",
    async (available) => {
      const file = await sourceFile("md");
      const image = path.join(path.dirname(file), "chart.png");
      await writeFile(image, Buffer.from([137, 80, 78, 71]));
      const sourceCapability = {
        ...sourceWord.result.capabilities[0],
        availability: available ? "available" : "unavailable",
      };
      mocks.query.mockResolvedValue({
        result: { capabilities: [EXACT_TWO_MARKDOWN_TO_DOCX_CAPABILITY, sourceCapability] },
      });
      const result = await executeDocWenTool(
        "docwen_convert",
        {
          inputs: [
            { file, kind: "document", role: "source", logicalPath: "documents/report.md" },
            {
              file: image,
              kind: "resource",
              role: "linked_resource",
              logicalPath: "documents/assets/chart.png",
            },
          ],
          to: "docx",
          outputDir: path.join(path.dirname(file), "result"),
        },
        { writeTools: ["docwen_convert"] },
      );

      if (available) {
        expect(mocks.planned).toHaveBeenCalledWith(
          expect.objectContaining({
            capability_id: "convert.markdown_source.to_docx",
            options: {},
            inputs: [
              expect.objectContaining({ role: "source", media_type: "text/markdown" }),
              expect.objectContaining({ role: "linked_resource", media_type: "image/png" }),
            ],
          }),
        );
      } else {
        expect(mocks.planned).not.toHaveBeenCalled();
        expect(result).toMatchObject({ status: "failed", error: { code: "docwen_capability_unavailable" } });
      }
    },
  );

  const wordCapability = sourceWord.result.capabilities[0]!;

  it.each([true, false])("forwards an explicitly %s export proofreading rule", async (enabled) => {
    const file = await sourceFile("md");
    mocks.query.mockResolvedValue({ result: { capabilities: [wordCapability] } });
    await executeDocWenTool(
      "docwen_convert",
      {
        inputs: [{ file, kind: "document", role: "source", logicalPath: "note.md" }],
        to: "docx",
        outputDir: path.join(path.dirname(file), "result"),
        proofread: { enableSymbolCorrection: enabled },
      },
      { writeTools: ["docwen_convert"] },
    );
    expect(mocks.planned).toHaveBeenCalledWith(
      expect.objectContaining({
        options: { proofread: { enable_symbol_correction: enabled } },
      }),
    );
  });

  it.each([
    { proofread: { enableSymbolCorrection: "false" }, code: "docwen_invalid_parameter" },
    { proofread: { skipCodeBlocks: true }, code: "docwen_invalid_parameter" },
    { proofread: [], code: "docwen_invalid_parameter" },
  ])("rejects malformed export proofreading before planning: $proofread", async ({ proofread, code }) => {
    const file = await sourceFile("md");
    mocks.query.mockResolvedValue({ result: { capabilities: [wordCapability] } });
    const result = await executeDocWenTool(
      "docwen_convert",
      {
        inputs: [{ file, kind: "document", role: "source", logicalPath: "note.md" }],
        to: "docx",
        outputDir: path.join(path.dirname(file), "result"),
        proofread,
      },
      { writeTools: ["docwen_convert"] },
    );
    expect(result).toMatchObject({ status: "failed", error: { code } });
    expect(mocks.planned).not.toHaveBeenCalled();
  });

  it("rejects export proofreading when the selected Core capability does not advertise it", async () => {
    const file = await sourceFile("md");
    mocks.query.mockResolvedValue({
      result: {
        capabilities: [
          {
            ...wordCapability,
            options_schema: { type: "object", properties: {}, additionalProperties: false },
          },
        ],
      },
    });
    const result = await executeDocWenTool(
      "docwen_convert",
      {
        inputs: [{ file, kind: "document", role: "source", logicalPath: "note.md" }],
        to: "docx",
        outputDir: path.join(path.dirname(file), "result"),
        proofread: {},
      },
      { writeTools: ["docwen_convert"] },
    );
    expect(result).toMatchObject({ status: "failed", error: { code: "docwen_option_unsupported" } });
    expect(mocks.planned).not.toHaveBeenCalled();
  });

  it.each(["available", "unavailable", "missing"] as const)(
    "plans an annotated DOCX copy only with an available capability: %s",
    async (availability) => {
      const file = await sourceFile("docx");
      const capability = {
        ...wordCapability,
        capability_id: "validate.docx",
        operation: "validate",
        availability,
        input_shape: {
          slots: [
            {
              kind: "document",
              role: "source",
              min_items: 1,
              max_items: 1,
              media_types: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
            },
          ],
          undeclared_roles: "reject",
        },
        options_schema: { type: "object", properties: { enable_symbol_correction: { type: "boolean" } } },
      };
      mocks.query.mockResolvedValue({
        result: { capabilities: availability === "missing" ? [] : [capability] },
      });
      const result = await executeDocWenTool(
        "docwen_validate_docx",
        {
          file,
          outputDir: path.join(path.dirname(file), "review"),
          enableSymbolCorrection: false,
        },
        { writeTools: ["docwen_validate_docx"] },
      );
      if (availability === "available") {
        expect(mocks.planned).toHaveBeenCalledWith(
          expect.objectContaining({
            capability_id: "validate.docx",
            options: { enable_symbol_correction: false },
            inputs: [
              expect.objectContaining({
                kind: "document",
                role: "source",
                sha256: createHash("sha256").update(sourceBytes).digest("hex"),
              }),
            ],
          }),
        );
        expect(result).toMatchObject({
          publication: { state: "not_published" },
          error: { code: "unknown" },
        });
      } else {
        expect(mocks.planned).not.toHaveBeenCalled();
        expect(result).toMatchObject({
          publication: { state: "not_published" },
          error: {
            code:
              availability === "missing" ? "docwen_capability_unsupported" : "docwen_capability_unavailable",
          },
        });
      }
    },
  );
  const workbookCapability = {
    ...wordCapability,
    capability_id: "convert.markdown.to_xlsx",
    output_media_types: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    options_schema: {
      properties: {
        template_name: {
          type: "string",
          "x-docwen-resource-kind": "templates",
          "x-docwen-resource-target": "xlsx",
        },
      },
    },
  };
  const builtin = listedTemplates.result.resources[0]!;
  const custom = listedTemplates.result.resources[1]!;
  const xlsxId = `template.xlsx.${"f".repeat(64)}`;
  const legacy = { ...wordCapability, options_schema: { properties: { template_name: { type: "string" } } } };
  const noTemplate = { ...wordCapability, options_schema: { properties: {} } };
  it.each([
    { capability: wordCapability, target: "docx", template: builtin.id, allowed: true },
    { capability: wordCapability, target: "docx", template: custom.id, allowed: true },
    { capability: wordCapability, target: "docx", template: xlsxId, allowed: false },
    { capability: wordCapability, target: "docx", template: custom.name, allowed: false },
    { capability: workbookCapability, target: "xlsx", template: xlsxId, allowed: true },
    { capability: workbookCapability, target: "xlsx", template: custom.id, allowed: false },
    { capability: legacy, target: "docx", template: "Custom name", allowed: true },
    { capability: noTemplate, target: "docx", template: "Custom name", allowed: false },
  ])(
    "honors the selected capability's template contract: $target / $template / $allowed",
    async ({ capability, target, template, allowed }) => {
      const file = await sourceFile("md");
      mocks.query.mockResolvedValue({ result: { capabilities: [capability] } });
      const response = await executeDocWenTool(
        "docwen_convert",
        {
          inputs: [{ file, kind: "document", role: "source", logicalPath: "note.md" }],
          to: target,
          template,
          outputDir: path.join(path.dirname(file), "result"),
        },
        { writeTools: ["docwen_convert"] },
      );
      if (allowed) {
        expect(mocks.planned).toHaveBeenCalledWith(
          expect.objectContaining({ options: { template_name: template } }),
        );
      } else {
        expect(mocks.planned).not.toHaveBeenCalled();
        expect(response).toMatchObject({ status: "failed", error: { code: "docwen_option_unsupported" } });
      }
    },
  );

  it.each(formats)(
    "forwards a %s conversion with its canonical kind and media type",
    async (extension, kind, mediaType) => {
      const file = await sourceFile(extension);
      const capability = conversionCapability(extension, kind, mediaType);
      mocks.query.mockResolvedValue({ result: { capabilities: [capability] } });

      const result = await executeDocWenTool(
        "docwen_convert",
        {
          inputs: [{ file, kind, role: "source", logicalPath: `documents/source.${extension}` }],
          to: "md",
          outputDir: path.join(path.dirname(file), "result"),
        },
        { writeTools: ["docwen_convert"] },
      );

      expect(mocks.planned).toHaveBeenCalledWith(
        expect.objectContaining({
          capability_id: capability.capability_id,
          inputs: [
            expect.objectContaining({
              kind,
              role: "source",
              logical_path: `documents/source.${extension}`,
              media_type: mediaType,
              size_bytes: sourceBytes.length,
              sha256: createHash("sha256").update(sourceBytes).digest("hex"),
            }),
          ],
        }),
      );
      expect(result).toMatchObject({ status: "failed", error: { code: "unknown" } });
    },
  );

  it.each(formats)(
    "can inspect a %s file before choosing a conversion",
    async (extension, kind, mediaType) => {
      const file = await sourceFile(extension);
      const inspection = { detected_format: extension, decision: "accept" };
      mocks.query.mockResolvedValue({ result: inspection });

      expect(await executeDocWenTool("docwen_inspect", { file }, {})).toEqual(inspection);
      expect(mocks.query).toHaveBeenCalledWith(
        expect.objectContaining({
          method: "file/inspect",
          params: {
            input: expect.objectContaining({
              kind,
              role: "source",
              media_type: mediaType,
              logical_path: path.basename(file),
            }),
          },
        }),
      );
      expect(mocks.planned).not.toHaveBeenCalled();
    },
  );

  it.skipIf(process.platform === "win32")(
    "keeps the physical path and fingerprint when a Linux filename needs a portable virtual name",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "docwen-input-name-"));
      roots.push(root);
      const file = path.join(root, "Meeting: December.MD");
      await writeFile(file, sourceBytes);
      const inspection = { detected_format: "markdown" };
      mocks.query.mockResolvedValue({ result: inspection });

      expect(await executeDocWenTool("docwen_inspect", { file }, {})).toEqual(inspection);
      expect(mocks.query).toHaveBeenCalledWith(
        expect.objectContaining({
          method: "file/inspect",
          params: {
            input: {
              input_id: "input.1",
              locator: { kind: "local_path", path: await realpath(file) },
              kind: "document",
              role: "source",
              logical_path: "Meeting_ December.MD",
              media_type: "text/markdown",
              size_bytes: sourceBytes.length,
              sha256: createHash("sha256").update(sourceBytes).digest("hex"),
            },
          },
        }),
      );
    },
  );

  it.each(["", "unknown"])(
    "inspects a file with extension %j without allowing it through conversion",
    async (extension) => {
      const file = await sourceFile(extension);
      const inspection = {
        detected_format: "docx",
        declared_format: null,
        decision: "accept",
        supported_actions: ["inspect", "convert"],
      };
      mocks.query.mockResolvedValue({
        result: {
          ...inspection,
          file_path: file,
          sha256: "internal digest",
          size_bytes: sourceBytes.length,
          internal_route: { path: file },
        },
      });

      expect(await executeDocWenTool("docwen_inspect", { file }, {})).toEqual(inspection);
      expect(mocks.query).toHaveBeenCalledWith(
        expect.objectContaining({
          method: "file/inspect",
          params: {
            input: expect.objectContaining({
              kind: "resource",
              role: "source",
              media_type: "application/octet-stream",
              size_bytes: sourceBytes.length,
            }),
          },
        }),
      );
      expect(
        await executeDocWenTool(
          "docwen_convert",
          {
            inputs: [{ file, kind: "document", role: "source", logicalPath: path.basename(file) }],
            to: "md",
            outputDir: path.join(path.dirname(file), "result"),
          },
          { writeTools: ["docwen_convert"] },
        ),
      ).toMatchObject({
        status: "failed",
        error: { code: "docwen_media_type_unknown" },
        diagnostic_summary: { recovery_action: "check_file_extension" },
      });
      expect(mocks.planned).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "docx"])("returns only public format selection fields with id %j", async (id) => {
    const route = {
      source: "docx",
      target: "md",
      operation: "convert",
      action: null,
      available: true,
      state: "available",
      options: ["template"],
    };
    const resource = { id: "docx", category: "document", available: true };
    mocks.query.mockResolvedValue({
      result: {
        kind: "formats",
        resources: [
          {
            ...resource,
            digest: "persisted catalogue digest",
            routes: [{ ...route, id: "catalogue.route.1", internals: { sdkKey: "private" } }],
          },
        ],
      },
    });
    const result = await executeDocWenTool("docwen_resources", { kind: "formats", id }, {});
    expect(result).toEqual(id ? { kind: "formats", resource } : { kind: "formats", resources: [resource] });
  });

  it.each(["available", "unavailable"])(
    "keeps a legacy Word optimizer gated by its advertised availability (%s)",
    async (availability) => {
      const file = await sourceFile("doc");
      const ordinary = conversionCapability("doc", "document", "application/msword");
      const optimized = {
        ...ordinary,
        capability_id: "optimize.gongwen.doc.to_markdown",
        operation: "transform",
        optimization_id: "gongwen",
        availability,
      };
      mocks.query.mockResolvedValue({ result: { capabilities: [ordinary, optimized] } });

      const result = await executeDocWenTool(
        "docwen_convert",
        {
          inputs: [{ file, kind: "document", role: "source", logicalPath: "source.doc" }],
          to: "md",
          optimization: "gongwen",
          outputDir: path.join(path.dirname(file), "result"),
        },
        { writeTools: ["docwen_convert"] },
      );

      if (availability === "available") {
        expect(mocks.planned).toHaveBeenCalledWith(
          expect.objectContaining({ capability_id: optimized.capability_id }),
        );
      } else {
        expect(mocks.planned).not.toHaveBeenCalled();
        expect(result).toMatchObject({ status: "failed", error: { code: "docwen_capability_unavailable" } });
      }
    },
  );
});
