/// <reference types="bun" />
// A permanent guard for the ODbL boundary (Guide §10 Slice 4.5): a foreign key from an ODbL table
// to anything else would tie other data into the open database.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createTestDb, type TestDb } from "../support/db";

setDefaultTimeout(180_000);

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await db.migrate();
});
afterAll(() => db?.drop());

test("no foreign key leads from an ODbL table to a non-ODbL table", async () => {
  // Appendix A.15.
  const violations = await db.sql`
    -- Foreign keys FROM ODbL tables must reference only ODbL tables or the gazetteer.
    WITH odbl(t) AS (VALUES ('places'), ('place_photos')),
         allowed_targets(t) AS (VALUES ('places'), ('geo_districts'), ('geo_upazilas'))
    SELECT con.conname,
           src.relname AS from_table,
           dst.relname AS to_table
    FROM pg_constraint con
    JOIN pg_class src ON src.oid = con.conrelid
    JOIN pg_class dst ON dst.oid = con.confrelid
    WHERE con.contype = 'f'
      AND src.relname IN (SELECT t FROM odbl)
      AND dst.relname NOT IN (SELECT t FROM allowed_targets)`;

  expect([...violations]).toEqual([]);
});
