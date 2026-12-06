import { spawnSync } from "node:child_process";
import console from "node:console";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { EXCEPTION_EXPIRES } from "./audit-policy.mjs";
import { runDevelopmentAudit } from "./development-audit.mjs";
import { auditNpmDistribution } from "./release-toolchain-audit.mjs";

function git(repo, args) {
  const result = spawnSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error("release_security_source_unavailable");
  return result.stdout;
}

function npmVersion(manifest) {
  const match = /^npm@(\d+\.\d+\.\d+)$/u.exec(JSON.parse(manifest).packageManager ?? "");
  if (!match) throw new Error("release_security_npm_version_invalid");
  return match[1];
}

export function readCandidateAuditInputs(repo, commit, tree) {
  const sha = /^[0-9a-f]{40}$/u;
  if (
    !sha.test(commit ?? "") ||
    !sha.test(tree ?? "") ||
    git(repo, ["rev-parse", `${commit}^{tree}`]).trim() !== tree
  )
    throw new Error("release_security_source_tree_mismatch");
  const files = Object.fromEntries(
    [".node-version", "package.json", "package-lock.json"].map((name) => [
      name,
      git(repo, ["show", `${commit}:${name}`]),
    ]),
  );
  return { files, nodeVersion: files[".node-version"].trim(), npm: npmVersion(files["package.json"]) };
}

function runNpm(cli, args, cwd, env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env,
    stdio: "inherit",
    timeout: 180_000,
    windowsHide: true,
  }).status;
}

export function auditCandidateLock({ files }, cli, directory, environment) {
  for (const name of ["package.json", "package-lock.json"]) {
    writeFileSync(join(directory, name), files[name], { flag: "wx" });
  }
  const userConfig = join(directory, "empty-user.npmrc");
  const globalConfig = join(directory, "empty-global.npmrc");
  writeFileSync(userConfig, "", { flag: "wx" });
  writeFileSync(globalConfig, "", { flag: "wx" });
  const env = Object.fromEntries(
    Object.entries(environment).filter(([name]) => !/^npm_config_/iu.test(name)),
  );
  Object.assign(env, {
    npm_config_registry: "https://registry.npmjs.org",
    npm_config_userconfig: userConfig,
    npm_config_globalconfig: globalConfig,
    npm_config_package_lock: "true",
    npm_config_ignore_scripts: "true",
  });
  if (runNpm(cli, ["audit", "--omit=dev", "--audit-level=high", "--package-lock-only"], directory, env) !== 0)
    throw new Error("release_security_production_audit_failed");
  const result = runDevelopmentAudit(directory, cli, env, { lockOnly: true });
  if (result.status !== 0) throw new Error("release_security_development_audit_failed");
  return result.assessment.accepted === 0 ? "clean" : EXCEPTION_EXPIRES;
}

export function assertFreshReleaseAudit(
  { sourceTree, auditedTree, expiry, run, auditedRun },
  now = Date.now(),
) {
  if (
    sourceTree !== auditedTree ||
    !/^\d+:\d+$/u.test(run ?? "") ||
    run !== auditedRun ||
    (expiry !== "clean" &&
      (expiry !== EXCEPTION_EXPIRES || !Number.isFinite(now) || now >= Date.parse(expiry)))
  ) {
    throw new Error("release_security_audit_missing_or_expired");
  }
}

async function installNpm(version, directory) {
  const archive = join(directory, "npm.tgz");
  const integrity = await auditNpmDistribution(version, { archivePath: archive });
  const unpack = spawnSync("tar", ["-xzf", archive, "-C", directory], { stdio: "inherit" });
  if (unpack.status !== 0) throw new Error("release_security_npm_unpack_failed");
  console.log(JSON.stringify({ releaseNpm: version, integrity }));
  return join(directory, "package", "bin");
}

async function main() {
  const [mode, commit, tree] = process.argv.slice(2);
  const { RUNNER_TEMP, GITHUB_PATH, GITHUB_OUTPUT, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT } = process.env;
  const repo = process.cwd();
  const nodeVersion = readFileSync(join(repo, ".node-version"), "utf8").trim();
  if (nodeVersion !== process.versions.node) throw new Error("release_security_node_version_mismatch");
  if (["source", "toolchain"].includes(mode) && process.argv.length === 3) {
    const manifest = readFileSync(join(repo, "package.json"), "utf8");
    const version = npmVersion(manifest);
    const dir = mkdtempSync(join(RUNNER_TEMP, "docwen-release-npm-"));
    const bin = await installNpm(version, dir);
    if (mode === "source") {
      const files = {
        "package.json": manifest,
        "package-lock.json": readFileSync(join(repo, "package-lock.json"), "utf8"),
      };
      const audit = mkdtempSync(join(RUNNER_TEMP, "docwen-source-audit-"));
      try {
        auditCandidateLock({ files }, join(bin, "npm-cli.js"), audit, process.env);
      } finally {
        rmSync(audit, { recursive: true, force: true });
      }
    }
    const commands = join(dir, "commands");
    mkdirSync(commands);
    writeFileSync(
      join(commands, "npm"),
      '#!/bin/sh\nexec node "$(dirname "$0")/../package/bin/npm-cli.js" "$@"\n',
      { mode: 0o755 },
    );
    writeFileSync(join(commands, "npm.cmd"), '@node "%~dp0..\\package\\bin\\npm-cli.js" %*\r\n');
    appendFileSync(GITHUB_PATH, `${commands}\n`);
    return;
  }
  if (mode !== "retained" || process.argv.length !== 5) throw new Error("release_security_command_invalid");
  const candidate = readCandidateAuditInputs(repo, commit, tree);
  if (candidate.nodeVersion !== nodeVersion) throw new Error("release_security_candidate_node_mismatch");
  const dir = mkdtempSync(join(RUNNER_TEMP, "docwen-candidate-audit-"));
  try {
    const bin = await installNpm(candidate.npm, dir);
    const expiry = auditCandidateLock(candidate, join(bin, "npm-cli.js"), dir, process.env);
    appendFileSync(
      GITHUB_OUTPUT,
      `audit_expiry=${expiry}\naudit_run=${GITHUB_RUN_ID}:${GITHUB_RUN_ATTEMPT}\n`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
