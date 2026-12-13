// v0.6 A1-9 (ADR-F05, contract §11 M2-M3): a merged ID keeps resolving, to its survivor.
import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertImportRun, insertPlace, insertReview } from "../support/fixtures";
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

/** A survivor and a place merged into it. */
async function mergedPair(survivor: Record<string, string | boolean | null> = {}) {
  const survivorId = await insertPlace(db.sql, { name_en: "Survivor Kitchen", ...survivor });
  const loserId = await insertPlace(db.sql, {
    source: "overture",
    source_id: `ovt-${crypto.randomUUID()}`,
    source_license: "CDLA-Permissive-2.0",
    merged_into: survivorId,
    is_active: false,
  });
  return { survivorId, loserId };
}

test("GET a merged ID answers with the survivor's detail and merged_from", async () => {
  const { survivorId, loserId } = await mergedPair();

  const res = await t.app.request(`/api/v1/pins/food/${loserId}`);

  expect(res.status).toBe(200);
  const body = await res.json();
  expect([body.id, body.name_en, body.merged_from]).toEqual([survivorId, "Survivor Kitchen", loserId]);
});

test("GET reviews of a merged ID answers with the survivor's reviews and merged_from", async () => {
  const { survivorId, loserId } = await mergedPair();
  const review = await insertReview(db.sql, survivorId, { rating: 5 });

  const res = await t.app.request(`/api/v1/pins/food/${loserId}/reviews`);

  expect(res.status).toBe(200);
  const body = await res.json();
  expect([body.place_id, body.merged_from, body.reviews.map((r: { id: string }) => r.id)]).toEqual([
    survivorId,
    loserId,
    [review],
  ]);
});

test("POST a review to a merged ID stores it on the survivor and returns merged_from", async () => {
  const { survivorId, loserId } = await mergedPair();

  const res = await t.app.request(`/api/v1/pins/food/${loserId}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100.90" },
    body: JSON.stringify({ rating: 4, comment: "Same place, new name." }),
  });

  expect(res.status).toBe(201);
  const body = await res.json();
  expect([body.review.place_id, body.merged_from, body.review_count]).toEqual([survivorId, loserId, 1]);
  const stored = await db.sql`SELECT place_id FROM ugc.place_reviews WHERE id = ${body.review.id}`;
  expect(stored.map((r) => r.place_id)).toEqual([survivorId]);
});

const view = (id: string, ip: string) =>
  t.app.request(`/api/v1/pins/food/${id}/view`, { method: "POST", headers: { "X-Forwarded-For": ip } });

async function appViews(id: string): Promise<number> {
  const [row] = await db.sql`SELECT app_view_count FROM ugc.place_stats WHERE place_id = ${id}`;
  return Number(row?.app_view_count ?? 0);
}

test("a view of a merged ID counts once on the survivor, deduplicated with the survivor's own ID", async () => {
  const { survivorId, loserId } = await mergedPair();
  const visitor = "203.0.113.90";

  const res = await view(loserId, visitor);
  expect(res.status).toBe(204);
  expect(await res.text()).toBe("");
  expect(await appViews(survivorId)).toBe(1);

  expect((await view(survivorId, visitor)).status).toBe(204);
  expect((await view(loserId, visitor)).status).toBe(204);
  expect([await appViews(survivorId), await appViews(loserId)]).toEqual([1, 0]);
});

test("a merged ID whose survivor is hidden is not found, and its view is not counted", async () => {
  const { survivorId, loserId } = await mergedPair({ is_hidden: true });

  const detail = await t.app.request(`/api/v1/pins/food/${loserId}`);
  const reviews = await t.app.request(`/api/v1/pins/food/${loserId}/reviews`);
  const submit = await t.app.request(`/api/v1/pins/food/${loserId}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100.91" },
    body: JSON.stringify({ rating: 3 }),
  });
  const beacon = await view(loserId, "203.0.113.91");

  expect([detail.status, reviews.status, submit.status, beacon.status]).toEqual([404, 404, 404, 204]);
  expect(await appViews(survivorId)).toBe(0);
});
