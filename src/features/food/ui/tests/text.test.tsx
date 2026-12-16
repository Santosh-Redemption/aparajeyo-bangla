// Seam S11: guests' text (spec C-15 c7).
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanUp, fakeApi, feed, has, mount, openThread, post, POSTS, thread } from "./helpers";

afterEach(cleanUp);

async function showBody(body: string) {
  const shown = post(1, { type: "request", body });
  const api = fakeApi({ [`GET ${POSTS}`]: feed([shown]), [`GET ${POSTS}/${shown.id}`]: thread(shown) });
  const { container } = await mount(api);
  await openThread(container);
  return container;
}

const links = (root: Element) => [...root.querySelectorAll("a")];

describe("text", () => {
  it("c7 is never parsed as HTML", async () => {
    const body = '<img src=x onerror="alert(1)"> <a href="https://evil.example">click</a> <b>bold</b>';
    const container = await showBody(body);
    has(container, body);
    assert.equal(container.querySelectorAll("img, b, a").length, 0);
  });

  it("c7 only allowed links become links, with the domain visible", async () => {
    const container = await showBody(
      "Page: https://www.facebook.com/nadia.cakes, chat (https://wa.me/8801700000000). "
      + "Not http://facebook.com/a https://facebook.com.evil.com/b https://evil.example/c javascript:alert(1) "
      + "https://facebook.com/l.php?u=https://evil.example https://user@facebook.com/d",
    );
    assert.deepEqual(links(container).map((a) => a.getAttribute("href")), [
      "https://www.facebook.com/nadia.cakes", "https://wa.me/8801700000000",
    ]);
    for (const a of links(container)) {
      assert.deepEqual(a.getAttribute("rel")!.split(" ").sort(), ["nofollow", "noopener", "noreferrer", "ugc"]);
      assert.equal(a.getAttribute("target"), "_blank");
      assert.ok(a.textContent!.includes(new URL(a.href).host));
    }
    has(container, "nadia.cakes, chat (https://wa.me/8801700000000). Not http://facebook.com/a https://facebook.com.evil.com/b");
  });
});
