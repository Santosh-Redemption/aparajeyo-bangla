/// <reference types="bun" />
// v0.6 A1-1 (ADR-F05): migration 0023_merge_transfer, up and down.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { createTestDb, type TestDb } from "../support/db";
import { insertPlace, seedGeo } from "../support/fixtures";

setDefaultTimeout(180_000);

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
  // Up to 0023 only, so that rollback runs 0023's down.
  await db.migrate("0023");
  await seedGeo(db.sql);
});
afterEach(() => db?.drop());

test("an automated drop is stored as dismissed, and down turns it back into pending", async () => {
  const primary = await insertPlace(db.sql);
  const candidate = await insertPlace(db.sql, { source: "overture", source_id: "ovt-dropped" });
  await db.sql`
    INSERT INTO conflation_review_queue (primary_place_id, candidate_place_id, distance_m, name_similarity, status)
    VALUES (${primary}, ${candidate}, 12.5, 0.2, 'dismissed')`;

  await db.rollback();

  const rows = await db.sql`SELECT status FROM conflation_review_queue`;
  expect(rows.map((r) => r.status)).toEqual(["pending"]);
});

test("down refuses while a merge is applied, and changes nothing", async () => {
  const survivor = await insertPlace(db.sql);
  const loser = await insertPlace(db.sql, { source: "overture", source_id: "ovt-merged" });
  await db.sql`
    INSERT INTO ugc.place_merges (loser_place_id, survivor_place_id, actor)
    VALUES (${loser}, ${survivor}, 'importer')`;

  await expect(db.rollback()).rejects.toThrow(/merge/);

  const [latest] = await db.sql`SELECT max(version) AS version FROM schema_migrations`;
  const merges = await db.sql`SELECT loser_place_id FROM ugc.place_merges`;
  expect([latest!.version, merges.length]).toEqual(["0023", 1]);
});
