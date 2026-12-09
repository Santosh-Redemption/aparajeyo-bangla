// The daily Supabase keep-alive (ADR-0003: Free pauses after ~7 days idle) on a real Postgres.
import { afterEach, beforeEach, expect, test } from "vitest";
import { keepAlive } from "../../db/keepalive";
import { createTestDb, type TestDb } from "../support/db";

let db: TestDb;

beforeEach(async () => {
  db = await createTestDb();
});

afterEach(async () => {
  await db.drop();
});

test("reads the chat schema and reports how many migrations are applied", async () => {
  expect(await keepAlive(db.sql)).toEqual({ migrations: 2 });
});

test("an unmigrated database is an error, so a pointed-at-the-wrong-project schedule fails loudly", async () => {
  await db.sql`DROP SCHEMA chat CASCADE`;
  await expect(keepAlive(db.sql)).rejects.toThrow();
});
