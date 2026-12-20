// Seam S11: one thread (spec C-15).
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { CommunityPost, CommunityReply, CreateCommunityReplyInput } from "../../types";
import {
  button, buttons, check, cleanUp, erased, failure, fakeApi, feed, field, fill, findButton, has, lacks, mount, openThread, post, POSTS, press,
  REPLIES, reply, type Sent, thread,
} from "./helpers";

afterEach(cleanUp);

const LIST = `GET ${POSTS}`;
const threadOf = (shown: { id: string }) => `GET ${POSTS}/${shown.id}`;

describe("where the reader was", () => {
  it("c2 the open thread, the filters and the scroll position survive an unmount", async () => {
    const posts = [post(1, { type: "request" }), post(2, { type: "request" })];
    const api = fakeApi({ [LIST]: feed(posts), [threadOf(posts[0]!)]: thread(posts[0]!, [reply(1)]) });
    // The host's panel scrolls; the community has no scroll area of its own.
    const panel = document.createElement("div");
    panel.style.overflowY = "auto";
    document.body.appendChild(panel);
    const first = await mount(api, {}, panel);
    await press(first.container, /^Community/);
    await press(first.container, "Filter");
    await press(first.container, "Request");
    panel.scrollTop = 480;
    await press(first.container, /Post number 1/);
    has(first.container, "Reply number 1");
    panel.scrollTop = 120;
    await first.unmount();
    panel.scrollTop = 0;

    const { container } = await mount(api, {}, panel);
    has(container, "Reply number 1");
    assert.equal(panel.scrollTop, 120);
    await press(container, "Back");
    assert.equal(panel.scrollTop, 480);
    assert.equal(api.calls(LIST).at(-1)!.query.type, "request");
    panel.remove();
  });
});

/** A district with one post, its thread, and whatever else the test answers. */
async function open(shown: CommunityPost, replies: CommunityReply[] = [], more: Parameters<typeof fakeApi>[0] = {}, mode: "on" | "read_only" = "on") {
  const api = fakeApi({ [LIST]: feed([shown], { mode }), [threadOf(shown)]: thread(shown, replies, { mode }), ...more });
  const mounted = await mount(api);
  await openThread(mounted.container);
  return { api, ...mounted };
}

/** The part of the page with one post or reply. */
const item = (root: Element, text: string) =>
  [...root.querySelectorAll("article")].find((el) => el.textContent!.includes(text)) ?? assert.fail(`no item "${text}" in: ${root.textContent}`);

const EDITABLE = "2099-12-16T10:45:00+06:00";

describe("reading a thread", () => {
  it("c5 shows names with their tags, marks the author of the post, and pages through the replies in order", async () => {
    const shown = post(1, { reply_count: 3 });
    const second = reply(2, { is_op: true, author_name: null, author_tag: "4F2A" });
    const { container, api, rerender } = await open(shown, [], {
      [threadOf(shown)]: thread(shown, [reply(1), second], { next_cursor: "after-2" }),
      [`${threadOf(shown)}/replies`]: { items: [second, reply(3)], next_cursor: null },
    });
    has(item(container, "Reply number 1"), "Rahim · C3E8");
    lacks(item(container, "Reply number 1"), "OP");
    has(item(container, "Reply number 2"), "Guest · 4F2A");
    has(item(container, "Reply number 2"), "OP");
    await press(container, "Show more");
    assert.deepEqual(api.calls(`${threadOf(shown)}/replies`)[0]!.query, { cursor: "after-2" });
    assert.deepEqual(
      [...container.querySelectorAll("article")].map((el) => /(Post|Reply) number \d/.exec(el.textContent!)![0]),
      ["Post number 1", "Reply number 1", "Reply number 2", "Reply number 3"],
    );
    await rerender({ language: "bn" });
    has(item(container, "Reply number 2"), "অতিথি · 4F2A");
  });

  it("c5 a post that is gone says so, and the feed is read again", async () => {
    const { container, api } = await open(post(1), [], { [threadOf(post(1))]: failure(404, "COMMUNITY_ITEM_NOT_FOUND") });
    has(container, "This is no longer available.");
    assert.equal(api.calls(LIST).length, 2);
  });
});

