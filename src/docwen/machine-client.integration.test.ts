import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { resolveDocWenBinary } from "./path.js";
import type * as PackagedTools from "./client.js";
import type * as PackagedMachineClient from "./machine-client.js";
import { NEUTRAL_DOCUMENT, NUMBERING_PLAN } from "./test-fixtures.js";

const candidate = process.env.DOCWEN_MACHINE_D2_CANDIDATE;
const expectedVersion = process.env.DOCWEN_TEST_VERSION;
if (candidate && !expectedVersion) throw new Error("Packaged acceptance requires a verified DocWen version.");
const pluginRoot = process.env.DOCWEN_PLUGIN_D2_ROOT;
if (candidate && !pluginRoot) throw new Error("Packaged acceptance requires the verified plugin archive.");
const packagedClient: typeof PackagedMachineClient | undefined = candidate
  ? await import(pathToFileURL(join(pluginRoot!, "dist/docwen/machine-client.js")).href)
  : undefined;

const NEUTRAL_JSON = JSON.stringify(NEUTRAL_DOCUMENT);
const PLAN_JSON = JSON.stringify(NUMBERING_PLAN);
const SEMANTIC_EXTENSIONS = {
  structural_tables: true,
  captions_references: true,
  extended_headings: true,
  typed_endnotes: true,
};

const neutralInput = (neutral: object) => ({
  input_id: "input.neutral-document",
  locator: { kind: "local_path" as const, path: "" },
  kind: "document" as const,
  role: "neutral_document" as const,
  logical_path: "inputs/document.resolved.json",
  media_type: "application/vnd.docwen.resolved-document+json",
  size_bytes: Buffer.byteLength(JSON.stringify(neutral)),
  sha256: createHash("sha256").update(JSON.stringify(neutral)).digest("hex"),
});

const planInput = {
  input_id: "input.numbering-export-plan",
  locator: { kind: "local_path" as const, path: "" },
  kind: "resource" as const,
  role: "numbering_export_plan" as const,
  logical_path: "inputs/numbering-export-plan.json",
  media_type: "application/vnd.docwen.numbering-export-plan+json",
  size_bytes: Buffer.byteLength(PLAN_JSON),
  sha256: createHash("sha256").update(PLAN_JSON).digest("hex"),
};

