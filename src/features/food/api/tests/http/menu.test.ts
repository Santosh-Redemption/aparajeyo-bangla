// v0.8 (spec §9.1, ADR-F15): GET /api/v1/pins/food/:id/menu, the menu facts of approved first-party sites.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { FoodPlaceMenuResponse } from "../../../types";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { brandMenuOf, insertImportRun, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const mock = (name: string): FoodPlaceMenuResponse =>
  JSON.parse(readFileSync(new URL(`../../../testdata/contract_mocks/${name}`, import.meta.url), "utf8"));

const DAY_MS = 86_400_000;
const clock = fixedClock();
let db: FileDb;
let t: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  t = createTestApp({ databaseUrl: db.url, clock });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

const getMenu = (id: string) => t.app.request(`/api/v1/pins/food/${id}/menu`);

test("returns a place's menu grouped by section with attribution", async () => {
  const expected = mock("food_place_menu.json");
  const placeId = await insertPlace(db.sql, { id: expected.place_id, name_en: "Example Old Dhaka Kacchi House" });
  // Seeded brand menu first and items in reverse: the route orders them, not the insert.
  const [outlet, brand] = expected.menus;
  await insertMenu(db.sql, placeId, brand!);
  await insertMenu(db.sql, placeId, {
    ...outlet!,
    sections: outlet!.sections.map((s) => ({ ...s, items: [...s.items].reverse() })),
  });

  const res = await getMenu(placeId);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(expected);
});

test("a place without a menu answers 200 with no menus", async () => {
  const placeId = await insertPlace(db.sql);

  const res = await getMenu(placeId);

  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ place_id: placeId, menus: [] });
});

const brandMenu = (id: string, dishes: [string, number][]) => brandMenuOf(id, dishes, new Date(clock.now()));

test("hides a menu not confirmed for 60 days and inactive items", async () => {
  const stale = await insertPlace(db.sql);
  await insertMenu(db.sql, stale, brandMenu("stalebrand", [["Rice", 100]]), {
    lastOkAt: new Date(clock.now() - 61 * DAY_MS),
  });
  const partly = await insertPlace(db.sql);
  await insertMenu(db.sql, partly, brandMenu("partlybrand", [["Rice", 100], ["Gone Soup", 120]]), {
    inactive: ["Gone Soup"],
  });

  const staleBody = await (await getMenu(stale)).json();
  const partlyBody = await (await getMenu(partly)).json();

  expect(staleBody.menus).toEqual([]);
  expect(partlyBody.menus[0].sections[0].items.map((i: { name_en: string }) => i.name_en)).toEqual(["Rice"]);
});

test("a merged id answers with the survivor's menu and merged_from", async () => {
  const survivor = await insertPlace(db.sql, { name_en: "Survivor Kitchen" });
  const loser = await insertPlace(db.sql, {
    source: "overture", source_id: `ovt-${crypto.randomUUID()}`, source_license: "CDLA-Permissive-2.0",
    merged_into: survivor, is_active: false,
  });
  await insertMenu(db.sql, survivor, brandMenu("mergedbrand", [["Rice", 100]]));

  const merged = await getMenu(loser);
  const unknown = await getMenu("00000000-0000-4000-8000-0000000000ff");
  const hidden = await getMenu(await insertPlace(db.sql, { is_hidden: true }));
  const bad = await getMenu("not-a-uuid");

  expect(merged.status).toBe(200);
  const body = await merged.json();
  expect([body.place_id, body.merged_from, body.menus[0].menu_source_id]).toEqual([survivor, loser, "mergedbrand"]);
  expect([unknown.status, (await unknown.json()).error.code]).toEqual([404, "FOOD_PLACE_NOT_FOUND"]);
  expect([hidden.status, (await hidden.json()).error.code]).toEqual([404, "FOOD_PLACE_NOT_FOUND"]);
  expect([bad.status, (await bad.json()).error.code]).toEqual([400, "INVALID_ID"]);
});

test("a retired source is served nowhere, however recently it was confirmed", async () => {
  const placeId = await insertPlace(db.sql);
  await insertMenu(db.sql, placeId, brandMenu("retiredbrand", [["Retired Roll", 150]]));
  await db.sql`UPDATE menu_sources SET status = 'retired' WHERE id = 'retiredbrand'`;

  const menu = await (await getMenu(placeId)).json();
  const detail = await (await t.app.request(`/api/v1/pins/food/${placeId}`)).json();
  const found = await (await t.app.request("/api/v1/food/search?dish=retired+roll")).json();

  expect(menu.menus).toEqual([]);
  expect(detail.has_menu).toBe(false);
  expect(found.items).toEqual([]);
});
