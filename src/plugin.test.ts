import type { TSchema } from "typebox";
import { Check } from "typebox/value";
import { describe, expect, it, vi } from "vitest";

import plugin from "./index.js";
import { executeDocWenTool } from "./docwen/client.js";

vi.mock(import("./docwen/client.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  executeDocWenTool: vi.fn(async () => "ok"),
}));

type PluginApi = Parameters<typeof plugin.register>[0];

function registerTools(config = {}) {
  const registerTool = vi.fn<PluginApi["registerTool"]>();
  const host: Pick<PluginApi, "pluginConfig" | "registerTool"> = { pluginConfig: config, registerTool };
  plugin.register(host as PluginApi);
  return registerTool.mock.calls.map(([tool, options]) => {
    if (!("execute" in tool)) throw new Error("Expected a concrete DocWen Gateway tool");
    return { tool, optional: options?.optional === true };
  });
}

describe("public OpenClaw entry point", () => {
  it("registers the four read tools and seven optional write tools", () => {
    const registrations = registerTools();
    expect(registrations.filter((entry) => !entry.optional).map((entry) => entry.tool.name)).toEqual([
      "docwen_info",
      "docwen_inspect",
      "docwen_resources",
      "docwen_validate_markdown",
    ]);
    expect(registrations.filter((entry) => entry.optional).map((entry) => entry.tool.name)).toEqual([
      "docwen_convert",
      "docwen_validate_docx",
      "docwen_number_markdown",
      "docwen_merge_pdfs",
      "docwen_split_pdf",
      "docwen_merge_tables",
      "docwen_merge_images_to_tiff",
    ]);
  });

  it("exposes separate copy and export proofreading options through registered tools", () => {
    const tools = registerTools();
    const validate = tools.find(({ tool }) => tool.name === "docwen_validate_docx");
    expect(validate?.optional).toBe(true);
    const destination = { file: "/inputs/review.docx", outputDir: "/outputs/review" };
    expect(Check(validate!.tool.parameters, { ...destination, enableSymbolCorrection: false })).toBe(true);
    expect(Check(validate!.tool.parameters, { file: destination.file })).toBe(false);
    expect(Check(validate!.tool.parameters, { ...destination, skipCodeBlocks: true })).toBe(false);
    const convert = tools.find(({ tool }) => tool.name === "docwen_convert")!.tool;
    const conversion = {
      inputs: [{ file: "/inputs/note.md", kind: "document", role: "source", logicalPath: "note.md" }],
      to: "docx",
      outputDir: "/outputs/export",
    };
    expect(Check(convert.parameters, { ...conversion, proofread: { enableSymbolCorrection: false } })).toBe(
      true,
    );
    expect(Check(convert.parameters, { ...conversion, proofread: { enableSymbolCorrection: "false" } })).toBe(
      false,
    );
    expect(Check(convert.parameters, { ...conversion, proofread: { skipCodeBlocks: true } })).toBe(false);
  });

  it("registers capability lookup as an optional argument on the read-only information tool", async () => {
    const info = registerTools().find(({ tool }) => tool.name === "docwen_info")!;
    const args = { capabilityId: "validate.docx" };
    expect(info.optional).toBe(false);
    expect(Check(info.tool.parameters, {})).toBe(true);
    expect(Check(info.tool.parameters, args)).toBe(true);
    expect(Check(info.tool.parameters, { capabilityId: "" })).toBe(false);
    expect(Check(info.tool.parameters, { capabilityId: 1 })).toBe(false);
    await info.tool.execute("info", args);
    expect(executeDocWenTool).toHaveBeenCalledWith("docwen_info", args, {}, undefined);
  });

  it("forwards a registered inspection call, Gateway configuration and caller cancellation", async () => {
    const config = { language: "zh_CN" };
    const inspect = registerTools(config).find(({ tool }) => tool.name === "docwen_inspect")!.tool;
    const params = { file: "C:\\input.docx" };
    const signal = new AbortController().signal;
    await inspect.execute("call-1", params, signal);
    expect(executeDocWenTool).toHaveBeenCalledWith("docwen_inspect", params, config, signal);
  });

  it("validates the published conversion input-role schema", () => {
    const convert = registerTools().find(({ tool }) => tool.name === "docwen_convert")!.tool;
    const neutral = {
      file: "/inputs/document.json",
      kind: "document",
      role: "neutral_document",
      logicalPath: "inputs/document.json",
    };
    const plan = {
      file: "/inputs/plan.json",
      kind: "resource",
      role: "numbering_export_plan",
      logicalPath: "inputs/plan.json",
    };
    const convertWith = (inputs: unknown[]) =>
      Check(convert.parameters, { inputs, to: "docx", outputDir: "/output" });
    expect(convertWith([neutral, plan])).toBe(true);
    expect(convertWith([{ ...neutral, kind: "resource" }, plan])).toBe(false);
    expect(convertWith([neutral, { ...plan, kind: "document" }])).toBe(false);
  });

  it("requires a new output path and exposes no replacement flags for numbering", () => {
    const numbering = registerTools().find(({ tool }) => tool.name === "docwen_number_markdown")!.tool;
    const request = { file: "/inputs/note.md", operation: "add", outputDir: "/results/numbered" };
    expect(Check(numbering.parameters, request)).toBe(true);
    expect(Check(numbering.parameters, { file: request.file, operation: "add" })).toBe(false);
    expect(Check(numbering.parameters, { ...request, inPlace: true })).toBe(false);
    expect(Check(numbering.parameters, { ...request, overwrite: true })).toBe(false);
  });

  it("keeps output placement guidance on the registered split tool", () => {
    const split = registerTools().find(({ tool }) => tool.name === "docwen_split_pdf")!.tool;
    const request = { file: "/inputs/note.pdf", pages: "1,3-5", outputDir: "/results/pages" };
    expect(Check(split.parameters, request)).toBe(true);
    expect(Check(split.parameters, { ...request, pages: "1".repeat(4097) })).toBe(false);
    const output = (split.parameters as TSchema & { properties: { outputDir: { description: string } } })
      .properties.outputDir;
    expect(output.description).toContain("Full path to the output folder on the Gateway computer");
    expect(output.description).toContain("Choose a new folder");
    expect(output.description).toContain("All generated files are saved together");
  });
});
