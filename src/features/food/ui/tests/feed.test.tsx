// Seam S11: the switcher and the feed (spec C-14).
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  button, buttons, cleanUp, erased, eventually, failure, fakeApi, feed, field, fill, findButton, has, lacks, mount, post, POSTS, press,
} from "./helpers";

afterEach(cleanUp);

const LIST = `GET ${POSTS}`;

describe("the switcher", () => {
  it("c1 off, and a failed first request, show only the children and log nothing", async () => {
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      const off = fakeApi({ [LIST]: feed([], { mode: "off" }) });
      const { container } = await mount(off);
      assert.equal(off.calls(LIST).length, 1);
      assert.equal(container.textContent, "412 places");
      assert.deepEqual(buttons(container), []);

      const down = fakeApi({ [LIST]: failure(503, "INTERNAL_ERROR") });
      const broken = await mount(down);
      await eventually(() => assert.equal(down.calls(LIST).length, 2)); // the client repeats a failed read once
      has(broken.container, "412 places");
      assert.deepEqual(buttons(broken.container), []);
      assert.deepEqual(logged, []);
    } finally {
      console.error = original;
    }
  });

  it("c2 on opens on Places with the count, and Community shows the first page without a second request", async () => {
    const api = fakeApi({ [LIST]: feed([post(1, { title: "Best tehari?" })], { district_post_count: 12 }) });
    const { container, rerender } = await mount(api);

    has(container, "412 places");
    lacks(container, "Best tehari?");
    assert.equal(button(container, "Places").getAttribute("aria-pressed"), "true");

    await press(container, "Community (12)");
    has(container, "Best tehari?");
    has(container, "Nadia · 4F2A");
    lacks(container, "412 places");
    assert.equal(api.sent.length, 1);

    await rerender({ language: "bn" });
    button(container, "কমিউনিটি (১২)");
    await press(container, "জায়গা");
    has(container, "412 places");
  });
});

describe("filters, sort and pages", () => {
  it("c3 each filter and sort asks the API for exactly that", async () => {
    const api = fakeApi({ [LIST]: ({ query }) => feed([post(1, { title: `Feed ${JSON.stringify(query)}` })], { district_post_count: 5 }) });
    const { container } = await mount(api);
    await press(container, "Community (5)");
    const asked = () => api.sent.at(-1)!.query;

    await press(container, "Filter");
    await press(container, "Reviews & Tips");
    assert.deepEqual(asked(), { district_id: "BD3026", type: "discussion" });
    await press(container, "Open"); // a discussion is never open, so the two exclude each other
    assert.deepEqual(asked(), { district_id: "BD3026", open: "true" });
    await press(container, "Request");
    assert.deepEqual(asked(), { district_id: "BD3026", type: "request", open: "true" });
    await press(container, "Mine");
    assert.deepEqual(asked(), { district_id: "BD3026", type: "request", open: "true", mine: "true" });
    await press(container, "Reset");
    assert.deepEqual(asked(), { district_id: "BD3026" });
    await fill(container, "Sort by", "top");
    assert.deepEqual(asked(), { district_id: "BD3026", sort: "top" });
    has(container, '"sort":"top"');
    has(container, "Community (5)");
  });
});

describe("Show more", () => {
  it("c3 continues from the cursor, shows a repeated ID once, and can be tried again after a failure", async () => {
    const pages: Record<string, () => object> = {
      first: () => feed([post(1), post(2)], { district_post_count: 3, next_cursor: "after-2" }),
      "after-2": () => failure(400, "INVALID_QUERY"),
    };
    const api = fakeApi({ [LIST]: ({ query }) => pages[query.cursor ?? "first"]!() });
    const { container } = await mount(api);
    await press(container, "Community (3)");
    await press(container, "Show more");
    has(container, "Could not load the posts.");
    has(container, "Post number 2");

    pages["after-2"] = () => feed([post(2, { vote_count: 9 }), post(3)], { district_post_count: 3 });
    await press(container, "Try again");
    assert.deepEqual([...container.querySelectorAll("li")].map((li) => /Post number \d/.exec(li.textContent)?.[0]), [
      "Post number 1", "Post number 2", "Post number 3",
    ]);
    assert.equal(buttons(container).includes("Show more"), false);
    lacks(container, "Could not load");
  });

  it("c3 a failed filter says so and can be tried again", async () => {
    const api = fakeApi({ [LIST]: feed([post(1)]) });
    const { container } = await mount(api);
    await press(container, "Community (1)");
    api.answers[LIST] = failure(400, "INVALID_QUERY");
    await press(container, "Filter");
    await press(container, "Question");
    has(container, "Could not load the posts.");
    lacks(container, "Post number 1");
    api.answers[LIST] = feed([post(2)]);
    await press(container, "Try again");
    has(container, "Post number 2");
  });
});

