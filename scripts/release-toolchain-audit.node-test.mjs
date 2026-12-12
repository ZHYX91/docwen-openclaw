import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { auditNpmDistribution } from "./release-toolchain-audit.mjs";

const { Response } = globalThis;
const VERSION = "11.17.0";
const ROOT = "https://registry.npmjs.org";
const TARBALL_URL = `${ROOT}/npm/-/npm-${VERSION}.tgz`;
const npmFiles = [
  ["package/package.json", { name: "npm", version: VERSION, bundleDependencies: ["@test/tool"] }],
  ["package/node_modules/@test/tool/package.json", { name: "@test/tool", version: "1.2.3" }],
  ["package/node_modules/@test/tool/dist/package.json", { type: "commonjs" }],
  ["package/node_modules/@test/tool/node_modules/check/package.json", { name: "check", version: "1.0.0" }],
  ["package/node_modules/check/package.json", { name: "check", version: "2.0.0" }],
];

function makeArchive(files) {
  const blocks = [];
  for (const [path, manifest, type = "0"] of files) {
    const header = Buffer.alloc(512);
    const content = Buffer.from(JSON.stringify(manifest));
    header.write(path);
    header.write(content.length.toString(8).padStart(11, "0"), 124);
    header.write("        ", 148);
    header.write(type, 156);
    header.write("ustar\x0000", 257);
    header.write(
      header
        .reduce((sum, byte) => sum + byte, 0)
        .toString(8)
        .padStart(6, "0"),
      148,
    );
    const paddedContent = Buffer.alloc(Math.ceil(content.length / 512) * 512);
    content.copy(paddedContent);
    blocks.push(header, paddedContent);
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

function mockRegistry({ files = npmFiles, report = {}, invalidDigest = false, advisoryStatus = 200 } = {}) {
  const archive = makeArchive(files);
  const digest = createHash("sha512")
    .update(invalidDigest ? Buffer.alloc(1) : archive)
    .digest("base64");
  const integrity = `sha512-${digest}`;
  const requests = [];
  const request = async (url, options) => {
    requests.push({ url, options });
    if (url === `${ROOT}/npm/${VERSION}`)
      return Response.json({ name: "npm", version: VERSION, dist: { integrity, tarball: TARBALL_URL } });
    if (url === TARBALL_URL) return new Response(archive);
    assert.equal(url, `${ROOT}/-/npm/v1/security/advisories/bulk`);
    return Response.json(report, { status: advisoryStatus });
  };
  return { archive, integrity, request, requests };
}

function temporaryArchive(t) {
  const directory = mkdtempSync(join(tmpdir(), "docwen-npm-audit-"));
  const path = join(directory, "npm.tgz");
  t.after(() => {
    rmSync(path, { force: true });
    rmdirSync(directory);
  });
  return path;
}

test("audits the CLI and every installed package version before exporting the verified archive", async (t) => {
  const { archive, integrity, request, requests } = mockRegistry();
  const archivePath = temporaryArchive(t);
  assert.equal(await auditNpmDistribution(VERSION, { request, archivePath }), integrity);
  assert.deepEqual(readFileSync(archivePath), archive);
  assert.equal(requests.length, 3);
  assert.ok(requests.every(({ options }) => options.redirect === "error"));
  assert.equal(requests[2].options.method, "POST");
  assert.deepEqual(JSON.parse(requests[2].options.body), {
    npm: [VERSION],
    "@test/tool": ["1.2.3"],
    check: ["1.0.0", "2.0.0"],
  });
  await assert.rejects(auditNpmDistribution(VERSION, { request, archivePath }), { code: "EEXIST" });
});

test("rejects any advisory and leaves no archive to execute", async (t) => {
  const { request } = mockRegistry({ report: { check: [{ severity: "low" }] } });
  const archivePath = temporaryArchive(t);
  await assert.rejects(auditNpmDistribution(VERSION, { request, archivePath }), /advisories_found:check/u);
  assert.equal(existsSync(archivePath), false);
});

test("rejects corrupt digests and incomplete inventories before calling the advisory service", async () => {
  const invalidDigest = mockRegistry({ invalidDigest: true });
  await assert.rejects(auditNpmDistribution(VERSION, invalidDigest), /archive_integrity_mismatch/u);
  assert.equal(invalidDigest.requests.length, 2);

  const missingPackage = mockRegistry({ files: [npmFiles[0], npmFiles[4]] });
  await assert.rejects(auditNpmDistribution(VERSION, missingPackage), /archive_bundle_incomplete/u);
  assert.equal(missingPackage.requests.length, 2);

  const missingNestedManifest = mockRegistry({
    files: [...npmFiles, ["package/node_modules/@test/tool/node_modules/untracked/file.js", "content"]],
  });
  await assert.rejects(
    auditNpmDistribution(VERSION, missingNestedManifest),
    /archive_package_manifest_invalid/u,
  );
});

test("rejects archive entries unsafe for extraction in Windows or Linux", async () => {
  for (const entry of [
    ["package/../outside", {}],
    ["package/link", {}, "2"],
    ["package/bin/nul.js", {}],
    ["package/file:stream", {}],
    ["package/PACKAGE.json", {}],
  ]) {
    const registry = mockRegistry({ files: [...npmFiles, entry] });
    await assert.rejects(auditNpmDistribution(VERSION, registry), /archive_entry_invalid/u);
    assert.equal(registry.requests.length, 2);
  }
});

test("rejects unavailable or malformed advisory reports", async () => {
  await assert.rejects(
    auditNpmDistribution(VERSION, mockRegistry({ advisoryStatus: 503 })),
    /advisory_http_503/u,
  );
  for (const report of [null, [], { error: "backend unavailable" }, { check: [] }]) {
    await assert.rejects(auditNpmDistribution(VERSION, mockRegistry({ report })), /advisory_report_invalid/u);
  }
});
