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

/** Every foreign key that touches the ugc schema, as schema-qualified names. */
const ugcForeignKeys = () => db.sql`
  SELECT con.conname,
         srcns.nspname || '.' || src.relname AS from_table,
         dstns.nspname || '.' || dst.relname AS to_table
  FROM pg_constraint con
  JOIN pg_class src ON src.oid = con.conrelid
  JOIN pg_namespace srcns ON srcns.oid = src.relnamespace
  JOIN pg_class dst ON dst.oid = con.confrelid
  JOIN pg_namespace dstns ON dstns.oid = dst.relnamespace
  WHERE con.contype = 'f' AND 'ugc' IN (srcns.nspname, dstns.nspname)`;

test("R13: user-generated content points one way only, from ugc to public.places", async () => {
  const keys = [...(await ugcForeignKeys())];

  // Not vacuous: the reviews table does reference the places it reviews.
  expect(keys).toContainEqual(expect.objectContaining({ from_table: "ugc.place_reviews", to_table: "public.places" }));
  // v0.6 A1-1 (ADR-F05): the merge audit also points within ugc (place_review_moves -> place_reviews,
  // place_merges). Nothing in public points into ugc, and ugc points to no other public table.
  const allowed = (to: string) => to === "public.places" || to.startsWith("ugc.");
  const violations = keys.filter((k) => !k.from_table.startsWith("ugc.") || !allowed(k.to_table));
  expect(violations).toEqual([]);
});

test("R13: view counts and review aggregates live in ugc.place_stats, which points one way to public.places", async () => {
  const keys = [...(await ugcForeignKeys())];

  expect(keys).toContainEqual(expect.objectContaining({ from_table: "ugc.place_stats", to_table: "public.places" }));
  // public.places gains no column for them.
  const columns = await db.sql`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'places'
      AND column_name ~ '(view_count|rating|popularity|review)'`;
  expect([...columns]).toEqual([]);
});
