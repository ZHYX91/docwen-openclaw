import type { TSchema } from "typebox";
import { Check } from "typebox/value";
import { describe, expect, it, vi } from "vitest";

import plugin from "./index.js";
import { executeDocWenTool } from "./docwen/client.js";

vi.mock("./docwen/client.js", () => ({ executeDocWenTool: vi.fn(async () => "ok") }));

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
  it("registers the four read tools and six optional write tools", () => {
    const registrations = registerTools();
    expect(registrations.filter((entry) => !entry.optional).map((entry) => entry.tool.name)).toEqual([
      "docwen_info",
      "docwen_inspect",
      "docwen_resources",
      "docwen_validate_markdown",
    ]);
    expect(registrations.filter((entry) => entry.optional).map((entry) => entry.tool.name)).toEqual([
      "docwen_convert",
      "docwen_number_markdown",
      "docwen_merge_pdfs",
      "docwen_split_pdf",
      "docwen_merge_tables",
      "docwen_merge_images_to_tiff",
    ]);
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

  it("keeps output placement guidance on the registered split tool", () => {
    const split = registerTools().find(({ tool }) => tool.name === "docwen_split_pdf")!.tool;
    const output = (split.parameters as TSchema & { properties: { outputDir: { description: string } } })
      .properties.outputDir;
    expect(output.description).toContain("Full path to the output folder on the Gateway computer");
    expect(output.description).toContain("contains none of the input files");
    expect(output.description).toContain("All generated files are saved together");
  });
});
