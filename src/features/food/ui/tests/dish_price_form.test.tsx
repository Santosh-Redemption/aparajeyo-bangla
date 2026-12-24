// v0.9 (spec §10.4): the add-price form of <PlaceMenu>, in happy-dom with the real client. Only the network is fake.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { DISH_PRICE_ERROR_CODES } from "../../contract/enums";
import type { CreateDishPriceInput, DishPriceResponse, FoodPlaceMenuResponse } from "../../types";
import {
  button, buttons, cleanUp, eventually, failure, fakeApi, field, fill, findButton, has, lacks, mountMenu, press, settle, TOKEN,
} from "./helpers";

afterEach(cleanUp);

const mock = <T,>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../testdata/contract_mocks/${name}`, import.meta.url), "utf8"));

const COMMUNITY = mock<FoodPlaceMenuResponse>("food_place_menu_community.json");
const SUBMITTED = mock<DishPriceResponse>("food_dish_price_submit.json");
const PLACE = COMMUNITY.place_id;
const MENU = `GET /api/v1/pins/food/${PLACE}/menu`;
const MINE = "GET /api/v1/food/dish-prices/mine";
const CREATE = `POST /api/v1/pins/food/${PLACE}/dish-prices`;
const EMPTY: FoodPlaceMenuResponse = { ...COMMUNITY, community: { ...COMMUNITY.community!, sections: [] } };
const NOTICE = "Prices are public and shown as community-reported. No phone numbers or links.";
const CTA = "Know a price here? Add a dish price";

/** Today in Dhaka, or `days` before it. */
const day = (days = 0) => new Date(Date.now() + 6 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);

const published = (state: "published" | "pending" = "published") =>
  ({ dish_price: { ...SUBMITTED.dish_price, place_id: PLACE, state } });

function api(answer: object | Response = published(), menu: FoodPlaceMenuResponse = EMPTY) {
  return fakeApi({ [MENU]: menu, [MINE]: { mode: "on", items: [] }, [CREATE]: answer });
}

async function open(fake = api(), language: "en" | "bn" = "en") {
  const shown = await mountMenu(fake, { placeId: PLACE, authorToken: TOKEN, language });
  return { ...shown, fake };
}

async function fillIn(root: Element, { price = "160", name = "Tehari" } = {}) {
  await fill(root, /^Category/, "biryani_polao");
  await fill(root, /^Dish name/, name);
  await fill(root, /^Price/, price);
}

const sent = (fake: ReturnType<typeof api>) => fake.calls(CREATE).map((c) => c.body as CreateDishPriceInput);

describe("the add-price form", () => {
  it("is collapsed until asked for, and then always carries its notice", async () => {
    const { container } = await open();
    assert.deepEqual(buttons(container), [CTA]);
    lacks(container, NOTICE);

    await press(container, CTA);

    has(container, NOTICE);
    assert.equal(field(container, /^Date you saw/).value, day());
  });

  it("speaks Bangla", async () => {
    const { container } = await open(api(), "bn");

    await press(container, "এখানকার কোনো খাবারের দাম জানেন? দাম যোগ করুন");

    has(container, "ফোন নম্বর বা লিংক দেবেন না।");
    has(container, "ধরন বেছে নিন");
  });

  it("sends a price with the token, converting Bangla digits, and says it is published", async () => {
    const { container, fake } = await open();
    await press(container, CTA);
    await fillIn(container, { price: "১৬০" });
    await fill(container, /^Portion/, "Half");
    await fill(container, /^Serves/, "২");

    await press(container, "Send");

    assert.equal(fake.calls(CREATE)[0]!.token, TOKEN);
    const [body] = sent(fake);
    assert.deepEqual(body, {
      client_id: body!.client_id, category: "biryani_polao", dish_name: "Tehari", option: "Half", servings: 2,
      price_bdt: 160, observed_on: day(),
    });
    has(container, "Thank you. Your price is published.");
    // Both are read again, so the new price shows.
    await eventually(() => assert.equal(fake.calls(MENU).length, 2));
    assert.equal(sessionStorage.getItem(`food.menu.draft.${PLACE}`), null);
  });

  it("says that a pending price awaits review", async () => {
    const { container } = await open(api(published("pending")));
    await press(container, CTA);
    await fillIn(container);

    await press(container, "Send");

    has(container, "Awaiting review");
  });

  for (const [what, label, value] of [
    ["a phone number in the name", /^Dish name/, "Tehari 01712345678"],
    ["a link in the portion", /^Portion/, "see foodie.com"],
  ] as const) {
    it(`does not send ${what}, and says why`, async () => {
      const { container, fake } = await open();
      await press(container, CTA);
      await fillIn(container);

      await fill(container, label, value);

      has(container, "No phone numbers or links in a dish name or portion.");
      await press(container, "Send");
      assert.equal(fake.calls(CREATE).length, 0);
    });
  }

  it("does not send a phone number split between the name and the portion, and says why", async () => {
    const { container, fake } = await open();
    await press(container, CTA);
    await fillIn(container, { name: "Kacchi 01712" });

    await fill(container, /^Portion/, "345678");
    await press(container, "Send");

    assert.equal(fake.calls(CREATE).length, 0);
    has(container, "No phone numbers or links in a dish name or portion.");
  });

  it("takes dish names with numbers", async () => {
    const { container } = await open();
    await press(container, CTA);

    await fillIn(container, { name: "Chicken 65" });

    assert.equal(container.querySelectorAll('[aria-invalid="true"]').length, 0);
  });

  it("refuses a price or a date outside the bounds, with the reason", async () => {
    const { container, fake } = await open();
    await press(container, CTA);
    const invalid = (label: RegExp) => field(container, label).getAttribute("aria-invalid") === "true";

    for (const price of ["9", "25001", "300.5", "abc"]) {
      await fillIn(container, { price });
      await press(container, "Send");
      assert.equal(invalid(/^Price/), true, price);
      has(container, "Enter a whole price from 10 to 25,000 taka.");
    }
    await fillIn(container, { price: "25000" });
    assert.equal(invalid(/^Price/), false);

    for (const date of [day(31), day(-1), ""]) {
      await fill(container, /^Date you saw/, date);
      await press(container, "Send");
      assert.equal(invalid(/^Date you saw/), true, date);
      has(container, "The date must be within the last 30 days.");
    }
    assert.equal(fake.calls(CREATE).length, 0);
    await fill(container, /^Date you saw/, day(30));
    assert.equal(invalid(/^Date you saw/), false);
  });

  it("keeps the draft and its client_id through an unmount, and a retry sends the same one", async () => {
    const fake = api(failure(500, "INTERNAL_ERROR"));
    const first = await open(fake);
    await press(first.container, CTA);
    await fillIn(first.container);
    await press(first.container, "Send");
    await first.unmount();

    const second = await mountMenu(fake, { placeId: PLACE, authorToken: TOKEN });
    assert.equal(field(second.container, /^Dish name/).value, "Tehari");
    fake.answers[CREATE] = published();
    await press(second.container, "Send");

    const [one, two] = sent(fake);
    assert.equal(two!.client_id, one!.client_id);
    has(second.container, "Thank you.");
    assert.equal(findButton(second.container, "Send"), undefined);
  });

  it("takes a new client_id once a price that may have been stored is changed", async () => {
    const fake = api(failure(500, "INTERNAL_ERROR"));
    const { container } = await open(fake);
    await press(container, CTA);
    await fillIn(container);
    await press(container, "Send");

    await fill(container, /^Price/, "170");
    await press(container, "Send");

    const [one, two] = sent(fake);
    assert.notEqual(two!.client_id, one!.client_id);
  });

  const codes = [...DISH_PRICE_ERROR_CODES, "AUTHOR_BANNED", "RATE_LIMITED", "INTERNAL_ERROR"];
  for (const language of ["en", "bn"] as const) {
    it(`says every failure in its own words and keeps the text (${language})`, async () => {
      const fake = api();
      const { container } = await open(fake, language);
      await press(container, language === "en" ? CTA : /দাম যোগ করুন/);
      await fill(container, language === "en" ? /^Category/ : /^ধরন/, "biryani_polao");
      await fill(container, language === "en" ? /^Dish name/ : /^খাবারের নাম/, "Tehari");
      await fill(container, language === "en" ? /^Price/ : /^দাম/, "160");

      const said = new Set<string>();
      for (const code of codes) {
        fake.answers[CREATE] = failure(400, code);
        await press(container, language === "en" ? "Send" : "পাঠান");
        const alert = container.querySelector('[role="alert"]')?.textContent ?? "";
        assert.ok(alert, code);
        lacks(container, "English text of the API");
        said.add(alert);
        assert.equal(field(container, language === "en" ? /^Dish name/ : /^খাবারের নাম/).value, "Tehari", code);
      }
      assert.equal(said.size, codes.length);
    });
  }

  it("opens prefilled from 'Price changed', and closes on Cancel", async () => {
    const { container } = await open(api(published(), COMMUNITY));

    await press(container, "Price changed: Tehari");

    assert.equal(field(container, /^Category/).value, "biryani_polao");
    assert.equal(field(container, /^Dish name/).value, "Tehari");
    assert.equal(field(container, /^Portion/).value, "Half");
    assert.equal(field(container, /^Serves/).value, "1");
    assert.equal(field(container, /^Price/).value, "");
    // The form is below the list: without this, a phone shows no change at all.
    assert.equal(document.activeElement, field(container, /^Price/));

    await press(container, "Cancel");
    button(container, "Add a dish price");
  });

  it("keeps a draft that was begun while an earlier price was still being sent", async () => {
    let answer: (value: object) => void = () => {};
    const fake = api(published(), COMMUNITY);
    fake.answers[CREATE] = () => new Promise<object>((resolve) => { answer = resolve; });
    const { container } = await open(fake);
    await press(container, "Add a dish price");
    await fillIn(container);
    await press(container, "Send");

    await press(container, "Price changed: Milk Tea");
    await act(async () => answer(published()));
    await settle();

    assert.equal(field(container, /^Dish name/).value, "Milk Tea");
    assert.ok(sessionStorage.getItem(`food.menu.draft.${PLACE}`)?.includes("Milk Tea"));
  });
});