describe.skipIf(!candidate)("DocWen Machine Protocol v2 packaged exact-two client", () => {
  it("can construct source handles for the Core conversion formats it offers", async () => {
    const tools: typeof PackagedTools = await import(
      pathToFileURL(join(pluginRoot!, "dist/docwen/client.js")).href
    );
    const { initialize, result } = await packagedClient!.runDocWenMachineQuery({
      binaryPath: await resolveDocWenBinary(candidate!),
      method: "capability/list",
      params: {},
      timeoutMs: 60_000,
    });
    expect(initialize.server).toMatchObject({ version: expectedVersion });
    const supported = new Set(Object.values(tools.clientTesting.inputMediaTypes));
    const capabilities = result.capabilities as PackagedMachineClient.JsonObject[];
    expect(capabilities.length).toBeGreaterThan(0);
    for (const raw of capabilities) {
      const capability = tools.clientTesting.parseCapability(raw);
      if (!["convert", "render", "transform"].includes(capability.operation)) continue;
      for (const slot of capability.input_shape.slots) {
        if (slot.role !== "source" && slot.role !== "linked_resource") continue;
        for (const mediaType of slot.media_types) {
          expect(supported.has(mediaType), `${capability.capability_id}: ${mediaType}`).toBe(true);
        }
      }
    }
  }, 65_000);

  it("round-trips a resolved document and DOCX through the packaged machine protocol", async () => {
    const binaryPath = await resolveDocWenBinary(candidate!);
    const root = await mkdtemp(join(tmpdir(), "docwen-machine-client-"));
    try {
      const neutralPath = join(root, "neutral.json");
      const planPath = join(root, "plan.json");
      const staging = join(root, "staging");
      await writeFile(neutralPath, NEUTRAL_JSON);
      await writeFile(planPath, PLAN_JSON);
      await mkdir(staging);

      const result = await packagedClient!.runDocWenMachineTask({
        binaryPath,
        timeoutMs: 60_000,
        request: {
          capability_id: "convert.markdown.to_docx",
          inputs: [
            { ...neutralInput(NEUTRAL_DOCUMENT), locator: { kind: "local_path", path: neutralPath } },
            { ...planInput, locator: { kind: "local_path", path: planPath } },
          ],
          output: {
            staging_root: { kind: "local_path", path: staging },
            staging_policy: "require_empty",
          },
          options: { markdown_extensions: { input: SEMANTIC_EXTENSIONS } },
        },
      });

      expect(result.bundle.producer.product_version).toBe(expectedVersion);
      const artifact = result.bundle.artifacts[0];
      expect(artifact?.kind).toBe("document");
      const output = await readFile(artifact!.absolutePath);
      expect(output.length).toBe(artifact!.size_bytes);
      expect(createHash("sha256").update(output).digest("hex")).toBe(artifact!.sha256);
      expect(result.progress.length).toBeGreaterThan(0);

      // Core checks the source filename even when the logical path and media type identify DOCX.
      const roundTripSource = join(root, "round-trip.docx");
      await writeFile(roundTripSource, output, { flag: "wx", mode: 0o600 });
      const markdownStaging = join(root, "markdown-staging");
      await mkdir(markdownStaging);
      const roundTrip = await packagedClient!.runDocWenMachineTask({
        binaryPath,
        timeoutMs: 60_000,
        request: {
          capability_id: "convert.docx.to_markdown",
          inputs: [
            {
              input_id: "input.2",
              locator: { kind: "local_path", path: roundTripSource },
              kind: "document",
              role: "source",
              logical_path: "round-trip/output.docx",
              media_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              size_bytes: artifact!.size_bytes,
              sha256: artifact!.sha256,
            },
          ],
          output: {
            staging_root: { kind: "local_path", path: markdownStaging },
            staging_policy: "require_empty",
          },
          options: { markdown_extensions: { output: SEMANTIC_EXTENSIONS } },
        },
      });

      expect(roundTrip.bundle.producer.product_version).toBe(expectedVersion);
      const markdownArtifact = roundTrip.bundle.artifacts[0];
      expect(markdownArtifact?.media_type).toBe("text/markdown");
      const markdown = await readFile(markdownArtifact!.absolutePath);
      const text = markdown.toString("utf8");
      expect(text).toContain("Architecture ^h-7f3a");
      expect(text).toContain("Figure: System overview ^system-overview");
      expect(createHash("sha256").update(markdown).digest("hex")).toBe(markdownArtifact!.sha256);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  it("rejects a resolved document whose embedded resource bytes were swapped", async () => {
    const binaryPath = await resolveDocWenBinary(candidate!);
    const root = await mkdtemp(join(tmpdir(), "docwen-machine-d2-decoy-"));
    const neutralPath = join(root, "neutral.json");
    const planPath = join(root, "plan.json");
    const staging = join(root, "staging");
    await mkdir(staging);

    const tampered = structuredClone(NEUTRAL_DOCUMENT);
    const image = tampered.document.resources.find(
      (r: { resource_id: string }) => r.resource_id === "image-system",
    );
    expect(image).toBeDefined();
    if (!image) throw new Error("fixture missing image-system resource");
    image.content_base64 = Buffer.from("not the declared image bytes", "utf8").toString("base64");

    await writeFile(neutralPath, JSON.stringify(tampered));
    await writeFile(planPath, PLAN_JSON);

    try {
      await packagedClient!.runDocWenMachineTask({
        binaryPath,
        timeoutMs: 60_000,
        request: {
          capability_id: "convert.markdown.to_docx",
          inputs: [
            { ...neutralInput(tampered), locator: { kind: "local_path", path: neutralPath } },
            { ...planInput, locator: { kind: "local_path", path: planPath } },
          ],
          output: {
            staging_root: { kind: "local_path", path: staging },
            staging_policy: "require_empty",
          },
          options: { markdown_extensions: { input: SEMANTIC_EXTENSIONS } },
        },
      });
      expect.fail("expected task to be rejected");
    } catch (error) {
      expect(error).toMatchObject({
        code: "docwen_machine_remote:docwen.resolved_document.invalid",
        details: { phase: "task/failed" },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);
});
