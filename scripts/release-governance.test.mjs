import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { RELEASE_TARBALL_FILENAME } from "./release-package-lib.mjs";

const workflow = parse(readFileSync(".github/workflows/release.yml", "utf8"));
const jobs = workflow.jobs;
const downloads = (job) => job.steps.filter((step) => step.uses?.startsWith("actions/download-artifact@"));
const commands = (job) => job.steps.filter((step) => step.run);
const runs = (command) => (step) =>
  step.run.split("\n").some((line) => line.trim() === command || line.trim().startsWith(command + " "));
const buildArtifact = "${{ needs.build-release.outputs.artifact_id }}";
const coreArtifact = "${{ needs.resolve-docwen.outputs.artifact_id }}";
const publication =
  "${{ needs.verify-release.outputs.artifact_id || needs.build-release.outputs.artifact_id }}";

describe("release workflow", () => {
  it("uses the current numeric version for the asset and documents a reusable installation example", () => {
    const { version } = JSON.parse(readFileSync("package.json", "utf8"));
    const readme = readFileSync("README.md", "utf8");
    expect(workflow.on.push.tags).toEqual(["[0-9]*.[0-9]*.[0-9]*"]);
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
      publish: [publication],
      "post-verify": [publication],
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
    expect(publish.needs.toSorted()).toEqual(["build-release", "verify-release"]);
    expect(publish.if).toContain("github.event_name == 'push' && needs.verify-release.result == 'success'");
    expect(publish.if).toContain("inputs.mode == 'publish' && needs.verify-release.result == 'skipped'");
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
    expect(readback[0].run).toContain("--source-digest");
    for (const job of Object.values(jobs))
      for (const step of commands(job)) expect(step.run).not.toContain("--clobber");
  });
});
