// The menu while it loads or fails, the community's placeholders, and the rows and buttons of both.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import type { FoodPlaceMenuResponse, OwnDishPricesResponse } from "../../types";
import {
  button, buttons, cleanUp, eventually, failure, fakeApi, feed, has, lacks, mount, mountMenu, post, POSTS, press, settle, TOKEN,
} from "./helpers";

afterEach(cleanUp);

const mock = <T,>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../testdata/contract_mocks/${name}`, import.meta.url), "utf8"));
const OFFICIAL = mock<FoodPlaceMenuResponse>("food_place_menu.json");
const COMMUNITY = mock<FoodPlaceMenuResponse>("food_place_menu_community.json");
const MINE = mock<OwnDishPricesResponse>("food_dish_prices_mine.json");
const PLACE = OFFICIAL.place_id;
const MENU = `GET /api/v1/pins/food/${PLACE}/menu`;
const MINE_PATH = "GET /api/v1/food/dish-prices/mine";
const OFF: FoodPlaceMenuResponse = {
  place_id: PLACE, menus: [],
  community: { ...COMMUNITY.community!, mode: "off", accepts_submissions: false, closed_reason: "mode", sections: [] },
};

/** An answer that waits until it is given. */
function held() {
  let give: (value: object) => void = () => {};
  const answer = new Promise<object>((resolve) => { give = resolve; });
  return { answer: () => answer, give: (value: object) => act(async () => give(value)) };
}
const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const skeletons = (root: Element) => root.querySelectorAll('[role="status"] .animate-pulse');

describe("<PlaceMenu> while loading or failing", () => {
  for (const [what, broken] of [
    ["the server fails", () => failure(503, "INTERNAL_ERROR")],
    ["the network fails", () => () => { throw new TypeError("offline"); }],
  ] as const) {
    it(`AUD-093 offers a retry when ${what}`, async () => {
      const api = fakeApi({ [MENU]: broken() });
      const { container } = await mountMenu(api, { placeId: PLACE });
      await eventually(() => has(container, "Couldn't load the menu."));

      api.answers[MENU] = OFFICIAL;
      await press(container, "Retry");

      await eventually(() => has(container, "বাসমতি কাচ্চি"));
      lacks(container, "Couldn't load the menu.");
    });
  }

  it("AUD-093 offers the retry in Bangla", async () => {
    const api = fakeApi({ [MENU]: failure(500, "INTERNAL_ERROR") });
    const { container } = await mountMenu(api, { placeId: PLACE, language: "bn" });
    await eventually(() => has(container, "মেনু লোড হয়নি।"));
    button(container, "আবার চেষ্টা করুন");
  });

  it("AUD-093 shows a placeholder only when the answer is slow, and nothing when there is no menu", async () => {
    const slow = held();
    const api = fakeApi({ [MENU]: slow.answer });
    const container = document.body.appendChild(document.createElement("div"));
    const { createRoot } = await import("react-dom/client");
    const { PlaceMenu } = await import("../index");
    const root = createRoot(container);
    await act(async () => root.render(<PlaceMenu placeId={PLACE} language="en" service={api.service} />));
    try {
      await pause(20);
      assert.equal(container.innerHTML, "", "nothing flashes for a quick answer");
      await pause(300);
      assert.ok(skeletons(container).length > 0, container.innerHTML);

      await slow.give(OFF);
      await settle();
      assert.equal(container.innerHTML, "");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("AUD-093 keeps what is shown when reading it again fails", async () => {
    const id = COMMUNITY.place_id;
    const menu = `GET /api/v1/pins/food/${id}/menu`;
    const own = { ...MINE.items[1]!, place_id: id };
    const api = fakeApi({
      [menu]: COMMUNITY, [MINE_PATH]: { mode: "on", items: [own] },
      [`DELETE /api/v1/food/dish-prices/${own.id}`]: new Response(null, { status: 204 }),
    });
    const { container } = await mountMenu(api, { placeId: id, authorToken: TOKEN });
    await press(container, "Delete: কাচ্চি বিরিয়ানি ৳280");
    api.answers[menu] = failure(503, "INTERNAL_ERROR");

    await press(container, "Delete for good");

    await eventually(() => has(container, "Couldn't load the menu."));
    has(container, "Community-reported · 10 Dec 2026");
    assert.ok(buttons(container).includes("Retry"));
  });
});

describe("rows and buttons", () => {
  it("AUD-177 puts the portion under the dish name, and only the price on the right", async () => {
    const api = fakeApi({ [MENU]: OFFICIAL });
    const { container } = await mountMenu(api, { placeId: PLACE });

    const row = [...container.querySelectorAll("li")].find((li) => li.textContent?.includes("৳330"))!;

    const [dish, price] = [...row.children];
    assert.equal(row.children.length, 2);
    assert.deepEqual([...dish!.children].map((line) => line.textContent), ["বাসমতি কাচ্চি", "1 person"]);
    assert.equal(price!.textContent, "৳330");
    assert.ok(price!.classList.contains("shrink-0") && price!.classList.contains("tabular-nums"), price!.className);
  });

  it("AUD-099 colours 'Delete for good' as the posts do", async () => {
    const id = COMMUNITY.place_id;
    const api = fakeApi({
      [`GET /api/v1/pins/food/${id}/menu`]: COMMUNITY,
      [MINE_PATH]: { mode: "on", items: [{ ...MINE.items[1]!, place_id: id }] },
    });
    const menu = await mountMenu(api, { placeId: id, authorToken: TOKEN });
    await press(menu.container, "Delete: কাচ্চি বিরিয়ানি ৳280");
    const price = button(menu.container, "Delete for good");

    const mine = post(1, { is_mine: true });
    const posts = fakeApi({ [`GET ${POSTS}`]: feed([mine]), [`GET ${POSTS}/${mine.id}`]: { mode: "on", post: mine, replies: { items: [], next_cursor: null } } });
    const community = await mount(posts);
    await press(community.container, /^Community/);
    await press(community.container, /Post number 1/);
    await press(community.container, "Delete");

    assert.match(price.className, /\btext-rose-600\b/);
    assert.doesNotMatch(price.className, /text-\[var\(--hud-text\)\]/);
    assert.equal(price.className, button(community.container, "Delete for good").className);
  });
});

describe("the community while loading", () => {
  it("AUD-094 shows three placeholder cards for the posts", async () => {
    const api = fakeApi({ [`GET ${POSTS}`]: feed([post(1)]) });
    const { container } = await mount(api);
    await press(container, /^Community/);
    const slow = held();
    api.answers[`GET ${POSTS}`] = slow.answer;

    await press(container, "Filter");
    await press(container, "Question");

    assert.equal(container.querySelectorAll('[role="status"] > .animate-pulse').length, 3);
    has(container, "Loading…");
    await slow.give(feed([post(2)]));
    await settle();
    assert.equal(skeletons(container).length, 0);
  });

  it("AUD-094 shows three placeholder cards for a thread", async () => {
    const slow = held();
    const shown = post(1);
    const api = fakeApi({ [`GET ${POSTS}`]: feed([shown]), [`GET ${POSTS}/${shown.id}`]: slow.answer });
    const { container } = await mount(api);
    await press(container, /^Community/);

    await press(container, /Post number 1/);

    assert.equal(container.querySelectorAll('[role="status"] > .animate-pulse').length, 3);
    await slow.give({ mode: "on", post: shown, replies: { items: [], next_cursor: null } });
    await settle();
    assert.equal(skeletons(container).length, 0);
  });
});