describe("Mine", () => {
  it("c3 is not offered without a token or without localStorage", async () => {
    const api = fakeApi({ [LIST]: feed([post(1)]) });
    const anonymous = await mount(api, { authorToken: undefined });
    await press(anonymous.container, "Community (1)");
    await press(anonymous.container, "Filter");
    assert.equal(buttons(anonymous.container).includes("Open"), true);
    assert.equal(buttons(anonymous.container).includes("Mine"), false);
    has(anonymous.container, "Your browser blocks storage");
    await anonymous.unmount();

    const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")!;
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
    try {
      const blocked = await mount(api);
      await press(blocked.container, "Community (1)");
      has(blocked.container, "Post number 1");
      await press(blocked.container, "Filter");
      assert.equal(buttons(blocked.container).includes("Mine"), false);
    } finally {
      Object.defineProperty(globalThis, "localStorage", storage);
    }
  });
});

describe("an empty district", () => {
  it("c4 offers three prompts that open the composer already filled in, and shows no made-up posts", async () => {
    const api = fakeApi({ [LIST]: feed([]) });
    const { container, rerender } = await mount(api);
    await press(container, "Community (0)");
    has(container, "No posts in Dhaka yet");
    assert.equal(container.querySelectorAll("li").length, 0);
    button(container, "What should I eat in Dhaka?");
    button(container, "My favourite food spot in Dhaka");

    await press(container, "Looking for a home baker in Dhaka");
    assert.equal(field(container, "Title").value, "Looking for a home baker in Dhaka");
    assert.equal(button(container, "Request").getAttribute("aria-pressed"), "true");
    await press(container, "Back");

    await rerender({ language: "bn", districtName: "ঢাকা" });
    button(container, "ঢাকা-এ কী খাওয়া উচিত?");
    button(container, "ঢাকা-এ ঘরে কেক বানান এমন কাউকে খুঁজছি");
    button(container, "ঢাকা-এ আমার প্রিয় খাবারের জায়গা");
  });

  it("c4 has no prompts when nobody can write, and none when only the filters match nothing", async () => {
    const readOnly = await mount(fakeApi({ [LIST]: feed([], { mode: "read_only" }) }));
    await press(readOnly.container, "Community (0)");
    has(readOnly.container, "No posts in Dhaka yet");
    has(readOnly.container, "New posts are paused");
    assert.equal(findButton(readOnly.container, /What should I eat/), undefined);

    const filtered = await mount(fakeApi({ [LIST]: ({ query }) => feed(query.type ? [] : [post(1)], { district_post_count: 1 }) }));
    await press(filtered.container, "Community (1)");
    await press(filtered.container, "Filter");
    await press(filtered.container, "Question");
    has(filtered.container, "No posts match");
    assert.equal(findButton(filtered.container, /What should I eat/), undefined);
  });
});

describe("states", () => {
  it("c5 pending, removed, deleted and resolved posts say so, in both languages", async () => {
    const api = fakeApi({
      [LIST]: feed([
        post(1, { state: "pending", is_mine: true }),
        erased(2, "removed", { is_mine: true }),
        erased(3, "deleted", { reply_count: 2 }),
        post(4, { is_resolved: true }),
      ]),
    });
    const { container, rerender } = await mount(api);
    await press(container, "Community (4)");
    const texts = () => [...container.querySelectorAll("li")].map((li) => li.textContent);
    const expectEach = (...labels: string[]) => labels.forEach((label, i) => assert.ok(texts()[i]!.includes(label), `${label}: ${texts()[i]}`));
    expectEach("Awaiting review", "Removed by a moderator", "Deleted by author", "Resolved");
    lacks(container, "null");
    await rerender({ language: "bn" });
    expectEach("পর্যালোচনার অপেক্ষায়", "মডারেটর সরিয়ে দিয়েছেন", "লেখক মুছে ফেলেছেন", "সমাধান হয়েছে");
  });

  it("c6 a dot shows a new reply to an own post, and goes after the thread is opened", async () => {
    const mine = post(1, { is_mine: true, reply_count: 1, last_activity_at: "2026-12-16T09:00:00+06:00" });
    const others = post(2, { reply_count: 5, last_activity_at: "2026-12-16T09:00:00+06:00" });
    const api = fakeApi({
      [LIST]: feed([mine, others]),
      [`GET ${POSTS}/${mine.id}`]: { mode: "on", post: mine, replies: { items: [], next_cursor: null } },
    });
    const { container, unmount } = await mount(api);
    await press(container, "Community (2)");
    const marked = () => buttons(container).filter((name) => name.includes("New replies"));
    assert.deepEqual(marked().map((name) => /Filter|Post number \d/.exec(name)?.[0]), ["Filter", "Post number 1"]);

    await press(container, /Post number 1/);
    await press(container, "Back");
    assert.deepEqual(marked(), []);

    await unmount();
    sessionStorage.clear();
    const later = await mount(api);
    await press(later.container, "Community (2)");
    lacks(later.container, "New replies");
    api.answers[LIST] = feed([{ ...mine, reply_count: 2, last_activity_at: "2026-12-16T11:00:00+06:00" }, others]);
    await press(later.container, "Filter");
    await press(later.container, "Question");
    has(later.container, "New replies");
  });
});
