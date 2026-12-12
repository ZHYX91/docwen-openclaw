import { Check } from "typebox/value";
import { describe, expect, it } from "vitest";

import { WRITE_TOOL_NAMES } from "./tools/catalog.js";
import { executeDocWenTool } from "./docwen/client.js";
import { canWrite, docwenConfigSchema, SUPPORTED_LANGUAGES, type DocWenPluginConfig } from "./config.js";

describe("DocWen plugin configuration", () => {
  it("accepts only the current closed configuration shape", () => {
    expect(
      Check(docwenConfigSchema, {
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        language: "zh_CN",
        readTimeoutMs: 1_000,
        writeTimeoutMs: 1_800_000,
      }),
    ).toBe(true);
    expect(Check(docwenConfigSchema, { language: "ar_SA" })).toBe(true);
    expect(Check(docwenConfigSchema, { language: "ar" })).toBe(false);
    expect(Check(docwenConfigSchema, { language: "legacy", unknown: true })).toBe(false);
    expect(Check(docwenConfigSchema, { readTimeoutMs: 999 })).toBe(false);
    expect(Check(docwenConfigSchema, { writeTimeoutMs: 1_800_001 })).toBe(false);
  });

  it("keeps the schema language union aligned with the public catalogue", () => {
    for (const language of SUPPORTED_LANGUAGES) {
      expect(Check(docwenConfigSchema, { language })).toBe(true);
    }
  });
  it.each(WRITE_TOOL_NAMES)("requires an exact per-tool grant before opening a file for %s", async (name) => {
    const previous = Object.freeze({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      language: "zh_CN",
      readTimeoutMs: 1500,
      writeTimeoutMs: 5000,
    } as const);
    const snapshot = JSON.stringify(previous);
    for (const config of [{}, previous, { language: "zh_CN" } as const, { writeTools: [] }]) {
      expect(Check(docwenConfigSchema, config)).toBe(true);
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await executeDocWenTool(name, {}, config)).toMatchObject({
          status: "failed",
          publication: { state: "not_published" },
          error: { code: "docwen_write_not_authorized" },
          diagnostic_summary: { recovery_action: "review_write_permissions" },
        });
      }
    }
    const granted: DocWenPluginConfig = { ...previous, writeTools: [name] };
    expect(canWrite(granted, name)).toBe(true);
    for (const other of WRITE_TOOL_NAMES) expect(canWrite(granted, other)).toBe(name === other);
    expect(JSON.stringify(previous)).toBe(snapshot);
  });

  it.each([
    ["*"],
    ["docwen_info"],
    ["docwen_convert", "docwen_convert"],
    ["docwen_convert", "unknown"],
    ["DOCWEN_CONVERT"],
  ])("rejects ambiguous or malformed grants (%s)", (...writeTools) => {
    const config = { writeTools } as DocWenPluginConfig;
    expect(Check(docwenConfigSchema, config)).toBe(false);
    expect(canWrite(config, "docwen_convert")).toBe(false);
  });

  it("refuses stale or inherited authorization without rewriting configuration", () => {
    for (const config of [
      { writeTools: "docwen_convert" },
      { writeTools: ["docwen_convert"], version: 99 },
      Object.create({ writeTools: ["docwen_convert"] }),
    ]) {
      const before = JSON.stringify(config);
      expect(canWrite(config as DocWenPluginConfig, "docwen_convert")).toBe(false);
      expect(JSON.stringify(config)).toBe(before);
    }
  });
});
