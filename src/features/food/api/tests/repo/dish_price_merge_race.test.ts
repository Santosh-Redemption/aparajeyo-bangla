/// <reference types="bun" />
// A community dish price sent while merge_places() holds its place (v0.9, ADR-F05): it must not end up on the loser.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { systemClock } from "../../clock";
import { createPgPool } from "../../db";
import { createDishPriceRepository, servedSinceAt } from "../../dish_price_repository";
import { createTestDb, type TestDb } from "../support/db";
import { asFoodApi } from "../support/dish_prices";
import { insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
  await seedGeo(db.sql);
});
afterAll(() => db?.drop());

/** Waits until a statement of this database is blocked on a lock. `db.sql` is not the one that holds it. */
async function someoneWaits(): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    const [row] = await db.sql`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if (row!.waiting > 0) return;
    await Bun.sleep(10);
  }
  throw new Error("nothing waited for a lock");
}

test("a price sent during a merge of its place is not stored on the merged place", async () => {
  const survivor = await insertPlace(db.sql);
  const loser = await insertPlace(db.sql, { source: "overture", source_id: "ovt-loser" });
  const asApi = createPgPool(asFoodApi(db.url));
  const importer = createPgPool(db.url);
  const price = {
    clientId: crypto.randomUUID(), authorHash: "racer", placeId: loser, category: "biryani_polao" as const,
    nameEn: "Tehari", nameBn: null, dishKey: "tehari|", dishNameNorm: "tehari", option: null, servings: null,
    priceBdt: 160, observedOn: new Date().toISOString().slice(0, 10), status: "approved" as const,
    moderation: { source: "rules" as const, category: null, confidence: null, reason: null, judge: null, degraded: null },
  };

  try {
    let creating: Promise<unknown> | undefined;
    // The locks and the write of merge_places() (workers/food_poi_import/merge.py).
    await importer.begin(async (tx) => {
      await tx`SELECT id FROM places WHERE id IN (${loser}, ${survivor}) ORDER BY id FOR UPDATE`;
      await tx`UPDATE places SET merged_into = ${survivor} WHERE id = ${loser}`;
      creating = createDishPriceRepository(asApi).create(price, servedSinceAt(systemClock));
      await someoneWaits();
    });

    expect(await creating).toBeNull();
    expect([...await db.sql`SELECT place_id FROM ugc.community_dish_prices`]).toEqual([]);
  } finally {
    await asApi.end();
    await importer.end();
  }
});
