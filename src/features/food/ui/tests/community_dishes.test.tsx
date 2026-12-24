// v0.9 (spec §10): the community tier of <PlaceMenu>, in happy-dom with the real client. Only the network is fake.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import type { FoodPlaceMenuResponse, OwnDishPricesResponse } from "../../types";
import {
  button, buttons, cleanUp, failure, fakeApi, findButton, has, lacks, mountMenu, press, TOKEN,
} from "./helpers";

afterEach(cleanUp);

const mock = <T,>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../testdata/contract_mocks/${name}`, import.meta.url), "utf8"));

const OFFICIAL = mock<FoodPlaceMenuResponse>("food_place_menu.json");
const CLOSED = mock<FoodPlaceMenuResponse>("food_place_menu_community_closed.json");
const COMMUNITY = mock<FoodPlaceMenuResponse>("food_place_menu_community.json");
const MINE = mock<OwnDishPricesResponse>("food_dish_prices_mine.json");

const PLACE = COMMUNITY.place_id;
const menuOf = (id: string) => `GET /api/v1/pins/food/${id}/menu`;
const MENU = menuOf(PLACE);
const MINE_PATH = "GET /api/v1/food/dish-prices/mine";
const NOTHING: OwnDishPricesResponse = { mode: "on", items: [] };

const community = (fields: Partial<NonNullable<FoodPlaceMenuResponse["community"]>> = {}): FoodPlaceMenuResponse =>
  ({ ...COMMUNITY, community: { ...COMMUNITY.community!, ...fields } });
const readOnly = (fields: Partial<NonNullable<FoodPlaceMenuResponse["community"]>> = {}) =>
  community({ mode: "read_only", accepts_submissions: false, closed_reason: "mode", ...fields });
const off = community({ mode: "off", accepts_submissions: false, closed_reason: "mode", sections: [] });

/**
 * The official mock as rendered without the community tier. Recorded for v0.8; recorded again when the portion
 * moved under the dish name (AUD-177), which changed the rows and nothing else.
 */
const V08_DOM = { en: "10192d820459da5fd41c529d7b4204695a9468d0", bn: "c6711c4a547dfd3273f6f7cbdc44b15a72d00f24" };

describe("PlaceMenu with community prices", () => {
  for (const language of ["en", "bn"] as const) {
    it(`renders an official menu as v0.8 did, with no way to add a price (${language})`, async () => {
      for (const answer of [OFFICIAL, { ...OFFICIAL, community: CLOSED.community }]) {
        const api = fakeApi({ [menuOf(OFFICIAL.place_id)]: answer, [MINE_PATH]: NOTHING });
        const { container } = await mountMenu(api, { placeId: OFFICIAL.place_id, language, authorToken: TOKEN });

        assert.equal(createHash("sha1").update(container.innerHTML).digest("hex"), V08_DOM[language]);
        assert.deepEqual(api.calls(menuOf(OFFICIAL.place_id))[0]!.query, { include: "community" });
      }
    });
  }

  it("renders nothing, and logs nothing, without an official menu while the mode is off", async (t) => {
    const errors = t.mock.method(console, "error", () => {});
    const api = fakeApi({ [MENU]: off });

    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    assert.equal(container.innerHTML, "");
    assert.equal(errors.mock.callCount(), 0);
    assert.equal(api.calls(MINE_PATH).length, 0);
  });

  it("shows each dish with its trust label, date, confirmations and earlier price, by category", async () => {
    // Out of order, to see that the UI keeps the locked order itself.
    const api = fakeApi({ [MENU]: community({ sections: [...COMMUNITY.community!.sections].reverse() }) });

    const { container } = await mountMenu(api, { placeId: PLACE });

    assert.deepEqual([...container.querySelectorAll("h4")].map((h) => h.textContent), ["Biryani, kacchi & polao", "Tea & coffee"]);
    has(container, "Community-reported prices");
    has(container, "Tehari");
    has(container, "৳160 · Half");
    has(container, "Community-reported · 10 Dec 2026");
    has(container, "Confirmed by 3");
    has(container, "কাচ্চি বিরিয়ানি");
    has(container, "Earlier: ৳250 (20 Nov 2026)");
    assert.equal(container.textContent?.split("Community-reported · ").length, 4);
    lacks(container, "Confirmed by 0");
  });

  it("speaks Bangla, categories and labels included", async () => {
    const api = fakeApi({ [MENU]: COMMUNITY });

    const { container } = await mountMenu(api, { placeId: PLACE, language: "bn" });

    has(container, "বিরিয়ানি, কাচ্চি ও পোলাও");
    has(container, "ব্যবহারকারীর দেওয়া দাম · ১০ ডিসে, ২০২৬");
    has(container, "৳১৬০");
    has(container, "৩ জন নিশ্চিত করেছেন");
    has(container, "আগে: ৳২৫০");
  });

  it("confirms a price with the reader's token", async () => {
    const dish = COMMUNITY.community!.sections[0]!.items[0]!;
    const path = `PUT /api/v1/food/dish-prices/${dish.id}/confirmation`;
    const api = fakeApi({ [MENU]: COMMUNITY, [MINE_PATH]: NOTHING, [path]: { confirmed: true, counted: true } });
    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    await press(container, "Still accurate: Tehari");

    assert.equal(api.calls(path)[0]!.token, TOKEN);
    has(container, "Thanks. You confirmed this price.");
    assert.equal(findButton(container, "Still accurate: Tehari"), undefined);
  });

  it("reports a price with a reason", async () => {
    const dish = COMMUNITY.community!.sections[0]!.items[0]!;
    const path = `POST /api/v1/food/dish-prices/${dish.id}/reports`;
    const api = fakeApi({ [MENU]: COMMUNITY, [MINE_PATH]: NOTHING, [path]: { reported: true } });
    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    await press(container, "Report: Tehari");
    await press(container, "Wrong price");

    assert.deepEqual(api.calls(path)[0]!.body, { reason: "wrong_price" });
    has(container, "Thank you.");
  });

  it("says why a confirmation failed, in the reader's language", async () => {
    const dish = COMMUNITY.community!.sections[0]!.items[0]!;
    const api = fakeApi({
      [MENU]: COMMUNITY, [MINE_PATH]: NOTHING,
      [`PUT /api/v1/food/dish-prices/${dish.id}/confirmation`]: failure(403, "OWN_ITEM_NOT_ALLOWED"),
    });
    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    await press(container, "Still accurate: Tehari");

    assert.equal(container.querySelector('[role="alert"]')?.textContent, "You can't confirm or report your own price.");
    lacks(container, "English text of the API");
  });

  it("lists own prices with their state and Delete, and offers no confirm or report on them", async () => {
    const own = { ...MINE.items[0]!, id: COMMUNITY.community!.sections[0]!.items[0]!.id, place_id: PLACE };
    const api = fakeApi({
      [MENU]: COMMUNITY,
      [MINE_PATH]: { mode: "on", items: [own, ...MINE.items.slice(1)] },
      [`DELETE /api/v1/food/dish-prices/${own.id}`]: new Response(null, { status: 204 }),
    });
    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    has(container, "My prices");
    for (const state of [
      "Published", "Awaiting review", "Replaced by your newer price", "Too old to show",
      "Hidden: this place has an official menu", "Removed by a moderator",
    ]) has(container, state);
    assert.equal(findButton(container, "Still accurate: Tehari"), undefined);
    assert.equal(findButton(container, "Report: Tehari"), undefined);
    button(container, "Still accurate: Milk Tea");

    api.answers[MINE_PATH] = { mode: "on", items: [] };
    await press(container, "Delete: Tehari ৳160");
    assert.equal(api.calls(`DELETE /api/v1/food/dish-prices/${own.id}`).length, 0, "one press only asks");
    await press(container, "Delete for good");

    assert.equal(api.calls(`DELETE /api/v1/food/dish-prices/${own.id}`).length, 1);
    lacks(container, "My prices");
  });

  it("on an official place shows the author's hidden price below the unchanged menu, with Delete only", async () => {
    const hidden = { ...MINE.items[4]!, place_id: OFFICIAL.place_id };
    const api = fakeApi({
      [menuOf(OFFICIAL.place_id)]: { ...OFFICIAL, community: CLOSED.community }, [MINE_PATH]: { mode: "on", items: [hidden] },
    });

    const { container } = await mountMenu(api, { placeId: OFFICIAL.place_id, authorToken: TOKEN });

    has(container, "Hidden: this place has an official menu");
    assert.deepEqual(buttons(container), ["Delete: Tehari ৳150"]);
  });

  it("is read-only in read_only mode, except for deleting own prices", async () => {
    const api = fakeApi({ [MENU]: readOnly(), [MINE_PATH]: { mode: "read_only", items: [MINE.items[1]] } });

    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    has(container, "Community-reported · 10 Dec 2026");
    assert.deepEqual(buttons(container), ["Delete: কাচ্চি বিরিয়ানি ৳280"]);
    lacks(container, "browser storage");
  });

  it("renders nothing in read_only mode with no prices", async () => {
    const api = fakeApi({ [MENU]: readOnly({ sections: [] }), [MINE_PATH]: { mode: "read_only", items: [] } });

    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    assert.equal(container.innerHTML, "");
  });

  it("offers no action without a token, and says why", async () => {
    const api = fakeApi({ [MENU]: COMMUNITY });

    const { container } = await mountMenu(api, { placeId: PLACE });

    assert.deepEqual(buttons(container), []);
    has(container, "Adding prices needs browser storage");
    assert.equal(api.calls(MINE_PATH).length, 0);
  });

  it("offers no add, confirm or report without storage, but still deletes own prices", async (t) => {
    t.mock.method(localStorage, "setItem", () => {
      throw new DOMException("blocked", "SecurityError");
    });
    const api = fakeApi({ [MENU]: COMMUNITY, [MINE_PATH]: { mode: "on", items: [MINE.items[1]] } });

    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    assert.deepEqual(buttons(container), ["Delete: কাচ্চি বিরিয়ানি ৳280"]);
    has(container, "Adding prices needs browser storage");
  });

  it("keeps the prices when the reader's own list cannot be loaded", async () => {
    const api = fakeApi({ [MENU]: COMMUNITY, [MINE_PATH]: failure(429, "RATE_LIMITED") });

    const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN });

    has(container, "Community-reported · 10 Dec 2026");
    button(container, "Still accurate: Tehari");
  });
});
