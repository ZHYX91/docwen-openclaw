import assert from "node:assert/strict";
import { DOMParser } from "linkedom";
import { parse, stringify } from "css-what";
import { describe, it } from "vitest";

describe("installed SDK selector dependencies", () => {
  it("keeps literal rule delimiters escaped and rejects raw rule boundaries", () => {
    const selector = ".scope\\{\\} > span";
    assert.equal(stringify(parse(selector)), selector);
    assert.throws(() => parse(".scope }body{color:red}x"));
  });

  it("parses and serializes nested selectors without exhausting the call stack", () => {
    // A bounded 60 KiB selector is enough to expose the prior recursive parser
    // and serializer; no DOM matching or external input is involved here.
    const selector = `${":not(".repeat(10_000)}span${")".repeat(10_000)}`;
    const parsed = parse(selector);
    assert.equal(stringify(parsed), selector);
  });

  it("retains the XML and HTML selectors used by the pinned host", () => {
    const parser = new DOMParser();
    const task = parser.parseFromString(
      "<Task><Settings><Enabled>true</Enabled></Settings><Actions><Exec><Command>node</Command></Exec></Actions></Task>",
      "text/xml",
    );
    assert.equal(task.querySelector("Task > Settings > Enabled").textContent, "true");
    assert.equal(task.querySelector("Actions > Exec > Command").textContent, "node");
    const plist = parser.parseFromString(
      "<plist><dict><key>KeepAlive</key><true/><key>Label</key><string>docwen-fixture</string></dict></plist>",
      "text/xml",
    );
    assert.deepEqual(
      [...plist.querySelectorAll("plist > dict > key")].map((node) => node.textContent),
      ["KeepAlive", "Label"],
    );
    const html = parser.parseFromString(
      '<html><body><article id="main"><p class="body">First</p><p data-name="literal{}">Second</p></article></body></html>',
      "text/html",
    );
    assert.deepEqual(
      [...html.querySelectorAll("article#main > p:not(.missing)")].map((node) => node.textContent),
      ["First", "Second"],
    );
    assert.equal(html.querySelector('p[data-name="literal{}"]').textContent, "Second");
  });
});
