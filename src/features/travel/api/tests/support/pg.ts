import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { z } from "zod";
import {
  applyBaselineMigrations,
  applyTravelUp,
  FOOD_BASELINE_MIGRATIONS_DIR,
  TRAVEL_MIGRATIONS_DIR,
  TRAVEL_ROOT,
} from "../../../scripts/migrate";

const SUPPORT_DIR = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_DB = "travel_template";
const TEMPLATE_LOCK_ID = 72834001;

export const DEFAULT_TRAVEL_TEST_PG_URL = "postgresql://travel@127.0.0.1:55434/postgres?sslmode=disable";

export function getTestAdminPgUrl(): string {
  return process.env.TRAVEL_TEST_PG_URL ?? DEFAULT_TRAVEL_TEST_PG_URL;
}

const GeoFixtureSchema = z.object({
  districts: z.array(
    z.object({
      id: z.string(),
      name_en: z.string(),
      name_bn: z.string(),
    }),
  ),
  upazilas: z.array(
    z.object({
      id: z.string(),
      district_id: z.string(),
      name_en: z.string(),
      name_bn: z.string(),
    }),
  ),
});

function withDatabase(baseUrl: string, dbName: string): string {
  const next = new URL(baseUrl);
  next.pathname = `/${dbName}`;
  return next.toString();
}

function computeTemplateChecksum(): string {
  const hash = createHash("sha256");
  for (const dir of [FOOD_BASELINE_MIGRATIONS_DIR, TRAVEL_MIGRATIONS_DIR]) {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort((a, b) => a.localeCompare(b));
    for (const file of files) {
      hash.update(file);
      hash.update(readFileSync(join(dir, file), "utf8"));
    }
  }
  hash.update(readFileSync(join(TRAVEL_ROOT, "data", "geo_codes.v03.json")));
  return hash.digest("hex");
}

function buildActionablePgError(url: string, err: unknown): Error {
  const reason = err instanceof Error ? err.message : String(err);
  return new Error(
    `Cannot connect to Travel test PostGIS at ${url} (${reason}). Start Docker PostGIS first with: docker compose -f src/features/travel/docker-compose.test.yml up -d --wait`,
  );
}

async function seedGeoIntoDb(sql: postgres.Sql): Promise<void> {
  const raw = JSON.parse(readFileSync(join(TRAVEL_ROOT, "data", "geo_codes.v03.json"), "utf8"));
  const geo = GeoFixtureSchema.parse(raw);
  const sampleGeom = "SRID=4326;MULTIPOLYGON(((90.0 23.0,90.5 23.0,90.5 23.5,90.0 23.5,90.0 23.0)))";

  await sql.begin(async (tx) => {
    const districtRows = geo.districts.map((d) => ({
      id: d.id,
      name_en: d.name_en,
      name_bn: d.name_bn,
      geom: sampleGeom,
    }));
    await tx`INSERT INTO public.geo_districts ${tx(districtRows, "id", "name_en", "name_bn", "geom")}`;

    const upazilaRows = geo.upazilas.map((u) => ({
      id: u.id,
      district_id: u.district_id,
      name_en: u.name_en,
      name_bn: u.name_bn,
      geom: sampleGeom,
    }));
    await tx`INSERT INTO public.geo_upazilas ${tx(upazilaRows, "id", "district_id", "name_en", "name_bn", "geom")}`;
  });
}

let templatePromise: Promise<void> | undefined;

/** Builds or verifies `travel_template` once per test process under a Postgres advisory lock. */
export function ensureTravelTemplateDb(): Promise<void> {
  templatePromise ??= (async () => {
    const adminUrl = getTestAdminPgUrl();
    const expectedChecksum = computeTemplateChecksum();
    const admin = postgres(adminUrl, { max: 1, connect_timeout: 5, onnotice: () => {} });

    try {
      try {
        await admin`SELECT 1`;
      } catch (err) {
        throw buildActionablePgError(adminUrl, err);
      }

      await admin`SELECT pg_advisory_lock(${TEMPLATE_LOCK_ID})`;
      try {
        const existing = await admin<{ readonly datname: string }[]>`
          SELECT datname FROM pg_database WHERE datname = ${TEMPLATE_DB}
        `;

        let isUpToDate = false;
        if (existing.length > 0) {
          const checkSql = postgres(withDatabase(adminUrl, TEMPLATE_DB), { max: 1, onnotice: () => {} });
          try {
            const rows = await checkSql<{ readonly checksum: string }[]>`
              SELECT checksum FROM public._travel_template_meta LIMIT 1
            `;
            isUpToDate = rows[0]?.checksum === expectedChecksum;
          } catch {
            isUpToDate = false;
          } finally {
            await checkSql.end();
          }
        }

        if (isUpToDate) {
          return;
        }

        await admin`
          SELECT pg_terminate_backend(pid)
          FROM pg_stat_activity
          WHERE datname = ${TEMPLATE_DB} AND pid <> pg_backend_pid()
        `;
        await admin.unsafe(`DROP DATABASE IF EXISTS ${TEMPLATE_DB}`);
        await admin.unsafe(`CREATE DATABASE ${TEMPLATE_DB}`);

        const templateSql = postgres(withDatabase(adminUrl, TEMPLATE_DB), { max: 1, onnotice: () => {} });
        try {
          await applyBaselineMigrations(templateSql);
          await applyTravelUp(templateSql);
          await seedGeoIntoDb(templateSql);
          await templateSql`
            CREATE TABLE public._travel_template_meta (checksum text PRIMARY KEY);
          `;
          await templateSql`
            INSERT INTO public._travel_template_meta (checksum) VALUES (${expectedChecksum})
          `;
        } finally {
          await templateSql.end();
        }
      } finally {
        await admin`SELECT pg_advisory_unlock(${TEMPLATE_LOCK_ID})`;
      }
    } finally {
      await admin.end();
    }
  })().catch((err) => {
    templatePromise = undefined;
    throw err;
  });

  return templatePromise;
}

