import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { RELEASE_WORKFLOW_PATH } from "./release-candidate.mjs";
import { RELEASE_TARBALL_FILENAME } from "./release-package-lib.mjs";

const workflow = parse(readFileSync(RELEASE_WORKFLOW_PATH, "utf8"));
const jobs = workflow.jobs;
const downloads = (job) => job.steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
const commands = (job) => job.steps.filter((step) => step.run);
const runs = (command) => (step) =>
  step.run.split("\n").some((line) => line.trim() === command || line.trim().startsWith(command + " "));
const buildArtifact = "${{ needs.build-release.outputs.artifact_id }}";
const coreArtifact = "${{ needs.resolve-docwen.outputs.artifact_id }}";

describe("release workflow", () => {
  it("runs source Gateway checks with fixed Windows and Linux Core archives", () => {
    const source = parse(readFileSync(".github/workflows/gateway-source.yml", "utf8")).jobs["gateway-source"];
    expect(source.strategy.matrix.os).toContain('["ubuntu-24.04","windows-latest"]');
    const checks = commands(source).filter((step) => step.run.includes("npm run test:gateway-source"));
    expect(checks.map((step) => step.if).sort()).toEqual(["runner.os == 'Linux'", "runner.os == 'Windows'"]);
    const windows = checks.find((step) => step.shell === "pwsh");
    expect(windows.run).toContain("DocWen-windows-x64.zip");
    expect(windows.run).toMatch(
      /Get-FileHash -LiteralPath \$archive -Algorithm SHA256.* -ne "[0-9a-f]{64}"/u,
    );
    expect(windows.run).toContain("$cli.Count -ne 1");
  });

  it("uses the current numeric version for the asset and documents a reusable installation example", () => {
    const { version } = JSON.parse(readFileSync("package.json", "utf8"));
    const readme = readFileSync("README.md", "utf8");
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
    expect(workflow.on.workflow_dispatch.inputs.mode.options).toEqual(["candidate", "verify", "publish"]);
    expect(parse(readFileSync(".github/workflows/ci.yml", "utf8")).on).toHaveProperty("workflow_dispatch");
    expect(RELEASE_TARBALL_FILENAME).toBe(`openclaw-docwen-${version}.tgz`);
    expect(readme).toContain("openclaw-docwen-X.Y.Z.tgz");
    expect(readme).not.toMatch(/openclaw-docwen-v?\d+\.\d+\.\d+\.tgz/u);
  });

  it("passes the selected artifact IDs to each consumer and verifies every download", () => {
    const expected = {
      "build-release": ["${{ inputs.candidate_artifact_id }}"],
      "resolve-docwen": [buildArtifact],
      "packaged-docwen": [buildArtifact, coreArtifact],
      "verify-release": [buildArtifact, coreArtifact],
      publish: [buildArtifact],
      "post-verify": [buildArtifact],
    };
    for (const [name, job] of Object.entries(jobs)) {
      const steps = downloads(job);
      expect(steps.map((step) => step.with["artifact-ids"]).sort(), name).toEqual(
        (expected[name] ?? []).toSorted(),
      );
      for (const step of steps) expect(step.with["digest-mismatch"], name).toBe("error");
      for (const step of job.steps.filter((step) => step.uses))
        expect(step.uses, name).toMatch(/@[0-9a-f]{40}$/u);
    }
    expect(Object.keys(jobs)).toEqual(expect.arrayContaining(Object.keys(expected)));
  });

  it("runs source and packaged checks before handing a candidate to publication", () => {
    const buildSteps = commands(jobs["build-release"]);
    expect(buildSteps.find(runs("npm run check:source"))?.if).toBe("inputs.candidate_artifact_id == ''");
    expect(buildSteps.find(runs("node scripts/release-candidate.mjs artifact"))?.if).toBe(
      "inputs.candidate_artifact_id != ''",
    );
    const reuse = buildSteps.findIndex(runs("node scripts/release-candidate.mjs verify"));
    const freshAudit = buildSteps.findIndex(runs("node scripts/release-security.mjs retained"));
    expect(freshAudit).toBeGreaterThan(reuse);
    expect(buildSteps[freshAudit].if).toBe("inputs.candidate_artifact_id != ''");
    expect(buildSteps[freshAudit].env).toEqual({
      SOURCE_COMMIT: "${{ steps.reuse.outputs.source_commit }}",
      SOURCE_TREE: "${{ steps.reuse.outputs.source_tree }}",
    });
    const setup = jobs["packaged-docwen"].steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(setup.with.ref).toBe("${{ needs.build-release.outputs.source_commit }}");
    expect(jobs["resolve-docwen"].if).toBe("inputs.mode != 'candidate' && inputs.mode != 'publish'");
    expect(
      commands(jobs["resolve-docwen"]).some((step) =>
        step.run.includes("scripts/fetch-docwen-release.mjs resolve"),
      ),
    ).toBe(true);
    const packaged = commands(jobs["packaged-docwen"]);
    expect(packaged.some(runs("node scripts/fetch-docwen-release.mjs fetch"))).toBe(true);
    const accepting = packaged.filter(runs("npm run acceptance:docwen-package"));
    expect(accepting.map((step) => step.if).sort()).toEqual([
      "runner.os == 'Linux'",
      "runner.os == 'Windows'",
    ]);
    for (const step of accepting) {
      expect(step.run).toContain("DOCWEN_PLUGIN_CANDIDATE_DIR");
      expect(step.run).toContain(
        step.shell === "pwsh" ? "Get-FileHash -LiteralPath $binary.FullName" : 'sha256sum -- "$binary"',
      );
      expect(step.run).not.toContain("$record.asset.sha256");
    }
    const windows = packaged.filter(runs("python scripts/verify-gateway-roundtrip.py"));
    expect(windows).toEqual(accepting.filter((step) => step.if === "runner.os == 'Windows'"));
    expect(windows[0].run).toContain(
      'npm run acceptance:docwen-package\nif ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\npython scripts/verify-gateway-roundtrip.py "$env:DOCWEN_PLUGIN_CANDIDATE_DIR" "$env:DOCWEN_TEST_BINARY" "$env:DOCWEN_TEST_VERSION"',
    );
    const gateway = packaged.filter(runs("python3 scripts/verify-gateway-roundtrip.py"));
    expect(gateway).toEqual(accepting.filter((step) => step.if === "runner.os == 'Linux'"));
    expect(gateway[0].run).toMatch(
      /npm run acceptance:docwen-package\n\s*python3 scripts\/verify-gateway-roundtrip\.py/u,
    );
    expect(gateway[0].run).toContain(
      '"$DOCWEN_PLUGIN_CANDIDATE_DIR" "$DOCWEN_TEST_BINARY" "$DOCWEN_TEST_VERSION"',
    );
    expect(jobs["verify-release"].needs.toSorted()).toEqual([
      "build-release",
      "packaged-docwen",
      "resolve-docwen",
    ]);
  });

  it("resumes a draft only when needed and independently reads back the published bytes", () => {
    const publish = jobs.publish;
    expect(publish.needs).toEqual(["build-release"]);
    expect(publish.if).toContain("inputs.mode == 'publish' && needs.build-release.result == 'success'");
    expect(publish.if).toContain(
      "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)",
    );
    expect(publish.env.AUDITED_SOURCE_TREE).toBe("${{ needs.build-release.outputs.source_tree }}");
    expect(publish.env.RELEASE_AUDIT_EXPIRY).toBe("${{ needs.build-release.outputs.audit_expiry }}");
    expect(publish.env.RELEASE_AUDIT_RUN).toBe("${{ needs.build-release.outputs.audit_run }}");
    const publishing = commands(publish);
    expect(publishing.find(runs("node scripts/publish-release.mjs inspect publication"))?.id).toBe(
      "release_state",
    );
    expect(publishing.find(runs("node scripts/publish-release.mjs publish publication"))?.if).toBe(
      "steps.release_state.outputs.decision != 'noop'",
    );
    expect(publishing.some(runs("gh release download"))).toBe(false);
    const after = jobs["post-verify"];
    expect(after.needs).toContain("publish");
    const readback = commands(after).filter(runs("gh release download"));
    expect(readback).toHaveLength(1);
    expect(runs("gh attestation verify")(readback[0])).toBe(true);
    expect(readback[0].run).toContain(`--signer-workflow "$GITHUB_REPOSITORY/${RELEASE_WORKFLOW_PATH}"`);
    expect(readback[0].run).toContain("--source-digest");
    for (const job of Object.values(jobs))
      for (const step of commands(job)) expect(step.run).not.toContain("--clobber");
  });

  it("uses the publish job token after checking the candidate", () => {
    const { publish } = jobs;
    const inspect = publish.steps.findIndex((step) => step.id === "release_state");
    const write = publish.steps.findIndex(
      (step) => step.run && runs("node scripts/publish-release.mjs publish publication")(step),
    );
    expect(inspect).toBeGreaterThanOrEqual(0);
    expect(write).toBeGreaterThan(inspect);
    expect(publish.steps[write].env).toEqual({ GH_TOKEN: "${{ github.token }}" });
    expect(Object.values(jobs).filter((job) => job.permissions?.contents === "write")).toEqual([publish]);
  });

  it("uses an audited distribution before npm install and disables host npm cache discovery", () => {
    for (const name of ["build-release", "packaged-docwen"]) {
      const steps = commands(jobs[name]);
      const mode = name === "build-release" ? "source" : "toolchain";
      const toolchain = steps.findIndex(runs(`node scripts/release-security.mjs ${mode}`));
      const install = steps.findIndex(runs("npm ci"));
      expect(toolchain, name).toBeGreaterThanOrEqual(0);
      expect(install, name).toBeGreaterThan(toolchain);
    }
    for (const job of Object.values(jobs)) {
      for (const { with: inputs } of job.steps.filter((step) =>
        step.uses?.startsWith("actions/setup-node@"),
      )) {
        expect(inputs["package-manager-cache"]).toBe(false);
      }
    }
  });
});
