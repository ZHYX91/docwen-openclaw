import type * as ChildProcessModule from "node:child_process";
import { copyFile, link, readFile, writeFile, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { afterEach, describe, expect, it, vi } from "vitest";

import { decodeFrames } from "../machine-runtime/index.js";
import { PassThrough } from "node:stream";
import { methods, transform } from "./test-fixtures.js";
import { defineDocWenTools } from "../tools/definitions.js";

const state = vi.hoisted(() => ({
  script: "",
  binary: "",
  trace: "",
  phase: "",
  reached: () => {},
  child: undefined as ChildProcessModule.ChildProcess | undefined,
  closed: Promise.resolve(),
}));

vi.mock(import("./path.js"), async (importOriginal) => ({
  ...(await importOriginal()),
  resolveDocWenBinary: async () => state.binary,
}));
vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof ChildProcessModule>();
  return {
    ...actual,
    spawn(binary: string, args: string[], options: ChildProcessModule.SpawnOptions) {
      const isPosixMachine =
        process.platform === "linux" && /[\\/]docwen-owner-[^\\/]+[\\/]owner$/u.test(binary);
      const isWindowsMachine =
        process.platform === "win32" && /[\\/]native[\\/]windows-x64\.exe$/iu.test(binary);
      const child = actual.spawn(binary, args, options);
      if (isPosixMachine || isWindowsMachine) {
        state.child = child;
        state.closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
        const observer = new PassThrough();
        child.stdout!.pipe(observer);
        void (async () => {
          for await (const message of decodeFrames(observer)) {
            const result = message.result as { state?: string } | undefined;
            const phase = state.phase;
            if (
              (phase !== "running" && result?.state === "accepted") ||
              (phase === "running" && message.method === "task/progress")
            ) {
              setImmediate(() => state.reached());
            }
          }
        })();
      }
      return child;
    },
  };
});

// Controlled producer fixture, not a substitute for real DocWen/Gateway acceptance.
// The plugin adapter, consumer, framing, process teardown and temporary cleanup are real.
const producer = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DOCWEN_DATA_DIR;
if (!root) throw new Error('missing controlled fixture root');
const phase = fs.readFileSync(path.join(root, 'mode.txt'), 'utf8').trim();
const trace = path.join(root, 'trace.jsonl');
fs.writeFileSync(path.join(root, 'root.pid'), String(process.pid));
let buffer = Buffer.alloc(0), sequence = 0;
function send(message) {
  fs.appendFileSync(trace, JSON.stringify({direction:'out', message})+'\n');
  const data = Buffer.from(JSON.stringify(message));
  process.stdout.write(Buffer.concat([Buffer.from('Content-Length: '+data.length+'\r\n\r\n'),data]));
}
function closeInput(afterClose) {
  setInterval(()=>{},1000);
  process.stdin.pause();
  process.stdin.on('error',()=>{});
  const handle = process.stdin._handle;
  if (!handle || typeof handle.close !== 'function') throw new Error('controlled stdin pipe handle missing');
  handle.close(() => {
    fs.appendFileSync(trace, JSON.stringify({direction:'event', event:'stdin_closed'})+'\n');
    afterClose();
  });
}
function handle(message) {
  fs.appendFileSync(trace, JSON.stringify({direction:'in', message})+'\n');
  const reply = result => send({jsonrpc:'2.0',id:message.id,result});
  const notify = method => send({jsonrpc:'2.0',method,params:{task_id:'task.1',sequence:++sequence,...(method==='task/progress'?{phase:'conversion',completed:10,total:100,unit:'percent'}:{reason:'Cancelled.',diagnostics:[]})}});
  switch(message.method) {
    case 'initialize': reply({protocol:{name:'docwen.machine',major:2,minor:0},server:{name:'DocWen',version:'0.24.2'},methods:${JSON.stringify(methods)}, features:{progress:true,cancellation:true},max_concurrent_tasks:1, artifact_bundle_schema:'docwen.artifact_bundle.v3'}); break;
    case 'capability/list': reply({capabilities:[${JSON.stringify(transform)}]});break;
    case 'task/plan': reply({plan_id:'plan.1',capability_id:message.params.capability_id,warnings:[],limitations:[],effective_options:message.params.options,output_shape:${JSON.stringify(transform.output_shape)},requires_confirmation:false}); break;
    case 'task/execute': {
      const accepted = () => {
        reply({task_id:'task.1',state:'accepted'});
        if(phase==='running' || phase==='stdin_closed') notify('task/progress');
      };
      if(phase==='stdin_closed') closeInput(accepted);
      else accepted();
      break;
    }
    case 'task/cancel':
      if(phase==='ignore') break;
      if(phase==='disconnect') { process.exit(0); break; }
      reply({task_id:'task.1',state:'cancellation_requested'});
      if(phase!=='ack_only') notify('task/cancelled');
      break;
    default: throw Error('Unexpected request: '+message.method);
  }
}
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer,chunk]);
  while(true) {
    const end = buffer.indexOf('\r\n\r\n'); if(end<0) return;
    const length = Number(/Content-Length: (\d+)/.exec(buffer.subarray(0,end).toString())[1]);
    if(buffer.length<end+4+length) return;
    const message=JSON.parse(buffer.subarray(end+4,end+4+length));
    buffer=buffer.subarray(end+4+length); handle(message);
  }
});
`;

const roots: string[] = [];

afterEach(async () => {
  try {
    if (state.child && state.child.exitCode === null && state.child.signalCode === null) {
      state.child.kill("SIGKILL");
    }
    await Promise.race([state.closed, delay(2_000)]);
    for (const root of roots) {
      const pid = Number(await readFile(join(root, "root.pid"), "utf8"));
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        try {
          process.kill(pid, 0);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ESRCH") break;
          throw error;
        }
        await delay(20);
      }
      expect(() => process.kill(pid, 0)).toThrow();
    }
    // Windows job termination and executable image release are asynchronous.
    // This is fixture teardown, after the operation/result assertions.
    if (process.platform === "win32") await delay(100);
  } finally {
    state.child = undefined;
    state.closed = Promise.resolve();
    vi.unstubAllEnvs();
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  }
});

async function setup(phase: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "docwen-cancel-boundary-"));
  roots.push(root);
  state.script = join(root, "serve");
  state.trace = join(root, "trace.jsonl");
  state.phase = phase;
  await writeFile(state.script, producer);
  await writeFile(join(root, "mode.txt"), phase);
  vi.stubEnv("DOCWEN_DATA_DIR", root);

  if (process.platform === "win32") {
    state.binary = join(root, "DocWenCLI.exe");
    try {
      await link(process.execPath, state.binary);
    } catch {
      await copyFile(process.execPath, state.binary);
    }
  } else {
    state.binary = join(root, "DocWenCLI");
    await writeFile(state.binary, `#!${process.execPath}\n${producer}`, { mode: 0o700 });
  }
  return root;
}