/** Runs `fn` against a fresh disposable PostGIS database cloned from `travel_template`, then drops it. */
export async function withTempTravelDb<T>(
  fn: (sql: postgres.Sql, dbUrl: string) => Promise<T>,
): Promise<T> {
  await ensureTravelTemplateDb();
  const adminUrl = getTestAdminPgUrl();
  const dbName = `travel_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });

  await admin.unsafe(`CREATE DATABASE ${dbName} TEMPLATE ${TEMPLATE_DB}`);
  const dbUrl = withDatabase(adminUrl, dbName);
  const sql = postgres(dbUrl, { max: 5, onnotice: () => {} });

  try {
    return await fn(sql, dbUrl);
  } finally {
    await sql.end();
    await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  }
}

/** Executes `work` inside a transaction under the specified PostgreSQL role via `SET LOCAL ROLE`. */
export function asRole<T>(
  sql: postgres.Sql,
  role: "travel_api" | "travel_worker" | "directus_travel",
  work: (tx: postgres.TransactionSql) => Promise<T>,
) {
  return sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL ROLE ${role}`);
    return await work(tx);
  });
}

export interface PlaceInsertOverrides {
  readonly overlay_type?: "food" | "travel";
  readonly source?: "osm" | "overture";
  readonly source_id?: string;
  readonly district_id?: string;
  readonly upazila_id?: string | null;
  readonly name_en?: string | null;
  readonly name_bn?: string | null;
  readonly name_norm?: string;
  readonly category?: string;
  readonly cuisines?: readonly string[];
  readonly tags?: postgres.JSONValue;
  readonly is_active?: boolean;
  readonly is_hidden?: boolean;
  readonly is_featured?: boolean;
}

/** Inserts a Travel POI row with valid defaults (`Dhaka`, `beach_coast`, empty `cuisines`). */
export async function insertTravelPlace(
  sql: postgres.Sql,
  overrides: PlaceInsertOverrides = {},
): Promise<string> {
  const tagsValue = sql.json(overrides.tags ?? { best_seasons: ["winter"] });
  const overlayType = overrides.overlay_type ?? "travel";
  const source = overrides.source ?? "osm";
  const sourceId = overrides.source_id ?? `node/${randomUUID()}`;
  const districtId = overrides.district_id ?? "BD2022";
  const upazilaId = overrides.upazila_id === undefined ? "BD20220024" : overrides.upazila_id;
  const nameEn = overrides.name_en === undefined ? "Coxs Bazar Sea Beach" : overrides.name_en;
  const nameBn = overrides.name_bn === undefined ? "কক্সবাজার সমুদ্র সৈকত" : overrides.name_bn;
  const nameNorm = overrides.name_norm ?? "coxs bazar sea beach";
  const category = overrides.category ?? "beach_coast";
  const cuisines = [...(overrides.cuisines ?? [])];
  const isActive = overrides.is_active ?? true;
  const missedImports = isActive ? 0 : 2;
  const isHidden = overrides.is_hidden ?? false;
  const isFeatured = overrides.is_featured ?? false;

  const [row] = await sql<{ readonly id: string }[]>`
    INSERT INTO public.places (
      overlay_type,
      source,
      source_id,
      district_id,
      upazila_id,
      geom,
      name_en,
      name_bn,
      name_norm,
      category,
      cuisines,
      tags,
      source_license,
      missed_imports,
      is_active,
      is_hidden,
      is_featured
    )
    VALUES (
      ${overlayType},
      ${source},
      ${sourceId},
      ${districtId},
      ${upazilaId},
      ST_SetSRID(ST_MakePoint(91.9765, 21.4272), 4326),
      ${nameEn},
      ${nameBn},
      ${nameNorm},
      ${category},
      ${cuisines},
      ${tagsValue},
      'ODbL-1.0',
      ${missedImports},
      ${isActive},
      ${isHidden},
      ${isFeatured}
    )
    RETURNING id
  `;
  if (!row) {
    throw new Error("Expected inserted place id");
  }
  return row.id;
}

/** Inserts a Food POI row with valid Food defaults (`Dhaka`, `restaurant`, `bangladeshi`). */
export async function insertFoodPlace(sql: postgres.Sql): Promise<string> {
  return insertTravelPlace(sql, {
    overlay_type: "food",
    district_id: "BD3026",
    upazila_id: null,
    name_en: "Star Kabab",
    name_bn: null,
    name_norm: "star kabab",
    category: "restaurant",
    cuisines: ["bangladeshi"],
    tags: {},
  });
}

export { resolve, SUPPORT_DIR };
