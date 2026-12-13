// v0.6 B-2 (ADR-F06, contract §11 M10): a quarantined place is served exactly like an inactive one.
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;
let held: string;

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  held = await insertPlace(db.sql, { name_en: "Held Kitchen", name_norm: "held kitchen" });
  await db.sql`UPDATE places SET publish_state = 'quarantined', quarantine_reasons = '{home_kitchen}' WHERE id = ${held}`;
  t = createTestApp({ databaseUrl: db.url, clock: fixedClock() });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

test("pins, search, detail and the beacon never serve a quarantined place", async () => {
  const pins = await (await t.app.request("/api/v1/pins?overlay=food&district_id=BD3026")).json();
  const search = await (await t.app.request("/api/v1/food/search?q=held")).json();
  const detail = await t.app.request(`/api/v1/pins/food/${held}`);
  const beacon = await t.app.request(`/api/v1/pins/food/${held}/view`, {
    method: "POST",
    headers: { "X-Forwarded-For": "203.0.113.120" },
  });

  expect(pins.features.map((f: { id: string }) => f.id)).not.toContain(held);
  expect(search.items.map((i: { id: string }) => i.id)).not.toContain(held);
  expect([detail.status, beacon.status]).toEqual([404, 204]);
  const stats = await db.sql`SELECT 1 FROM ugc.place_stats WHERE place_id = ${held}`;
  expect(stats).toHaveLength(0);
});
