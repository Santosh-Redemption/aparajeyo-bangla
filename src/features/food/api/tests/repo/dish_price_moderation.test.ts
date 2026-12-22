/// <reference types="bun" />
// The moderator's tools of migration 0028 for community dish prices (v0.9, spec §4.1, ADR-F13): the queue and the
// functions that run in Supabase Studio as the database owner.
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { createCommunityRepository } from "../../community_repository";
import { createPgPool } from "../../db";
import { createDishPriceRepository } from "../../dish_price_repository";
import { createTestDb, type TestDb } from "../support/db";
import { asFoodApi } from "../support/dish_prices";
import { brandMenuOf, insertDishPrice, insertMenu, insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

let db: TestDb;
let placeId: string;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
  placeId = await insertPlace(db.sql, { name_en: "Hotel Al-Amin" });
});
beforeEach(async () => {
  await db.sql`TRUNCATE ugc.community_dish_prices, ugc.community_bans CASCADE`;
});
afterAll(() => db?.drop());

type Overrides = Record<string, string | number | boolean | null>;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
/** A pending price. `created_at` days ago means it was seen that day too, as the table's CHECK expects. */
const pending = (overrides: Overrides = {}) => {
  const seen: Overrides = typeof overrides.created_at === "string" ? { observed_on: overrides.created_at.slice(0, 10) } : {};
  return insertDishPrice(db.sql, placeId, { moderation_status: "pending", ...seen, ...overrides });
};
const queue = () => db.sql`SELECT * FROM ugc.community_menu_queue`;

let people = 0;
/** One report by someone new, on a network of their own. */
const report = (priceId: string, reason = "wrong_price") => db.sql`INSERT INTO ugc.community_dish_reports
  (dish_price_id, reporter_token_hash, reporter_ip_hash, reason)
  VALUES (${priceId}, ${`reporter-${++people}`}, ${`network-${people}`}, ${reason})`;

const moderate = async (id: string, decision: string, moderator = "Rima") => {
  const [row] = await db.sql`SELECT ugc.moderate_dish_price(${id}, ${decision}, ${moderator}) AS result`;
  return row!.result as string;
};
const priceRow = async (id: string) => (await db.sql`SELECT * FROM ugc.community_dish_prices WHERE id = ${id}`)[0]!;

test("c1 the queue lists pending prices, the most reported first and then the oldest", async () => {
  const newer = await pending({
    dish_name_en: "Kacchi", dish_key: "kacchi|full", option: "Full", servings: 2, price_bdt: 380, moderation_category: "other",
    moderation_reason: "unusual price", created_at: daysAgo(1),
  });
  const older = await pending({ created_at: daysAgo(2), dish_key: "tehari|half" });
  const reported = await pending({ created_at: daysAgo(1), dish_key: "borhani|glass", dish_name_en: "Borhani" });
  await report(reported, "wrong_price");
  await report(reported, "spam");
  await report(reported, "spam");
  await insertDishPrice(db.sql, placeId, { dish_key: "approved|x" });
  await pending({ dish_key: "gone|x", deleted_at: daysAgo(0), dish_name_en: null, dish_name_norm: null });

  const rows = await queue();

  expect(rows.map((row) => row.id)).toEqual([reported, older, newer]);
  expect(rows[0]).toMatchObject({
    id: reported, place_id: placeId, place_name: "Hotel Al-Amin", district_id: "BD3026", category: "biryani_polao",
    dish_name_en: "Borhani", dish_name_bn: null, reporters: 3, report_reasons: ["spam", "wrong_price"], official_menu: false,
  });
  expect(rows[2]).toMatchObject({
    id: newer, dish_name_en: "Kacchi", option: "Full", servings: 2, price_bdt: 380, moderation_category: "other",
    moderation_reason: "unusual price", reporters: 0, report_reasons: [],
  });
});

test("c1 reports that a decision settled do not count", async () => {
  const price = await pending();
  await report(price);
  await db.sql`UPDATE ugc.community_dish_prices SET reports_counted_from = now() + interval '1 minute' WHERE id = ${price}`;

  const [row] = await queue();

  expect(row).toMatchObject({ id: price, reporters: 0, report_reasons: [] });
});

test("c2 official_menu is true for a place that rule P1 closes, and false once its menu is 60 days old", async () => {
  const price = await pending();
  expect((await queue())[0]!.official_menu).toBe(false);

  await insertMenu(db.sql, placeId, brandMenuOf("al_amin", [["Burger", 250]], new Date()));
  expect((await queue())[0]!.official_menu).toBe(true);

  await db.sql`UPDATE menu_sources SET last_ok_at = now() - interval '61 days'`;
  expect((await queue())[0]).toMatchObject({ id: price, official_menu: false });
  await db.sql`UPDATE menu_sources SET last_ok_at = now(), status = 'retired'`;
  expect((await queue())[0]!.official_menu).toBe(false);
  await db.sql`UPDATE menu_sources SET status = 'ok'`;
  await db.sql`UPDATE menu_items SET is_active = false`;
  expect((await queue())[0]!.official_menu).toBe(false);
});

