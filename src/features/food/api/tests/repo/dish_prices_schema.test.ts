/// <reference types="bun" />
// ugc.community_dish_prices and its satellites (migration 0028, v0.9, ADR-F16): guest dish prices live outside the
// ODbL tables (R13), and the database itself refuses rows and counts the API must never write.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { DISH_CATEGORIES } from "../../../contract/enums";
import { createTestDb, type TestDb, upSection } from "../support/db";
import { insertDishPrice, insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);
const CHECK_VIOLATION = "23514";
const UNIQUE_VIOLATION = "23505";

let db: TestDb;
let placeId: string;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
  placeId = await insertPlace(db.sql);
});
afterAll(() => db?.drop());

test("a valid price is stored and read back, starting without confirmations, immunity, supersede or erasure", async () => {
  const id = await insertDishPrice(db.sql, placeId);

  const [row] = await db.sql`SELECT * FROM ugc.community_dish_prices WHERE id = ${id}`;
  expect(row).toMatchObject({
    place_id: placeId, category: "biryani_polao", dish_name_en: "Tehari", dish_name_bn: null, dish_key: "tehari|half",
    option: "Half", servings: null, price_bdt: 160, moderation_status: "approved", report_immune: false,
    confirmation_count: 0, last_confirmed_at: null, superseded_at: null, superseded_by: null, deleted_at: null,
    purged_at: null, reports_counted_from: null, dish_name_roman: null, user_id: null,
  });
});

/** The Dhaka calendar day `offset` days from today, as the database counts it. */
async function dhakaDay(offset: number): Promise<string> {
  const [row] = await db.sql`SELECT ((now() AT TIME ZONE 'Asia/Dhaka')::date + ${offset}::int)::text AS day`;
  return row!.day as string;
}

const refused: [string, Record<string, string | number | null>][] = [
  ["a price of 9", { price_bdt: 9 }],
  ["a price of 25001", { price_bdt: 25001 }],
  ["an unknown category", { category: "pizza" }],
  ["a 1-character name", { dish_name_en: "T" }],
  ["a 61-character name", { dish_name_en: "T".repeat(61) }],
  ["both names", { dish_name_bn: "তেহারি" }],
  ["no name on a live row", { dish_name_en: null }],
  ["0 servings", { servings: 0 }],
  ["21 servings", { servings: 21 }],
  ["an empty option", { option: "" }],
  ["a 31-character option", { option: "x".repeat(31) }],
  ["a 2-character dish key", { dish_key: "t|" }],
  ["a confidence of 1.5", { moderation_confidence: 1.5 }],
  ["an unknown moderation status", { moderation_status: "live" }],
  ["a negative confirmation count", { confirmation_count: -1 }],
  ["a superseded_by without superseded_at", { superseded_by: "SELF" }],
];

test.each(refused)("c2 %s is refused", async (_what, overrides) => {
  const existing = await insertDishPrice(db.sql, placeId);
  const row = overrides.superseded_by === "SELF" ? { ...overrides, superseded_by: existing } : overrides;

  await expect(insertDishPrice(db.sql, placeId, row)).rejects.toMatchObject({ code: CHECK_VIOLATION });
});

test("c2 every DishCategory is accepted, and a missing moderation status is refused", async () => {
  for (const [i, category] of DISH_CATEGORIES.entries()) {
    await insertDishPrice(db.sql, placeId, { category, dish_key: `dish-${i}|` });
  }

  await expect(db.sql`INSERT INTO ugc.community_dish_prices
    (client_id, place_id, category, dish_name_en, dish_key, dish_name_norm, price_bdt, observed_on, author_token_hash)
    VALUES (gen_random_uuid(), ${placeId}, 'other', 'Tea', 'tea|', 'tea', 20, current_date, 'no-status')`)
    .rejects.toMatchObject({ code: "23502" });
});

test("c2 text may be missing once the row is rejected, deleted or purged, and not before", async () => {
  const gone = { dish_name_en: null, dish_key: null, dish_name_norm: null, option: null };

  await insertDishPrice(db.sql, placeId, { ...gone, moderation_status: "rejected" });
  await insertDishPrice(db.sql, placeId, { ...gone, deleted_at: "2026-12-01T00:00:00Z" });
  await insertDishPrice(db.sql, placeId, { ...gone, purged_at: "2026-12-01T00:00:00Z" });
  await expect(insertDishPrice(db.sql, placeId, { ...gone, moderation_status: "pending" }))
    .rejects.toMatchObject({ code: CHECK_VIOLATION });
});

// Spec §4: the CHECK is a backstop one day looser on each side than the API's rule (today back to 30 days).
test("c2 observed_on may be a day ahead or 31 days back of the Dhaka day, and not further", async () => {
  await insertDishPrice(db.sql, placeId, { observed_on: await dhakaDay(1), dish_key: "ahead|" });
  await insertDishPrice(db.sql, placeId, { observed_on: await dhakaDay(-31), dish_key: "behind|" });

  for (const offset of [2, -32]) {
    await expect(insertDishPrice(db.sql, placeId, { observed_on: await dhakaDay(offset), dish_key: `off${offset}|` }))
      .rejects.toMatchObject({ code: CHECK_VIOLATION });
  }
});

