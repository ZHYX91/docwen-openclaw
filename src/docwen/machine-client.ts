import { createHash, randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat, open, realpath, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import * as path from "node:path";
import {
  linuxOwnerErrorDetails,
  LinuxOwnerUnsupportedError,
  LinuxTargetLaunchError,
} from "../process/linux-owner.js";

import {
  ProcessTreeTerminationError,
  spawnOwnedMachineProcess,
  terminateProcessTree,
} from "../process/runner.js";
import {
  MachineError,
  withMachine,
  supportsCapability,
  type Owner,
  type Session,
  type Stage,
  type ReadMethod,
  type Params,
  type Capability,
  type InputHandle,
  type Artifact,
  type StagedBundle,
  type JsonObject as WireObject,
} from "../machine-runtime/index.js";
import { performance } from "node:perf_hooks";
import { TextDecoder } from "node:util";
import { DocWenMachineError } from "./machine-error.js";
export { DocWenMachineError } from "./machine-error.js";
export type JsonObject = Record<string, unknown>;
export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const CLIENT_NAME = "DocWen OpenClaw";
const CLIENT_VERSION = (createRequire(import.meta.url)("../../package.json") as { version: string }).version;
const STDERR_LIMIT_BYTES = 256 * 1024;
const CANCELLATION_GRACE_MS = 2_000;
const SESSION_CLOSE_GRACE_MS = 2_000;
const SESSION_TERMINATION_SETTLE_MS = 2_000;
const MAX_ARTIFACT_COUNT = 256;
const MAX_ARTIFACT_BYTES = 512 * 1024 * 1024;
const MAX_ARTIFACT_BUNDLE_BYTES = 1024 * 1024 * 1024;
// Keep cleanup evidence without mutating (possibly frozen) caller errors.
const processCleanupFailures = new WeakMap<Error, DocWenMachineError>();
export function machineCleanupDetails(error: unknown): JsonObject | undefined {
  const cleanup = error instanceof Error ? processCleanupFailures.get(error) : undefined;
  return cleanup ? { ...cleanup.details, code: cleanup.code } : undefined;
}

// Only locally observed failures confer cleanup provenance on a new wrapper.
export function copyMachineCleanupFailure(source: unknown, target: Error): void {
  const cleanup = source instanceof Error ? processCleanupFailures.get(source) : undefined;
  if (cleanup) processCleanupFailures.set(target, cleanup);
}

export type MachineInputHandle = InputHandle;
export type MachineInputKind = InputHandle["kind"];
export type MachineInputRole = InputHandle["role"];
export type MachineTaskRequest = {
  capability_id: string;
  inputs: readonly MachineInputHandle[];
  output: {
    staging_root: { kind: "local_path"; path: string };
    staging_policy: "require_empty";
  };
  options: JsonObject;
};

export type MachineCapability = {
  capability_id: string;
  operation: string;
  optimization_id?: string;
  input_shape: {
    slots: Array<{
      role: MachineInputRole;
      kind: MachineInputKind;
      media_types: string[];
      min_items: number;
      max_items?: number;
    }>;
    undeclared_roles: "reject";
  };
  output_media_types: string[];
  output_shape: {
    cardinality: "one" | "many";
    artifact_kinds: Array<"document" | "fragment" | "resource">;
    relation_types: string[];
    atomic_bundle: true;
  };
  options_schema: JsonObject;
  availability: "available" | "limited" | "unavailable";
  dependencies: JsonObject[];
  limitations: JsonObject[];
};

export type ValidatedBundleArtifact = Artifact & { absolutePath: string };
export type ValidatedArtifactBundle = {
  schema: "docwen.artifact_bundle.v3";
  bundle_id: string;
  task_id: string;
  producer: {
    name: "DocWen";
    product_version: string;
    machine_protocol: "docwen.machine.v2";
  };
  layout_schema: "docwen.artifact_layout.v1" | "docwen.document_node.v1";
  artifacts: ValidatedBundleArtifact[];
  entries: JsonObject[];
  relations: JsonObject[];
};

export type MachineTaskCompleted = {
  taskId: string;
  plan: JsonObject;
  bundle: ValidatedArtifactBundle;
  diagnostics: JsonObject[];
  metrics: JsonObject;
  progress: JsonObject[];
};

// Bound to one invocation, not an error object that a caller may reuse.
export type WorkspaceLease = { release?: Promise<boolean> };
type Options = {
  workspace?: WorkspaceLease;
  binaryPath: string;
  timeoutMs: number;
  readTimeoutMs?: number;
  signal?: AbortSignal;
  locale?: string;
};
type Evidence = {
  local?: Error;
  launchFailed?: boolean;
  cleanup?: DocWenMachineError;
  terminate?: () => Promise<void>;
  stopped?: Promise<boolean>;
};

function ownedProcess(options: Options, evidence: Evidence): Owner {
  let owned: ReturnType<typeof spawnOwnedMachineProcess>;
  try {
    owned = spawnOwnedMachineProcess(options.binaryPath, {
      cwd: path.dirname(options.binaryPath),
      env: boundedEnvironment(options.locale),
      shell: false,
      windowsHide: true,
    });
  } catch (error) {
    throw (evidence.local =
      error instanceof LinuxOwnerUnsupportedError
        ? new DocWenMachineError("docwen_machine_host_unsupported", error.message)
        : localError("docwen_machine_spawn_failed", "Unable to start DocWen Machine Protocol.", error));
  }
  const { child, ownership } = owned;
  let closed = false;
  let finish!: () => void;
  const closedProcess = new Promise<void>((resolve) => {
    finish = resolve;
  });
  // The original Linux supervisor's DONE may arrive after its bounded
  // termination wait. Windows owns the Job until its wrapper closes.
  evidence.stopped = Promise.all([
    closedProcess,
    ownership?.kind === "linux-supervisor" ? ownership.completion : undefined,
  ]).then(
    () => true,
    () => false,
  );
  const exit: Owner["exit"] = new Promise((resolve, reject) => {
    child.once("close", (code, signal) => {
      closed = true;
      finish();
      resolve({ code, signal: signal ?? null });
    });
    child.on("error", (error) => {
      // The supervisor acknowledges ownership before exec. Its launch report
      // can reach the control pipe after stdout EOF or an initialization write failure.
      if (error instanceof LinuxTargetLaunchError || child.pid === undefined) evidence.launchFailed = true;
      evidence.local ??= localError("docwen_machine_spawn_failed", "DocWen process failed.", error);
      if (child.pid === undefined) finish();
      reject(error);
    });
    child.stdin.on("error", (error) => {
      if (!closed) reject(error);
    });
  });
  let stopping: Promise<void> | undefined;
  const terminate = () =>
    (stopping ??= (async () => {
      if (!child.stdin.destroyed) child.stdin.destroy();
      try {
        await terminateProcessTree(child, ownership);
        if (!closed) {
          const result = await settleWithin(closedProcess, SESSION_TERMINATION_SETTLE_MS);
          if (!result.settled)
            throw new DocWenMachineError(
              "docwen_machine_cleanup_unconfirmed",
              "DocWen process cleanup could not be confirmed.",
              { platform: process.platform, reason: "child_close_timeout" },
            );
        }
      } catch (error) {
        throw (evidence.cleanup = cleanupError(error));
      }
    })());
  evidence.terminate = terminate;
  return {
    ready: ownership?.kind === "linux-supervisor" && ownership.ready ? ownership.ready : Promise.resolve(),
    stdout: child.stdout,
    stderr: child.stderr,
    exit,
    write: (frame) =>
      new Promise((resolve, reject) => {
        if (!child.stdin.writable) return reject(new Error("stdin closed"));
        child.stdin.write(frame, (error) => (error ? reject(error) : resolve()));
      }),
    endInput: async () => {
      if (child.stdin.writable) child.stdin.end();
    },
    terminate,
    confirmStopped: async (signal) => {
      await terminate();
      return !signal.aborted;
    },
  };
}

function adapt(error: MachineError, options: Options): DocWenMachineError {
  if (error.code === "confirmation_required")
    return new DocWenMachineError(
      "docwen_machine_protocol_error",
      "DocWen task requires confirmation before execution.",
    );
  if (error.category === "rpc" || error.category === "task") {
    return new DocWenMachineError("docwen_machine_remote:" + error.code, "DocWen rejected the operation.", {
      category: error.remoteCategory,
      retryable: error.retryable,
      phase: error.phase,
    });
  }
  if (
    error.category === "cancelled" &&
    options.signal?.reason instanceof DocWenMachineError &&
    options.signal.reason.code === "docwen_machine_timeout"
  )
    return options.signal.reason;
  const code =
    error.category === "negotiation"
      ? "incompatible_version"
      : error.category === "timeout"
        ? "timeout"
        : error.category === "cancelled"
          ? "cancelled"
          : error.category === "limit"
            ? error.code.includes("too_large")
              ? "frame_too_large"
              : "output_limit"
            : error.category === "integrity"
              ? "integrity_error"
              : error.category === "startup"
                ? "spawn_failed"
                : "protocol_error";
  return new DocWenMachineError("docwen_machine_" + code, "DocWen Machine operation failed.", {
    phase: error.phase,
    reason: error.code,
    terminal: error.terminal,
    ...(code === "timeout"
      ? {
          timeoutMs:
            error.phase === "task/execute" ? options.timeoutMs : (options.readTimeoutMs ?? options.timeoutMs),
        }
      : {}),
    ...error.negotiation,
  });
}

type Observe = <T>(operation: Promise<T>) => Promise<T>;
async function withSession<T>(
  options: Options,
  work: (session: Session, lengths: Map<string, number>, signal: AbortSignal, observe: Observe) => Promise<T>,
): Promise<T> {
  const evidence: Evidence = {};
  // A bounded SDK call can finish before its underlying filesystem callback.
  const pending = new Set<Promise<void>>();
  const observe: Observe = (operation) => {
    const done = operation.then(
      () => undefined,
      () => undefined,
    );
    pending.add(done);
    void done.then(() => pending.delete(done));
    return operation;
  };
  const lengths = new Map<string, number>();
  try {
    let operationSignal: AbortSignal;
    return await withMachine(
      {
        view: "2.0",
        client: { name: CLIENT_NAME, version: CLIENT_VERSION },
        signal: options.signal ?? new AbortController().signal,
        now: () => performance.now(),
        deadline: performance.now() + options.timeoutMs,
        queryTimeoutMs: options.readTimeoutMs ?? options.timeoutMs,
        cancelGraceMs: CANCELLATION_GRACE_MS,
        closeTimeoutMs: SESSION_CLOSE_GRACE_MS,
        terminateTimeoutMs: 5000,
        stderrBytes: STDERR_LIMIT_BYTES,
        limits: {
          artifacts: MAX_ARTIFACT_COUNT,
          entries: MAX_ARTIFACT_COUNT,
          relations: MAX_ARTIFACT_COUNT ** 2,
          artifactBytes: MAX_ARTIFACT_BYTES,
          totalBytes: MAX_ARTIFACT_BUNDLE_BYTES,
        },
        start: (signal) => {
          signal.throwIfAborted();
          operationSignal = signal;
          return ownedProcess(options, evidence);
        },
        acceptsVersion(version) {
          const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/u.exec(version);
          return (
            !!match &&
            (Number(match[1]) > 0 ||
              Number(match[2]) > 24 ||
              (Number(match[2]) === 24 && Number(match[3]) >= 2))
          );
        },
        async recheck({ inputs }, signal) {
          try {
            for (const input of inputs) {
              signal.throwIfAborted();
              await observe(verifyInput(input, signal));
            }
          } catch (error) {
            if (error instanceof Error && !signal.aborted) evidence.local ??= error;
            throw error;
          }
        },
        sourceLength: (input) => lengths.get(input.input_id) ?? NaN,
      },
      async (session) => {
        try {
          return await observe(work(session, lengths, operationSignal, observe));
        } catch (error) {
          if (error instanceof Error && !(error instanceof MachineError)) evidence.local ??= error;
          throw error;
        }
      },
    );
  } catch (error) {
    if (!(error instanceof MachineError)) throw error;
    if (!error.close && evidence.terminate) await evidence.terminate().catch(() => undefined);
    const cleanup =
      evidence.cleanup ?? (error.close && !error.close.stopped ? cleanupError(error) : undefined);
    const localErrorWins =
      (evidence.launchFailed && error.category === "transport") ||
      error.category === "host" ||
      error.category === "startup" ||
      error.phase === "exit" ||
      error.phase === "ready";
    const primary =
      (localErrorWins ? evidence.local : undefined) ??
      (cleanup && error.phase === "close" ? cleanup : adapt(error, options));
    if (cleanup) processCleanupFailures.set(primary, cleanup);
    if (options.workspace && (cleanup || error.close?.callbacksPending || pending.size)) {
      options.workspace.release = Promise.all([evidence.stopped ?? false, ...pending]).then(
        ([stopped]) => stopped,
      );
    }
    throw primary;
  }
}

async function verifyInput(
  input: InputHandle,
  signal: AbortSignal,
  lengths?: Map<string, number>,
  replaceErrors = false,
) {
  const filename = input.locator.path;
  const info = await lstat(filename, { bigint: true });
  if (!info.isFile() || info.size !== BigInt(input.size_bytes)) throw integrityError("Input size changed.");
  const markdown = lengths && input.media_type === "text/markdown";
  const digest = await readVerified(
    filename,
    info,
    input.size_bytes,
    signal,
    undefined,
    markdown ? lengths : undefined,
    input.input_id,
    replaceErrors,
  );
  if (digest !== input.sha256) throw integrityError("Input changed before execution.");
}

async function readVerified(
  file: string,
  expected: BigIntStats,
  max: number,
  signal: AbortSignal,
  destination?: string,
  lengths?: Map<string, number>,
  id = "",
  replaceErrors = false,
) {
  signal.throwIfAborted();
  const input = await open(file, "r");
  try {
    const before = await input.stat({ bigint: true });
    if (!before.isFile() || !sameFileIdentity(before, expected))
      throw integrityError("File changed before capture.");
    const hash = createHash("sha256");
    const decoder = lengths
      ? new TextDecoder("utf-8", { fatal: !replaceErrors, ignoreBOM: true })
      : undefined;
    let count = 0,
      size = 0;
    const copy = destination ? await open(destination, "wx", 0o600) : undefined;
    try {
      for await (const bytes of input.createReadStream({ autoClose: false, signal })) {
        signal.throwIfAborted();
        size += bytes.length;
        if (size > max) throw integrityError("File exceeded declared size.");
        hash.update(bytes);
        if (decoder) count += Array.from(decoder.decode(bytes, { stream: true })).length;
        if (copy) await copy.writeFile(bytes);
      }
      if (decoder) {
        count += Array.from(decoder.decode()).length;
        lengths!.set(id, count);
      }
      signal.throwIfAborted();
      if (
        !sameFileIdentity(before, await input.stat({ bigint: true })) ||
        !sameFileIdentity(before, await lstat(file, { bigint: true })) ||
        size !== max
      )
        throw integrityError("File changed during capture.");
      return hash.digest("hex");
    } finally {
      await copy?.close();
    }
  } finally {
    await input.close();
  }
}

export async function machineStage(root: string, retainedRoot = path.dirname(root)): Promise<Stage> {
  const canonical = await realpath(root);
  const retained = await realpath(retainedRoot);
  if (retained !== canonical && retained !== path.dirname(canonical))
    throw integrityError("Unexpected capture directory.");
  const anchor = await lstat(root, { bigint: true });
  const parent = await lstat(path.dirname(canonical), { bigint: true });
  async function check(signal: AbortSignal) {
    signal.throwIfAborted();
    const now = await lstat(root, { bigint: true });
    const currentParent = await lstat(path.dirname(canonical), { bigint: true });
    if (
      !anchor.isDirectory() ||
      !now.isDirectory() ||
      anchor.dev !== now.dev ||
      anchor.ino !== now.ino ||
      (await realpath(root)) !== canonical ||
      parent.dev !== currentParent.dev ||
      parent.ino !== currentParent.ino
    )
      throw integrityError("Staging directory changed.");
  }
  return {
    root: canonical,
    async checkEmpty(signal) {
      await check(signal);
      if ((await readdir(canonical)).length)
        throw new MachineError("integrity", "task/plan", "nonempty_stage");
    },
    async capture(locator, max, signal) {
      await check(signal);
      try {
        const file = path.resolve(canonical, ...locator.split("/"));
        if (!isContainedPath(canonical, file) || (await realpath(file)) !== file)
          throw integrityError("Artifact resolves outside staging.");
        const info = await lstat(file, { bigint: true });
        if (!info.isFile() || info.nlink !== 1n || info.size !== BigInt(max))
          throw integrityError("Artifact identity or length is invalid.");
        const absolutePath = path.join(retained, "capture-" + randomUUID());
        const sha256 = await readVerified(file, info, max, signal, absolutePath);
        await check(signal);
        return {
          identity: String(info.dev) + ":" + String(info.ino),
          bytes: max,
          sha256,
          handle: { absolutePath },
        };
      } catch (error) {
        signal.throwIfAborted();
        if (
          error instanceof DocWenMachineError ||
          (error instanceof Error &&
            "code" in error &&
            ["ENOENT", "ENOTDIR", "ELOOP"].includes(String(error.code)))
        )
          throw new MachineError("integrity", "capture", "invalid_artifact");
        throw error;
      }
    },
  };
}

export function delivery(result: StagedBundle): ValidatedArtifactBundle {
  return {
    ...result.bundle,
    entries: result.bundle.entries.map((item) => ({ ...item })),
    relations: result.bundle.relations.map((item) => ({ ...item })),
    artifacts: result.bundle.artifacts.map((item) => {
      const captured = result.captures.get(item.artifact_id);
      if (
        !captured ||
        !("absolutePath" in captured.handle) ||
        typeof captured.handle.absolutePath !== "string"
      )
        throw integrityError("Missing retained copy.");
      return { ...item, absolutePath: captured.handle.absolutePath };
    }),
  };
}

async function query(session: Session, method: string, params: JsonObject): Promise<JsonObject> {
  switch (method) {
    case "file/inspect":
    case "health/check":
    case "resource/list":
    case "capability/list":
      return session.query(method, params as Params<ReadMethod>);
    default:
      throw new DocWenMachineError("docwen_machine_protocol_error", "Unsupported Machine query.");
  }
}

export type MachineQuery = (method: string, params: JsonObject) => Promise<JsonObject>;

export async function runDocWenMachineQuery(options: {
  binaryPath: string;
  method: string;
  params: JsonObject;
  timeoutMs: number;
  signal?: AbortSignal;
  locale?: string;
}): Promise<{ initialize: JsonObject; result: JsonObject }> {
  const { initialize, results } = await runDocWenMachineQueries({
    ...options,
    queries: [{ method: options.method, params: options.params }],
  });
  return { initialize, result: results[0]! };
}

export async function runDocWenMachineQueries(options: {
  binaryPath: string;
  queries: readonly { method: string; params: JsonObject }[];
  timeoutMs: number;
  signal?: AbortSignal;
  locale?: string;
}): Promise<{ initialize: JsonObject; results: JsonObject[] }> {
  return withSession(options, async (session) => {
    const initialize = {
      protocol: { name: "docwen.machine", major: 2, minor: 0 },
      artifact_bundle_schema: "docwen.artifact_bundle.v3",
      server: session.server,
    };
    const results: JsonObject[] = [];
    for (const item of options.queries) results.push(await query(session, item.method, item.params));
    return { initialize, results };
  });
}
export async function runDocWenMachineTask(
  options: Options & {
    request: MachineTaskRequest | ((query: MachineQuery) => Promise<MachineTaskRequest>);
  },
): Promise<MachineTaskCompleted> {
  return withSession(options, async (session, lengths, signal, observe) => {
    let capabilities: readonly Capability[] | undefined;
    const read: MachineQuery = async (method, params) => {
      if (method !== "capability/list") return query(session, method, params);
      const result = await session.query("capability/list", params as Params<"capability/list">);
      // Discovery remains complete for docwen_info. Task selection must ignore
      // routes whose slots or option defaults this client cannot execute.
      capabilities = result.capabilities.filter(supportsCapability);
      return { ...result, capabilities };
    };
    const request = typeof options.request === "function" ? await options.request(read) : options.request;
    const available =
      capabilities ?? (await session.query("capability/list", {})).capabilities.filter(supportsCapability);
    const capability = available.find((item) => item.capability_id === request.capability_id);
    if (!capability)
      throw new DocWenMachineError(
        "docwen_capability_unsupported",
        "The installed DocWen and this plugin do not share this operation.",
      );
    if (capability.availability === "unavailable")
      throw new DocWenMachineError(
        "docwen_capability_unavailable",
        "The requested DocWen operation is unavailable.",
      );
    signal.throwIfAborted();
    const localStage = await machineStage(request.output.staging_root.path);
    const stage: Stage = {
      root: localStage.root,
      checkEmpty: (signal) => observe(localStage.checkEmpty(signal)),
      capture: (locator, max, signal) => observe(localStage.capture(locator, max, signal)),
    };
    for (const input of request.inputs)
      if (input.media_type === "text/markdown")
        await verifyInput(input, signal, lengths, request.capability_id === "validate.markdown");
    const plan = await session.plan(
      { capability, inputs: request.inputs, options: request.options as WireObject },
      stage,
    );
    // Retain a bounded tail for callers that display progress.
    const progress: JsonObject[] = [];
    const completed = await session.execute(plan, "authorized", (event) => {
      if (progress.length === 256) progress.shift();
      progress.push({ ...event });
    });
    return {
      taskId: completed.bundle.task_id,
      plan: { ...plan },
      progress,
      bundle: delivery(completed),
      diagnostics: completed.diagnostics.map((item) => ({ ...item })),
      metrics: { ...completed.metrics },
    };
  });
}
function sameFileIdentity(left: BigIntStats, right: BigIntStats): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.mode === right.mode &&
    left.size === right.size &&
    left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs
  );
}

