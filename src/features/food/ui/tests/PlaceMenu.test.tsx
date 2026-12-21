// v0.8 (spec §10): <PlaceMenu> in happy-dom with the real client. Only the network is fake.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { FoodPlaceMenuResponse } from "../../types";
import { PlaceMenu } from "../index";
import { cleanUp, failure, fakeApi, settle } from "./helpers";

const mounted: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  await cleanUp();
});

const MOCK: FoodPlaceMenuResponse = JSON.parse(
  readFileSync(new URL("../../testdata/contract_mocks/food_place_menu.json", import.meta.url), "utf8"),
);
const PLACE = MOCK.place_id;
const MENU = `GET /api/v1/pins/food/${PLACE}/menu`;

async function show(answer: object | Response, language: "en" | "bn" = "en") {
  const api = fakeApi({ [MENU]: answer });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<PlaceMenu placeId={PLACE} language={language} service={api.service} />));
  await settle();
  mounted.push(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  return { container, api };
}

const texts = (root: Element, selector: string) => [...root.querySelectorAll(selector)].map((e) => e.textContent?.trim());

describe("PlaceMenu", () => {
  it("renders sections, option and servings, the may-vary note and the credit", async () => {
    const { container, api } = await show(MOCK);

    assert.equal(api.calls(MENU).length, 1);
    // The outlet menu first, then the brand's own.
    assert.deepEqual(texts(container, "h4"), ["Example Kacchi House · Old Dhaka", "Example Kacchi House"]);
    assert.deepEqual(texts(container, "h5"), ["কাচ্চি", "Drinks", "কাচ্চি"]);
    const rows = texts(container, "li");
    assert.ok(rows.includes("বাসমতি কাচ্চি৳330 · 1 person"), rows.join("\n"));
    assert.ok(rows.includes("বাসমতি কাচ্চি৳980 · 3 persons"), rows.join("\n"));
    assert.ok(rows.includes("Borhani৳80"), rows.join("\n"));
    // Only the brand menu says its prices differ by branch.
    assert.equal(container.textContent?.split("Prices may vary by branch").length, 2);
    const credits = [...container.querySelectorAll("a")];
    assert.deepEqual(credits.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("rel")]), [
      ["Menu: Example Kacchi House website", MOCK.menus[0]!.source_url, "noopener noreferrer"],
      ["Menu: Example Kacchi House website", MOCK.menus[1]!.source_url, "noopener noreferrer"],
    ]);
    assert.ok(container.textContent?.includes("Seen on 16 Nov 2026"), container.textContent ?? "");
  });

  it("speaks Bangla, prices included", async () => {
    const { container } = await show(MOCK, "bn");

    assert.ok(container.textContent?.includes("৳৩৩০"), container.textContent ?? "");
    assert.ok(container.textContent?.includes("মেনু"), container.textContent ?? "");
  });

  it("renders nothing when menus is empty", async () => {
    const { container } = await show({ place_id: PLACE, menus: [] });

    assert.equal(container.innerHTML, "");
  });

  it("renders nothing when the menu cannot be loaded", async () => {
    const { container } = await show(failure(404, "FOOD_PLACE_NOT_FOUND"));

    assert.equal(container.innerHTML, "");
  });
});
