import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { getToolPluginMetadata } from "openclaw/plugin-sdk/tool-plugin";
import { Check } from "typebox/value";
import { describe, expect, it, vi } from "vitest";

import plugin from "./index.js";
import { READ_TOOL_NAMES, TOOL_NAMES, WRITE_TOOL_NAMES } from "./tools/catalog.js";

const manifestPath = fileURLToPath(new URL("../openclaw.plugin.json", import.meta.url));
const packagePath = fileURLToPath(new URL("../package.json", import.meta.url));
const readmePath = fileURLToPath(new URL("../README.md", import.meta.url));
const skillPath = fileURLToPath(new URL("../skills/docwen/SKILL.md", import.meta.url));

describe("package and manifest contracts", () => {
  it("publishes exactly the registered tools and their write permissions", () => {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      version: string;
      contracts: { tools: string[] };
      toolMetadata: Record<string, { optional?: boolean; replaySafe?: boolean }>;
      configSchema: { required?: string[]; properties: Record<string, unknown> };
    };
    expect(manifest.contracts.tools).toEqual(TOOL_NAMES);
    expect(manifest.configSchema).toEqual(getToolPluginMetadata(plugin)?.configSchema);
    expect(manifest.configSchema.properties.writeTools).toMatchObject({
      default: [],
      uniqueItems: true,
      items: { enum: WRITE_TOOL_NAMES },
    });
    expect(manifest.configSchema.required ?? []).not.toContain("binaryPath");
    expect(manifest.configSchema.properties.binaryPath).toEqual({ type: "string", minLength: 1 });
    expect(Object.keys(manifest.toolMetadata)).toEqual(TOOL_NAMES);
    for (const name of READ_TOOL_NAMES) expect(manifest.toolMetadata[name]).toEqual({ replaySafe: true });
    for (const name of WRITE_TOOL_NAMES) expect(manifest.toolMetadata[name]).toEqual({ optional: true });
  });

  it("checks individual grants even when the SDK exposes all optional tools", async () => {
    type PluginApi = Parameters<typeof plugin.register>[0];
    const args = {
      inputs: [{ file: "/inputs/one.md", kind: "document", role: "source", logicalPath: "one.md" }],
      to: "docx",
      outputDir: "/outputs/export",
    };
    for (const [pluginConfig, expected] of [
      [{}, "docwen_write_not_authorized"],
      [{ language: "zh_CN", readTimeoutMs: 1000 }, "docwen_write_not_authorized"],
      [{ writeTools: ["docwen_validate_docx"] }, "docwen_write_not_authorized"],
      [{ writeTools: ["docwen_convert"] }, "docwen_binary_path_required"],
    ] as const) {
      const registerTool = vi.fn<PluginApi["registerTool"]>();
      const before = JSON.stringify(pluginConfig);
      plugin.register({ pluginConfig, registerTool } as unknown as PluginApi);
      const call = registerTool.mock.calls.find(
        ([tool]) => "execute" in tool && tool.name === "docwen_convert",
      );
      const tool = call?.[0];
      if (!tool || !("execute" in tool)) throw new Error("Missing SDK conversion tool");
      const result = await tool.execute("check-access", args);
      expect(result.details).toMatchObject({
        error: { code: expected },
        publication: { state: "not_published" },
      });
      expect(JSON.stringify(pluginConfig)).toBe(before);
    }
  });

  it("uses the repository root as the package root", () => {
    const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as {
      version: string;
      type: string;
      files: string[];
      openclaw: { extensions: string[]; compat: { pluginApi: string } };
    };
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { version: string };
    expect(pkg.version).toBe(manifest.version);
    expect(pkg.type).toBe("module");
    expect(pkg.files).toEqual(
      expect.arrayContaining(["dist", "openclaw.plugin.json", "skills", "README.md", "LICENSE"]),
    );
    expect(pkg.openclaw.extensions).toEqual(["./dist/index.js"]);
    expect(pkg.openclaw.compat.pluginApi).toBe("2026.10.5");
  });

  it("keeps all localized setup guides aligned with Gateway compatibility and linked-image admission", () => {
    const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as {
      openclaw: { compat: { pluginApi: string; minGatewayVersion: string } };
    };
    const locales = [
      "en",
      "zh-CN",
      "zh-TW",
      "de-DE",
      "fr-FR",
      "es-ES",
      "pt-BR",
      "ru-RU",
      "ja-JP",
      "ko-KR",
      "vi-VN",
      "ar",
    ];
    const exampleArguments = (guide: string) =>
      [...guide.matchAll(/^```json\n([\s\S]*?)\n```$/gm)].map((match) => JSON.parse(match[1]!));
    const englishExamples = readFileSync(new URL("../docs/examples/basic.en.md", import.meta.url), "utf8");
    const expectedExamples = exampleArguments(englishExamples);
    const exampleTools = ["docwen_inspect", "docwen_convert", "docwen_convert"];
    expect(expectedExamples).toHaveLength(exampleTools.length);
    const catalog = getToolPluginMetadata(plugin)?.tools ?? [];
    for (const [index, name] of exampleTools.entries()) {
      const tool = catalog.find((entry) => entry.name === name);
      expect(tool, `Worked example needs a registered ${name} tool`).toBeDefined();
      expect(
        Check(tool!.parameters, expectedExamples[index]),
        `Example ${index + 1} must pass the public ${name} schema`,
      ).toBe(true);
    }
    expect(pkg.openclaw.compat.minGatewayVersion).toBe("2026.10.5");
    for (const locale of locales) {
      const filename = locale === "en" ? "../README.md" : `../docs/user-guides/README.${locale}.md`;
      const readme = readFileSync(fileURLToPath(new URL(filename, import.meta.url)), "utf8");
      const examplesFile = locale === "zh-CN" ? "basic.md" : `basic.${locale}.md`;
      expect(readme).toContain(`/docs/examples/${examplesFile})`);
      const examples = readFileSync(new URL(`../docs/examples/${examplesFile}`, import.meta.url), "utf8");
      expect(exampleArguments(examples), locale).toEqual(expectedExamples);
      for (const fact of [
        "output.artifacts",
        "output.preferred_artifact",
        "unconfirmed",
        "diagnostic_summary",
        "docwen_machine_host_unsupported",
      ]) {
        expect(examples, locale).toContain(fact);
      }
      for (const fact of [
        "plugins.entries.docwen.config.writeTools",
        '["docwen_convert"]',
        pkg.openclaw.compat.pluginApi,
        "convert.markdown_source.to_docx",
        "docwen_info",
        "linked_resource",
        "logicalPath",
        "keepImages",
        "ocrLanguage",
      ]) {
        expect(readme, `Missing ${fact} in ${locale} user guide`).toContain(fact);
      }
    }
  });

  it("keeps the public documentation on the frozen tool catalog", () => {
    for (const path of [readmePath, skillPath]) {
      const names = [...readFileSync(path, "utf8").matchAll(/\bdocwen_[a-z_]+\b/g)].map(([name]) => name);
      expect([...new Set(names)].sort()).toEqual([...TOOL_NAMES].sort());
    }
  });
});
