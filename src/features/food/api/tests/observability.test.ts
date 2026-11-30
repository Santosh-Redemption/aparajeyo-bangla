// The signals that the alerts of Guide §10.3 read exist (Slice 4.8).
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { CLOSED_DATABASE_URL, createTestApp, type TestApp } from "./support/app";
import { insertImportRun, insertPlace } from "./support/fixtures";
import { connectFileDb, type FileDb } from "./support/pg";
import { createFileValkey, type FileValkey } from "./support/valkey";

const FEATURED = "/api/v1/pins?overlay=food";

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(6);
  await insertPlace(db.sql);
  await insertImportRun(db.sql);
});

afterAll(async () => {
  await valkey.drop();
  await db.close();
});

describe("after one miss and one hit", () => {
  beforeAll(async () => {
    t = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url });
    for (const expected of ["MISS", "HIT"]) {
      const res = await t.app.request(FEATURED);
      expect(res.headers.get("X-Cache")).toBe(expected);
    }
  });

  afterAll(() => t.close());

  test("c1 counts each cache result of the route", async () => {
    const name = "food_api_cache_requests_total";

    expect(await t.metrics.total(name, { route: "pins", result: "hit" })).toBe(1);
    expect(await t.metrics.total(name, { route: "pins", result: "miss" })).toBe(1);
  });

  test("c1 times each request under its route", async () => {
    const [point, ...others] = await t.metrics.points("food_api_request_duration_seconds");

    expect(others).toEqual([]);
    expect(point!.attributes).toEqual({ route: "pins" });
    const timed = point!.value as { count: number; sum: number };
    expect(timed.count).toBe(2);
    // Seconds, not milliseconds.
    expect(timed.sum).toBeGreaterThan(0);
    expect(timed.sum).toBeLessThan(30);
  });
});

test("counts every response by its status, failures included (the 500 alert)", async () => {
  const up = createTestApp({ databaseUrl: db.url });
  const down = createTestApp({ databaseUrl: CLOSED_DATABASE_URL });
  const { headers } = await up.app.request(FEATURED);

  await up.app.request(FEATURED, { headers: { "If-None-Match": headers.get("ETag")! } });
  await up.app.request("/api/v1/nothing/here");
  await down.app.request(FEATURED);

  const count = (t: TestApp, status: string) => t.metrics.total("food_api_responses_total", { status });
  expect([await count(up, "200"), await count(up, "304"), await count(up, "404")]).toEqual([1, 1, 1]);
  expect(await count(down, "500")).toBe(1);
  await up.close();
  await down.close();
});
