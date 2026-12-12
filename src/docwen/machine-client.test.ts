import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { PassThrough } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProofreadError, TextError } from "../machine-runtime/index.js";
import { LinuxTargetLaunchError } from "../process/linux-owner.js";
import type * as ProcessRunner from "../process/runner.js";
import { ProcessTreeTerminationError } from "../process/runner.js";
import { executeDocWenTool } from "./client.js";
import { diagnosticSummary } from "./diagnostics.js";
import { newPublication, publicationFailure } from "./publication.js";
import { encodeMachineFrame, decode, methods, transform, validateArtifactBundle } from "./test-fixtures.js";
import type { JsonObject } from "./machine-client.js";

const { spawnMock, terminateProcessTreeMock, serverState } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  terminateProcessTreeMock: vi.fn(async (child: { kill(): boolean }) => {
    child.kill();
  }),
  serverState: {
    completion: undefined as Promise<void> | undefined,
    reading: undefined as (() => Promise<void>) | undefined,
    behavior: "normal",
    cancelRequests: 0,
    stageArtifact: "",
    corruptHash: false,
    executeSeen: false,
    requests: [] as JsonObject[],
  },
}));

vi.mock(import("node:fs/promises"), async (original) => {
  const fs = await original();
  return {
    ...fs,
    readdir: vi.fn(async (directory: string, ...args: []) => {
      if (serverState.reading && typeof directory === "string" && path.basename(directory) === "output")
        await serverState.reading();
      return fs.readdir(directory, ...args);
    }) as unknown as typeof fs.readdir,
  };
});
vi.mock("node:child_process", () => ({ spawn: spawnMock }));
vi.mock("../process/runner.js", async (original) => {
  const actual = await original<typeof ProcessRunner>();
  return {
    ...actual,
    spawnOwnedMachineProcess(
      binaryPath: string,
      options: { cwd: string; env: NodeJS.ProcessEnv; shell: false; windowsHide: true },
    ) {
      const child = spawnMock(binaryPath, ["serve", "--stdio"], {
        ...options,
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"],
      });
      return {
        child,
        ownership: serverState.completion
          ? { kind: "linux-supervisor", completion: serverState.completion, stop: () => {} }
          : process.platform === "win32"
            ? ({ kind: "windows-job-wrapper" } as const)
            : ({ kind: "linux-supervisor", completion: Promise.resolve(), stop: () => {} } as const),
      };
    },
    terminateProcessTree: terminateProcessTreeMock,
  };
});

import {
  DocWenMachineError,
  runDocWenMachineQuery,
  runDocWenMachineQueries,
  runDocWenMachineTask,
} from "./machine-client.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  try {
    for (const root of temporaryRoots.splice(0)) await rm(root, { recursive: true, force: true });
  } finally {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "docwen-openclaw-machine-test-"));
  temporaryRoots.push(root);
  return root;
}

const xlsx = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const merges = [
  {
    tool: "docwen_merge_pdfs",
    id: "merge.pdf.documents",
    inputs: ["a.pdf", "b.pdf"],
    media: ["application/pdf"],
    output: "output.pdf",
    resultType: "application/pdf",
    properties: {},
    params: {},
    options: {},
  },
  {
    tool: "docwen_merge_tables",
    id: "merge.xlsx.tables",
    inputs: ["a.xlsx", "b.xlsx"],
    media: [xlsx],
    output: "output.xlsx",
    resultType: xlsx,
    properties: {
      merge_mode: { type: "string", enum: ["row", "col", "cell"], default: "cell" },
      offset_range: { type: "integer", minimum: 0, maximum: 50, default: 10 },
    },
    params: { mode: "row", offsetRange: 3 },
    options: { merge_mode: "row", offset_range: 3 },
  },
  {
    tool: "docwen_merge_images_to_tiff",
    id: "merge.images.to_tiff",
    inputs: ["a.png", "b.jpg"],
    media: ["image/png", "image/jpeg", "image/gif", "image/bmp", "image/webp", "image/tiff"],
    output: "output.tif",
    resultType: "image/tiff",
    properties: {
      mode: { type: "string", enum: ["smart", "rgb", "RGB"], default: "smart" },
      keep_alpha: { type: "boolean", default: true },
    },
    params: { mode: "rgb", keepAlpha: false },
    options: { mode: "rgb", keep_alpha: false },
  },
] as const;

