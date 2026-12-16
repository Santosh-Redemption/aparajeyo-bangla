/// <reference types="bun" />
// Row builders that satisfy the head schema. Tests override only the column under test.
import { readFileSync } from "node:fs";
import type postgres from "postgres";

export const DHAKA = "BD3026";
export const BOGURA = "BD5010";
export const BOGURA_SADAR = "BD50100020";
export const DHANMONDI = "BD30260014";

const GEO_SEED = new URL("../../../db/seeds/test_geo.sql", import.meta.url);

/** Two districts with one upazila each. The Vitest template database already holds them. */
export async function seedGeo(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(readFileSync(GEO_SEED, "utf8"));
}

/** One more district, for tests that need more than the geo fixture holds. */
export async function insertDistrict(sql: postgres.Sql, id: string, name: string): Promise<void> {
  await sql`INSERT INTO geo_districts (id, name_en, name_bn, geom)
    VALUES (${id}, ${name}, ${name},
      ST_GeomFromText('MULTIPOLYGON(((91.7 22.2,91.9 22.2,91.9 22.4,91.7 22.4,91.7 22.2)))', 4326))`;
}

export async function insertPlace(
  sql: postgres.Sql,
  overrides: Record<string, string | boolean | string[] | null> = {},
): Promise<string> {
  const row = {
    overlay_type: "food",
    source: "osm",
    source_id: `node/${crypto.randomUUID()}`,
    district_id: DHAKA,
    upazila_id: null,
    geom: "SRID=4326;POINT(90.4 23.8)",
    name_en: "Test Kitchen",
    name_norm: "test kitchen",
    category: "restaurant",
    cuisines: ["bangladeshi"],
    source_license: "ODbL-1.0",
    ...overrides,
    // v0.6 B-1: is_active is derived (ADR-F06). An unmerged place asked to be inactive has missed two imports.
    ...(overrides.is_active === false && !("merged_into" in overrides) ? { missed_imports: 2 } : {}),
  };
  const [inserted] = await sql`INSERT INTO places ${sql(row)} RETURNING id`;
  return inserted!.id as string;
}

export async function insertPhoto(
  sql: postgres.Sql,
  placeId: string,
  overrides: Record<string, string | number> = {},
): Promise<void> {
  const sha256 = String(overrides.sha256 ?? "a".repeat(64));
  const row = {
    place_id: placeId,
    s3_key: `photos/food/${placeId}/${sha256}.jpg`,
    sha256,
    source: "wikimedia",
    author: "Example Author",
    license: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    source_page_url: "https://commons.wikimedia.org/wiki/File:Example.jpg",
    width: 800,
    height: 600,
    ...overrides,
  };
  await sql`INSERT INTO place_photos ${sql(row)}`;
}

const CHANNEL_ID = `UC${"a".repeat(22)}`;

/** Inserts a video with a contract-valid channel ID, creating the channel on first use. */
export async function insertVideo(sql: postgres.Sql, videoId: string): Promise<void> {
  await sql`INSERT INTO youtube_channels (channel_id, uploads_playlist_id, title, overlay_type)
    VALUES (${CHANNEL_ID}, 'UUtest', 'Dhaka Eats', 'food') ON CONFLICT (channel_id) DO NOTHING`;
  await sql`INSERT INTO youtube_videos
    (video_id, channel_id, title, published_at, duration_seconds, last_verified_at)
    VALUES (${videoId}, ${CHANNEL_ID}, 'Old Dhaka food walk', '2026-10-05T20:30:00Z', 900, now())`;
}

export async function insertMatch(
  sql: postgres.Sql,
  videoId: string,
  placeId: string,
  overrides: Record<string, string | number | Date> = {},
): Promise<void> {
  const row = {
    video_id: videoId,
    place_id: placeId,
    confidence: 0.9,
    method: "title_fuzzy",
    status: "approved",
    ...overrides,
  };
  await sql`INSERT INTO video_place_matches ${sql(row)}`;
}

/** A succeeded POI import. dataset_version is deliberately unrelated: the API derives it from finished_at. */
export async function insertImportRun(sql: postgres.Sql, finishedAt = "2026-11-20T04:00:00Z"): Promise<void> {
  await sql`INSERT INTO sync_runs (source, dataset_version, imported_count, status, finished_at)
    VALUES ('food_poi_import', 'unused', 0, 'succeeded', ${finishedAt})`;
}

/** A guest review in ugc.place_reviews (R13). Each call is a different reviewer unless reviewer_hash is given. */
/** A ugc.place_stats row, as only the owner may write it. Its scores are generated from these counts. */
export async function insertPlaceStats(
  sql: postgres.Sql,
  placeId: string,
  counts: { app_view_count?: number; youtube_view_count?: number; review_count?: number; review_sum?: number },
): Promise<void> {
  // Unset counts keep their column default (0).
  const set = Object.fromEntries(Object.entries(counts).filter(([, value]) => value !== undefined));
  await sql`INSERT INTO ugc.place_stats ${sql({ place_id: placeId, ...set })}`;
}

export async function insertReview(
  sql: postgres.Sql,
  placeId: string,
  overrides: Record<string, string | number | null> = {},
): Promise<string> {
  const row = {
    place_id: placeId,
    reviewer_hash: `test-${crypto.randomUUID()}`,
    author_name: "Test Guest",
    rating: 4,
    comment: "Tasty.",
    ...overrides,
  };
  const [inserted] = await sql`INSERT INTO ugc.place_reviews ${sql(row)} RETURNING id`;
  return inserted!.id as string;
}

/** A published question in ugc.community_posts. Each call is a different author unless author_token_hash is given. */
export async function insertCommunityPost(
  sql: postgres.Sql,
  overrides: Record<string, string | number | boolean | null> = {},
): Promise<string> {
  const row = {
    client_id: crypto.randomUUID(),
    district_id: DHAKA,
    type: "question",
    title: "Where is the best kacchi?",
    author_token_hash: `test-${crypto.randomUUID()}`,
    moderation_status: "approved",
    ...overrides,
  };
  const [inserted] = await sql`INSERT INTO ugc.community_posts ${sql(row)} RETURNING id`;
  return inserted!.id as string;
}

/** A published reply in ugc.community_replies. Each call is a different author unless author_token_hash is given. */
export async function insertCommunityReply(
  sql: postgres.Sql,
  postId: string,
  overrides: Record<string, string | number | boolean | null> = {},
): Promise<string> {
  const row = {
    client_id: crypto.randomUUID(),
    post_id: postId,
    body: "Go early.",
    author_token_hash: `test-${crypto.randomUUID()}`,
    moderation_status: "approved",
    ...overrides,
  };
  const [inserted] = await sql`INSERT INTO ugc.community_replies ${sql(row)} RETURNING id`;
  return inserted!.id as string;
}
