import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { useChatDeepLink, toSafeMapPath } from "../useChatDeepLink";
import { render } from "./helpers";

describe("toSafeMapPath", () => {
  it("accepts only relative Map links", () => {
    assert.equal(toSafeMapPath("/?lens=food&place=abc"), "/?lens=food&place=abc");
    assert.equal(toSafeMapPath("//evil.test/?x"), null);
    assert.equal(toSafeMapPath("https://evil.test/?x"), null);
    assert.equal(toSafeMapPath("/\\evil.test"), null);
    assert.equal(toSafeMapPath(null), null);
  });
});

describe("useChatDeepLink", () => {
  it("hands the server-built link to the host's navigate", async () => {
    const calls: string[] = [];
    let open: ((s: { deep_link: string | null }) => boolean) | undefined;
    function Probe() {
      open = useChatDeepLink((url) => calls.push(url));
      return null;
    }
    const m = await render(<Probe />);
    assert.equal(open?.({ deep_link: "/?alert=a1" }), true);
    assert.equal(open?.({ deep_link: null }), false);
    assert.deepEqual(calls, ["/?alert=a1"]);
    await m.unmount();
  });
});
