// Seam S11: writing a post (spec C-15).
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { COMMUNITY_ERROR_CODES } from "../../contract/enums";
import type { CreateCommunityPostInput } from "../../types";
import {
  button, check, cleanUp, eventually, failure, fakeApi, feed, field, fill, has, lacks, mount, post, POSTS, press, type Sent, thread, TOKEN,
} from "./helpers";

afterEach(cleanUp);

const LIST = `GET ${POSTS}`;
const CREATE = `POST ${POSTS}`;
const PUBLIC = "Posts and replies are public. Anyone can see phone numbers and links you share here.";
const ACK = "I understand that everyone can see my contact details.";

/** An API that publishes whatever is posted. */
function publishing() {
  const created = ({ body }: Sent) => {
    const { type, title, body: text } = body as CreateCommunityPostInput;
    return post(9, { type, title, body: text ?? null, is_mine: true });
  };
  const api = fakeApi({
    [LIST]: feed([post(1)]),
    [CREATE]: (sent: Sent) => {
      api.answers[`GET ${POSTS}/${post(9).id}`] = thread(created(sent));
      return { post: created(sent) };
    },
  });
  return api;
}

async function compose(api: ReturnType<typeof fakeApi>) {
  const mounted = await mount(api);
  await press(mounted.container, /^Community/);
  await press(mounted.container, "Write a post");
  return mounted;
}

