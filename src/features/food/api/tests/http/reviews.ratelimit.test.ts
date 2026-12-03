// Review submissions are rate limited per client IP and per reviewer token (429 RATE_LIMITED).
import { afterAll, beforeAll, expect, test } from "vitest";
import { ApiErrorResponseSchema } from "../../../contract/schemas";
import { createTestApp, type TestApp } from "../support/app";
import { fixedClock } from "../support/clock";
import { insertPlace } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

const PER_IP = 10;
const PER_TOKEN = 5;
const WINDOW_MS = 600_000;

let db: FileDb;
let valkey: FileValkey;
let t: TestApp;
let places: string[];

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(3);
  t = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url });
  places = await Promise.all(Array.from({ length: 12 }, () => insertPlace(db.sql)));
});

afterAll(async () => {
  await t.close();
  await valkey.drop();
  await db.close();
});

const post = (app: TestApp, placeId: string, ip: string, body: Record<string, unknown> = { rating: 4 }) =>
  app.app.request(`/api/v1/pins/food/${placeId}/reviews`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
    body: JSON.stringify(body),
  });

const reviewsFrom = async (placeIds: string[]) =>
  (await db.sql`SELECT count(*)::int AS n FROM ugc.place_reviews WHERE place_id = ANY (${placeIds}::uuid[])`)[0]!.n;

test("c1 one IP may submit 10 reviews per window; the 11th is 429 with Retry-After and is not saved", async () => {
  const ip = "203.0.113.11";
  for (const placeId of places.slice(0, PER_IP)) expect((await post(t, placeId, ip)).status).toBe(201);

  const res = await post(t, places[PER_IP]!, ip);

  expect(res.status).toBe(429);
  expect(ApiErrorResponseSchema.parse(await res.json()).error.code).toBe("RATE_LIMITED");
  const retryAfter = Number(res.headers.get("Retry-After"));
  expect(retryAfter).toBeGreaterThan(0);
  expect(retryAfter).toBeLessThanOrEqual(WINDOW_MS / 1000);
  expect(await reviewsFrom([places[PER_IP]!])).toBe(0);
});

test("c2 another IP is not affected", async () => {
  expect((await post(t, places[PER_IP]!, "203.0.113.12")).status).toBe(201);
});

test("c3 one token may submit 5 reviews per window, however many IPs it uses", async () => {
  const body = { rating: 3, reviewer_token: "rotating-ip-token-0001" };
  for (const [i, placeId] of places.slice(0, PER_TOKEN).entries()) {
    expect((await post(t, placeId, `198.51.100.${i + 1}`, body)).status).toBe(201);
  }

  expect((await post(t, places[PER_TOKEN]!, "198.51.100.99", body)).status).toBe(429);
});

test("c4 Valkey keys hold no raw IP or token", async () => {
  const keys = await valkey.client.keys("*");

  expect(keys.some((key) => key.includes("203.0.113.11") || key.includes("rotating-ip-token"))).toBe(false);
});

test("c5 with Valkey down the limit still holds in process, and resets after the window", async () => {
  const clock = fixedClock();
  const down = createTestApp({ databaseUrl: db.url, clock });
  try {
    const ip = "203.0.113.13";
    for (const placeId of places.slice(0, PER_IP)) await post(down, placeId, ip);
    expect((await post(down, places[PER_IP]!, ip)).status).toBe(429);

    clock.advance(WINDOW_MS);

    expect((await post(down, places[PER_IP]!, ip)).status).not.toBe(429);
  } finally {
    await down.close();
  }
});