export function isContainedPath(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function integrityError(message: string): DocWenMachineError {
  return new DocWenMachineError("docwen_machine_integrity_error", message);
}

function localError(code: string, message: string, cause: unknown): DocWenMachineError {
  const ownerDetails = linuxOwnerErrorDetails(cause);
  return new DocWenMachineError(code, message, ownerDetails ?? { cause: errorMessage(cause) });
}

function cleanupError(error: unknown): DocWenMachineError {
  if (error instanceof DocWenMachineError && error.code === "docwen_machine_cleanup_unconfirmed") {
    return error;
  }
  const reason = error instanceof ProcessTreeTerminationError ? error.reason : "unknown";
  return new DocWenMachineError(
    "docwen_machine_cleanup_unconfirmed",
    "DocWen process cleanup could not be confirmed.",
    {
      platform: process.platform,
      reason,
      ...(error instanceof ProcessTreeTerminationError ? error.diagnostics : {}),
    },
  );
}

async function settleWithin<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<{ settled: true; value: T } | { settled: false }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ settled: false }), timeoutMs);
    promise.then((value) => {
      clearTimeout(timer);
      resolve({ settled: true, value });
    });
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function boundedEnvironment(locale?: string): NodeJS.ProcessEnv {
  const bootstrapKeys = [
    "SystemRoot",
    "WINDIR",
    "COMSPEC",
    "PATH",
    "PATHEXT",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
  ];
  const env: NodeJS.ProcessEnv = {};
  for (const key of bootstrapKeys) if (process.env[key]) env[key] = process.env[key];
  const profileKeys =
    process.platform === "win32"
      ? ["USERNAME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH"]
      : ["HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"];
  for (const key of profileKeys) if (process.env[key]) env[key] = process.env[key];
  for (const key of ["DOCWEN_CONFIG_DIR", "DOCWEN_DATA_DIR", "DOCWEN_LOG_DIR"] as const) {
    const value = process.env[key]?.trim();
    if (value) env[key] = profileDirectory(value);
  }
  const logToTemp = process.env.DOCWEN_LOG_TO_TEMP?.trim().toLowerCase();
  if (logToTemp && ["1", "true", "yes", "on"].includes(logToTemp)) {
    env.DOCWEN_LOG_TO_TEMP = "1";
  }
  if (locale && locale !== "auto") env.LANG = locale;
  env.NO_COLOR = "1";
  env.PYTHONIOENCODING = "utf-8";
  env.PYTHONUTF8 = "1";
  return env;
}

function profileDirectory(value: string): string {
  if (value.includes("\u0000")) throw new Error("DocWen profile directory contains a NUL character.");
  const expanded =
    value === "~" || value.startsWith("~/") || (process.platform === "win32" && value.startsWith("~\\"))
      ? path.join(homedir(), value.slice(2))
      : value;
  return path.isAbsolute(expanded) || path.win32.isAbsolute(expanded) ? expanded : path.resolve(expanded);
}
