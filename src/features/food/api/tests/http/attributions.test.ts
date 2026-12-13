// v0.6 B-3 (ADR-F09, contract §11 M6-M8): credits follow the sources present, and the licenses route.
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodLicensesResponseSchema, FoodPinDetailSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { BOGURA, insertDistrict, insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;

const OSM = "© OpenStreetMap contributors";
const OVERTURE = "© Overture Maps Foundation";
const FOURSQUARE = "© Foursquare Labs, Inc.";
const ALL_CREDITS = `${OSM}, ${OVERTURE}, ${FOURSQUARE}, Data from All the Places, Branch data: chain websites`;

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  t = createTestApp({ databaseUrl: db.url });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

/** A place record of another source, merged into `placeId` (ADR-F03). */
async function addRecord(placeId: string, source: string, sourceId: string, license: string) {
  await db.sql`INSERT INTO place_source_records (place_id, source, source_id, license, last_seen_at)
               VALUES (${placeId}, ${source}, ${sourceId}, ${license}, now())`;
}

test("a place merged from OSM, Overture and Foursquare lists 3 attributions, its own first", async () => {
  const place = await insertPlace(db.sql, { district_id: BOGURA, name_en: "Three Sources" });
  await addRecord(place, "overture", "ovt-three", "CDLA-Permissive-2.0");
  await addRecord(place, "foursquare", "fsq-three", "Apache-2.0");

  const detail = FoodPinDetailSchema.parse(await (await t.app.request(`/api/v1/pins/food/${place}`)).json());

  expect(detail.attributions.map((a) => [a.source, a.text, a.license])).toEqual([
    ["osm", OSM, "ODbL-1.0"],
    ["overture", OVERTURE, "CDLA-Permissive-2.0"],
    ["foursquare", FOURSQUARE, "Apache-2.0"],
  ]);
});

test("chain branches merged into a place credit each chain's own website once (B-6)", async () => {
  const place = await insertPlace(db.sql, { district_id: BOGURA, name_en: "Kacchi Bhai Merged" });
  await addRecord(place, "chain_scraper", "kacchi_bhai:a1b2c3d4e5f6", "first-party-facts");
  await addRecord(place, "chain_scraper", "kacchi_bhai:0f9e8d7c6b5a", "first-party-facts");
  await addRecord(place, "chain_scraper", "mr_baker:12", "first-party-facts");
  await addRecord(place, "chain_scraper", "closed_chain:7", "first-party-facts");

  const detail = FoodPinDetailSchema.parse(await (await t.app.request(`/api/v1/pins/food/${place}`)).json());

  expect(detail.attributions.slice(1)).toEqual([
    { source: "chain_scraper", text: "Branch data: chain websites", url: "https://aparajeyo.com/licenses", license: "first-party-facts" },
    { source: "chain_scraper", text: "Branch data: Kacchi Bhai website", url: "https://www.kacchibhai.com/", license: "first-party-facts" },
    { source: "chain_scraper", text: "Branch data: Mr. Baker website", url: "https://mrbakerbd.com/", license: "first-party-facts" },
  ]);
});

test("a chain branch published on its own point credits its chain's website (B-6)", async () => {
  const place = await insertPlace(db.sql, {
    district_id: BOGURA, source: "chain_scraper", source_id: "tasty_treat:166", source_license: "first-party-facts",
  });

  const detail = FoodPinDetailSchema.parse(await (await t.app.request(`/api/v1/pins/food/${place}`)).json());

  expect(detail.attributions).toEqual([
    { source: "chain_scraper", text: "Branch data: Tasty Treat website", url: "https://tastytreatbd.com/", license: "first-party-facts" },
  ]);
});

test("an ODbL row credits OpenStreetMap whatever its source (ADR-F02)", async () => {
  const place = await insertPlace(db.sql, {
    district_id: BOGURA, source: "overture", source_id: "ovt-odbl", source_license: "ODbL-1.0",
  });

  const detail = FoodPinDetailSchema.parse(await (await t.app.request(`/api/v1/pins/food/${place}`)).json());

  expect(detail.attributions).toEqual([
    { source: "overture", text: OSM, url: "https://www.openstreetmap.org/copyright", license: "ODbL-1.0" },
  ]);
});

test("a collection credits the sources present, and every source when it is empty", async () => {
  // A district of its own: the template's seed puts Overture rows in Dhaka.
  await insertDistrict(db.sql, "BD6091", "Sylhet");
  await insertPlace(db.sql, { district_id: "BD6091", name_en: "Lone Osm Kitchen", name_norm: "lone osm kitchen", geom: "SRID=4326;POINT(91.8 22.3)" });

  const sylhet = await (await t.app.request("/api/v1/pins?overlay=food&district_id=BD6091")).json();
  const search = await (await t.app.request("/api/v1/food/search?q=lone%20osm&district_id=BD6091")).json();
  const empty = await (await t.app.request("/api/v1/food/search?q=nothing%20matches%20this")).json();

  expect(sylhet.metadata.attribution_text).toBe(OSM);
  expect(search.attribution_text).toBe(OSM);
  expect(empty.attribution_text).toBe(ALL_CREDITS);
});

test("/licenses lists every source and ships the Apache-2.0 text for Foursquare", async () => {
  const res = await t.app.request("/api/v1/food/licenses");

  expect(res.status).toBe(200);
  const body = FoodLicensesResponseSchema.parse(await res.json());
  expect(body.licenses.map((l) => [l.source, l.spdx_id])).toEqual([
    ["osm", "ODbL-1.0"],
    ["overture", "CDLA-Permissive-2.0"],
    ["foursquare", "Apache-2.0"],
    ["alltheplaces", "CC0-1.0"],
    ["chain_scraper", null],
  ]);
  const foursquare = body.licenses.find((l) => l.source === "foursquare")!;
  expect(foursquare.license_text).toContain("Apache License\n                           Version 2.0, January 2004");
  expect(foursquare.notice_text).toBeNull();
  expect(body.licenses.find((l) => l.source === "osm")!.license_text).toBeNull();
});

test("/licenses serves the Foursquare NOTICE that the latest import that read one recorded (B-4)", async () => {
  const notice = "Foursquare OS Places\nCopyright 2024 Foursquare Labs, Inc.\n";
  await db.sql`INSERT INTO sync_runs (source, dataset_version, imported_count, status, finished_at, notes)
    VALUES ('food_poi_import', 'unused', 0, 'succeeded', '2026-11-21T04:00:00Z',
            ${db.sql.json({ foursquare_release: "2026-11-17", foursquare_notice: notice })}),
           ('food_poi_import', 'unused', 0, 'succeeded', '2026-11-22T04:00:00Z', ${db.sql.json({ candidates: {} })}),
           ('food_poi_import', 'unused', 0, 'failed', '2026-11-23T04:00:00Z',
            ${db.sql.json({ foursquare_notice: "from a failed run" })})`;

  const body = FoodLicensesResponseSchema.parse(await (await t.app.request("/api/v1/food/licenses")).json());

  expect(body.licenses.find((l) => l.source === "foursquare")!.notice_text).toBe(notice);
  expect(body.licenses.find((l) => l.source === "overture")!.notice_text).toBeNull();
});
