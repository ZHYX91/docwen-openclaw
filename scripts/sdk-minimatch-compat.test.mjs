import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { URL } from "node:url";
import { it } from "vitest";

it("resolves the reviewed matcher for the SDK and lint tools without replacing npm's bundle", () => {
  const from = (name) => createRequire(new URL(`../node_modules/${name}/package.json`, import.meta.url));
  const matcher = (name) => from(name).resolve("minimatch/package.json");
  const sdk = matcher("openclaw");
  for (const name of ["eslint", "@eslint/config-array", "@typescript-eslint/typescript-estree"]) {
    assert.equal(matcher(name), sdk, name);
  }
  assert.equal(JSON.parse(readFileSync(sdk, "utf8")).version, "11.0.12");
  const bundled = matcher("npm");
  assert.notEqual(bundled, sdk);
  const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  const entry = lock.packages["node_modules/npm/node_modules/minimatch"];
  assert.equal(entry.inBundle, true);
  assert.equal(JSON.parse(readFileSync(bundled, "utf8")).version, entry.version);
});
