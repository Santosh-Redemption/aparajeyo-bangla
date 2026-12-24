// The add-price form on a phone: where Send is, and what it says when something is missing or wrong.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import type { FoodPlaceMenuResponse } from "../../types";
import {
  button, cleanUp, errorOf, failure, fakeApi, field, fill, has, lacks, mountMenu, press, settle, TOKEN,
} from "./helpers";

afterEach(cleanUp);

const COMMUNITY: FoodPlaceMenuResponse = JSON.parse(
  readFileSync(new URL("../../testdata/contract_mocks/food_place_menu_community.json", import.meta.url), "utf8"),
);
const PLACE = COMMUNITY.place_id;
const MENU = `GET /api/v1/pins/food/${PLACE}/menu`;
const MINE = "GET /api/v1/food/dish-prices/mine";
const CREATE = `POST /api/v1/pins/food/${PLACE}/dish-prices`;
const EMPTY = { ...COMMUNITY, community: { ...COMMUNITY.community!, sections: [] } };
const CTA = "Know a price here? Add a dish price";

async function open(answer: object | Response | (() => Promise<object>) = {}, language: "en" | "bn" = "en") {
  const api = fakeApi({ [MENU]: EMPTY, [MINE]: { mode: "on", items: [] }, [CREATE]: answer });
  const { container } = await mountMenu(api, { placeId: PLACE, authorToken: TOKEN, language });
  await press(container, language === "en" ? CTA : /দাম যোগ করুন/);
  return { container, api };
}

async function fillIn(root: Element) {
  await fill(root, /^Category/, "biryani_polao");
  await fill(root, /^Dish name/, "Tehari");
  await fill(root, /^Price/, "160");
}

describe("the add-price form on a phone", () => {
  it("AUD-089 keeps Send enabled, and a press marks what is missing and goes to the first field", async () => {
    const { container, api } = await open();
    const category = field(container, /^Category/);
    assert.equal(button(container, "Send").disabled, false);
    assert.equal(errorOf(category), "");

    await press(container, "Send");

    assert.equal(api.calls(CREATE).length, 0);
    assert.equal(errorOf(category), "Choose a category");
    assert.equal(errorOf(field(container, /^Dish name/)), "Enter a dish name of at least 2 characters.");
    assert.equal(errorOf(field(container, /^Price/)), "Enter a whole price from 10 to 25,000 taka.");
    assert.equal(errorOf(field(container, /^Portion/)), "");
    assert.equal(document.activeElement, category);

    await fill(container, /^Category/, "biryani_polao");
    assert.equal(errorOf(category), "");
    await press(container, "Send");
    assert.equal(document.activeElement, field(container, /^Dish name/));
  });

  // scrollIntoView also scrolls the clipped boxes around the sheet, which moves the whole sheet on a phone.
  it("AUD-089 goes to the field without scrollIntoView", async (t) => {
    const calls = t.mock.method(HTMLElement.prototype, "scrollIntoView", () => {});
    const { container } = await open();

    await press(container, "Send");

    assert.equal(document.activeElement, field(container, /^Category/));
    assert.equal(calls.mock.callCount(), 0);
  });

  // happy-dom has no layout, so the three boxes that decide this are given.
  it("AUD-179 moves a field that took the focus under the bar, by scrolling the sheet only", async (t) => {
    const { container } = await open();
    container.style.overflowY = "auto";
    const price = field(container, /^Price/);
    const at = (el: Element, top: number, bottom: number) =>
      t.mock.method(el, "getBoundingClientRect", () => ({ top, bottom, height: bottom - top }) as DOMRect);
    at(container, 300, 560);
    at(button(container, "Send").closest(".sticky")!, 500, 560);
    at(price, 480, 526);

    await act(async () => price.focus());

    assert.equal(container.scrollTop, 34);
    assert.doesNotMatch(price.className, /scroll-m/, "a scroll margin makes the browser move the sheet itself");
  });

  it("AUD-089 says it in Bangla too", async () => {
    const { container } = await open({}, "bn");

    await press(container, "পাঠান");

    assert.equal(errorOf(field(container, /^ধরন/)), "ধরন বেছে নিন");
    assert.equal(errorOf(field(container, /^খাবারের নাম/)), "অন্তত ২ অক্ষরের খাবারের নাম লিখুন।");
  });

  it("AUD-090 puts each message beside its own field, and wires it for a screen reader", async () => {
    const { container } = await open();
    await fillIn(container);

    await fill(container, /^Serves/, "99");

    const servings = field(container, /^Serves/);
    assert.equal(errorOf(servings), "Enter a number from 1 to 20.");
    const message = document.getElementById(servings.getAttribute("aria-describedby")!)!;
    assert.equal(message.parentElement, servings.closest("label")!.parentElement);
    assert.equal(container.querySelectorAll('[aria-invalid="true"]').length, 1);
  });

  it("AUD-089 is disabled only while the price is being sent", async () => {
    let answer: (value: object) => void = () => {};
    const { container } = await open(() => new Promise<object>((resolve) => { answer = resolve; }));
    await fillIn(container);

    await press(container, "Send");

    assert.equal(button(container, "Sending…").disabled, true);
    await act(async () => answer({}));
    await settle();
  });

  it("AUD-179 keeps Cancel and Send in one bar at the bottom", async () => {
    const { container } = await open();

    const bar = button(container, "Send").closest(".sticky")!;

    assert.ok(bar.classList.contains("bottom-0"), bar.className);
    assert.ok(bar.contains(button(container, "Cancel")));
    assert.match(bar.className, /pb-\[max\(8px,env\(safe-area-inset-bottom\)\)\]/);
  });

  it("AUD-096 says that posting is paused, and that the draft is kept", async () => {
    const { container } = await open(failure(503, "COMMUNITY_MENUS_UNAVAILABLE"));
    await fillIn(container);

    await press(container, "Send");

    has(container, "Posting is paused at the moment. Please try again later. Your draft is saved.");
    lacks(container, "do not take this");
  });
});
