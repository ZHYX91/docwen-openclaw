import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { makeTarball } from "./testing/release-fixtures.mjs";

import { describe, expect, it } from "vitest";

import {
  OPENCLAW_BUILD_VERSION,
  RELEASE_FILES,
  RELEASE_TARBALL_FILENAME,
  assertExternalOutputDirectory,
  clientFiles,
  formatSha256Sums,
  verifyTarballBuffer,
} from "./release-package-lib.mjs";

describe("release tarball verification", () => {
  it("matches npm's actual source checkout inventory before staging the release", () => {
    const [pack] = JSON.parse(
      execFileSync(
        process.execPath,
        [process.env.npm_execpath, "pack", "--dry-run", "--ignore-scripts", "--json"],
        { encoding: "utf8" },
      ),
    );
    // A clean checkout has no dist yet. The release gate verifies every compiled file separately.
    const sourcePaths = (paths) => paths.filter((path) => !path.startsWith("dist/")).sort();
    expect(sourcePaths(pack.files.map((file) => file.path))).toEqual(sourcePaths(RELEASE_FILES));
  }, 15_000);

  it.each(["dependencies", "optionalDependencies"])("rejects external Machine client in %s", (field) => {
    expect(() =>
      verifyTarballBuffer(
        makeTarball({ packageOverrides: { [field]: { "@zhyx91/docwen-machine-client": "0.1.0" } } }),
      ),
    ).toThrow("release_external_client_dependency");
  });

  it.each(["archive", "integrity", "path"])(
    "rejects a changed Machine client %s before extracting it",
    (field) => {
      const root = mkdtempSync(join(tmpdir(), "docwen-client-pin-"));
      try {
        const file = "vendor/zhyx91-docwen-machine-client-0.1.0.tgz";
        mkdirSync(join(root, "vendor"));
        const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
        const entry = lock.packages["node_modules/@zhyx91/docwen-machine-client"];
        if (field === "integrity") entry.integrity = "sha512-invalid";
        if (field === "path") entry.resolved = "file:elsewhere.tgz";
        writeFileSync(join(root, file), field === "archive" ? Buffer.from("different") : readFileSync(file));
        writeFileSync(join(root, "package.json"), readFileSync("package.json"));
        writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
        expect(() => clientFiles(root)).toThrow("client_archive_mismatch");
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it.each(["index.js", "types.d.ts", "LICENSE"])("rejects changed embedded client bytes for %s", (name) => {
    const changed = makeTarball({
      contentsByPath: new Map([["dist/machine-runtime/" + name, Buffer.from("changed")]]),
    });
    expect(() => verifyTarballBuffer(changed)).toThrow("release_client_mismatch");
  });
  it("accepts the exact regular-file package contract", () => {
    const result = verifyTarballBuffer(makeTarball());
    expect([...result.entries.keys()].sort()).toEqual(RELEASE_FILES);
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects a missing canonical package file", () => {
    expect(() => verifyTarballBuffer(makeTarball({ paths: RELEASE_FILES.slice(1) }))).toThrow(
      "release_file_set_mismatch",
    );
  });

  it("rejects unexpected source or cache content", () => {
    expect(() => verifyTarballBuffer(makeTarball({ paths: [...RELEASE_FILES, "src/leak.ts"] }))).toThrow(
      "release_file_set_mismatch",
    );
  });

  it("rejects traversal paths before comparing the allowlist", () => {
    expect(() =>
      verifyTarballBuffer(makeTarball({ replacePath: new Map([["LICENSE", "../outside-license"]]) })),
    ).toThrow("tar_path_unsafe");
  });

  it("rejects links and executable file modes", () => {
    expect(() => verifyTarballBuffer(makeTarball({ typeByPath: new Map([["LICENSE", "2"]]) }))).toThrow(
      "tar_entry_not_regular",
    );
    expect(() => verifyTarballBuffer(makeTarball({ modeByPath: new Map([["LICENSE", 0o755]]) }))).toThrow(
      "tar_mode_invalid",
    );
  });

  it("rejects a package identity or OpenClaw compatibility mutation", () => {
    expect(() => verifyTarballBuffer(makeTarball({ packageOverrides: { version: "2.0.1" } }))).toThrow(
      "release_package_version_invalid",
    );
    expect(() =>
      verifyTarballBuffer(
        makeTarball({
          packageOverrides: {
            openclaw: {
              extensions: ["./dist/index.js"],
              compat: { pluginApi: "*", minGatewayVersion: "2026.10.5" },
              build: {
                openclawVersion: OPENCLAW_BUILD_VERSION,
                pluginSdkVersion: OPENCLAW_BUILD_VERSION,
              },
            },
          },
        }),
      ),
    ).toThrow("release_openclaw_compat_invalid");
  });

  it("formats one stable GNU-style checksum line for the official asset", () => {
    const checksum = "a".repeat(64);
    expect(formatSha256Sums(checksum)).toBe(`${checksum}  ${RELEASE_TARBALL_FILENAME}\n`);
  });

  it.each(["openclawVersion", "pluginSdkVersion"])("rejects stale packaged %s metadata", (field) => {
    const openclaw = {
      extensions: ["./dist/index.js"],
      compat: { pluginApi: "2026.10.5", minGatewayVersion: "2026.10.5" },
      build: { openclawVersion: OPENCLAW_BUILD_VERSION, pluginSdkVersion: OPENCLAW_BUILD_VERSION },
    };
    openclaw.build[field] = "2026.9.5";
    expect(() => verifyTarballBuffer(makeTarball({ packageOverrides: { openclaw } }))).toThrow(
      "release_openclaw_build_invalid",
    );
  });

  it("requires an explicit output directory outside the repository", () => {
    const repository = process.cwd();
    expect(() => assertExternalOutputDirectory(repository, "relative-output")).toThrow(
      "release_output_directory_must_be_absolute",
    );
    expect(() => assertExternalOutputDirectory(repository, join(repository, "release-output"))).toThrow(
      "release_output_directory_inside_repository",
    );
    const external = join(dirname(repository), "openclaw-release-output-not-created");
    expect(assertExternalOutputDirectory(repository, external)).toBe(external);
  });
});