describe("someone else's items", () => {
  it("c5 can be upvoted and reported, and have no other button", async () => {
    const shown = post(1, { vote_count: 6 });
    const vote = `${POSTS}/${shown.id}/vote`;
    const { container, api } = await open(shown, [reply(1)], {
      [`PUT ${vote}`]: { vote_count: 7, has_voted: true },
      [`DELETE ${vote}`]: { vote_count: 6, has_voted: false },
      [`POST ${REPLIES}/${reply(1).id}/report`]: new Response(null, { status: 204 }),
    });
    const article = () => item(container, "Post number 1");
    assert.deepEqual(buttons(article()), ["Upvote (6)", "Report"]);
    await press(article(), "Upvote (6)");
    assert.equal(button(article(), "Upvote (7)").getAttribute("aria-pressed"), "true");
    await press(article(), "Upvote (7)");
    button(article(), "Upvote (6)");

    const answer = () => item(container, "Reply number 1");
    await press(answer(), "Report");
    await fill(answer(), "Why are you reporting this?", "scam");
    await press(answer(), "Send report");
    has(answer(), "Thank you. A moderator will look at it");
    assert.deepEqual(api.calls(`POST ${REPLIES}/${reply(1).id}/report`)[0]!.body, { reason: "scam" });
  });

  it("c5 a vote that fails says why", async () => {
    const shown = post(1);
    const { container } = await open(shown, [], { [`PUT ${POSTS}/${shown.id}/vote`]: failure(403, "AUTHOR_BANNED") });
    await press(container, "Upvote (0)");
    has(container, "You can't post here right now.");
    button(container, "Upvote (0)");
  });
});

describe("replying", () => {
  it("c5 a reply joins the thread; contact details need the confirmation", async () => {
    const shown = post(1, { is_mine: true });
    const created = reply(9, { body: "Call 01700-000000", is_mine: true, is_op: true, created_at: "2026-12-16T12:00:00+06:00" });
    const { container, api } = await open(shown, [], { [`POST ${POSTS}/${shown.id}/replies`]: { reply: created } });
    has(container, "Posts and replies are public.");
    await fill(container, "Your reply", "Call 01700-000000");
    assert.equal(button(container, "Reply").disabled, true);
    await check(container, "I understand that everyone can see my contact details.");
    await press(container, "Reply");
    const { client_id, ...input } = api.calls(`POST ${POSTS}/${shown.id}/replies`)[0]!.body as CreateCommunityReplyInput;
    assert.ok(client_id);
    assert.deepEqual(input, { body: "Call 01700-000000", contact_ack: true });
    has(item(container, "Call 01700-000000"), "OP");
    assert.equal(field(container, "Your reply").value, "");
    await press(container, "Back");
    has(container, "1 reply");
    lacks(container, "New replies"); // the author's own
  });

  it("c4 a pending reply says so and does not count", async () => {
    const shown = post(1);
    const { container } = await open(shown, [], {
      [`POST ${POSTS}/${shown.id}/replies`]: { reply: reply(9, { state: "pending", is_mine: true }) },
    });
    await fill(container, "Your reply", "Try this one");
    await press(container, "Reply");
    has(item(container, "Reply number 9"), "Awaiting review");
    await press(container, "Back");
    has(container, "0 replies");
  });

  it("c5 a resolved request, a deleted post and one under review take no reply; a resolved question does", async () => {
    for (const [shown, isClosed] of [
      [post(1, { type: "request", is_resolved: true }), true],
      [erased(1, "deleted", { reply_count: 1 }), true],
      [post(1, { state: "pending", is_mine: true }), true],
      [post(1, { is_resolved: true }), false],
    ] as const) {
      const { container, unmount } = await open(shown, [reply(1)]);
      assert.equal(findButton(container, "Reply") === undefined, isClosed);
      assert.equal(container.textContent!.includes("This post takes no new replies."), isClosed);
      await unmount();
      sessionStorage.clear();
    }
  });
});