test("c2 one author's client_id makes one row, and two authors may use the same one", async () => {
  const clientId = crypto.randomUUID();
  await insertDishPrice(db.sql, placeId, { client_id: clientId, author_token_hash: "author-a" });

  await insertDishPrice(db.sql, placeId, { client_id: clientId, author_token_hash: "author-b" });
  await expect(insertDishPrice(db.sql, placeId, { client_id: clientId, author_token_hash: "author-a", dish_key: "other|" }))
    .rejects.toMatchObject({ code: UNIQUE_VIOLATION });
});

test("c3 a second live report of one dish by one author on one place is refused, until the first is out of the way", async () => {
  const author = "author-live";
  const live = { author_token_hash: author, dish_key: "kacchi|full" };
  const first = await insertDishPrice(db.sql, placeId, live);

  await expect(insertDishPrice(db.sql, placeId, live)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  await insertDishPrice(db.sql, placeId, { ...live, author_token_hash: "someone-else" });
  await insertDishPrice(db.sql, placeId, { ...live, dish_key: "kacchi|half" });
  const other = await insertPlace(db.sql);
  await insertDishPrice(db.sql, other, live);

  for (const out of [
    db.sql`UPDATE ugc.community_dish_prices SET superseded_at = now() WHERE id = ${first}`,
    db.sql`UPDATE ugc.community_dish_prices SET deleted_at = now() WHERE id = ${first}`,
    db.sql`UPDATE ugc.community_dish_prices SET moderation_status = 'rejected' WHERE id = ${first}`,
  ]) {
    await db.sql`UPDATE ugc.community_dish_prices SET superseded_at = NULL, deleted_at = NULL, moderation_status = 'approved'
      WHERE id = ${first}`;
    await db.sql`DELETE FROM ugc.community_dish_prices WHERE author_token_hash = ${author} AND id <> ${first}`;
    await out;
    const second = await insertDishPrice(db.sql, placeId, live);
    await db.sql`DELETE FROM ugc.community_dish_prices WHERE id = ${second}`;
  }
});

/** A "Still accurate" as the API would store it: no `counted`, which only the trigger decides. Returns the stored row, or null on a repeat. */
async function confirm(priceId: string, token: string, ip: string | null, daysAgo = 0) {
  const [row] = await db.sql`INSERT INTO ugc.community_dish_confirmations
    (dish_price_id, confirmer_token_hash, confirmer_ip_hash, created_at)
    VALUES (${priceId}, ${token}, ${ip}, now() - ${daysAgo} * interval '1 day')
    ON CONFLICT DO NOTHING RETURNING counted`;
  return row ? (row.counted as boolean) : null;
}

const confirmationsOf = async (priceId: string) => {
  const [row] = await db.sql`SELECT confirmation_count::int AS n, last_confirmed_at FROM ugc.community_dish_prices WHERE id = ${priceId}`;
  return row!;
};

test("c4 a second confirmation by the same token inserts nothing and changes nothing", async () => {
  const price = await insertDishPrice(db.sql, placeId);
  expect(await confirm(price, "tok-1", "net-1")).toBe(true);
  const before = await confirmationsOf(price);

  expect(await confirm(price, "tok-1", "net-2")).toBeNull();

  expect(await confirmationsOf(price)).toEqual(before);
  const [{ n }] = await db.sql`SELECT count(*)::int AS n FROM ugc.community_dish_confirmations WHERE dish_price_id = ${price}`;
  expect(n).toBe(1);
});

test("c4 a confirmation from a new token on a new network counts, and refreshes the price", async () => {
  const price = await insertDishPrice(db.sql, placeId);
  expect(await confirm(price, "tok-a", "net-a")).toBe(true);
  expect(await confirm(price, "tok-b", "net-b")).toBe(true);

  const row = await confirmationsOf(price);

  expect(row.n).toBe(2);
  expect(row.last_confirmed_at).toBeInstanceOf(Date);
});

test("c4 a new token on a network that counted 6 days ago is stored but not counted; at 8 days it counts again (D6)", async () => {
  const sixDays = await insertDishPrice(db.sql, placeId);
  expect(await confirm(sixDays, "tok-old", "net-shared", 6)).toBe(true);
  expect(await confirm(sixDays, "tok-new", "net-shared")).toBe(false);
  expect((await confirmationsOf(sixDays)).n).toBe(1);
  const [{ stored }] = await db.sql`SELECT count(*)::int AS stored FROM ugc.community_dish_confirmations WHERE dish_price_id = ${sixDays}`;
  expect(stored).toBe(2);

  const eightDays = await insertDishPrice(db.sql, placeId);
  expect(await confirm(eightDays, "tok-old", "net-shared", 8)).toBe(true);
  expect(await confirm(eightDays, "tok-new", "net-shared")).toBe(true);
  expect((await confirmationsOf(eightDays)).n).toBe(2);
});

test("c4 a network that counted on one price may count on another price at once", async () => {
  const [one, two] = [await insertDishPrice(db.sql, placeId), await insertDishPrice(db.sql, placeId)];

  expect(await confirm(one, "tok-x", "net-x")).toBe(true);
  expect(await confirm(two, "tok-y", "net-x")).toBe(true);
});

test("c4 a confirmation with an unknown network is stored, never counted, and leaves the price as it was", async () => {
  const price = await insertDishPrice(db.sql, placeId);

  expect(await confirm(price, "tok-n1", null)).toBe(false);
  expect(await confirm(price, "tok-n2", null)).toBe(false);

  expect(await confirmationsOf(price)).toEqual({ n: 0, last_confirmed_at: null });
});

test("c4 deleting a price takes its confirmations with it", async () => {
  const price = await insertDishPrice(db.sql, placeId);
  await confirm(price, "tok-del", "net-del");

  await db.sql`DELETE FROM ugc.community_dish_prices WHERE id = ${price}`;

  const [{ n }] = await db.sql`SELECT count(*)::int AS n FROM ugc.community_dish_confirmations WHERE dish_price_id = ${price}`;
  expect(n).toBe(0);
});

/** A report as the API would store it: a repeat by the same token replaces the earlier one. */
const report = (priceId: string, token: string, ip: string | null, reason = "wrong_price") => db.sql`
  INSERT INTO ugc.community_dish_reports (dish_price_id, reporter_token_hash, reporter_ip_hash, reason)
  VALUES (${priceId}, ${token}, ${ip}, ${reason})
  ON CONFLICT (dish_price_id, reporter_token_hash)
  DO UPDATE SET reason = EXCLUDED.reason, reporter_ip_hash = EXCLUDED.reporter_ip_hash, created_at = now()`;

const statusOf = async (priceId: string) => {
  const [row] = await db.sql`SELECT moderation_status FROM ugc.community_dish_prices WHERE id = ${priceId}`;
  return row!.moderation_status as string;
};

test("c5 three tokens on three networks move an approved price to pending, and two do not", async () => {
  const price = await insertDishPrice(db.sql, placeId);

  await report(price, "rep-1", "rnet-1");
  await report(price, "rep-2", "rnet-2");
  expect(await statusOf(price)).toBe("approved");
  await report(price, "rep-3", "rnet-3");

  expect(await statusOf(price)).toBe("pending");
});

test("c5 three tokens on one network do not hide a price, and nor does a repeat by one token", async () => {
  const shared = await insertDishPrice(db.sql, placeId);
  for (const token of ["rep-a", "rep-b", "rep-c"]) await report(shared, token, "rnet-shared");
  const repeated = await insertDishPrice(db.sql, placeId);
  for (const reason of ["spam", "abuse", "other"]) await report(repeated, "rep-solo", "rnet-solo", reason);

  expect(await statusOf(shared)).toBe("approved");
  expect(await statusOf(repeated)).toBe("approved");
});

test("c5 reports without a known network never hide a price", async () => {
  const price = await insertDishPrice(db.sql, placeId);

  for (const token of ["rep-n1", "rep-n2", "rep-n3"]) await report(price, token, null);

  expect(await statusOf(price)).toBe("approved");
});

test("c5 an immune price stays approved, and so does one whose earlier reports a moderator discounted", async () => {
  const immune = await insertDishPrice(db.sql, placeId, { report_immune: true });
  const discounted = await insertDishPrice(db.sql, placeId, { reports_counted_from: "2999-01-01T00:00:00Z" });

  for (const price of [immune, discounted]) {
    for (const [i, token] of ["rep-i1", "rep-i2", "rep-i3"].entries()) await report(price, token, `inet-${i}`);
  }

  expect(await statusOf(immune)).toBe("approved");
  expect(await statusOf(discounted)).toBe("approved");
});

test("c5 deleting a price takes its reports with it, and a report names a known reason only", async () => {
  const price = await insertDishPrice(db.sql, placeId);
  await report(price, "rep-d", "rnet-d");

  await expect(report(price, "rep-e", "rnet-e", "boring")).rejects.toMatchObject({ code: CHECK_VIOLATION });
  await db.sql`DELETE FROM ugc.community_dish_prices WHERE id = ${price}`;

  const [{ n }] = await db.sql`SELECT count(*)::int AS n FROM ugc.community_dish_reports WHERE dish_price_id = ${price}`;
  expect(n).toBe(0);
});

// Spec §4.2, §13.4: every grant of 0028 sits behind a pg_roles check. The roles are renamed to ones that do not
// exist, so that a grant outside its guard would fail here (a role cannot be dropped on the shared test server).
test("c7 0028 applies on a database where food_api and food_worker do not exist", async () => {
  const bare = await createTestDb();
  try {
    await bare.migrate("0027");
    const withoutRoles = upSection("0028_ugc_dish_prices.sql")
      .replaceAll("food_api", "absent_api_role").replaceAll("food_worker", "absent_worker_role");

    await bare.sql.unsafe(withoutRoles);

    const [row] = await bare.sql`SELECT to_regclass('ugc.community_dish_prices') IS NOT NULL AS made`;
    expect(row!.made).toBe(true);
  } finally {
    await bare.drop();
  }
});
