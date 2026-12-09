import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseSse } from "../sse";
import { collect, controllableStream } from "./helpers";

describe("parseSse", () => {
  it("yields events split across arbitrary chunk boundaries, skipping comments", async () => {
    const s = controllableStream();
    const done = collect(parseSse(s.body));
    s.push(": ping\n\nevent: sta");
    s.push('tus\ndata: {"state":"planning"}\n\nevent: delta\r\ndata: {"text":"সিলেট');
    s.push('"}\r\n\r\n');
    s.close();
    assert.deepEqual(await done, [
      { event: "status", data: { state: "planning" } },
      { event: "delta", data: { text: "সিলেট" } },
    ]);
  });

  it("skips events whose data is not JSON", async () => {
    const s = controllableStream();
    const done = collect(parseSse(s.body));
    s.push("event: delta\ndata: {oops\n\nevent: delta\ndata: {\"text\":\"ok\"}\n\n");
    s.close();
    assert.deepEqual(await done, [{ event: "delta", data: { text: "ok" } }]);
  });
});

it("does not split an event when CRLF straddles two chunks", async () => {
  const s = controllableStream();
  const done = collect(parseSse(s.body));
  s.push('event: delta\r\ndata: {"text":"a"}\r');
  s.push('\n\r\n');
  s.close();
  assert.deepEqual(await done, [{ event: "delta", data: { text: "a" } }]);
});
