// One test per row of testdata/contract_matrix.ts, against the real app and database.
import { afterAll, beforeAll, expect, test } from "vitest";
import { FOOD_ERROR_CODES } from "../../../contract/enums";
import { ApiErrorResponseSchema } from "../../../contract/schemas";
import { CONTRACT_MATRIX, PLACE_ID, POST_ID, type MatrixRow } from "../../../testdata/contract_matrix";
import { CLOSED_DATABASE_URL, createTestApp, type TestApp } from "../support/app";
import { insertCommunityPost, insertCommunityReply, insertMatch, insertPhoto, insertPlace, insertVideo } from "../support/fixtures";
import { connectFileDb, type FileDb } from "../support/pg";

let db: FileDb;
let up: TestApp;
let down: TestApp;

beforeAll(async () => {
  db = connectFileDb();
  await insertPlace(db.sql, { id: PLACE_ID, category: "tea_stall", geom: "SRID=4326;POINT(90.4 23.72)" });
  await insertPhoto(db.sql, PLACE_ID);
  await insertVideo(db.sql, "dQw4w9WgXcQ");
  await insertMatch(db.sql, "dQw4w9WgXcQ", PLACE_ID);
  await insertCommunityPost(db.sql, { id: POST_ID });
  await insertCommunityReply(db.sql, POST_ID);
  up = createTestApp({ databaseUrl: db.url, communityMode: "on" });
  down = createTestApp({ databaseUrl: CLOSED_DATABASE_URL, communityMode: "on" });
});

afterAll(async () => {
  await up.close();
  await down.close();
  await db.close();
});

const label = (row: MatrixRow) =>
  `${row.route} ${row.post === undefined ? "GET" : `POST ${JSON.stringify(row.post)}`} ${row.path}${row.revalidate ? " (If-None-Match)" : ""}${row.databaseDown ? " (database down)" : ""}` +
  ` -> ${row.status}${"code" in row ? ` ${row.code}` : ""}`;

test.each(CONTRACT_MATRIX.map((row) => [label(row), row] as const))("%s", async (_label, row) => {
  const { app } = row.databaseDown ? down : up;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (row.repeatFirst !== undefined) headers["X-Forwarded-For"] = "203.0.113.250";
  const init = row.post === undefined ? undefined : { method: "POST", headers, body: JSON.stringify(row.post) };
  for (let i = 0; i < (row.repeatFirst ?? 0); i++) await (await app.request(row.path, init)).arrayBuffer();
  let res = await app.request(row.path, init);
  if (row.revalidate) {
    expect(res.status).toBe(200);
    res = await app.request(row.path, { headers: { "If-None-Match": res.headers.get("ETag")! } });
  }

  expect(res.status).toBe(row.status);
  if (row.status === 204 || row.status === 304) {
    expect(await res.text()).toBe("");
    return;
  }
  const json: unknown = await res.json();
  if ("body" in row) {
    const body = row.body.parse(json);
    // An empty collection would satisfy the schema without exercising it.
    if ("features" in body) expect(body.features).not.toHaveLength(0);
    if ("items" in body) expect(body.items).not.toHaveLength(0);
    return;
  }
  expect(ApiErrorResponseSchema.parse(json).error.code).toBe(row.code);
});

test("every food error code appears in at least one row", () => {
  const covered = new Set(CONTRACT_MATRIX.flatMap((row) => ("code" in row ? [row.code] : [])));

  expect(FOOD_ERROR_CODES.filter((code) => !covered.has(code))).toEqual([]);
});
