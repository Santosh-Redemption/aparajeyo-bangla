import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const TRAVEL_ROOT = resolve(SCRIPT_DIR, "..");
export const TRAVEL_MIGRATIONS_DIR = join(TRAVEL_ROOT, "db", "migrations");
export const FOOD_BASELINE_MIGRATIONS_DIR = resolve(TRAVEL_ROOT, "..", "food", "db", "migrations");

interface MigrationSection {
  readonly sql: string;
  readonly transactional: boolean;
}

export interface ParsedMigration {
  readonly version: string;
  readonly filename: string;
  readonly up: MigrationSection;
  readonly down: MigrationSection | null;
}

function parseDirectiveOptions(rawOptions: string | undefined): { readonly transactional: boolean } {
  if (!rawOptions) return { transactional: true };
  const tokens = rawOptions.trim().split(/\s+/);
  for (const token of tokens) {
    if (token === "transaction:false") {
      return { transactional: false };
    }
  }
  return { transactional: true };
}

/** Parses a dbmate-formatted SQL file into its `-- migrate:up` and optional `-- migrate:down` blocks. */
export function parseMigrationFile(filename: string, rawSql: string): ParsedMigration {
  const versionMatch = /^(\d+)_/.exec(filename);
  if (!versionMatch?.[1]) {
    throw new Error(`Invalid migration filename (expected NNNN_name.sql): ${filename}`);
  }

  const lines = rawSql.replace(/\r\n/g, "\n").split("\n");
  let mode: "none" | "up" | "down" = "none";
  let upTransactional = true;
  let downTransactional = true;
  let hasUp = false;
  let hasDown = false;
  const upLines: string[] = [];
  const downLines: string[] = [];

  for (const line of lines) {
    const marker = /^--\s*migrate:(up|down)(?:\s+(.*))?$/.exec(line.trim());
    if (marker) {
      const direction = marker[1];
      const opts = parseDirectiveOptions(marker[2]);
      if (direction === "up") {
        hasUp = true;
        mode = "up";
        upTransactional = opts.transactional;
      } else {
        hasDown = true;
        mode = "down";
        downTransactional = opts.transactional;
      }
      continue;
    }

    if (mode === "up") {
      upLines.push(line);
    } else if (mode === "down") {
      downLines.push(line);
    }
  }

  if (!hasUp) {
    throw new Error(`Migration file ${filename} is missing a '-- migrate:up' marker.`);
  }

  return {
    version: versionMatch[1],
    filename,
    up: {
      sql: upLines.join("\n").trim(),
      transactional: upTransactional,
    },
    down: hasDown
      ? {
          sql: downLines.join("\n").trim(),
          transactional: downTransactional,
        }
      : null,
  };
}

/** Loads all `.sql` migrations from a directory in ascending lexicographical order. */
export function loadMigrationsFromDir(dir: string): readonly ParsedMigration[] {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  return files.map((filename) => {
    const raw = readFileSync(join(dir, filename), "utf8");
    return parseMigrationFile(filename, raw);
  });
}

async function ensureMigrationsTable(sql: postgres.Sql, tableName: string): Promise<void> {
  await sql.unsafe(
    `CREATE TABLE IF NOT EXISTS public.${tableName} (version text PRIMARY KEY)`,
  );
}

async function runSection(
  sql: postgres.Sql,
  tableName: string,
  version: string,
  direction: "up" | "down",
  section: MigrationSection,
): Promise<void> {
  if (section.transactional) {
    await sql.begin(async (tx) => {
      if (section.sql.length > 0) {
        await tx.unsafe(section.sql).simple();
      }
      if (direction === "up") {
        await tx.unsafe(`INSERT INTO public.${tableName} (version) VALUES ($1)`, [version]);
      } else {
        await tx.unsafe(`DELETE FROM public.${tableName} WHERE version = $1`, [version]);
      }
    });
    return;
  }

  if (section.sql.length > 0) {
    await sql.unsafe(section.sql).simple();
  }
  if (direction === "up") {
    await sql.unsafe(`INSERT INTO public.${tableName} (version) VALUES ($1)`, [version]);
  } else {
    await sql.unsafe(`DELETE FROM public.${tableName} WHERE version = $1`, [version]);
  }
}

async function applyMigrationsFromDir(
  sql: postgres.Sql,
  dir: string,
  tableName: string,
): Promise<readonly string[]> {
  await ensureMigrationsTable(sql, tableName);
  const existingRows = await sql.unsafe<{ readonly version: string }[]>(
    `SELECT version FROM public.${tableName}`,
  );
  const applied = new Set(existingRows.map((r) => r.version));
  const migrations = loadMigrationsFromDir(dir);
  const newlyApplied: string[] = [];

  for (const migration of migrations) {
    if (applied.has(migration.version)) {
      continue;
    }
    await runSection(sql, tableName, migration.version, "up", migration.up);
    newlyApplied.push(migration.filename);
  }
  return newlyApplied;
}

/** Applies the read-only Food baseline migrations (`0001..0022`) so Travel migrations have shared tables. */
export async function applyBaselineMigrations(sql: postgres.Sql): Promise<readonly string[]> {
  return applyMigrationsFromDir(sql, FOOD_BASELINE_MIGRATIONS_DIR, "schema_migrations");
}

/** Applies all pending Travel migrations (`src/features/travel/db/migrations/*.sql`). */
export async function applyTravelUp(sql: postgres.Sql): Promise<readonly string[]> {
  return applyMigrationsFromDir(sql, TRAVEL_MIGRATIONS_DIR, "travel_schema_migrations");
}

/** Rolls back every applied Travel migration in reverse version order. */
export async function rollbackTravelAll(sql: postgres.Sql): Promise<readonly string[]> {
  await ensureMigrationsTable(sql, "travel_schema_migrations");
  const appliedRows = await sql.unsafe<{ readonly version: string }[]>(
    "SELECT version FROM public.travel_schema_migrations ORDER BY version DESC",
  );
  const byVersion = new Map(loadMigrationsFromDir(TRAVEL_MIGRATIONS_DIR).map((m) => [m.version, m]));
  const rolledBack: string[] = [];

  for (const row of appliedRows) {
    const migration = byVersion.get(row.version);
    if (!migration) {
      throw new Error(`Applied Travel migration version ${row.version} has no matching file in ${TRAVEL_MIGRATIONS_DIR}`);
    }
    if (!migration.down) {
      throw new Error(`Travel migration ${migration.filename} is missing '-- migrate:down'`);
    }
    await runSection(sql, "travel_schema_migrations", migration.version, "down", migration.down);
    rolledBack.push(migration.filename);
  }
  return rolledBack;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const dbUrl = process.argv[3];
  if (!command || !dbUrl) {
    console.error("Usage: bun run scripts/migrate.ts <bootstrap-baseline|up|rollback-all> <dbUrl>");
    process.exit(2);
  }

  const sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
  try {
    if (command === "bootstrap-baseline") {
      const applied = await applyBaselineMigrations(sql);
      console.log(`bootstrap-baseline: applied ${applied.length} migrations`);
    } else if (command === "up") {
      const applied = await applyTravelUp(sql);
      console.log(`travel-up: applied ${applied.length} migrations`);
    } else if (command === "rollback-all") {
      const rolledBack = await rollbackTravelAll(sql);
      console.log(`travel-rollback-all: rolled back ${rolledBack.length} migrations`);
    } else {
      throw new Error(`Unknown migrate command: ${command}`);
    }
  } finally {
    await sql.end();
  }
}

const isCli =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  await main();
}
