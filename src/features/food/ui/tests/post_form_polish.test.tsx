// The post and reply forms: visible labels, a message for each field, and a Send bar that stays in reach.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  button, cleanUp, errorOf, failure, fakeApi, feed, field, fill, has, lacks, mount, openThread, post, POSTS, press, reply, thread,
} from "./helpers";

afterEach(cleanUp);

const LIST = `GET ${POSTS}`;
const CREATE = `POST ${POSTS}`;

async function compose(create: object | Response = {}) {
  const api = fakeApi({ [LIST]: feed([post(1)]), [CREATE]: create });
  const { container, rerender } = await mount(api);
  await press(container, /^Community/);
  await press(container, "Write a post");
  return { api, container, rerender };
}

/** The label that a sighted guest reads, not only an aria-label. */
function visibleLabel(root: Element, name: string) {
  const el = field(root, name);
  assert.equal(el.labels?.[0]?.textContent, name);
  assert.notEqual(el.getAttribute("placeholder"), name);
}

describe("the post form", () => {
  it("AUD-091 labels every field, the place search included", async () => {
    const { container } = await compose();
    for (const name of ["Title", "Details (optional)", "Your name (optional)"]) visibleLabel(container, name);
    await press(container, "Tag a place (optional)");
    visibleLabel(container, "Search places in this district");
  });

  it("AUD-092 names what is wrong under the field that is wrong, and goes to the first one", async () => {
    const { api, container, rerender } = await compose();
    await fill(container, "Your name (optional)", "N");

    await press(container, "Post");

    assert.equal(api.calls(CREATE).length, 0);
    const title = field(container, "Title");
    assert.equal(errorOf(title), "Give your post a title of at least 5 characters.");
    assert.equal(errorOf(field(container, "Your name (optional)")), "Your name needs at least 2 characters, or leave it empty.");
    assert.equal(errorOf(field(container, "Details (optional)")), "");
    assert.equal(document.activeElement, title);
    lacks(container, "a reply cannot be empty");

    await rerender({ language: "bn" });
    assert.equal(errorOf(field(container, "শিরোনাম")), "অন্তত ৫ অক্ষরের একটি শিরোনাম দিন।");
  });

  it("AUD-092 points at the field that holds a refused link", async () => {
    const { container } = await compose();
    await fill(container, "Title", "Is it open late?");
    await fill(container, "Details (optional)", "See http://example.com");

    await press(container, "Post");

    assert.match(errorOf(field(container, "Details (optional)")), /^Only https:\/\/ links/);
    assert.equal(errorOf(field(container, "Title")), "");
    assert.equal(document.activeElement, field(container, "Details (optional)"));
  });

  it("AUD-092 asks for the reply's text, and says nothing once it was sent", async () => {
    const shown = post(1);
    const path = `POST ${POSTS}/${shown.id}/replies`;
    const api = fakeApi({
      [LIST]: feed([shown]), [`GET ${POSTS}/${shown.id}`]: thread(shown), [path]: { reply: reply(9, { is_mine: true }) },
    });
    const { container } = await mount(api);
    await openThread(container);
    visibleLabel(container, "Your reply");

    await press(container, "Reply");
    assert.equal(errorOf(field(container, "Your reply")), "Write your reply before sending.");
    assert.equal(document.activeElement, field(container, "Your reply"));

    await fill(container, "Your reply", "Try this one");
    await press(container, "Reply");
    assert.equal(api.calls(path).length, 1);
    lacks(container, "Write your reply before sending.");
  });

  it("AUD-179 keeps Post in a bar at the bottom, and Cancel beside Save when editing", async () => {
    const { container } = await compose();
    assert.ok(button(container, "Post").closest(".sticky.bottom-0"));

    const inTenMinutes = new Date(Date.now() + 6 * 3_600_000 + 600_000).toISOString().replace("Z", "+06:00");
    const mine = post(1, { is_mine: true, editable_until: inTenMinutes });
    const api = fakeApi({ [LIST]: feed([mine]), [`GET ${POSTS}/${mine.id}`]: thread(mine) });
    const other = await mount(api, { districtId: "BD6091" });
    await openThread(other.container);
    await press(other.container.querySelector("article")!, "Edit");
    const bar = button(other.container, "Save").closest(".sticky.bottom-0")!;
    assert.ok(bar.contains(button(other.container, "Cancel")));
  });

  it("AUD-096 says that posting is paused and the new post's draft is kept", async () => {
    const { container } = await compose(failure(503, "COMMUNITY_UNAVAILABLE"));
    await fill(container, "Title", "Is it open late?");

    await press(container, "Post");

    has(container, "Posting is paused at the moment. Please try again later. Your draft is saved.");
  });
});