describe("the composer", () => {
  it("c1 always shows the public notice, and asks for confirmation only when the text has contact details", async () => {
    const api = publishing();
    const { container, rerender } = await compose(api);
    has(container, PUBLIC);
    has(container, "If you clear your browser data, you can no longer edit or delete this post.");
    lacks(container, ACK);

    await press(container, "Request");
    await fill(container, "Title", "Looking for a home baker");
    await fill(container, /^Details/, "Two pounds, for Friday.");
    lacks(container, ACK);
    await fill(container, /^Details/, "Call ০১৭০০-০০০০০০");
    has(container, ACK);
    assert.equal(button(container, "Post").disabled, true);

    await rerender({ language: "bn" });
    has(container, "পোস্ট ও উত্তর সবার জন্য উন্মুক্ত। এখানে দেওয়া ফোন নম্বর ও লিংক যে কেউ দেখতে পাবে।");
    has(container, "আমি বুঝেছি যে আমার যোগাযোগের তথ্য সবাই দেখতে পাবে।");
    has(container, "ব্রাউজারের ডেটা মুছে ফেললে আপনি এই পোস্ট আর সম্পাদনা করতে বা মুছতে পারবেন না।");
    await rerender({ language: "en" });

    await press(container, "Post");
    assert.equal(api.calls(CREATE).length, 0);
    await check(container, ACK);
    await press(container, "Post");
    const [sent] = api.calls(CREATE);
    const { client_id, ...input } = sent!.body as CreateCommunityPostInput;
    assert.match(client_id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(input, {
      district_id: "BD3026", type: "request", title: "Looking for a home baker", body: "Call ০১৭০০-০০০০০০", contact_ack: true,
    });
    assert.equal(sent!.token, TOKEN);
  });

  it("c2 the draft, its client_id and the view survive an unmount, and a sent draft is gone", async () => {
    const api = publishing();
    const first = await compose(api);
    await fill(first.container, "Title", "Best tehari near Lalbagh?");
    await fill(first.container, /^Details/, "For lunch");
    await fill(first.container, /^Your name/, "Nadia");
    api.answers[CREATE] = () => { throw new TypeError("offline"); };
    await press(first.container, "Post");
    await first.unmount();

    const { container } = await mount(api); // back on the composer, without a click
    assert.equal(field(container, "Title").value, "Best tehari near Lalbagh?");
    assert.equal(field(container, /^Details/).value, "For lunch");
    await press(container, "Places");
    has(container, "412 places");
    await press(container, /^Community/);
    api.answers[CREATE] = publishing().answers[CREATE]!;
    api.answers[`GET ${POSTS}/${post(9).id}`] = thread(post(9, { is_mine: true }));
    await press(container, "Post");
    const ids = api.calls(CREATE).map(({ body }) => (body as CreateCommunityPostInput).client_id);
    assert.equal(ids.length, 2);
    assert.equal(ids[0], ids[1]);

    await press(container, "Back");
    await press(container, "Write a post");
    assert.equal(field(container, "Title").value, "");
    assert.equal(field(container, /^Your name/).value, "Nadia"); // the last name used
    await fill(container, "Title", "Another question");
    await press(container, "Post");
    assert.notEqual((api.calls(CREATE)[2]!.body as CreateCommunityPostInput).client_id, ids[0]);
  });

  it("c2 a draft belongs to its district, and a prompt never replaces one", async () => {
    const api = fakeApi({ [LIST]: feed([]) });
    const { container, rerender } = await mount(api);
    await press(container, /^Community/);
    await press(container, "Write a post");
    await fill(container, "Title", "My own words");
    await press(container, "Back");
    await press(container, "What should I eat in Dhaka?");
    assert.equal(field(container, "Title").value, "My own words");

    await rerender({ districtId: "BD6091", districtName: "Sylhet" });
    has(container, "412 places"); // each district opens on Places
    await press(container, /^Community/);
    await press(container, "Looking for a home baker in Sylhet");
    assert.equal(field(container, "Title").value, "Looking for a home baker in Sylhet");
    await press(container, "Back");
    await press(container, "What should I eat in Sylhet?"); // an untouched prompt is not the guest's own text
    assert.equal(field(container, "Title").value, "What should I eat in Sylhet?");
  });

  it("c2 a draft outlives an unmount even when sessionStorage is blocked", async () => {
    const storage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage")!;
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
    try {
      const api = publishing();
      const first = await compose(api);
      await fill(first.container, "Title", "Kept in memory");
      await first.unmount();
      const { container } = await mount(api);
      assert.equal(field(container, "Title").value, "Kept in memory");
      await fill(container, "Title", "");
      await press(container, "Back");
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", storage);
    }
  });

  it("c3 every error code has a message in both languages, and the text stays in the form", async () => {
    const api = publishing();
    const { container, rerender } = await compose(api);
    await fill(container, "Title", "Is it open late?");
    const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? "";
    const seen = new Map<string, string>();
    for (const code of [...COMMUNITY_ERROR_CODES, "RATE_LIMITED", "INTERNAL_ERROR"]) {
      api.answers[CREATE] = failure(code === "RATE_LIMITED" ? 429 : 400, code, { "Retry-After": "130" });
      await press(container, /^(Post|Try again)$/);
      const en = alertText();
      await rerender({ language: "bn" });
      const bn = alertText();
      await rerender({ language: "en" });
      assert.ok(en.length > 10 && !en.includes("never shown"), `${code}: ${en}`);
      assert.match(bn, /[\u0980-\u09FF]/, code);
      assert.equal(field(container, "Title").value, "Is it open late?");
      seen.set(code, en);
    }
    assert.equal(new Set(seen.values()).size, seen.size); // each says something of its own
    assert.ok(seen.get("RATE_LIMITED")!.includes("3 min"));
  });

  it("c3 finds a wrong link, phone number or length before anything is sent", async () => {
    const api = publishing();
    const { container } = await compose(api);
    const refused = async (message: string) => {
      await press(container, "Post");
      has(container, message);
      assert.equal(api.calls(CREATE).length, 0);
    };
    await fill(container, "Title", "Hi");
    await refused("at least 5 characters");
    await fill(container, "Title", "Call me maybe");
    await fill(container, /^Details/, "01700-000000"); // a question
    await refused("Phone numbers are allowed only in");
    await fill(container, /^Details/, "See http://example.com");
    await refused("Only https:// links");
  });

  it("c3 after a timeout the same client_id is sent again, and a new one when the first post was deleted meanwhile", async () => {
    const api = publishing();
    const publish = api.answers[CREATE]!;
    const { container } = await compose(api);
    await fill(container, "Title", "Is it open late?");
    api.answers[CREATE] = () => { throw new TypeError("offline"); };
    await press(container, "Post");
    api.answers[CREATE] = failure(404, "COMMUNITY_ITEM_NOT_FOUND");
    await press(container, "Try again");
    api.answers[CREATE] = publish;
    await press(container, "Post");
    const [first, second, third] = api.calls(CREATE).map(({ body }) => (body as CreateCommunityPostInput).client_id);
    assert.equal(first, second);
    assert.notEqual(second, third);
  });

  it("c4 a pending post says so to its author, and is not in the public feed", async () => {
    const api = publishing();
    const held = post(9, { title: "Cake for sale", state: "pending", is_mine: true });
    api.answers[CREATE] = { post: held };
    api.answers[`GET ${POSTS}/${held.id}`] = thread(held);
    const { container } = await compose(api);
    await fill(container, "Title", "Cake for sale");
    await press(container, "Post");
    has(container, "Awaiting review");
    has(container, "Cake for sale");
    await press(container, "Back");
    has(container, "Post number 1");
    lacks(container, "Cake for sale");
    assert.equal(api.calls(LIST).length, 2); // the count and the posts come from the API again
  });
});

describe("tagging a place", () => {
  const SEARCH = "GET /api/v1/food/search";
  const found = (n: number, name: string) => ({
    id: `f00d5001-0000-4000-8000-00000000000${n}`, pin_type: "food_poi", district_id: "BD3026", upazila_id: null, name_en: name, name_bn: null,
    category: "restaurant", has_video: false, thumbnail_url: null, source: "osm", view_count: 0, rating: null, coordinates: [90.4, 23.7],
    cuisines: [], score: 1,
  });
  const results = ({ query }: Sent) => {
    const items = query.q === "zzz" ? [] : [found(1, "Star Kabab"), found(2, "Star Hotel")];
    return {
      query: { q: query.q, district_id: query.district_id, upazila_id: null, category: [], cuisine: [], sort: "relevance", limit: 8 },
      total_count: items.length, truncated: false, dataset_version: "2026-11-01", attribution_text: "© OpenStreetMap contributors", items,
    };
  };

  it("searches the post's district, keeps the tag with the draft, and sends its ID", async () => {
    const api = publishing();
    api.answers[SEARCH] = results;
    const first = await compose(api);
    await fill(first.container, "Title", "Is it open late?");
    await press(first.container, "Tag a place (optional)");
    await fill(first.container, "Search places in this district", "zzz");
    await eventually(() => has(first.container, "No places found."));
    await fill(first.container, "Search places in this district", "star");
    await eventually(() => has(first.container, "Star Kabab"));
    has(first.container, "© OpenStreetMap contributors");
    assert.deepEqual(api.calls(SEARCH).map(({ query }) => query), [
      { q: "zzz", district_id: "BD3026", limit: "8" }, { q: "star", district_id: "BD3026", limit: "8" },
    ]);
    await press(first.container, /Star Kabab/);
    await first.unmount();

    const { container } = await mount(api);
    has(container, "Star Kabab");
    await press(container, "Remove Star Kabab");
    lacks(container, "Star Kabab");
    await press(container, "Tag a place (optional)");
    await fill(container, "Search places in this district", "star");
    await eventually(() => has(container, "Star Hotel"));
    await press(container, /Star Hotel/);
    await press(container, "Post");
    assert.equal((api.calls(CREATE)[0]!.body as CreateCommunityPostInput).place_id, found(2, "").id);
  });

  it("a search that fails says so and leaves the text alone", async () => {
    const api = publishing();
    api.answers[SEARCH] = failure(400, "INVALID_QUERY");
    const { container } = await compose(api);
    await fill(container, "Title", "Is it open late?");
    await press(container, "Tag a place (optional)");
    await fill(container, "Search places in this district", "star");
    await eventually(() => has(container, "Could not search places."));
    assert.equal(field(container, "Title").value, "Is it open late?");
  });
});
