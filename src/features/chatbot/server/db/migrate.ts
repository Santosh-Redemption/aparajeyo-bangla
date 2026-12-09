// Applies the `-- migrate:up` sections of db/migrations/*.sql in file-name order, each once and in
// its own transaction, recording them in chat.schema_migrations. The files keep dbmate's format.
// CLI: DATABASE_URL=… bun db/migrate.ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres, { type Sql } from "postgres";

export const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations", import.meta.url));

function upSection(text: string): string {
  return text.split("-- migrate:down")[0]!.replace("-- migrate:up", "");
}

/** Applies pending migrations; returns the versions applied. */
export async function migrate(sql: Sql, dir = MIGRATIONS_DIR): Promise<string[]> {
  await sql`CREATE SCHEMA IF NOT EXISTS chat`;
  await sql`CREATE TABLE IF NOT EXISTS chat.schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set((await sql<{ version: string }[]>`SELECT version FROM chat.schema_migrations`).map((r) => r.version));

  const applied: string[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const version = file.split("_")[0]!;
    if (done.has(version)) continue;
    const up = upSection(readFileSync(join(dir, file), "utf8"));
    await sql.begin(async (tx) => {
      await tx.unsafe(up);
      await tx`INSERT INTO chat.schema_migrations (version) VALUES (${version})`;
    });
    applied.push(version);
  }
  return applied;
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const applied = await migrate(sql);
  console.log(applied.length ? `applied ${applied.join(", ")}` : "up to date");
  await sql.end();
}
