import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withTempTravelDb } from "../support/pg";

describe("Travel ODbL and R13 boundary invariants", () => {
  it("prevents any FK from ODbL tables (places, place_photos) to ugc or other non-ODbL tables", async () => {
    await withTempTravelDb(async (sql) => {
      const violations = await sql<{ readonly conname: string; readonly from_table: string; readonly to_table: string }[]>`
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
          AND dst.relname NOT IN (SELECT t FROM allowed_targets)
      `;
      assert.deepEqual([...violations], []);
    });
  });

  it("enforces strictly one-way FKs from ugc.* to public.places", async () => {
    await withTempTravelDb(async (sql) => {
      const keys = await sql<{ readonly conname: string; readonly from_table: string; readonly to_table: string }[]>`
        SELECT con.conname,
               srcns.nspname || '.' || src.relname AS from_table,
               dstns.nspname || '.' || dst.relname AS to_table
        FROM pg_constraint con
        JOIN pg_class src ON src.oid = con.conrelid
        JOIN pg_namespace srcns ON srcns.oid = src.relnamespace
        JOIN pg_class dst ON dst.oid = con.confrelid
        JOIN pg_namespace dstns ON dstns.oid = dst.relnamespace
        WHERE con.contype = 'f'
          AND 'ugc' IN (srcns.nspname, dstns.nspname)
      `;

      const pairs = keys.map((k) => `${k.from_table}->${k.to_table}`);
      assert.equal(pairs.includes("ugc.travel_view_dedup->public.places"), true);
      assert.equal(pairs.includes("ugc.place_stats->public.places"), true);
      assert.equal(pairs.includes("ugc.place_reviews->public.places"), true);

      const violations = keys.filter(
        (k) =>
          !k.from_table.startsWith("ugc.") ||
          (!k.to_table.startsWith("ugc.") && k.to_table !== "public.places"),
      );
      assert.deepEqual(violations, []);
    });
  });

  it("keeps UGC metrics off public.places and enforces wikimedia-only source on public.place_photos", async () => {
    await withTempTravelDb(async (sql) => {
      const ugcColsOnPlaces = await sql<{ readonly column_name: string }[]>`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'places'
          AND column_name ~ '(view_count|rating|popularity|review)'
      `;
      assert.deepEqual([...ugcColsOnPlaces], []);

      const [photoChk] = await sql<{ readonly def: string }[]>`
        SELECT pg_get_constraintdef(c.oid) AS def
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'place_photos'
          AND c.conname = 'place_photos_source_chk'
      `;
      assert.ok(photoChk, "place_photos_source_chk must exist");
      assert.equal(photoChk.def.includes("wikimedia"), true);
      assert.equal(photoChk.def.includes("ugc"), false);
    });
  });
});

