// HTTP caching holds across instances (Guide §10 Slice 4.3): behind a load balancer, a client must
// be able to revalidate against any of them.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createTestApp, type TestApp } from "../support/app";
import { DHAKA, insertImportRun, insertMatch, insertPhoto, insertPlace, insertVideo } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";
import { createFileValkey, type FileValkey } from "../support/valkey";

const PINS = `/api/v1/pins?overlay=food&district_id=${DHAKA}`;
const ORIGIN = "https://map.example.test";

let db: FileDb;
let valkey: FileValkey;
let one: TestApp;
let other: TestApp;
let detail: string;

beforeAll(async () => {
  db = connectFileDb();
  valkey = await createFileValkey(7);
  const placeId = await insertPlace(db.sql);
  await insertPhoto(db.sql, placeId);
  await insertVideo(db.sql, "dQw4w9WgXcQ");
  await insertMatch(db.sql, "dQw4w9WgXcQ", placeId);
  await insertImportRun(db.sql);
  detail = `/api/v1/pins/food/${placeId}`;
  one = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url });
  other = createTestApp({ databaseUrl: db.url, valkeyUrl: valkey.url });
});

afterAll(async () => {
  await one.close();
  await other.close();
  await valkey.drop();
  await db.close();
});

async function get(t: TestApp, path: string, headers: Record<string, string> = {}) {
  const res = await t.app.request(path, { headers });
  return { status: res.status, headers: res.headers, etag: res.headers.get("ETag"), body: await res.text() };
}

const routes = () => [
  { route: "pins", path: PINS, maxAge: 60 },
  { route: "detail", path: detail, maxAge: 300 },
];

describe.each(["pins", "detail"])("%s", (name) => {
  const route = () => routes().find((r) => r.route === name)!;

  test("c1 states how long it may be cached, and varies by Origin", async () => {
    const requests: Record<string, string>[] = [{}, { Origin: ORIGIN }];
    for (const headers of requests) {
      const res = await get(one, route().path, headers);

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe(`public, max-age=${route().maxAge}`);
      expect(res.headers.get("Vary")?.split(/,\s*/)).toContain("Origin");
    }
  });

  test("c2 two instances give the same request the same ETag", async () => {
    await valkey.client.flushdb();

    const computed = await get(one, route().path);
    const cached = await get(other, route().path);
    await valkey.client.flushdb();
    const recomputed = await get(other, route().path);

    expect([computed, cached, recomputed].map((r) => r.headers.get("X-Cache"))).toEqual(["MISS", "HIT", "MISS"]);
    expect(computed.etag).toMatch(/^W\/".+"$/);
    expect([cached.etag, recomputed.etag]).toEqual([computed.etag, computed.etag]);
  });

  test("c3 date and mode do not change the ETag", async () => {
    const plain = await get(one, route().path);
    await valkey.client.flushdb(); // so that equal tags are not just one shared cache entry
    const separator = route().path.includes("?") ? "&" : "?";
    const timed = await get(other, `${route().path}${separator}date=2020-01-01&mode=historical`);

    expect(timed.status).toBe(200);
    expect(timed.etag).toBe(plain.etag);
  });

  test("c4 a weak tag from one instance revalidates against the other", async () => {
    const first = await get(one, route().path);
    await valkey.client.flushdb();

    const repeat = await get(other, route().path, { "If-None-Match": first.etag! });

    expect(first.etag).toMatch(/^W\/".+"$/);
    expect(repeat).toMatchObject({ status: 304, body: "", etag: first.etag });
  });
});
