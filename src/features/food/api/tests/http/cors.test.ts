import { afterAll, beforeAll, expect, test } from "vitest";
import { CLOSED_DATABASE_URL, createTestApp, type TestApp } from "../support/app";

const ALLOWED = "https://map.example.test"; // the test app's only listed origin
const PINS = "/api/v1/pins?overlay=food";

let t: TestApp;
beforeAll(() => {
  t = createTestApp({ databaseUrl: CLOSED_DATABASE_URL });
});
afterAll(() => t.close());

const preflight = (origin: string) =>
  t.app.request(PINS, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "if-none-match",
    },
  });

test("c1 a preflight from a listed origin allows the methods and headers of the contract", async () => {
  const res = await preflight(ALLOWED);

  expect(res.status).toBe(204);
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ALLOWED);
  expect(res.headers.get("Access-Control-Allow-Methods")).toBe("GET,POST,PATCH,PUT,DELETE,OPTIONS");
  expect(res.headers.get("Access-Control-Allow-Headers")).toBe("If-None-Match,Content-Type,X-Author-Token");
  expect(res.headers.get("Access-Control-Max-Age")).toBe("600");
});

test("c2 an unlisted origin is granted nothing", async () => {
  const res = await preflight("https://evil.example.test");

  expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
});

test("c3 other methods are not routes", async () => {
  const res = await t.app.request(PINS, { method: "POST" });

  expect(res.status).toBe(404);
  expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
});

test("c4 a community write with an author token passes the preflight, and its error can be read (v0.7)", async () => {
  const path = "/api/v1/food/community/posts";
  const asked = await t.app.request(path, {
    method: "OPTIONS",
    headers: {
      Origin: ALLOWED,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-author-token",
    },
  });
  expect(asked.status).toBe(204);
  expect(asked.headers.get("Access-Control-Allow-Headers")).toContain("X-Author-Token");

  const res = await t.app.request(path, { method: "POST", headers: { Origin: ALLOWED } });
  expect(res.status).toBe(503); // off, the default
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ALLOWED);
});

test("Task 8 c5 the preflights of the dish price routes pass (v0.9)", async () => {
  const id = crypto.randomUUID();
  for (const [method, path] of [
    ["POST", `/api/v1/pins/food/${id}/dish-prices`],
    ["PUT", `/api/v1/food/dish-prices/${id}/confirmation`],
    ["POST", `/api/v1/food/dish-prices/${id}/reports`],
    ["DELETE", `/api/v1/food/dish-prices/${id}`],
    ["GET", `/api/v1/food/dish-prices/mine?place_id=${id}`],
  ] as const) {
    const asked = await t.app.request(path, {
      method: "OPTIONS",
      headers: {
        Origin: ALLOWED,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "content-type,x-author-token",
      },
    });
    expect(asked.status).toBe(204);
    expect(asked.headers.get("Access-Control-Allow-Origin")).toBe(ALLOWED);
    expect(asked.headers.get("Access-Control-Allow-Methods")).toContain(method);
    expect(asked.headers.get("Access-Control-Allow-Headers")).toContain("X-Author-Token");

    // Off, the default: every route but the author's own delete answers without the database.
    if (method === "DELETE") continue;
    const res = await t.app.request(path, { method, headers: { Origin: ALLOWED } });
    expect(res.status).toBe(method === "GET" ? 200 : 503);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ALLOWED);
  }
});