describe("the author's own items", () => {
  it("c5 have no upvote or report button; the post can be edited, resolved and reopened", async () => {
    const shown = post(1, { is_mine: true, editable_until: EDITABLE, body: "Old text", author_name: "Nadia" });
    const patch = `PATCH ${POSTS}/${shown.id}`;
    const { container, api } = await open(shown, [], {
      [patch]: ({ body }: Sent) => ({ post: { ...shown, ...(body as object), contact_ack: undefined } }),
    });
    const article = () => item(container, "Post number 1");
    assert.deepEqual(buttons(article()), ["Edit", "Mark as resolved", "Delete"]);

    await press(article(), "Mark as resolved");
    assert.deepEqual(api.calls(patch)[0]!.body, { is_resolved: true });
    has(container, "Resolved");
    await press(container, "Reopen");
    assert.deepEqual(api.calls(patch)[1]!.body, { is_resolved: false });

    await press(container, "Edit");
    assert.equal(findButton(container, "Request"), undefined); // the type never changes
    await fill(container, /^Details/, "New text: https://facebook.com/nadia");
    await check(container, "I understand that everyone can see my contact details.");
    await press(container, "Save");
    assert.deepEqual(api.calls(patch)[2]!.body, {
      title: "Post number 1", body: "New text: https://facebook.com/nadia", author_name: "Nadia", contact_ack: true,
    });
    has(container, "New text");
    button(container, "Edit");
  });

  it("c5 a discussion cannot be resolved, and an item whose 15 minutes are over cannot be edited", async () => {
    const shown = post(1, { type: "discussion", is_mine: true });
    const { container } = await open(shown, [reply(1, { is_mine: true, editable_until: "2020-01-01T00:00:00+06:00" })]);
    assert.deepEqual(buttons(item(container, "Post number 1")), ["Delete"]);
    assert.deepEqual(buttons(item(container, "Reply number 1")), ["Delete"]);
  });

  it("c5 an own reply can be edited, and an edit can send it to review", async () => {
    const mine = reply(1, { is_mine: true, editable_until: EDITABLE });
    const { container, api } = await open(post(1), [mine], {
      [`PATCH ${REPLIES}/${mine.id}`]: { reply: { ...mine, body: "Changed", state: "pending" } },
    });
    await press(item(container, "Reply number 1"), "Edit");
    await fill(container.querySelector("article form")!, "Your reply", "Changed");
    await press(container, "Save");
    assert.deepEqual(api.calls(`PATCH ${REPLIES}/${mine.id}`)[0]!.body, { body: "Changed", author_name: "Rahim" });
    has(item(container, "Changed"), "Awaiting review");
  });

  it("c5 deleting warns first, erases, and goes back to a fresh feed", async () => {
    const shown = post(1, { is_mine: true });
    const mine = reply(1, { is_mine: true });
    const gone = new Response(null, { status: 204 });
    const { container, api, rerender } = await open(shown, [mine], {
      [`DELETE ${POSTS}/${shown.id}`]: gone, [`DELETE ${REPLIES}/${mine.id}`]: gone,
    });
    await press(item(container, "Reply number 1"), "Delete");
    await press(container, "Delete for good");
    lacks(container, "Reply number 1");

    await press(container, "Delete");
    has(container, "This erases your text and name at once, and cannot be undone.");
    has(container, "If you clear your browser data, you can no longer edit or delete");
    await rerender({ language: "bn" });
    has(container, "এতে আপনার লেখা ও নাম সঙ্গে সঙ্গে মুছে যাবে");
    await rerender({ language: "en" });
    await press(container, "Cancel");
    assert.equal(api.calls(`DELETE ${POSTS}/${shown.id}`).length, 0);
    await press(container, "Delete");
    api.answers[LIST] = feed([]);
    await press(container, "Delete for good");
    has(container, "Community (0)");
    has(container, "No posts in Dhaka yet");
  });

  it("c5 a removed post shows no text, and can still be deleted", async () => {
    const { container } = await open(erased(1, "removed", { is_mine: true }));
    has(container, "Removed by a moderator");
    assert.deepEqual(buttons(container.querySelector("article")!), ["Delete"]);
  });
});

