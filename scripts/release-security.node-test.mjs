import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { EXCEPTION_EXPIRES } from "./audit-policy.mjs";
import { assertAcceptanceTree } from "./release-candidate.mjs";
import {
  assertFreshReleaseAudit,
  auditCandidateLock,
  readCandidateAuditInputs,
} from "./release-security.mjs";

const committedGit = (...args) => execFileSync("git", args, { encoding: "utf8" }).trimEnd();

test("takes audit inputs from the proven Git tree, independent of the worktree", () => {
  const commit = committedGit("rev-parse", "HEAD");
  const tree = committedGit("rev-parse", "HEAD^{tree}");
  const inputs = readCandidateAuditInputs(process.cwd(), commit, tree);
  assert.equal(inputs.files["package-lock.json"].trimEnd(), committedGit("show", "HEAD:package-lock.json"));
  assert.match(inputs.npm, /^\d+\.\d+\.\d+$/u);
  assert.throws(
    () => readCandidateAuditInputs(process.cwd(), commit, "e".repeat(40)),
    /release_security_source_tree_mismatch/u,
  );
  assert.doesNotThrow(() => assertAcceptanceTree(tree, commit));
  assert.throws(() => assertAcceptanceTree("e".repeat(40), commit), /candidate_acceptance_tree_mismatch/u);
});

function withAuditFixture(t, npmResult) {
  const fixture = mkdtempSync(join(tmpdir(), "docwen-audit-fixture-"));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const cli = join(fixture, "npm-fixture.mjs");
  const audit = mkdtempSync(join(fixture, "lock-only-"));
  writeFileSync(
    cli,
    `
      import assert from "node:assert/strict";
      import { readFileSync } from "node:fs";
      assert.equal(process.env.npm_config_registry, "https://registry.npmjs.org");
      assert.equal(process.env.npm_config_ignore_scripts, "true");
      assert.equal(process.env.npm_config_package_lock, "true");
      assert.notEqual(process.env.npm_config_userconfig, process.env.npm_config_globalconfig);
      assert.equal(readFileSync(process.env.npm_config_userconfig, "utf8"), "");
      assert.equal(readFileSync(process.env.npm_config_globalconfig, "utf8"), "");
      assert.equal(readFileSync("package-lock.json", "utf8"), '{"lockfileVersion":3}');
      assert.ok(process.argv.includes("--package-lock-only"));
      if (process.argv.includes("--omit=dev")) process.exit(${npmResult.prod ?? 0});
      assert.ok(process.argv.includes("--include=dev"));
      console.log(${JSON.stringify(npmResult.report)});
      process.exitCode = ${npmResult.dev ?? 0};
    `,
  );
  const files = {
    "package.json": "{}",
    "package-lock.json": '{"lockfileVersion":3}',
  };
  const run = () =>
    auditCandidateLock({ files }, cli, audit, { ...process.env, NPM_CONFIG_IGNORE_SCRIPTS: "false" });
  return { run, audit };
}

const cleanReport = JSON.stringify({
  auditReportVersion: 2,
  vulnerabilities: {},
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } },
});

test("a fresh clean audit uses the staged lock and keeps its bytes", (t) => {
  const { run, audit } = withAuditFixture(t, { report: cleanReport });
  assert.equal(run(), "clean");
  assert.equal(readFileSync(join(audit, "package-lock.json"), "utf8"), '{"lockfileVersion":3}');
});

test("a failed production audit stops reuse", (t) => {
  const { run } = withAuditFixture(t, { prod: 1 });
  assert.throws(run, /release_security_production_audit_failed/u);
});

test("a failed audit service stops reuse", (t) => {
  const { run } = withAuditFixture(t, { report: '{"error":{"code":"E503"}}', dev: 1 });
  assert.throws(run, /release_security_development_audit_failed/u);
});

test("a failed full audit cannot be disguised by a clean report", (t) => {
  const { run } = withAuditFixture(t, { report: cleanReport, dev: 1 });
  assert.throws(run, /release_security_development_audit_failed/u);
});

test("publication refuses a different tree, missing audit, or expired exception", () => {
  const expiry = Date.parse(EXCEPTION_EXPIRES);
  const current = {
    sourceTree: "tree",
    auditedTree: "tree",
    expiry: EXCEPTION_EXPIRES,
    run: "100:1",
    auditedRun: "100:1",
  };
  assert.doesNotThrow(() => assertFreshReleaseAudit(current, expiry - 1));
  assert.doesNotThrow(() => assertFreshReleaseAudit({ ...current, expiry: "clean" }, expiry));
  assert.throws(() => assertFreshReleaseAudit(current, expiry), /release_security_audit_missing/u);
  for (const changes of [{ auditedTree: "other" }, { expiry: "" }, { run: "100:2" }, { run: "101:1" }]) {
    assert.throws(
      () => assertFreshReleaseAudit({ ...current, ...changes }, expiry - 1),
      /release_security_audit_missing/u,
    );
  }
});
