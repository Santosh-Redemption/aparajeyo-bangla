// v0.9 (spec §7.1, §9.2; plan Task 10): GET /api/v1/pins/food/:id/menu?include=community.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodPlaceMenuResponseSchema } from "../../../contract/schemas";
import type { CommunityMenusMode, FoodPlaceMenuResponse } from "../../../types";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { storePrice } from "../support/community_prices";
import { asFoodApi } from "../support/dish_prices";
import { brandMenuOf, insertImportRun, insertMenu, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

const mock = (name: string): FoodPlaceMenuResponse =>
  JSON.parse(readFileSync(new URL(`../../../testdata/contract_mocks/${name}`, import.meta.url), "utf8"));

const clock = fixedClock(Date.parse("2026-12-20T06:00:00Z"));
let db: FileDb;
const apps = new Map<CommunityMenusMode, TestApp>();

/** A place with an official menu and, stored under it, a community price that rule P1 closes. */
const PINNED = "0f1c1a00-0000-4000-8000-000000000001";
/**
 * The v0.8 answer of PINNED, recorded from the code before v0.9 read community prices. A request without
 * `include` must keep it byte for byte.
 */
const GOLDEN = { etag: 'W/"4e783e1c3567843cbb2c350899a33e57f5901e8f"', bodySha1: "4e783e1c3567843cbb2c350899a33e57f5901e8f" };

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  for (const mode of ["on", "read_only", "off"] as const) {
    apps.set(mode, createTestApp({ databaseUrl: asFoodApi(db.url), clock, communityMenusMode: mode }));
  }
  await insertPlace(db.sql, { id: PINNED, name_en: "Pinned Kitchen" });
  await insertMenu(db.sql, PINNED, brandMenuOf("pinnedbrand", [["Kacchi", 320], ["Borhani", 80]], new Date("2026-12-01T06:00:00Z")));
  await storePrice(db.sql, PINNED, { name: "Tehari", price: 160, on: "2026-12-10" });
});

afterAll(async () => {
  for (const app of apps.values()) await app.close();
  await db.close();
});

const get = (id: string, query = "", mode: CommunityMenusMode = "on") =>
  apps.get(mode)!.app.request(`/api/v1/pins/food/${id}/menu${query}`);

async function community(id: string, mode: CommunityMenusMode = "on") {
  const res = await get(id, "?include=community", mode);
  expect(res.status, await res.clone().text()).toBe(200);
  return FoodPlaceMenuResponseSchema.parse(await res.json());
}

const namesOf = (body: FoodPlaceMenuResponse) =>
  body.community!.sections.flatMap((s) => s.items.map((d) => [d.name_en ?? d.name_bn, d.price_bdt]));

test.each(["on", "read_only", "off"] as const)("c1 without include the v0.8 bytes are unchanged (mode %s)", async (mode) => {
  const res = await get(PINNED, "", mode);
  const text = await res.text();

  expect({ etag: res.headers.get("ETag"), bodySha1: createHash("sha1").update(text).digest("hex") }).toEqual(GOLDEN);
  expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
  expect(text).not.toContain("community");
});

test("c2 include=community adds the current prices by category, cheapest first, with the earlier one", async () => {
  const expected = mock("food_place_menu_community.json");
  const placeId = await insertPlace(db.sql, { id: expected.place_id });
  const [biryani, tea] = expected.community!.sections;
  const [tehari, kacchi] = biryani!.items;
  const milkTea = tea!.items[0]!;
  // The dearer and the later section first: the route orders them, not the insert.
  for (const dish of [milkTea, kacchi!, tehari!]) {
    await storePrice(db.sql, placeId, {
      id: dish.id, name: (dish.name_bn ?? dish.name_en)!, option: dish.option, servings: dish.servings,
      category: dish.category, price: dish.price_bdt, on: dish.observed_on, confirmations: dish.confirmations,
      ...(dish.last_confirmed_at === null ? {} : { confirmedAt: dish.last_confirmed_at }),
    });
  }
  // The earlier price of the kacchi, and an older one of the tehari at the same price: only a difference shows.
  await storePrice(db.sql, placeId, { name: kacchi!.name_bn!, option: kacchi!.option, price: 250, on: "2026-11-20" });
  await storePrice(db.sql, placeId, { name: "Tehari", option: tehari!.option, price: 160, on: "2026-11-01" });

  const res = await get(placeId, "?include=community");

  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
  expect(res.headers.get("Vary")).toContain("Origin");
  expect(await res.json()).toEqual(expected);
});

test("c3 an official menu closes the community tier and stays as it was (rule P1)", async () => {
  const expected = mock("food_place_menu_community_closed.json");
  const placeId = await insertPlace(db.sql, { id: expected.place_id });
  for (const menu of expected.menus) await insertMenu(db.sql, placeId, menu);
  await storePrice(db.sql, placeId, { price: 160, on: "2026-12-10" });

  expect(await community(placeId)).toEqual(expected);
});