class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = 1234;
  killed = false;
  exitCode: number | null = null;

  private taskPlan: JsonObject | null = null;

  constructor(private readonly executionTrace?: JsonObject[]) {
    super();
    if (serverState.behavior === "stderr_log") {
      this.stderr.write("private runtime warning\n");
    } else if (serverState.behavior === "stderr_at_limit") {
      this.stderr.write(Buffer.alloc(256 * 1024, "x"));
    } else if (serverState.behavior === "stderr_frame") {
      this.stderr.write("private runtime warning\n");
      const frame = encodeMachineFrame({ jsonrpc: "2.0", id: "private-id", result: {} });
      this.stderr.write(frame.subarray(0, 8));
      this.stdin.once("finish", () => {
        this.stderr.write(frame.subarray(8));
        this.stderr.write("private trailing log\n");
      });
    } else if (serverState.behavior === "stderr_overflow") {
      queueMicrotask(() => this.stderr.write(Buffer.alloc(256 * 1024 + 1)));
    }
    this.stdin.on("data", async (chunk: Buffer) => {
      for (const message of await decode([Buffer.from(chunk)])) this.handle(message);
    });
    this.stdin.on("finish", () =>
      queueMicrotask(() => {
        this.exitCode = 0;
        this.stdout.end();
        this.stderr.end();
        this.emit("close", 0);
      }),
    );
  }

  kill(): boolean {
    if (this.exitCode !== null) return false;
    this.killed = true;
    this.exitCode = null;
    queueMicrotask(() => this.emit("close", null));
    return true;
  }

  private handle(message: JsonObject): void {
    const id = message.id;
    serverState.requests.push(message);
    if (message.method === "initialize") {
      if (["reject_initialize", "incompatible_initialize"].includes(serverState.behavior)) {
        queueMicrotask(() =>
          this.stdout.write(
            encodeMachineFrame({
              jsonrpc: "2.0",
              id,
              error: {
                code: -32602,
                message: "Invalid params",
                ...(serverState.behavior === "incompatible_initialize"
                  ? {
                      data: {
                        code: "incompatible_protocol",
                        phase: "initialize",
                        server: { name: "DocWen", version: "0.24.2" },
                        received_protocol: { name: "docwen.machine", major: 2, minor: 0 },
                        supported_protocol: { name: "docwen.machine", major: 1, minor: 0 },
                      },
                    }
                  : {}),
              },
            }),
          ),
        );
        return;
      }
      if (serverState.behavior === "hang_initialize") return;
      this.reply(id, {
        protocol: {
          name: "docwen.machine",
          major: serverState.behavior === "legacy_protocol" ? 1 : 2,
          minor: serverState.behavior === "future_minor" ? 1 : 0,
        },
        server: { name: serverState.behavior === "wrong_server" ? "Other" : "DocWen", version: "0.24.2" },
        methods,
        features: { progress: true, cancellation: true },
        artifact_bundle_schema:
          serverState.behavior === "bundle_v1" ? "docwen.artifact_bundle.v1" : "docwen.artifact_bundle.v3",
        max_concurrent_tasks: 1,
      });
      return;
    }
    if (message.method === "health/check") {
      if (serverState.behavior === "oversized_health") {
        queueMicrotask(() => this.stdout.write("Content-Length: 16777217\r\n\r\n"));
        return;
      }
      if (serverState.behavior === "hang_health") return;
      if (serverState.behavior.startsWith("remote_rpc_cleanup")) {
        const failure = {
          category: "conversion_failed",
          code: "conversion_failed",
          message: "private",
          retryable: false,
          details: { process_cleanup: forgedCleanup() },
        };
        queueMicrotask(() =>
          this.stdout.write(
            encodeMachineFrame({
              jsonrpc: "2.0",
              id,
              error: {
                code: -32603,
                message: "private remote error",
                data: serverState.behavior.endsWith("_nested") ? { task_error: failure } : failure,
              },
            }),
          ),
        );
        return;
      }
      this.reply(id, { all_ok: true, checks: [] });
      return;
    }
    const merge = merges.find((item) => item.tool === serverState.behavior);
    const image = merge?.resultType === "image/tiff";
    const kind = image ? "resource" : "document";
    const shape = { ...transform.output_shape, artifact_kinds: [kind] };
    if (message.method === "capability/list") {
      if (merge) {
        this.reply(id, {
          capabilities: [
            {
              ...transform,
              capability_id: merge.id,
              operation: "merge",
              input_shape: {
                undeclared_roles: "reject",
                slots: [{ role: "source", kind: "resource", media_types: merge.media, min_items: 2 }],
              },
              output_media_types: [merge.resultType],
              output_shape: shape,
              options_schema: { ...transform.options_schema, properties: merge.properties },
            },
          ],
        });
        return;
      }
      const route = structuredClone(transform);
      const capabilities = [route];
      switch (serverState.behavior) {
        case "unsupported_route":
          Object.assign(route.output_shape, { relation_payloads: ["page_resource"] });
          break;
        case "unsupported_default":
          Object.assign(route.options_schema.properties.add_numbering, { default: true });
          break;
        case "unavailable_route":
          route.availability = "unavailable";
          break;
        case "mixed_routes":
          capabilities.push({ ...transform, capability_id: "transform.future" });
          break;
      }
      this.reply(id, { capabilities });
      return;
    }
    if (message.method === "task/plan") {
      if (serverState.behavior === "changed_input") {
        const { inputs } = message.params as { inputs: { locator: { path: string } }[] };
        writeFileSync(inputs[0]!.locator.path, "# other\n");
      }
      this.taskPlan = message.params as JsonObject;
      this.reply(id, {
        plan_id: "plan.1",
        capability_id:
          serverState.behavior === "plan_without_capability"
            ? undefined
            : serverState.behavior === "plan_with_wrong_capability"
              ? "validate.markdown"
              : this.taskPlan.capability_id,
        effective_options: this.taskPlan.options,
        warnings: [],
        output_shape: shape,
        limitations: [],
        requires_confirmation: serverState.behavior === "plan_requires_confirmation",
      });
      return;
    }
    if (message.method === "task/execute") {
      if (this.executionTrace) {
        if (serverState.stageArtifact) {
          const output = this.taskPlan!.output as { staging_root: { path: string } };
          writeFileSync(path.join(output.staging_root.path, serverState.stageArtifact), "x");
        }
        const [first, ...rest] = this.executionTrace;
        const request = first?.method === "task/execute" ? first : undefined;
        for (const frame of request ? rest : this.executionTrace) {
          // Correlate the recorded reply with the live request. Keep unsolicited frames intact.
          const incoming = request && frame.id === request.id ? { ...frame, id } : frame;
          this.stdout.write(encodeMachineFrame(incoming));
        }
        return;
      }
      if (serverState.behavior === "progress_before_accept") {
        queueMicrotask(() =>
          this.notify("task/progress", {
            task_id: "task.1",
            sequence: 1,
            phase: "conversion",
            completed: 10,
            total: 100,
            unit: "percent",
          }),
        );
      }
      this.reply(id, { task_id: "task.1", state: "accepted" });
      serverState.executeSeen = true;
      if (
        serverState.behavior === "hang_task" ||
        serverState.behavior === "cancel_ack_only" ||
        serverState.behavior === "cancel_ignore"
      ) {
        return;
      }
      if (serverState.behavior === "remote_failure" || serverState.behavior === "remote_task_cleanup") {
        queueMicrotask(() =>
          this.notify("task/failed", {
            diagnostics: [],
            task_id: "task.1",
            sequence: 1,
            error: {
              code: "conversion_failed",
              message: "synthetic failure",
              category: "conversion_failed",
              retryable: false,
              ...(serverState.behavior === "remote_task_cleanup"
                ? { details: { process_cleanup: forgedCleanup() } }
                : {}),
            },
          }),
        );
        return;
      }
      if (serverState.behavior === "unexpected_response")
        this.reply(id, { task_id: "task.1", state: "accepted" });
      if (serverState.behavior === "invalid_progress") {
        queueMicrotask(() =>
          this.notify("task/progress", {
            task_id: "task.1",
            sequence: 1,
            phase: "conversion",
            completed: 101,
            total: 100,
            unit: "percent",
          }),
        );
      }
      const output = ((this.taskPlan!.output as JsonObject).staging_root as JsonObject).path as string;
      const filename = merge?.output ?? "output.md";
      const artifactPath = path.join(output, filename);
      const bytes = Buffer.from("# output\n", "utf8");
      writeFileSync(artifactPath, bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      queueMicrotask(() =>
        this.notify("task/completed", {
          task_id: "task.1",
          sequence: ["progress_before_accept", "invalid_progress", "wrong_progress_task"].includes(
            serverState.behavior,
          )
            ? 2
            : 1,
          bundle: {
            schema: "docwen.artifact_bundle.v3",
            bundle_id: "bundle.1",
            task_id: "task.1",
            producer: { name: "DocWen", product_version: "0.24.2", machine_protocol: "docwen.machine.v2" },
            layout_schema: "docwen.artifact_layout.v1",
            artifacts: [
              {
                artifact_id: "artifact.1",
                kind,
                locator: filename,
                logical_path: filename,
                suggested_name: filename,
                media_type: merge?.resultType ?? "text/markdown",
                size_bytes: bytes.length,
                sha256: serverState.corruptHash ? "0".repeat(64) : sha256,
              },
            ],
            entries: [
              { artifact_id: "artifact.1", role: image ? "image" : "primary", ordinal: 0, preferred: true },
            ],
            relations: [],
          },
          diagnostics: [],
          metrics: { duration_ms: 1, input_bytes: 1, output_bytes: bytes.length },
        }),
      );
      return;
    }
    if (message.method === "task/cancel") {
      serverState.cancelRequests += 1;
      if (serverState.behavior === "cancel_ignore") return;
      this.reply(id, { task_id: "task.1", state: "cancellation_requested" });
      if (serverState.behavior === "cancel_ack_only") return;
      queueMicrotask(() =>
        this.notify("task/cancelled", {
          reason: "Cancelled.",
          diagnostics: [],
          task_id: "task.1",
          sequence: 1,
        }),
      );
    }
  }

  private reply(id: unknown, result: JsonObject): void {
    queueMicrotask(() => this.stdout.write(encodeMachineFrame({ jsonrpc: "2.0", id, result })));
  }

  private notify(method: string, params: JsonObject): void {
    const fault = serverState.behavior;
    const completed = method === "task/completed";
    if (completed && fault === "wrong_progress_task") {
      this.stdout.write(
        encodeMachineFrame({
          jsonrpc: "2.0",
          method: "task/progress",
          params: {
            task_id: "task.other",
            sequence: 1,
            phase: "conversion",
            completed: 50,
            total: 100,
            unit: "percent",
          },
        }),
      );
    }
    const frame = encodeMachineFrame({
      jsonrpc: completed && fault === "wrong_jsonrpc" ? "1.0" : "2.0",
      method,
      params,
    });
    this.stdout.write(frame);
    if (completed && fault === "duplicate_terminal") this.stdout.write(frame);
    if (completed && fault === "progress_after_terminal") {
      this.stdout.write(
        encodeMachineFrame({
          jsonrpc: "2.0",
          method: "task/progress",
          params: { task_id: "task.1", sequence: 2 },
        }),
      );
    }
    if (completed && fault === "truncated_after_terminal")
      this.stdout.write(Buffer.from("Content-Length: 2\r\n\r\n{"));
  }
}

