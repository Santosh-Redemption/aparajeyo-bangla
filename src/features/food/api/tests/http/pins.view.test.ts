// POST /api/v1/pins/food/:id/view (contract v0.4): a fire-and-forget beacon that counts on-platform views.
// Valkey is unreachable here, so the rate limiter's in-process windows (and the fixed clock) decide.
import { afterAll, beforeAll, expect, test } from "vitest";
import { ApiErrorResponseSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertImportRun, insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let t: TestApp;
const clock = fixedClock();

beforeAll(async () => {
  db = connectFileDb();
  await insertImportRun(db.sql);
  t = createTestApp({ databaseUrl: db.url, clock });
});

afterAll(async () => {
  await t.close();
  await db.close();
});

const view = (id: string, ip = "203.0.113.1") =>
  t.app.request(`/api/v1/pins/food/${id}/view`, { method: "POST", headers: { "X-Forwarded-For": ip } });

/** What the pins list says about the place: the number a map badge shows. */
async function viewCountOf(id: string): Promise<number> {
  const res = await t.app.request("/api/v1/pins?overlay=food&district_id=BD3026");
  const body = await res.json();
  return body.features.find((f: { id: string }) => f.id === id).properties.view_count;
}

test("c1 a view is recorded: 204 with an empty body, and the pin's view_count becomes 1", async () => {
  const place = await insertPlace(db.sql, { name_en: "Viewed Kitchen" });
  expect(await viewCountOf(place)).toBe(0);

  const res = await view(place);

  expect(res.status).toBe(204);
  expect(await res.text()).toBe("");
  expect(await viewCountOf(place)).toBe(1);
});

test("c2 the same visitor viewing the same place again within the hour is not counted, an hour later it is", async () => {
  const place = await insertPlace(db.sql, { name_en: "Dedupe Dhaba" });
  const visitor = "203.0.113.20";

  expect((await view(place, visitor)).status).toBe(204);
  expect((await view(place, visitor)).status).toBe(204);
  expect(await viewCountOf(place)).toBe(1);

  // Another visitor is counted: the dedupe is per visitor.
  await view(place, "203.0.113.21");
  expect(await viewCountOf(place)).toBe(2);

  clock.advance(3_600_000);
  await view(place, visitor);
  expect(await viewCountOf(place)).toBe(3);
});

test("c2b the same place spelled in upper case is the same place: not counted twice", async () => {
  const place = await insertPlace(db.sql, { name_en: "Case Cafe" });
  const visitor = "203.0.113.22";

  await view(place, visitor);
  const res = await view(place.toUpperCase(), visitor);

  expect(res.status).toBe(204);
  expect(await viewCountOf(place)).toBe(1);
});

// Guard: green on arrival, because recordView only writes for a visible food place (an FK violation would be a 500).
test.each([
  ["a hidden place", () => insertPlace(db.sql, { is_hidden: true })],
  ["an inactive place", () => insertPlace(db.sql, { is_active: false })],
  ["an unknown place", async () => crypto.randomUUID()],
])("c3 %s answers 204 and gets no place_stats row", async (_what, make) => {
  const id = await make();

  const res = await view(id, "203.0.113.30");

  expect(res.status).toBe(204);
  const rows = await db.sql`SELECT 1 FROM ugc.place_stats WHERE place_id = ${id}`;
  expect(rows).toHaveLength(0);
});

test("c4 the 121st view from one IP within 10 minutes is 429 RATE_LIMITED with Retry-After, and is not counted", async () => {
  const ip = "203.0.113.40";
  const busy = await insertPlace(db.sql, { name_en: "Busy Beacon" });
  const other = await insertPlace(db.sql, { name_en: "Other Beacon" });
  // Repeats are deduped, but they still use up the IP's budget.
  for (let i = 0; i < 120; i += 1) expect((await view(busy, ip)).status).toBe(204);

  const res = await view(other, ip);

  expect(res.status).toBe(429);
  const { error } = ApiErrorResponseSchema.parse(await res.json());
  expect(error.code).toBe("RATE_LIMITED");
  expect(error.message).not.toMatch(/review/i);
  const retryAfter = Number(res.headers.get("Retry-After"));
  expect(retryAfter).toBeGreaterThan(0);
  expect(retryAfter).toBeLessThanOrEqual(600);
  expect(await viewCountOf(other)).toBe(0);
  // Another IP is not affected.
  expect((await view(other, "203.0.113.41")).status).toBe(204);
});