describe("Gateway tool adapter cancellation with a controlled real subprocess", () => {
  it.each(["accepted", "running", "ack_only", "ignore", "disconnect", "stdin_closed"])(
    "cancels exactly at %s without publication or retained task work",
    async (phase) => {
      const root = await setup(phase);
      const source = join(root, "source.md");
      await writeFile(source, "# Original\n");
      const controller = new AbortController();
      const reached = new Promise<void>((resolve) => {
        state.reached = resolve;
      });
      const definitions = defineDocWenTools(
        ((definition: object) => definition) as never,
      ) as unknown as Array<{
        name: string;
        execute: (params: object, config: object, context: { signal: AbortSignal }) => Promise<unknown>;
      }>;
      const tool = definitions.find((definition) => definition.name === "docwen_number_markdown")!;
      const operation = tool.execute(
        { file: source, operation: "add", outputDir: join(root, "result") },
        { writeTimeoutMs: 30000, writeTools: ["docwen_number_markdown"] },
        { signal: controller.signal },
      );
      await Promise.race([
        reached,
        operation.then((result) => {
          throw new Error(`Ended before boundary: ${JSON.stringify(result)}`);
        }),
      ]);
      const cancelledAt = performance.now();
      controller.abort();
      expect(await operation).toMatchObject({
        status: "failed",
        error: { code: "docwen_machine_cancelled" },
        publication: { state: "not_published" },
      });
      await state.closed;
      expect(performance.now() - cancelledAt).toBeLessThan(10000);
      expect(state.child!.exitCode !== null || state.child!.signalCode !== null).toBe(true);
      expect(await readFile(source, "utf8")).toBe("# Original\n");
      const trace = (await readFile(state.trace, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const requests = trace.filter((row) => row.direction === "in").map((row) => row.message);
      expect(requests.filter((request) => request.method === "task/cancel")).toHaveLength(
        phase === "stdin_closed" ? 0 : 1,
      );
      expect(requests.filter((request) => request.method === "task/execute")).toHaveLength(1);
      const progress = trace.filter(
        (row) => row.direction === "out" && row.message.method === "task/progress",
      );
      expect(progress).toHaveLength(phase === "running" || phase === "stdin_closed" ? 1 : 0);
      if (phase === "stdin_closed") {
        expect(trace.some((row) => row.direction === "event" && row.event === "stdin_closed")).toBe(true);
      }
      const staging = requests.find((request) => request.method === "task/plan").params.output.staging_root
        .path;
      await expect(stat(dirname(staging))).rejects.toMatchObject({ code: "ENOENT" });
    },
    15000,
  );
});
