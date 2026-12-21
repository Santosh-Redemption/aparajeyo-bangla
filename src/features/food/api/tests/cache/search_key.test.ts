// v0.8 (spec §9.3): a request without dish or max_price_bdt is a v0.5 request, byte for byte. The golden
// values were captured from the v0.5 code, before searchKey and the search response learned about dishes.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { FoodSearchResponseSchema } from "../../../contract/schemas";
import { searchKey } from "../../valkey";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;

const GOLDEN = {
  key: "food:v2:search:2026-11-20:0:7eb684d78e3e9f56",
  etag: 'W/"099113d199d7edd7e80e4f3904b5352e5371e868"',
  bodySha1: "099113d199d7edd7e80e4f3904b5352e5371e868",
};

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  await insertPlace(db.sql, {
    id: "5ea4c000-0000-4000-8000-000000000001", name_en: "Kacchi Ghar", name_norm: "kacchi ghar",
    geom: "SRID=4326;POINT(90.41 23.81)",
  });
  await insertPlace(db.sql, {
    id: "5ea4c000-0000-4000-8000-000000000002", name_en: "Old Kacchi Palace", name_norm: "old kacchi palace",
    geom: "SRID=4326;POINT(90.42 23.82)",
  });
  t = createTestApp({ databaseUrl: db.url, clock: fixedClock() });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

test("a v0.5 search keeps its exact cache key, body and ETag", async () => {
  const res = await t.app.request("/api/v1/food/search?q=kacchi&district_id=BD3026");
  const text = await res.text();

  const body = FoodSearchResponseSchema.parse(JSON.parse(text));
  const key = searchKey({ datasetVersion: body.dataset_version, epoch: 0, query: body.query });
  expect({
    key,
    etag: res.headers.get("ETag"),
    bodySha1: createHash("sha1").update(text).digest("hex"),
  }).toEqual(GOLDEN);
  expect(body.items).toHaveLength(2);
  expect(text).not.toContain("matched_dishes");
  expect(text).not.toContain("dish");
});