describe("who may write", () => {
  it("c6 read_only leaves only the author's own delete", async () => {
    const mine = reply(1, { is_mine: true, editable_until: EDITABLE });
    const { container } = await open(post(1, { is_mine: true, editable_until: EDITABLE }), [mine, reply(2)], {}, "read_only");
    assert.deepEqual(buttons(container), ["Places", "Community (1)", "Back", "Delete", "Delete"]);
    assert.equal(container.querySelectorAll("form").length, 0);
  });

  it("c6 without a token the community is readable only", async () => {
    const api = fakeApi({ [LIST]: feed([post(1)]), [threadOf(post(1))]: thread(post(1), [reply(1)]) });
    const { container } = await mount(api, { authorToken: undefined });
    await openThread(container);
    has(container, "Reply number 1");
    assert.deepEqual(buttons(container), ["Places", "Community (1)", "Back"]);
    assert.equal(api.sent[0]!.token, null);
  });

  it("c6 a write refused because the mode changed makes the feed learn the new mode", async () => {
    const shown = post(1);
    const { container, api } = await open(shown, [], { [`PUT ${POSTS}/${shown.id}/vote`]: failure(503, "COMMUNITY_UNAVAILABLE") });
    api.answers[LIST] = feed([], { mode: "off" });
    await press(container, "Upvote (0)");
    assert.equal(container.textContent, "412 places");
  });
});

describe("a tagged place", () => {
  it("c8 the card opens the place with its coordinates, and shows its credit", async () => {
    const place = {
      id: "f00d1001-0000-4000-8000-000000000001", district_id: "BD3026", name_en: "Old Dhaka Kacchi House", name_bn: "পুরান ঢাকা কাচ্চি হাউস",
      category: "restaurant" as const, thumbnail_url: "https://img.example.test/signed/kacchi.webp", rating: 4.4,
      coordinates: [90.4072, 23.7176] as [number, number], attribution_text: "© OpenStreetMap contributors",
    };
    const opened: unknown[] = [];
    const api = fakeApi({ [LIST]: feed([post(1, { place })]), [threadOf(post(1))]: thread(post(1, { place }), [reply(1)]) });
    const { container, rerender } = await mount(api, { onOpenPlace: (...args) => void opened.push(args) });
    await openThread(container);
    const article = item(container, "Post number 1");
    has(article, "© OpenStreetMap contributors");
    has(article, "4.4");
    await press(article, /Old Dhaka Kacchi House/);
    assert.deepEqual(opened, [[place.id, [90.4072, 23.7176]]]);
    await rerender({ language: "bn" });
    button(container, /পুরান ঢাকা কাচ্চি হাউস/);
  });

  it("c8 an edit sends the tag only when it changed", async () => {
    const place = {
      id: "f00d1001-0000-4000-8000-000000000001", district_id: "BD3026", name_en: "Star Kabab", name_bn: null, category: "cafe" as const,
      thumbnail_url: null, rating: null, coordinates: [90.4, 23.7] as [number, number], attribution_text: "© OpenStreetMap contributors",
    };
    const shown = post(1, { is_mine: true, editable_until: EDITABLE, place });
    const patch = `PATCH ${POSTS}/${shown.id}`;
    const { container, api } = await open(shown, [], { [patch]: { post: shown } });
    await press(container, "Edit");
    await press(container, "Save");
    await press(container, "Edit");
    await press(container, "Remove Star Kabab");
    await press(container, "Save");
    const bodies = api.calls(patch).map(({ body }) => body as Record<string, unknown>);
    assert.equal("place_id" in bodies[0]!, false);
    assert.equal(bodies[1]!.place_id, null);
  });
});
