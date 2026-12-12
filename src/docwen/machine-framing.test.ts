import { describe, expect, it } from "vitest";

import { encodeMachineFrame, decode } from "./test-fixtures.js";

describe("DocWen Machine Protocol framing", async () => {
  it("rejects high-bit header aliases instead of masking them to ASCII", async () => {
    const frame = Buffer.from("Content-Length: 2\r\n\r\n{}", "ascii");
    frame[0] = 0xc3; // ASCII decoding used to turn this byte into C.
    await expect(decode([frame])).rejects.toMatchObject({ code: "invalid_frame_header" });
  });

  it.each([
    [Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]), "invalid_unicode"],
    [Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("{}")]), "invalid_frame_payload"],
  ])("rejects malformed UTF-8 and a leading BOM", async (body, code) => {
    const frame = Buffer.concat([Buffer.from("Content-Length: " + body.length + "\r\n\r\n", "ascii"), body]);
    await expect(decode([frame])).rejects.toMatchObject({ code });
  });

  it("preserves multibyte characters split at every byte boundary", async () => {
    const message = { text: "中文🙂" };
    const frame = encodeMachineFrame(message);
    const decoded = await decode([...frame].map((byte) => Buffer.from([byte])));
    expect(decoded).toEqual([message]);
  });
  it("uses UTF-8 byte length and handles arbitrarily chunked frames", async () => {
    const frame = encodeMachineFrame({ jsonrpc: "2.0", id: "中文", method: "capability/list", params: {} });
    const messages = await decode([frame.subarray(0, 7), frame.subarray(7)]);
    expect(messages).toEqual([{ jsonrpc: "2.0", id: "中文", method: "capability/list", params: {} }]);
  });

  it("decodes a fragmented large body and the next header across the same chunk", async () => {
    const value = { text: "中".repeat(400_000) };
    const frame = encodeMachineFrame(value);
    const tail = encodeMachineFrame({ final: true });
    const messages = [];
    for (let offset = 0; offset < frame.length - 128; offset += 8192) {
      messages.push(frame.subarray(offset, Math.min(offset + 8192, frame.length - 128)));
    }
    messages.push(Buffer.concat([frame.subarray(-128), tail.subarray(0, 5)]), tail.subarray(5));
    expect(await decode(messages)).toEqual([value, { final: true }]);
  });
  it("decodes adjacent frames without losing boundaries", async () => {
    expect(
      await decode([Buffer.concat([encodeMachineFrame({ id: 1 }), encodeMachineFrame({ id: 2 })])]),
    ).toEqual([{ id: 1 }, { id: 2 }]);
  });
  it.each([
    ["Content-Length: 2\n\n{}", "invalid_frame_header"],
    ["Content-Length: 2\r\nX: 1\r\n\r\n{}", "invalid_frame_header"],
    ["Content-Length: 2\r\n\r\n[]", "invalid_frame_payload"],
    ["Content-Length: 3\r\n\r\n{}", "frame_length_mismatch"],
  ])("rejects malformed or truncated %s", async (frame, code) => {
    await expect(decode([Buffer.from(frame)])).rejects.toMatchObject({ code });
  });
});