test("c4 a price not seen or confirmed for 90 days is gone, and a counted confirmation brings it back", async () => {
  const placeId = await insertPlace(db.sql);
  const daysAgo = (days: number) => new Date(clock.now() - days * 86_400_000).toISOString().slice(0, 10);
  await storePrice(db.sql, placeId, { name: "Fresh", price: 100, on: daysAgo(89) });
  await storePrice(db.sql, placeId, { name: "Stale", price: 110, on: daysAgo(91) });
  await storePrice(db.sql, placeId, {
    name: "Confirmed", price: 120, on: daysAgo(120), confirmations: 1, confirmedAt: `${daysAgo(10)}T12:00:00+06:00`,
  });

  expect(namesOf(await community(placeId))).toEqual([["Fresh", 100], ["Confirmed", 120]]);
});

test("c4b only live prices of authors under no ban are served, and none of them hides an older one", async () => {
  const placeId = await insertPlace(db.sql);
  const gone = "2026-12-11T12:00:00+06:00";
  await storePrice(db.sql, placeId, { name: "Shown", price: 100, on: "2026-12-10" });
  await storePrice(db.sql, placeId, { name: "Pending", price: 110, on: "2026-12-10", status: "pending" });
  await storePrice(db.sql, placeId, { name: "Rejected", price: 120, on: "2026-12-10", status: "rejected" });
  await storePrice(db.sql, placeId, { name: "Deleted", price: 130, on: "2026-12-10", columns: { deleted_at: gone } });
  await storePrice(db.sql, placeId, { name: "Purged", price: 140, on: "2026-12-10", columns: { purged_at: gone } });
  await storePrice(db.sql, placeId, { name: "Superseded", price: 150, on: "2026-12-10", columns: { superseded_at: gone } });
  await storePrice(db.sql, placeId, { name: "Banned", price: 160, on: "2026-12-10", author: "banned-author" });
  await storePrice(db.sql, placeId, { name: "Once banned", price: 170, on: "2026-12-10", author: "freed-author" });
  // The newer, hidden reports of "Shown" leave its older price current, with no earlier one.
  await storePrice(db.sql, placeId, { name: "Shown", price: 500, on: "2026-12-15", author: "banned-author" });
  await storePrice(db.sql, placeId, { name: "Shown", price: 600, on: "2026-12-16", status: "pending" });
  await db.sql`INSERT INTO ugc.community_bans (author_token_hash, reason, banned_by, expires_at) VALUES
    ('banned-author', 'spam', 'moderator', NULL), ('freed-author', 'spam', 'moderator', now() - interval '1 day')`;

  const body = await community(placeId);

  expect(namesOf(body)).toEqual([["Shown", 100], ["Once banned", 170]]);
  expect(body.community!.sections[0]!.items[0]).toMatchObject({ earlier_price_bdt: null, earlier_observed_on: null });
});

test("c4c a merged id answers with the survivor's prices; a hidden place is not found", async () => {
  const survivor = await insertPlace(db.sql);
  const loser = await insertPlace(db.sql, {
    source: "overture", source_id: `ovt-${crypto.randomUUID()}`, source_license: "CDLA-Permissive-2.0",
    merged_into: survivor, is_active: false,
  });
  await storePrice(db.sql, survivor, { price: 160, on: "2026-12-10" });
  const hidden = await insertPlace(db.sql, { is_hidden: true });

  const merged = await community(loser);

  expect([merged.place_id, merged.merged_from]).toEqual([survivor, loser]);
  expect(namesOf(merged)).toEqual([["Tehari", 160]]);
  expect((await get(hidden, "?include=community")).status).toBe(404);
});

test("c5 mode off shows nothing, read_only takes no submissions, and only include is checked", async () => {
  const placeId = await insertPlace(db.sql);
  await storePrice(db.sql, placeId, { price: 160, on: "2026-12-10" });

  const off = await community(placeId, "off");
  const readOnly = await community(placeId, "read_only");
  const unknown = await get(placeId, "?include=foo");
  const empty = await get(placeId, "?include=");
  const ignored = await get(PINNED, "?v=123");

  expect(off.community).toMatchObject({ mode: "off", accepts_submissions: false, closed_reason: "mode", sections: [] });
  expect(readOnly.community).toMatchObject({ mode: "read_only", accepts_submissions: false, closed_reason: "mode" });
  expect(namesOf(readOnly)).toEqual([["Tehari", 160]]);
  for (const res of [unknown, empty]) {
    expect([res.status, (await res.json()).error.code]).toEqual([400, "INVALID_QUERY"]);
  }
  expect([ignored.status, ignored.headers.get("ETag")]).toEqual([200, GOLDEN.etag]);
});
