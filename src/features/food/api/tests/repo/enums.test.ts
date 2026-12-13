/// <reference types="bun" />
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { PLACE_SOURCES } from "../../../contract/enums";
import { createTestDb, type TestDb } from "../support/db";
import { insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);
const CHECK_VIOLATION = "23514";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
});
afterAll(() => db?.drop());

test("an unknown food category is rejected", async () => {
  await expect(insertPlace(db.sql, { category: "pizza" })).rejects.toMatchObject({
    code: CHECK_VIOLATION,
    constraint_name: "places_food_category_chk",
  });
});

test("an unknown cuisine is rejected", async () => {
  await expect(insertPlace(db.sql, { cuisines: ["sushi"] })).rejects.toMatchObject({
    code: CHECK_VIOLATION,
    constraint_name: "places_food_cuisines_chk",
  });
});

test("a food place without a cuisine is rejected", async () => {
  await expect(insertPlace(db.sql, { cuisines: [] })).rejects.toMatchObject({
    code: CHECK_VIOLATION,
    constraint_name: "places_food_cuisines_chk",
  });
});

test("travel places are not bound by the food enums", async () => {
  await insertPlace(db.sql, { overlay_type: "travel", category: "museum", cuisines: [] });
});

test("0005 backfills empty cuisine lists with 'other'", async () => {
  const legacy = await createTestDb();
  try {
    await legacy.migrate("0004");
    await seedGeo(legacy.sql);
    const id = await insertPlace(legacy.sql, { cuisines: [] });

    await legacy.migrate();

    const [row] = await legacy.sql`SELECT cuisines FROM places WHERE id = ${id}`;
    expect(row!.cuisines).toEqual(["other"]);
  } finally {
    await legacy.drop();
  }
});

// v0.6 B-1: contract/enums.ts PLACE_SOURCES and the SQL CHECKs on places and food_import_rejects agree.
test.each(["places_source_check", "food_import_rejects_source_check", "place_source_records_source_check"])(
  "%s allows exactly PLACE_SOURCES",
  async (constraint) => {
    const [row] = await db.sql`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = ${constraint}`;
    const allowed = [...String(row!.def).matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);

    expect(allowed.sort()).toEqual([...PLACE_SOURCES].sort());
  },
);
