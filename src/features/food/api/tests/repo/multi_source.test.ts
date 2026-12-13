/// <reference types="bun" />
// v0.6 B-1 (ADR-F03, ADR-F06): migration 0024_multi_source. Provenance moves to place_source_records,
// and is_active is derived from presence, merges and the Reality Gate.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { createTestDb, type TestDb } from "../support/db";
import { insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
  await db.migrate("0023");
  await seedGeo(db.sql);
});
afterEach(() => db?.drop());

/** A legacy survivor listing one merged row and one member that no longer has a row. */
async function seedLegacy() {
  const loser = await insertPlace(db.sql, {
    source: "overture", source_id: "ovt-member", source_license: "CDLA-Permissive-2.0", is_active: false,
  });
  const survivor = await insertPlace(db.sql, { source_id: "node/1" });
  await db.sql`UPDATE places SET merged_into = ${survivor}, tags = '{"phone": "+8801711000001"}'::jsonb
                WHERE id = ${loser}`;
  await db.sql`UPDATE places SET merged_source_ids = '["ovt-member", "ovt-gone"]'::jsonb,
                       tags = '{"phone": "+8801711000001", "cuisine": "kebab"}'::jsonb
                WHERE id = ${survivor}`;
  const plain = await insertPlace(db.sql, { source_id: "node/2" });
  const missing = await insertPlace(db.sql, { source_id: "node/3", is_active: false });
  return { loser, survivor, plain, missing };
}

async function records() {
  return await db.sql`
    SELECT place_id, source, source_id, license, contributed_fields
    FROM place_source_records ORDER BY source, source_id`;
}

test("the backfill gives every place one self record, and each legacy member a record on its survivor", async () => {
  const { loser, survivor, plain, missing } = await seedLegacy();

  await db.migrate();

  expect((await records()).map((r) => [r.source_id, r.place_id, r.license])).toEqual([
    ["node/1", survivor, "ODbL-1.0"],
    ["node/2", plain, "ODbL-1.0"],
    ["node/3", missing, "ODbL-1.0"],
    ["ovt-gone", survivor, "CDLA-Permissive-2.0"],
    ["ovt-member", survivor, "CDLA-Permissive-2.0"],
  ]);
  // What the survivor took from its member, so that a re-import keeps it (keep_merged_details).
  const member = (await records()).find((r) => r.source_id === "ovt-member")!;
  expect(member.contributed_fields).toEqual({ name_en: "Test Kitchen", phone: "+8801711000001" });
  // An inactive row that is not merged counts as missing, so the derived is_active stays false.
  const [row] = await db.sql`SELECT missed_imports, is_active FROM places WHERE id = ${missing}`;
  expect([row!.missed_imports, row!.is_active]).toEqual([2, false]);
  expect(loser).toBeString();
});

test("down then up gives the same records", async () => {
  await seedLegacy();
  await db.migrate();
  const first = await records();

  await db.rollback();
  await db.migrate();

  expect(await records()).toEqual(first);
});

test("an editor's override publishes a quarantined place that is present", async () => {
  await db.migrate();
  const place = await insertPlace(db.sql);
  await db.sql`UPDATE places SET publish_state = 'quarantined', quarantine_reasons = '{home_kitchen}' WHERE id = ${place}`;
  const [quarantined] = await db.sql`SELECT is_active FROM places WHERE id = ${place}`;

  await db.sql`UPDATE places SET publish_state_override = 'published' WHERE id = ${place}`;

  const [promoted] = await db.sql`SELECT is_active FROM places WHERE id = ${place}`;
  expect([quarantined!.is_active, promoted!.is_active]).toEqual([false, true]);
});

test("setting is_active on a merged place succeeds and leaves it inactive", async () => {
  await db.migrate();
  const survivor = await insertPlace(db.sql);
  const loser = await insertPlace(db.sql, { source: "overture", source_id: "ovt-x", is_active: false });
  await db.sql`UPDATE places SET merged_into = ${survivor} WHERE id = ${loser}`;

  await db.sql`UPDATE places SET is_active = true WHERE id = ${loser}`;

  const [row] = await db.sql`SELECT is_active FROM places WHERE id = ${loser}`;
  expect(row!.is_active).toBe(false);
});

test.each(["foursquare", "alltheplaces", "chain_scraper"])("a %s place and its reject can be stored", async (source) => {
  await db.migrate();
  const place = await insertPlace(db.sql, { source, source_id: `${source}:1`, source_license: "CC0-1.0" });
  await db.sql`INSERT INTO food_import_rejects (run_id, source, source_id, reason) VALUES (1, ${source}, 'x', 'no_name')`;
  const [rank] = await db.sql`SELECT food_survivor_rank('CC0-1.0', ${source}) AS r`;
  expect([place, rank!.r]).toEqual([expect.any(String), expect.any(Number)]);
});

test("the survivor rank puts any ODbL row first, then osm, chain_scraper, foursquare, alltheplaces, overture", async () => {
  await db.migrate();
  const [row] = await db.sql`
    SELECT array_agg(s ORDER BY food_survivor_rank(l, s), s) AS ranked
    FROM (VALUES ('Apache-2.0', 'foursquare'), ('CC0-1.0', 'alltheplaces'), ('ODbL-1.0', 'overture'),
                 ('first-party-facts', 'chain_scraper'), ('CDLA-Permissive-2.0', 'overture'), ('ODbL-1.0', 'osm'))
           AS t (l, s)`;
  expect(row!.ranked).toEqual(["osm", "overture", "chain_scraper", "foursquare", "alltheplaces", "overture"]);
});