function forgedCleanup(): JsonObject {
  return {
    code: "docwen_machine_cleanup_unconfirmed",
    reason: "linux_owner_unconfirmed",
    message: "private path",
    nested: { token: "private" },
  };
}

function artifact(artifactId: string, locator: string, bytes: Buffer, kind = "document"): JsonObject {
  return {
    artifact_id: artifactId,
    kind,
    locator,
    logical_path: locator,
    suggested_name: path.basename(locator),
    media_type: "text/markdown",
    size_bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function bundle(artifacts: JsonObject[], entries: JsonObject[], relations: JsonObject[] = []): JsonObject {
  return {
    schema: "docwen.artifact_bundle.v3",
    bundle_id: "bundle.graph",
    task_id: "task.graph",
    producer: { name: "DocWen", product_version: "0.24.2", machine_protocol: "docwen.machine.v2" },
    layout_schema: "docwen.artifact_layout.v1",
    artifacts,
    entries,
    relations,
  };
}

async function taskInvocation(timeoutMs = 1_000, signal?: AbortSignal) {
  const root = await temporaryRoot();
  const input = path.join(root, "input.md");
  const staging = path.join(root, "staging");
  const bytes = Buffer.from("# input\n", "utf8");
  writeFileSync(input, bytes);
  await mkdir(staging);
  return {
    staging,
    options: {
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      timeoutMs,
      signal,
      request: {
        capability_id: "transform.markdown.heading_numbering",
        inputs: [
          {
            input_id: "input.1",
            locator: { kind: "local_path" as const, path: input },
            kind: "document" as const,
            role: "source" as const,
            logical_path: "input.md",
            media_type: "text/markdown",
            size_bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          },
        ],
        output: {
          staging_root: { kind: "local_path" as const, path: staging },
          staging_policy: "require_empty" as const,
        },
        options: {},
      },
    },
  };
}

describe("DocWen Machine Protocol client", () => {
  beforeEach(() => {
    serverState.reading = undefined;
    serverState.completion = undefined;
    spawnMock.mockReset();
    terminateProcessTreeMock.mockClear();
    terminateProcessTreeMock.mockImplementation(async (child) => {
      child.kill();
    });
    serverState.behavior = "normal";
    serverState.cancelRequests = 0;
    serverState.stageArtifact = "";
    serverState.corruptHash = false;
    serverState.executeSeen = false;
    serverState.requests = [];
    spawnMock.mockImplementation(() => new FakeChild());
  });

  it.each([
    ["unsupported_route", "docwen_capability_unsupported"],
    ["unsupported_default", "docwen_capability_unsupported"],
    ["unavailable_route", "docwen_capability_unavailable"],
  ] as const)("rejects %s before planning even for a direct request", async (behavior, code) => {
    serverState.behavior = behavior;
    const { options } = await taskInvocation();
    await expect(runDocWenMachineTask(options)).rejects.toMatchObject({ code });
    expect(serverState.requests.map((request) => request.method)).toEqual(["initialize", "capability/list"]);
  });

  it("offers only supported routes to selection while retaining full discovery", async () => {
    serverState.behavior = "mixed_routes";
    const { options } = await taskInvocation();
    const discovery = await runDocWenMachineQuery({ ...options, method: "capability/list", params: {} });
    expect(discovery.result.capabilities).toHaveLength(2);
    const seen: unknown[] = [];
    await runDocWenMachineTask({
      ...options,
      request: async (read) => {
        seen.push((await read("capability/list", {})).capabilities);
        return options.request;
      },
    });
    expect(seen).toEqual([[transform]]);
    expect(serverState.requests.filter((request) => request.method === "capability/list")).toHaveLength(2);
  });

  it("retains the owner when cancellation occurs during process creation", async () => {
    const controller = new AbortController();
    const { options } = await taskInvocation(1000, controller.signal);
    spawnMock.mockImplementationOnce(() => {
      const child = new FakeChild();
      controller.abort();
      return child;
    });
    await expect(runDocWenMachineTask(options)).rejects.toMatchObject({ code: "docwen_machine_cancelled" });
    expect(serverState.requests).toEqual([]);
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new TextError("source_identity"), "docwen_machine_integrity_error"],
    [new ProofreadError("proofread_source_mismatch"), "docwen_machine_integrity_error"],
    [new ProofreadError("proofread_report_limit"), "docwen_machine_output_limit"],
  ] as const)("preserves data validation failures during request preparation (%s)", async (cause, code) => {
    const { options } = await taskInvocation();
    await expect(
      runDocWenMachineTask({
        ...options,
        request: async () => {
          throw cause;
        },
      }),
    ).rejects.toMatchObject({
      code,
      details: { phase: "work", reason: cause.code },
    });
    expect(serverState.requests.map((request) => request.method)).toEqual(["initialize"]);
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it("retains a supervisor launch failure delivered after stdout EOF", async () => {
    serverState.completion = Promise.resolve();
    const child = new FakeChild();
    child.stdin.removeAllListeners("data");
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => child.stdout.end());
      return child;
    });
    terminateProcessTreeMock.mockImplementationOnce(async () => {
      child.emit("error", new LinuxTargetLaunchError());
      child.kill();
    });
    await expect(
      runDocWenMachineQuery({
        binaryPath: "/missing/DocWenCLI",
        method: "health/check",
        params: {},
        timeoutMs: 1_000,
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_spawn_failed" });
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it("initializes Machine v2 and performs a framed query", async () => {
    const response = await runDocWenMachineQuery({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      method: "health/check",
      params: {},
      timeoutMs: 1_000,
    });
    expect(response.result).toEqual({ all_ok: true, checks: [] });
    expect(spawnMock).toHaveBeenCalledWith(
      "C:\\DocWen\\DocWenCLI.exe",
      ["serve", "--stdio"],
      expect.objectContaining({ shell: false, windowsHide: true }),
    );
  });

  it("runs related reads in one initialized process and closes it", async () => {
    const response = await runDocWenMachineQueries({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      queries: [
        { method: "health/check", params: {} },
        { method: "health/check", params: {} },
      ],
      timeoutMs: 1_000,
    });
    expect(response.results).toEqual([
      { all_ok: true, checks: [] },
      { all_ok: true, checks: [] },
    ]);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(serverState.requests.map((request) => request.method)).toEqual([
      "initialize",
      "health/check",
      "health/check",
    ]);
    expect((spawnMock.mock.results[0]!.value as FakeChild).exitCode).toBe(0);
  });

  it("prepares and validates a task in the same process without caching the next operation", async () => {
    const invocation = await taskInvocation();
    const result = await runDocWenMachineTask({
      ...invocation.options,
      request: async (query) => {
        expect(await query("health/check", {})).toEqual({ all_ok: true, checks: [] });
        return invocation.options.request;
      },
    });
    expect(result.bundle.artifacts[0]!.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(serverState.requests.map((request) => request.method)).toEqual([
      "initialize",
      "health/check",
      "capability/list",
      "task/plan",
      "task/execute",
    ]);
    await runDocWenMachineQuery({
      binaryPath: invocation.options.binaryPath,
      method: "health/check",
      params: {},
      timeoutMs: 1_000,
    });
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  it.each(["plan_without_capability", "plan_with_wrong_capability"])(
    "rejects %s before sending task/execute",
    async (behavior) => {
      serverState.behavior = behavior;
      const invocation = await taskInvocation();
      await expect(runDocWenMachineTask(invocation.options)).rejects.toMatchObject({
        code: "docwen_machine_protocol_error",
      });
      expect(serverState.requests.map((request) => request.method)).toEqual([
        "initialize",
        "capability/list",
        "task/plan",
      ]);
      expect(serverState.executeSeen).toBe(false);
    },
  );

  it("declines a plan requiring confirmation before sending task/execute", async () => {
    serverState.behavior = "plan_requires_confirmation";
    const invocation = await taskInvocation();
    await expect(runDocWenMachineTask(invocation.options)).rejects.toMatchObject({
      code: "docwen_machine_protocol_error",
      message: "DocWen task requires confirmation before execution.",
    });
    expect(serverState.requests.map((request) => request.method)).toEqual([
      "initialize",
      "capability/list",
      "task/plan",
    ]);
    expect(serverState.executeSeen).toBe(false);
    expect(await readdir(invocation.options.request.output.staging_root.path)).toEqual([]);
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it.each(["cancel", "reject"])("does not plan a task when preparation ends with %s", async (reason) => {
    const controller = new AbortController();
    const invocation = await taskInvocation(1_000, controller.signal);
    const failure = new Error("preparation rejected");
    const operation = runDocWenMachineTask({
      ...invocation.options,
      request: async (query) => {
        await query("health/check", {});
        if (reason === "reject") throw failure;
        controller.abort();
        return invocation.options.request;
      },
    });
    if (reason === "reject") await expect(operation).rejects.toBe(failure);
    else await expect(operation).rejects.toMatchObject({ code: "docwen_machine_cancelled" });
    expect(serverState.executeSeen).toBe(false);
    expect(serverState.requests.map((request) => request.method)).toEqual(["initialize", "health/check"]);
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it("retains the read deadline inside a longer task deadline", async () => {
    serverState.behavior = "hang_health";
    const invocation = await taskInvocation(5_000);
    await expect(
      runDocWenMachineTask({
        ...invocation.options,
        readTimeoutMs: 20,
        request: async (query) => {
          await query("health/check", {});
          return invocation.options.request;
        },
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_timeout", details: { timeoutMs: 20 } });
    expect(serverState.executeSeen).toBe(false);
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "valid/machine.task-failed",
      "docwen_machine_remote:dependency.libreoffice_unavailable",
      { category: "dependency", retryable: true, phase: "task/failed" },
    ],
    [
      "invalid/machine.nonmonotonic-sequence",
      "docwen_machine_protocol_error",
      { phase: "task/progress", reason: "unexpected_notification" },
    ],
    [
      "invalid/machine.invalid-progress",
      "docwen_machine_protocol_error",
      { phase: "receive", reason: "protocol_error" },
    ],
    [
      "invalid/machine.notification-before-acceptance",
      "docwen_machine_protocol_error",
      { phase: "task/progress", reason: "unexpected_notification" },
    ],
  ] as const)("replays pinned %s through the task client", async (fixture, code, details) => {
    const trace = JSON.parse(
      readFileSync(`contracts/docwen/fixtures/${fixture}.trace.json`, "utf8"),
    ) as JsonObject[];
    spawnMock.mockImplementationOnce(() => new FakeChild(trace));
    const invocation = await taskInvocation();
    const error = await runDocWenMachineTask(invocation.options).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ code, details });
    expect(error).not.toMatchObject({ message: "LibreOffice is unavailable." });
    expect(serverState.requests.filter((request) => request.method === "task/execute")).toHaveLength(1);
  });

  it.each(["valid", "missing", "failed", "cancelled"] as const)(
    "binds terminal diagnostic artifact IDs to the delivered bundle (%s)",
    async (mode) => {
      const trace = JSON.parse(
        readFileSync(
          "contracts/docwen/fixtures/invalid/machine.dangling-diagnostic-artifact.trace.json",
          "utf8",
        ),
      );
      const invocation = await taskInvocation();
      const terminal = trace[2];
      const params = terminal.params;
      params.bundle.producer.product_version = "0.24.2";
      if (mode === "failed" || mode === "cancelled") {
        terminal.method = `task/${mode}`;
        delete params.bundle;
        delete params.metrics;
        if (mode === "failed")
          params.error = { category: "internal", code: "failed", message: "Task failed.", retryable: false };
        else params.reason = "Cancelled.";
      } else {
        // Upstream traces contain illustrative hashes. Bind it to the real staged byte.
        const artifact = params.bundle.artifacts[0];
        serverState.stageArtifact = artifact.locator;
        artifact.sha256 = createHash("sha256").update("x").digest("hex");
        if (mode === "valid") params.diagnostics[0].artifact_id = artifact.artifact_id;
      }
      spawnMock.mockImplementationOnce(() => new FakeChild(trace));
      const operation = runDocWenMachineTask(invocation.options);
      if (mode === "valid") {
        await expect(operation).resolves.toMatchObject({ diagnostics: params.diagnostics });
      } else {
        await expect(operation).rejects.toMatchObject({
          code: "docwen_machine_integrity_error",
          details: { reason: "invalid_diagnostic" },
        });
      }
    },
  );

  it.each([
    "wrong_progress_task",
    "progress_before_accept",
    "unexpected_response",
    "invalid_progress",
    "wrong_jsonrpc",
    "duplicate_terminal",
    "progress_after_terminal",
    "truncated_after_terminal",
  ])("rejects %s without returning a task result", async (fault) => {
    serverState.behavior = fault;
    const invocation = await taskInvocation();
    await expect(runDocWenMachineTask(invocation.options)).rejects.toMatchObject({
      code: "docwen_machine_protocol_error",
    });
  });

  it("keeps an ordinary initialize parameter rejection distinct from an incompatible protocol", async () => {
    serverState.behavior = "reject_initialize";
    await expect(
      runDocWenMachineQuery({
        binaryPath: "DocWenCLI",
        method: "health/check",
        params: {},
        timeoutMs: 1_000,
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_remote:rpc_error", details: { phase: "initialize" } });
    expect(serverState.requests.map(({ method }) => method)).toEqual(["initialize"]);
  });

  it.each(["request", "response"])("reports the same frame-size limit for the %s", async (direction) => {
    if (direction === "response") serverState.behavior = "oversized_health";
    const params = direction === "request" ? { text: "x".repeat(16 * 1024 * 1024) } : {};
    const operation = runDocWenMachineQuery({
      binaryPath: "DocWenCLI",
      method: "health/check",
      params,
      timeoutMs: 1_000,
    });
    const failure: unknown = await operation.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DocWenMachineError);
    expect(failure).toMatchObject({ code: "docwen_machine_frame_too_large" });
    expect(diagnosticSummary({ error: failure })).toMatchObject({
      error_code: "docwen_machine_frame_too_large",
      error_category: "resource_exhausted",
      recovery_action: "review_limits",
    });
  });

  it.each(["legacy_protocol", "future_minor", "incompatible_initialize", "wrong_server"])(
    "rejects %s before sending a resource or task request",
    async (behavior) => {
      serverState.behavior = behavior;
      await expect(
        runDocWenMachineQuery({
          binaryPath: "C:\\DocWen\\DocWenCLI.exe",
          method: "resource/list",
          params: { kind: "templates" },
          timeoutMs: 1_000,
        }),
      ).rejects.toMatchObject({ code: "docwen_machine_incompatible_version" });
      expect(serverState.requests.map((request) => request.method)).toEqual(["initialize"]);
      expect(serverState.requests[0]!.params).toMatchObject({
        protocol: { name: "docwen.machine", major: 2, minor: 0 },
      });
    },
  );

  it("rejects a Machine server that does not declare Artifact Bundle v3", async () => {
    serverState.behavior = "bundle_v1";

    await expect(
      runDocWenMachineQuery({
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        method: "health/check",
        params: {},
        timeoutMs: 1_000,
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_incompatible_version" });
  });

  it("forwards only validated DocWen isolation hooks to the child process", async () => {
    vi.stubEnv("DOCWEN_CONFIG_DIR", "  C:\\isolated docwen\\config  ");
    vi.stubEnv("DOCWEN_LOG_DIR", "C:\\isolated docwen\\logs");
    vi.stubEnv("DOCWEN_LOG_TO_TEMP", "YES");
    vi.stubEnv("DOCWEN_API_TOKEN", "must-not-leak");
    vi.stubEnv("DOCWEN_UNKNOWN", "must-not-leak");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "must-not-leak");
    vi.stubEnv("NODE_OPTIONS", "--inspect=127.0.0.1:9229");
    vi.stubEnv("HOME", "C:\\sensitive-home");

    await runDocWenMachineQuery({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      method: "health/check",
      params: {},
      timeoutMs: 1_000,
    });

    const environment = spawnMock.mock.calls[0]![2].env as NodeJS.ProcessEnv;
    expect(environment).toMatchObject({
      DOCWEN_CONFIG_DIR: "C:\\isolated docwen\\config",
      DOCWEN_LOG_DIR: "C:\\isolated docwen\\logs",
      DOCWEN_LOG_TO_TEMP: "1",
      NO_COLOR: "1",
      PYTHONIOENCODING: "utf-8",
      PYTHONUTF8: "1",
    });
    for (const key of ["DOCWEN_API_TOKEN", "DOCWEN_UNKNOWN", "AWS_SECRET_ACCESS_KEY", "NODE_OPTIONS"]) {
      expect(environment).not.toHaveProperty(key);
    }
    if (process.platform !== "win32") expect(environment.HOME).toBe("C:\\sensitive-home");
  });

  it("drops empty and false DocWen isolation hook values", async () => {
    vi.stubEnv("DOCWEN_CONFIG_DIR", " \t ");
    vi.stubEnv("DOCWEN_LOG_DIR", " \r\n ");
    vi.stubEnv("DOCWEN_LOG_TO_TEMP", "false");

    await runDocWenMachineQuery({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      method: "health/check",
      params: {},
      timeoutMs: 1_000,
    });

    const environment = spawnMock.mock.calls[0]![2].env as NodeJS.ProcessEnv;
    expect(environment).not.toHaveProperty("DOCWEN_CONFIG_DIR");
    expect(environment).not.toHaveProperty("DOCWEN_LOG_DIR");
    expect(environment).not.toHaveProperty("DOCWEN_LOG_TO_TEMP");
  });

  it("preserves system profile roots and resolves relative profile selection before changing child cwd", async () => {
    const profileKeys =
      process.platform === "win32"
        ? ["USERNAME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH"]
        : ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"];
    for (const key of profileKeys) vi.stubEnv(key, `profile-${key}`);
    vi.stubEnv("DOCWEN_DATA_DIR", "./selected-profile");
    await runDocWenMachineQuery({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      method: "health/check",
      params: {},
      timeoutMs: 1_000,
    });
    const environment = spawnMock.mock.calls[0]![2].env as NodeJS.ProcessEnv;
    for (const key of profileKeys) expect(environment[key]).toBe(`profile-${key}`);
    expect(environment.DOCWEN_DATA_DIR).toBe(path.resolve("./selected-profile"));
  });

  it("rechecks the exact input after planning and before submitting work", async () => {
    serverState.behavior = "changed_input";
    const { options } = await taskInvocation();
    await expect(runDocWenMachineTask(options)).rejects.toMatchObject({
      code: "docwen_machine_integrity_error",
    });
    expect(serverState.requests.at(-1)?.method).toBe("task/plan");
    expect(serverState.executeSeen).toBe(false);
  });

  it("rejects a nonempty stage before sending a plan", async () => {
    const { options, staging } = await taskInvocation();
    writeFileSync(path.join(staging, "prior.md"), "prior");
    await expect(runDocWenMachineTask(options)).rejects.toMatchObject({
      code: "docwen_machine_integrity_error",
    });
    expect(serverState.requests.map((request) => request.method)).toEqual(["initialize", "capability/list"]);
    expect(readFileSync(path.join(staging, "prior.md"), "utf8")).toBe("prior");
  });

  it("keeps a private capture independent of later changes to producer output", async () => {
    const { options, staging } = await taskInvocation();
    const result = await runDocWenMachineTask(options);
    const artifact = result.bundle.artifacts[0]!;
    const original = path.join(staging, artifact.locator);
    expect(artifact.absolutePath).not.toBe(original);
    writeFileSync(original, "new producer content");
    expect(createHash("sha256").update(readFileSync(artifact.absolutePath)).digest("hex")).toBe(
      artifact.sha256,
    );
  });

  it("validates every artifact before returning a completed task", async () => {
    const root = await temporaryRoot();
    const input = path.join(root, "input.md");
    const staging = path.join(root, "staging");
    writeFileSync(input, "# input\n", "utf8");
    await mkdir(staging);
    const bytes = Buffer.from("# input\n", "utf8");
    const result = await runDocWenMachineTask({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      timeoutMs: 1_000,
      request: {
        capability_id: "transform.markdown.heading_numbering",
        inputs: [
          {
            input_id: "input.1",
            locator: { kind: "local_path", path: input },
            kind: "document",
            role: "source",
            logical_path: "input.md",
            media_type: "text/markdown",
            size_bytes: bytes.length,
            sha256: createHash("sha256").update(bytes).digest("hex"),
          },
        ],
        output: { staging_root: { kind: "local_path", path: staging }, staging_policy: "require_empty" },
        options: {},
      },
    });
    expect(result.bundle.artifacts[0]).toMatchObject({
      logical_path: "output.md",
      kind: "document",
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
  });

  it("validates Bundle v3 logical paths and document-node manifest relations", async () => {
    const root = await temporaryRoot();
    const documentBytes = Buffer.from("# document\n", "utf8");
    const manifestBytes = Buffer.from("{}\n", "utf8");
    writeFileSync(path.join(root, "document.md"), documentBytes);
    writeFileSync(path.join(root, "node.json"), manifestBytes);
    const document = artifact("document.1", "document.md", documentBytes);
    document.logical_path = "report/report.md";
    const manifest = artifact("resource.manifest", "node.json", manifestBytes, "resource");
    manifest.media_type = "application/json";
    manifest.logical_path = "report/.docwen/document-node.json";
    const value = {
      schema: "docwen.artifact_bundle.v3",
      bundle_id: "bundle.v2",
      task_id: "task.graph",
      producer: { name: "DocWen", product_version: "0.24.2", machine_protocol: "docwen.machine.v2" },
      layout_schema: "docwen.document_node.v1",
      artifacts: [document, manifest],
      entries: [{ artifact_id: "document.1", role: "primary", ordinal: 0, preferred: true }],
      relations: [
        {
          type: "resource_of",
          source_artifact_id: "resource.manifest",
          target_artifact_id: "document.1",
          role: "manifest",
        },
      ],
    };

    await expect(validateArtifactBundle(value, root, "task.graph")).resolves.toMatchObject({
      schema: "docwen.artifact_bundle.v3",
      layout_schema: "docwen.document_node.v1",
      artifacts: [
        { artifact_id: "document.1", logical_path: "report/report.md" },
        { artifact_id: "resource.manifest", logical_path: "report/.docwen/document-node.json" },
      ],
    });

    await expect(
      validateArtifactBundle({ ...value, schema: "docwen.artifact_bundle.v1" }, root, "task.graph"),
    ).rejects.toMatchObject({ code: "docwen_machine_integrity_error" });

    document.logical_path = "report/document.md";
    await expect(validateArtifactBundle(value, root, "task.graph")).rejects.toMatchObject({
      code: "docwen_machine_integrity_error",
    });

    delete document.logical_path;
    await expect(validateArtifactBundle(value, root, "task.graph")).rejects.toMatchObject({
      code: "docwen_machine_integrity_error",
    });
  });

  it("fails closed before disk reads when Bundle count, file, or aggregate limits are exceeded", async () => {
    const root = await temporaryRoot();
    const empty = Buffer.alloc(0);
    const countArtifacts = Array.from({ length: 257 }, (_, index) =>
      artifact(`artifact.${index}`, `artifact-${index}.md`, empty),
    );
    await expect(
      validateArtifactBundle(bundle(countArtifacts, []), root, "task.graph"),
    ).rejects.toMatchObject({
      code: "docwen_machine_output_limit",
      message: "bundle_limit",
    });

    const tooLarge = artifact("artifact.large", "large.md", empty);
    tooLarge.size_bytes = 512 * 1024 * 1024 + 1;
    await expect(
      validateArtifactBundle(
        bundle([tooLarge], [{ artifact_id: "artifact.large", role: "primary", ordinal: 0, preferred: true }]),
        root,
        "task.graph",
      ),
    ).rejects.toMatchObject({
      code: "docwen_machine_output_limit",
      message: "bundle_limit",
    });

    const aggregate = Array.from({ length: 3 }, (_, index) => {
      const value = artifact(`artifact.total.${index}`, `total-${index}.md`, empty);
      value.size_bytes = 400 * 1024 * 1024;
      return value;
    });
    await expect(
      validateArtifactBundle(
        bundle(aggregate, [
          { artifact_id: "artifact.total.0", role: "primary", ordinal: 0, preferred: true },
        ]),
        root,
        "task.graph",
      ),
    ).rejects.toMatchObject({
      code: "docwen_machine_output_limit",
      message: "bundle_limit",
    });
  });

  it("times out a stalled child and terminates its process tree exactly once", async () => {
    serverState.behavior = "hang_initialize";
    await expect(
      runDocWenMachineQuery({
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        method: "health/check",
        params: {},
        timeoutMs: 20,
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_timeout", details: { timeoutMs: 20 } });
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it.each(["before_start", "query", "accepted"])(
    "preserves an operation deadline across the Machine boundary: %s",
    async (phase) => {
      const controller = new AbortController();
      const timeout = new DocWenMachineError("docwen_machine_timeout", "Whole operation timed out.", {
        timeoutMs: 1000,
      });
      serverState.behavior = phase === "accepted" ? "hang_task" : "hang_initialize";
      if (phase === "before_start") controller.abort(timeout);
      const invocation = await taskInvocation(5000, controller.signal);
      const operation = runDocWenMachineTask(invocation.options);
      if (phase === "accepted") await vi.waitFor(() => expect(serverState.executeSeen).toBe(true));
      if (phase !== "before_start") controller.abort(timeout);
      await expect(operation).rejects.toBe(timeout);
      expect(terminateProcessTreeMock).toHaveBeenCalledTimes(phase === "before_start" ? 0 : 1);
      expect(serverState.cancelRequests).toBe(phase === "accepted" ? 1 : 0);
    },
  );

  it.each([
    ["timeout", "docwen_machine_timeout"],
    ["cancel", "docwen_machine_cancelled"],
    ["cancel_accepted", "docwen_machine_cancelled"],
    ["remote", "docwen_machine_remote:conversion_failed"],
    ["stdin", "docwen_machine_protocol_error"],
  ])("preserves %s when owned cleanup also fails", async (scenario, code) => {
    for (const reason of ["linux_owner_unconfirmed", "windows_wrapper_kill_failed"] as const) {
      terminateProcessTreeMock.mockClear();
      terminateProcessTreeMock.mockImplementation(async (child) => {
        child.kill();
        throw new ProcessTreeTerminationError(reason, "private cleanup path", { secret: "private" });
      });
      const controller = new AbortController();
      serverState.executeSeen = false;
      serverState.behavior =
        scenario === "remote"
          ? "remote_failure"
          : scenario === "cancel_accepted"
            ? "hang_task"
            : "hang_initialize";
      let operation: Promise<unknown>;
      if (scenario === "remote" || scenario === "cancel_accepted") {
        const invocation = await taskInvocation(1_000, controller.signal);
        operation = runDocWenMachineTask(invocation.options);
        if (scenario === "cancel_accepted") {
          await vi.waitFor(() => expect(serverState.executeSeen).toBe(true));
          await new Promise<void>((resolve) => setImmediate(resolve));
          controller.abort();
        }
      } else {
        operation = runDocWenMachineQuery({
          binaryPath: "C:\\DocWen\\DocWenCLI.exe",
          method: "health/check",
          params: {},
          timeoutMs: scenario === "timeout" ? 20 : 1_000,
          signal: controller.signal,
        });
        if (scenario === "cancel") controller.abort();
        if (scenario === "stdin") {
          (spawnMock.mock.results.at(-1)!.value as FakeChild).stdin.emit("error", new Error("EPIPE"));
        }
      }
      const error = await operation.catch((failure: unknown) => failure);
      expect(error).toMatchObject({ code });
      const summary = diagnosticSummary({ error: publicationFailure(error, newPublication()) });
      expect(summary).toMatchObject({
        process_cleanup: { code: "docwen_machine_cleanup_unconfirmed", reason },
        error_code: scenario === "remote" ? "remote_error" : code,
      });
      expect(JSON.stringify(summary)).not.toContain("private");
      if (scenario === "timeout") expect(summary.timeout_ms).toBe(20);
      expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
    }
  });

  it.each(merges)("plans and publishes two ordered sources through $tool", async (merge) => {
    const root = await realpath(await temporaryRoot());
    const binaryPath = path.join(root, process.platform === "win32" ? "DocWenCLI.exe" : "DocWenCLI");
    writeFileSync(binaryPath, "synthetic", { mode: 0o700 });
    const inputs = merge.inputs.map((logicalPath) => {
      const file = path.join(root, logicalPath);
      writeFileSync(file, logicalPath);
      return { file, logicalPath, kind: "resource", role: "source" };
    });
    const outputDir = path.join(root, "merged");
    serverState.behavior = merge.tool;
    const result = await executeDocWenTool(
      merge.tool,
      { inputs, outputDir, ...merge.params },
      { binaryPath, writeTools: [merge.tool] },
    );
    const output = path.join(outputDir, merge.output);
    expect(result).toMatchObject({
      status: "success",
      output: { preferred_artifact: output, artifacts: [output] },
    });
    expect(serverState.requests.find((item) => item.method === "task/plan")?.params).toMatchObject({
      capability_id: merge.id,
      options: merge.options,
      inputs: merge.inputs.map((logical_path, index) => ({
        logical_path,
        role: "source",
        kind: "resource",
        media_type: merge.media[index] ?? merge.media[0],
      })),
    });
    expect(readFileSync(output, "utf8")).toBe("# output\n");
  });

  it.each(["late owner", "replaced workspace", "late callback", "lost owner"])(
    "quarantines a cancelled tool until its %s settles",
    async (mode) => {
      const root = await temporaryRoot();
      const binaryPath = path.join(root, process.platform === "win32" ? "DocWenCLI.exe" : "DocWenCLI");
      writeFileSync(binaryPath, "synthetic", { mode: 0o700 });
      const file = path.join(root, "note.md");
      writeFileSync(file, "# Note");
      const outputDir = path.join(root, "output");
      const controller = new AbortController();
      let release!: () => void;
      const wait = new Promise<void>((done) => {
        release = done;
      });
      let reading = false;
      if (mode === "late callback") {
        serverState.reading = () => {
          reading = true;
          return wait;
        };
      } else {
        serverState.behavior = "hang_task";
        serverState.completion =
          mode === "lost owner"
            ? wait.then(() => {
                throw new Error("supervisor lost");
              })
            : wait;
        terminateProcessTreeMock.mockRejectedValueOnce(
          new ProcessTreeTerminationError("linux_owner_unconfirmed", "late owner"),
        );
      }
      const run = (signal?: AbortSignal) =>
        executeDocWenTool(
          "docwen_number_markdown",
          { file, operation: "add", outputDir },
          { binaryPath, writeTools: ["docwen_number_markdown"] },
          signal,
        );
      const operation = run(controller.signal);
      try {
        await vi.waitFor(() =>
          expect(mode === "late callback" ? reading : serverState.executeSeen).toBe(true),
        );
        controller.abort();
        const result = (await operation) as {
          cleanup: { staging_paths: string[] };
          diagnostic_summary: unknown;
        };
        expect(result).toMatchObject({
          status: "failed",
          error: { code: "docwen_machine_cancelled" },
          publication: { state: "not_published", retry: "do_not_retry" },
          cleanup: { release_pending: true },
        });
        const staged = result.cleanup.staging_paths[0]!;
        expect(await readdir(staged)).toContain("output");
        expect(JSON.stringify(result.diagnostic_summary)).not.toContain(staged);
        if (mode !== "late callback")
          expect(result.diagnostic_summary).toMatchObject({
            process_cleanup: { reason: "linux_owner_unconfirmed" },
          });
        expect(await run()).toMatchObject({ error: { code: "docwen_machine_recovery_pending" } });
        expect(spawnMock).toHaveBeenCalledTimes(1);
        if (mode === "replaced workspace") {
          await rename(staged, path.join(root, "displaced"));
          await mkdir(staged);
          temporaryRoots.push(staged);
          writeFileSync(path.join(staged, "owner.txt"), "foreign");
        }
        serverState.behavior = "normal";
        serverState.reading = undefined;
        release();
        if (mode === "lost owner") {
          temporaryRoots.push(staged);
          await new Promise<void>((resolve) => setImmediate(resolve));
          expect(await run()).toMatchObject({ error: { code: "docwen_machine_recovery_pending" } });
          expect(await readdir(staged)).toContain("output");
          expect(spawnMock).toHaveBeenCalledTimes(1);
          return;
        }
        if (mode !== "replaced workspace")
          await vi.waitFor(async () => expect(readdir(staged)).rejects.toMatchObject({ code: "ENOENT" }));
        await vi.waitFor(async () => expect(await run()).toMatchObject({ status: "success" }));
        expect(spawnMock).toHaveBeenCalledTimes(2);
        if (mode === "replaced workspace") expect(await readdir(staged)).toEqual(["owner.txt"]);
      } finally {
        release();
        controller.abort();
      }
    },
  );

  it("requests task cancellation, rejects the terminal state, and terminates the process tree", async () => {
    serverState.behavior = "hang_task";
    const controller = new AbortController();
    const invocation = await taskInvocation(1_000, controller.signal);
    const operation = runDocWenMachineTask(invocation.options);
    await vi.waitFor(() => expect(serverState.executeSeen).toBe(true));
    await new Promise<void>((resolve) => setImmediate(resolve));
    controller.abort();

    await expect(operation).rejects.toMatchObject({ code: "docwen_machine_cancelled" });
    expect(serverState.cancelRequests).toBe(1);
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
    expect(await readdir(invocation.staging)).toEqual([]);
  });

  it.each(["cancel_ack_only", "cancel_ignore"])(
    "bounds cancellation when the server does not send a terminal state: %s",
    async (behavior) => {
      serverState.behavior = behavior;
      const controller = new AbortController();
      const invocation = await taskInvocation(10_000, controller.signal);
      const operation = runDocWenMachineTask(invocation.options);
      await vi.waitFor(() => expect(serverState.executeSeen).toBe(true));
      controller.abort();

      await expect(operation).rejects.toMatchObject({ code: "docwen_machine_cancelled" });
      expect(serverState.cancelRequests).toBe(1);
      expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
      expect(await readdir(invocation.staging)).toEqual([]);
    },
    4_000,
  );

  it("preserves a frozen caller error when abort arrives during failed cleanup", async () => {
    const controller = new AbortController();
    const primary = Object.freeze(
      Object.assign(new Error("private preparation failure"), { code: "ENOSPC" }),
    );
    terminateProcessTreeMock.mockImplementation(async (child) => {
      controller.abort();
      child.kill();
      throw new ProcessTreeTerminationError("windows_wrapper_kill_failed", "private cleanup failure");
    });
    const invocation = await taskInvocation(1_000, controller.signal);
    const error = await runDocWenMachineTask({
      ...invocation.options,
      request: async () => {
        throw primary;
      },
    }).catch((failure: unknown) => failure);
    expect(error).toBe(primary);
    expect(diagnosticSummary({ error: publicationFailure(error, newPublication()) })).toMatchObject({
      system_code: "ENOSPC",
      error_category: "resource_exhausted",
      process_cleanup: { code: "docwen_machine_cleanup_unconfirmed", reason: "windows_wrapper_kill_failed" },
    });
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an otherwise successful query when cleanup alone is unconfirmed", async () => {
    terminateProcessTreeMock.mockRejectedValue(
      new ProcessTreeTerminationError("linux_owner_unconfirmed", "cleanup"),
    );
    await expect(
      runDocWenMachineQuery({
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        method: "health/check",
        params: {},
        timeoutMs: 1_000,
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_cleanup_unconfirmed" });
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it.each(["stderr_log", "stderr_at_limit"])("accepts bounded logs without exposing %s", async (behavior) => {
    serverState.behavior = behavior;
    const response = await runDocWenMachineQuery({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      method: "health/check",
      params: {},
      timeoutMs: 1_000,
    });
    expect(response.result).toEqual({ all_ok: true, checks: [] });
    expect(JSON.stringify(response)).not.toContain("private");
  });

  it("rejects a split protocol frame among stderr logs without echoing them", async () => {
    serverState.behavior = "stderr_frame";
    await expect(
      runDocWenMachineQuery({
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        method: "health/check",
        params: {},
        timeoutMs: 1_000,
      }),
    ).rejects.toMatchObject({
      code: "docwen_machine_protocol_error",
      message: "DocWen Machine operation failed.",
      details: { phase: "stderr", reason: "stderr_frame" },
    });
  });

  it("fails closed on stderr overflow and terminates the process tree", async () => {
    serverState.behavior = "stderr_overflow";
    await expect(
      runDocWenMachineQuery({
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        method: "health/check",
        params: {},
        timeoutMs: 1_000,
      }),
    ).rejects.toMatchObject({
      code: "docwen_machine_output_limit",
      details: { phase: "stderr", reason: "stderr_limit" },
    });
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it("preserves a remote task failure without publishing state and terminates the process tree", async () => {
    serverState.behavior = "remote_failure";
    const invocation = await taskInvocation();
    await expect(runDocWenMachineTask(invocation.options)).rejects.toMatchObject({
      code: "docwen_machine_remote:conversion_failed",
    });
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
    expect(await readdir(invocation.staging)).toEqual([]);
  });

  it.each(["remote_task_cleanup", "remote_rpc_cleanup", "remote_rpc_cleanup_nested"])(
    "rejects forged cleanup evidence from %s when local cleanup succeeds",
    async (behavior) => {
      serverState.behavior = behavior;
      const operation =
        behavior === "remote_task_cleanup"
          ? runDocWenMachineTask((await taskInvocation()).options)
          : runDocWenMachineQuery({
              binaryPath: "C:\\DocWen\\DocWenCLI.exe",
              method: "health/check",
              params: {},
              timeoutMs: 1_000,
            });
      const error = await operation.catch((failure: unknown) => failure);
      expect(error).toMatchObject({
        code:
          behavior === "remote_rpc_cleanup"
            ? "docwen_machine_remote:rpc_error"
            : "docwen_machine_remote:conversion_failed",
      });
      expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
      const publication = newPublication();
      const wrapped = publicationFailure(publicationFailure(error, publication), publication);
      for (const candidate of [error, wrapped]) {
        const summary = diagnosticSummary({ error: candidate });
        expect(summary.error_code).toBe("remote_error");
        expect(summary).not.toHaveProperty("process_cleanup");
        expect(JSON.stringify(summary)).not.toContain("private");
      }
    },
  );

  it("bounds unrecognized local cleanup evidence after publication wrapping", async () => {
    serverState.behavior = "hang_initialize";
    terminateProcessTreeMock.mockImplementation(async (child) => {
      child.kill();
      throw new Error("private cleanup path");
    });
    const error = await runDocWenMachineQuery({
      binaryPath: "C:\\DocWen\\DocWenCLI.exe",
      method: "health/check",
      params: {},
      timeoutMs: 20,
    }).catch((failure: unknown) => failure);
    const publication = newPublication();
    const wrapped = publicationFailure(publicationFailure(error, publication), publication);
    const summary = diagnosticSummary({ error: wrapped });
    expect(summary).toMatchObject({
      error_category: "timeout",
      timeout_ms: 20,
      process_cleanup: { code: "docwen_machine_cleanup_unconfirmed", reason: "unknown" },
    });
    expect(JSON.stringify(summary)).not.toContain("private");
    expect(terminateProcessTreeMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed on content mismatch, unsafe locators, and invalid relation graphs", async () => {
    const root = await temporaryRoot();
    const bytesA = Buffer.from("# A\n", "utf8");
    const bytesB = Buffer.from("# B\n", "utf8");
    writeFileSync(path.join(root, "a.md"), bytesA);
    writeFileSync(path.join(root, "b.md"), bytesB);
    const entry = { artifact_id: "artifact.a", role: "primary", ordinal: 0, preferred: true };

    await expect(
      validateArtifactBundle(
        bundle([artifact("artifact.a", "../a.md", bytesA)], [entry]),
        root,
        "task.graph",
      ),
    ).rejects.toMatchObject({ code: "docwen_machine_integrity_error" });

    await expect(
      validateArtifactBundle(
        bundle(
          [artifact("artifact.a", "a.md", bytesA), artifact("artifact.b", "b.md", bytesB)],
          [entry],
          [
            {
              type: "derived_from",
              source_artifact_id: "artifact.a",
              target_artifact_id: "artifact.b",
              role: "source",
            },
            {
              type: "derived_from",
              source_artifact_id: "artifact.b",
              target_artifact_id: "artifact.a",
              role: "source",
            },
          ],
        ),
        root,
        "task.graph",
      ),
    ).rejects.toMatchObject({ code: "docwen_machine_integrity_error" });
  });

  it("accepts peer entries without a preferred hint and rejects multiple hints", async () => {
    const root = await temporaryRoot();
    const bytes = Buffer.from("# peer\n", "utf8");
    writeFileSync(path.join(root, "peer.md"), bytes);
    const peerArtifact = artifact("artifact.peer", "peer.md", bytes);

    await expect(
      validateArtifactBundle(
        bundle(
          [peerArtifact],
          [{ artifact_id: "artifact.peer", role: "section", ordinal: 0, preferred: false }],
        ),
        root,
        "task.graph",
      ),
    ).resolves.toMatchObject({ bundle_id: "bundle.graph" });

    await expect(
      validateArtifactBundle(
        bundle(
          [peerArtifact],
          [
            { artifact_id: "artifact.peer", role: "primary", ordinal: 0, preferred: true },
            { artifact_id: "artifact.peer", role: "section", ordinal: 1, preferred: true },
          ],
        ),
        root,
        "task.graph",
      ),
    ).rejects.toMatchObject({ code: "docwen_machine_integrity_error" });
  });

  it("fails closed when the manifest hash does not match disk", async () => {
    serverState.corruptHash = true;
    const root = await temporaryRoot();
    const input = path.join(root, "input.md");
    const staging = path.join(root, "staging");
    writeFileSync(input, "# input\n", "utf8");
    await mkdir(staging);
    const bytes = Buffer.from("# input\n", "utf8");
    await expect(
      runDocWenMachineTask({
        binaryPath: "C:\\DocWen\\DocWenCLI.exe",
        timeoutMs: 1_000,
        request: {
          capability_id: "transform.markdown.heading_numbering",
          inputs: [
            {
              input_id: "input.1",
              locator: { kind: "local_path", path: input },
              kind: "document",
              role: "source",
              logical_path: "input.md",
              media_type: "text/markdown",
              size_bytes: bytes.length,
              sha256: createHash("sha256").update(bytes).digest("hex"),
            },
          ],
          output: { staging_root: { kind: "local_path", path: staging }, staging_policy: "require_empty" },
          options: {},
        },
      }),
    ).rejects.toMatchObject({ code: "docwen_machine_integrity_error" });
  });
});