test("c3 approve publishes the price and makes it immune to the reports it already has", async () => {
  const price = await pending();
  for (let i = 0; i < 3; i++) await report(price);

  const result = await moderate(price, "approve");

  expect(result).toBe(`dish price ${price}: approved by Rima`);
  expect(await priceRow(price)).toMatchObject({
    moderation_status: "approved", report_immune: true, moderated_by: "Rima", reports_counted_from: expect.any(Date),
    moderated_at: expect.any(Date),
  });
  expect([...(await queue())]).toEqual([]);
  await report(price);
  await report(price);
  await report(price);
  expect((await priceRow(price)).moderation_status).toBe("approved");
});

test("c3 reject erases what the author wrote and keeps the row", async () => {
  const price = await pending({ moderation_reason: "looks like advertising", dish_name_roman: "tehari" });

  const result = await moderate(price, "reject", "Karim");

  expect(result).toBe(`dish price ${price}: rejected by Karim`);
  expect(await priceRow(price)).toMatchObject({
    moderation_status: "rejected", dish_name_en: null, dish_name_bn: null, dish_key: null, dish_name_norm: null,
    dish_name_roman: null, option: null, moderation_reason: null, moderated_by: "Karim", price_bdt: 160,
  });
  expect([...(await queue())]).toEqual([]);
});

test("c3 a pending price its author deleted keeps no reason, which could quote the text", async () => {
  const price = await pending({ moderation_reason: "the name Tehari looks like advertising", author_token_hash: "self" });
  const asApi = createPgPool(asFoodApi(db.url));

  await createDishPriceRepository(asApi).remove(price, "self").finally(() => asApi.end());

  expect(await priceRow(price)).toMatchObject({ dish_name_en: null, moderation_reason: null, deleted_at: expect.any(Date) });
  expect([...(await queue())]).toEqual([]);
});

test("c3 an unknown decision, a missing or unknown price, an empty moderator, a deleted, purged or rejected price are errors", async () => {
  const price = await pending();
  const rejected = await pending({ dish_key: "r|x" });
  await moderate(rejected, "reject");
  const deleted = await pending({ dish_key: "d|x" });
  await db.sql`UPDATE ugc.community_dish_prices SET deleted_at = now(), dish_name_en = NULL, dish_key = NULL, dish_name_norm = NULL WHERE id = ${deleted}`;
  const purged = await pending({ dish_key: "p|x" });
  await db.sql`UPDATE ugc.community_dish_prices SET purged_at = now(), dish_name_en = NULL, dish_key = NULL, dish_name_norm = NULL WHERE id = ${purged}`;

  await expect(moderate(price, "publish")).rejects.toThrow("the decision must be 'approve' or 'reject'");
  await expect(moderate(price, "approve", "  ")).rejects.toThrow("the moderator's name is missing");
  await expect(moderate(price, "approve", null as unknown as string)).rejects.toThrow("the moderator's name is missing");
  await expect(moderate(crypto.randomUUID(), "approve")).rejects.toThrow("there is no dish price");
  await expect(moderate(rejected, "approve")).rejects.toThrow("was rejected, and its text is erased");
  await expect(moderate(deleted, "approve")).rejects.toThrow("was deleted by its author");
  await expect(moderate(purged, "reject")).rejects.toThrow("was purged");

  expect((await priceRow(price)).moderation_status).toBe("pending");
});

test("c3 a decision works on a price that does not wait in the queue, and a rejection can be repeated", async () => {
  const approved = await insertDishPrice(db.sql, placeId);

  await moderate(approved, "reject");

  expect((await priceRow(approved)).moderation_status).toBe("rejected");
  await moderate(approved, "reject");
});

test("c4 ban_dish_price_author blocks the author's next community post, also after the price was rejected", async () => {
  const author = "author-to-ban";
  const price = await pending({ author_token_hash: author });
  await moderate(price, "reject");
  const community = createCommunityRepository(db.sql);
  expect(await community.isBanned(author)).toBe(false);

  const [row] = await db.sql`SELECT ugc.ban_dish_price_author(${price}, 'advertising', 30, 'Rima') AS result`;

  expect(row!.result).toMatch(new RegExp(`^the author of dish price ${price} is banned until \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} Dhaka time, by Rima$`));
  expect(await community.isBanned(author)).toBe(true);
  const [{ n }] = await db.sql`SELECT count(*)::int AS n FROM ugc.community_bans WHERE author_token_hash = ${author}`;
  expect(n).toBe(1);
});

