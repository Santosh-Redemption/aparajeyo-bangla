// One migrated database per test file on the run's Postgres server (containers.ts).
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { inject } from "vitest";
import { migrate } from "../../db/migrate";

const connect = (url: string) => postgres(url, { max: 2, onnotice: () => {} });

export async function createTestDb() {
  const server = inject("pgServerUrl");
  const name = `chat_test_${randomBytes(6).toString("hex")}`;
  const admin = connect(server);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(server);
  url.pathname = `/${name}`;
  const sql = connect(url.toString());
  await migrate(sql);

  return {
    url: url.toString(),
    sql,
    async drop(): Promise<void> {
      await sql.end();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;
