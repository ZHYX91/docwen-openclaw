import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const REGISTRY = "https://registry.npmjs.org";
const VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/iu;
const PACKAGE_NAME = /^(?:@[\w.-]+\/)?[\w.-]+$/u;
const PACKAGE_DIRECTORY = /^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+\/)(.*)$/u;
const SAFE_PATH_SEGMENT = /^(?!\.{1,2}$)[\x20-\x7e]+$/u;
const WINDOWS_UNSAFE_PATH = /[<>:"|?*\\]|[. ]$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;
const TAR_BLOCK_BYTES = 512;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

function reject(reason) {
  throw new Error(`npm_toolchain_audit_rejected:${reason}`);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function fetchRegistry(request, url, options, step) {
  const response = await request(url, {
    ...options,
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(60_000),
  });
  if (!response.ok) reject(`${step}_http_${response.status}`);
  return response;
}

function tarText(header, start, end) {
  return header.toString("utf8", start, end).split("\0", 1)[0];
}

function tarNumber(header, start, end) {
  const value = tarText(header, start, end).trim();
  if (!/^[0-7]+$/u.test(value)) reject("archive_header_invalid");
  return Number.parseInt(value, 8);
}

function readPackageManifests(archive) {
  const tar = gunzipSync(archive, { maxOutputLength: MAX_ARCHIVE_BYTES });
  const manifests = new Map();
  const archivePaths = new Set();
  let offset = 0;
  while (offset + TAR_BLOCK_BYTES <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_BYTES);
    if (header.every((byte) => byte === 0)) break;

    const checksum = header.reduce((sum, byte, index) => sum + (index >= 148 && index < 156 ? 32 : byte), 0);
    if (tarText(header, 257, 263) !== "ustar" || checksum !== tarNumber(header, 148, 156))
      reject("archive_header_invalid");
    const size = tarNumber(header, 124, 136);
    const type = tarText(header, 156, 157);
    const name = tarText(header, 0, 100);
    const prefix = tarText(header, 345, 500);
    const path = (prefix ? `${prefix}/${name}` : name).replace(/\/$/u, "");
    const segments = path.split("/");
    const normalizedPath = path.toLowerCase();
    const start = offset + TAR_BLOCK_BYTES;
    offset = start + Math.ceil(size / TAR_BLOCK_BYTES) * TAR_BLOCK_BYTES;
    if (
      segments[0] !== "package" ||
      segments.some((segment) => !SAFE_PATH_SEGMENT.test(segment) || WINDOWS_UNSAFE_PATH.test(segment)) ||
      archivePaths.has(normalizedPath) ||
      offset > tar.length ||
      (path === "package" && type !== "5") ||
      (!["", "0"].includes(type) && !(type === "5" && size === 0))
    )
      reject("archive_entry_invalid");
    archivePaths.add(normalizedPath);
    if (type === "5") continue;

    const relative = path.slice("package/".length);
    if (relative === "package.json") {
      manifests.set("", JSON.parse(tar.toString("utf8", start, start + size)));
      continue;
    }
    // Only package-root manifests describe installed packages. ESM/CJS subdirectories may have their own.
    const entry = PACKAGE_DIRECTORY.exec(relative);
    if (!entry) continue;
    const [, directory, file] = entry;
    if (!manifests.has(directory)) manifests.set(directory, undefined);
    if (file !== "package.json") continue;
    manifests.set(directory, JSON.parse(tar.toString("utf8", start, start + size)));
  }
  if (
    tar.length % TAR_BLOCK_BYTES !== 0 ||
    tar.length - offset < 2 * TAR_BLOCK_BYTES ||
    tar.subarray(offset).some((byte) => byte !== 0)
  )
    reject("archive_termination_invalid");
  return manifests;
}

function getPackageInventory(archive, version) {
  const manifests = readPackageManifests(archive);
  const root = manifests.get("");
  const bundled = root?.bundleDependencies ?? root?.bundledDependencies;
  if (root?.name !== "npm" || root.version !== version || !Array.isArray(bundled) || bundled.length === 0)
    reject("archive_npm_manifest_invalid");
  for (const name of [...bundled, ...Object.keys(root.dependencies ?? {})]) {
    if (typeof name !== "string" || !PACKAGE_NAME.test(name) || !manifests.has(`node_modules/${name}/`))
      reject("archive_bundle_incomplete");
  }
  const inventory = new Map();
  for (const [directory, manifest] of manifests) {
    if (
      !isRecord(manifest) ||
      typeof manifest.name !== "string" ||
      !PACKAGE_NAME.test(manifest.name) ||
      typeof manifest.version !== "string" ||
      !VERSION.test(manifest.version)
    )
      reject(`archive_package_manifest_invalid:${directory}`);
    if (!inventory.has(manifest.name)) inventory.set(manifest.name, new Set());
    inventory.get(manifest.name).add(manifest.version);
  }
  return Object.fromEntries([...inventory].map(([name, versions]) => [name, [...versions].sort()]));
}

export async function auditNpmDistribution(version, { request = globalThis.fetch, archivePath } = {}) {
  if (typeof version !== "string" || !VERSION.test(version)) reject("npm_version_invalid");
  const tarballUrl = `${REGISTRY}/npm/-/npm-${version}.tgz`;
  const metadata = await fetchRegistry(request, `${REGISTRY}/npm/${version}`, {}, "metadata");
  const manifest = await metadata.json();
  const integrity = manifest?.dist?.integrity;
  if (
    manifest?.name !== "npm" ||
    manifest.version !== version ||
    manifest.dist?.tarball !== tarballUrl ||
    typeof integrity !== "string" ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(integrity)
  )
    reject("metadata_invalid");

  const distribution = await fetchRegistry(request, tarballUrl, {}, "archive");
  const archive = Buffer.from(await distribution.arrayBuffer());
  if (`sha512-${createHash("sha512").update(archive).digest("base64")}` !== integrity)
    reject("archive_integrity_mismatch");
  const inventory = getPackageInventory(archive, version);
  const result = await fetchRegistry(
    request,
    `${REGISTRY}/-/npm/v1/security/advisories/bulk`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(inventory) },
    "advisory",
  );
  const report = await result.json();
  if (!isRecord(report)) reject("advisory_report_invalid");
  const findings = Object.entries(report);
  if (
    findings.some(
      ([name, advisories]) =>
        !Object.hasOwn(inventory, name) || !Array.isArray(advisories) || !advisories.length,
    )
  )
    reject("advisory_report_invalid");
  if (findings.length)
    reject(
      `advisories_found:${findings
        .map(([name]) => name)
        .sort()
        .join(",")}`,
    );
  if (archivePath !== undefined) writeFileSync(archivePath, archive, { flag: "wx" });
  return integrity;
}