test("c4 a ban without an end, on a deleted price, and the argument checks", async () => {
  const deleted = await pending({ author_token_hash: "author-deleted" });
  await db.sql`UPDATE ugc.community_dish_prices SET deleted_at = now(), dish_name_en = NULL, dish_key = NULL, dish_name_norm = NULL WHERE id = ${deleted}`;

  const [row] = await db.sql`SELECT ugc.ban_dish_price_author(${deleted}, 'spam', NULL, 'Rima') AS result`;

  expect(row!.result).toContain("without an end date");
  expect(await createCommunityRepository(db.sql).isBanned("author-deleted")).toBe(true);
  for (const [call, message] of [
    [db.sql`SELECT ugc.ban_dish_price_author(${deleted}, ' ', 1, 'Rima')`, "the reason is missing"],
    [db.sql`SELECT ugc.ban_dish_price_author(${deleted}, 'spam', 0, 'Rima')`, "the number of days must be 1 or more"],
    [db.sql`SELECT ugc.ban_dish_price_author(${deleted}, 'spam', 1, '')`, "the moderator's name is missing"],
    [db.sql`SELECT ugc.ban_dish_price_author(${crypto.randomUUID()}, 'spam', 1, 'Rima')`, "there is no dish price"],
  ] as const) {
    await expect(call).rejects.toThrow(message);
  }
});

const purge = async () => (await db.sql`SELECT * FROM ugc.purge_community_menus()`)[0]!;

test("c5 the purge erases what readers no longer get, in its five steps, and a second run changes nothing", async () => {
  const rejectedOld = await insertDishPrice(db.sql, placeId, { dish_key: "a|x", moderation_status: "rejected", moderated_at: daysAgo(31), moderation_reason: "ad" });
  const rejectedNew = await insertDishPrice(db.sql, placeId, { dish_key: "b|x", moderation_status: "rejected", moderated_at: daysAgo(10) });
  const staleLong = await insertDishPrice(db.sql, placeId, { dish_key: "c|x", created_at: daysAgo(470), observed_on: daysAgo(471).slice(0, 10) });
  const staleButConfirmed = await insertDishPrice(db.sql, placeId, {
    dish_key: "d|x", created_at: daysAgo(470), observed_on: daysAgo(471).slice(0, 10), last_confirmed_at: daysAgo(10),
  });
  const supersededOld = await insertDishPrice(db.sql, placeId, { dish_key: "e|x", superseded_at: daysAgo(91) });
  const supersededNew = await insertDishPrice(db.sql, placeId, { dish_key: "f|x", superseded_at: daysAgo(80) });
  const live = await insertDishPrice(db.sql, placeId, { dish_key: "g|x" });
  await db.sql`INSERT INTO ugc.community_dish_reports (dish_price_id, reporter_token_hash, reporter_ip_hash, reason, created_at)
    VALUES (${live}, 'old-reporter', 'old-net', 'spam', ${daysAgo(100)}), (${live}, 'new-reporter', 'new-net', 'spam', ${daysAgo(5)})`;
  await db.sql`INSERT INTO ugc.community_dish_confirmations (dish_price_id, confirmer_token_hash, confirmer_ip_hash, created_at)
    VALUES (${live}, 'old-confirmer', 'old-cnet', ${daysAgo(100)}), (${live}, 'new-confirmer', 'new-cnet', ${daysAgo(5)})`;

  expect(await purge()).toEqual({ old_rejections: 1, long_stale: 1, old_superseded: 1, report_hashes: 1, confirmation_hashes: 1 });

  for (const id of [rejectedOld, staleLong, supersededOld]) {
    expect(await priceRow(id)).toMatchObject({
      purged_at: expect.any(Date), dish_name_en: null, dish_name_bn: null, dish_key: null, dish_name_norm: null,
      dish_name_roman: null, option: null, moderation_reason: null, price_bdt: 160,
    });
  }
  for (const id of [rejectedNew, staleButConfirmed, supersededNew, live]) {
    expect((await priceRow(id)).purged_at).toBeNull();
  }
  expect((await priceRow(rejectedNew)).moderation_status).toBe("rejected");
  const reports = await db.sql`SELECT reporter_token_hash AS who, reporter_ip_hash AS net FROM ugc.community_dish_reports ORDER BY who`;
  expect([...reports]).toEqual([{ who: "new-reporter", net: "new-net" }, { who: "old-reporter", net: null }]);
  const confirmations = await db.sql`SELECT confirmer_token_hash AS who, confirmer_ip_hash AS net, counted FROM ugc.community_dish_confirmations ORDER BY who`;
  expect([...confirmations]).toEqual([{ who: "new-confirmer", net: "new-cnet", counted: true }, { who: "old-confirmer", net: null, counted: true }]);

  const before = await db.sql`SELECT * FROM ugc.community_dish_prices ORDER BY id`;
  expect(await purge()).toEqual({ old_rejections: 0, long_stale: 0, old_superseded: 0, report_hashes: 0, confirmation_hashes: 0 });
  expect([...(await db.sql`SELECT * FROM ugc.community_dish_prices ORDER BY id`)]).toEqual([...before]);
});
