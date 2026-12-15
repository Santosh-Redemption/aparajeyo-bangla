import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type postgres from "postgres";
import {
  TravelPinDetailSchema,
  TravelPinsFeatureCollectionSchema,
  TravelSearchResponseSchema,
} from "../contract/schemas";
import { createPgPool, type PgPool } from "../api/db";
import { loadGeoDirectory, type GeoDirectory } from "../api/geo";
import { normalizeSearchText } from "../api/search_text";
import type {
  PlaceSource,
  TravelCategory,
  TravelPhoto,
  TravelPinDetail,
  TravelPinFeature,
  TravelSearchItem,
  TravelSeason,
  TravelVideo,
} from "../types";
import { TRAVEL_ROOT } from "./migrate";

const DEFAULT_MOCKS_DIR = join(TRAVEL_ROOT, "testdata", "contract_mocks");
const DEFAULT_SEED_UPDATED_AT = "2026-12-01T12:00:00+06:00";
const DEFAULT_SYNTHETIC_CHANNEL_ID = "UC0000000000000000000001";
const S3_URL_PATH_REGEX = /^\/[A-Za-z0-9_-]+\/rs:fit:\d+:0\/plain\/s3:\/\/([^/]+)\/(.+)$/;
const FALLBACK_DISTRICT_EWKT =
  "SRID=4326;MULTIPOLYGON(((90.0 23.0,90.5 23.0,90.5 23.5,90.0 23.5,90.0 23.0)))";

const SOURCE_LICENSE: Readonly<Record<PlaceSource, string>> = {
  osm: "ODbL-1.0",
  overture: "CDLA-Permissive-2.0",
};

interface SeedPlace {
  readonly id: string;
  readonly district_id: string;
  readonly upazila_id: string | null;
  readonly coordinates: readonly [number, number];
  readonly name_en: string | null;
  readonly name_bn: string | null;
  readonly category: TravelCategory;
  readonly best_seasons: readonly TravelSeason[];
  readonly description_en: string | null;
  readonly description_bn: string | null;
  readonly address_en: string | null;
  readonly address_bn: string | null;
  readonly opening_hours: string | null;
  readonly entry_fee_note: string | null;
  readonly phone: string | null;
  readonly website: string | null;
  readonly photos: readonly TravelPhoto[];
  readonly videos: readonly TravelVideo[];
  readonly source: PlaceSource;
  readonly source_id: string;
  readonly is_featured: boolean;
  readonly rating: number | null;
  readonly review_count: number | null;
  readonly view_count: number;
  readonly updated_at: string;
}

export interface SeedContractMocksResult {
  readonly placeCount: number;
  readonly photoCount: number;
  readonly videoCount: number;
}

function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Extracts the Garage S3 object key from a contract mock `imgproxy` URL path. */
export function extractS3KeyFromSignedUrl(signedUrl: string): string {
  const parsed = new URL(signedUrl);
  const match = S3_URL_PATH_REGEX.exec(parsed.pathname);
  if (!match?.[2]) {
    throw new Error(`Invalid signed imgproxy URL in mock fixture: ${signedUrl}`);
  }
  return match[2];
}

function buildSyntheticPhoto(thumbUrl: string): TravelPhoto {
  return {
    thumb_url: thumbUrl,
    url: thumbUrl.replace("/rs:fit:320:0/", "/rs:fit:1280:0/"),
    width: 1200,
    height: 800,
    source: "wikimedia",
    credit: {
      author: "Sample Wikimedia Contributor",
      license: "CC BY-SA 4.0",
      license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
      source_page_url: "https://commons.wikimedia.org/wiki/Main_Page",
    },
  };
}

function buildSyntheticVideo(placeId: string, name: string): TravelVideo {
  const suffix = placeId.replace(/-/g, "").slice(-4);
  return {
    video_id: `mockvid${suffix}`,
    title: `${name} Travel Vlog (Sample)`,
    channel_id: DEFAULT_SYNTHETIC_CHANNEL_ID,
    channel_title: "Bangladesh Travel Archive (Sample)",
    published_at: "2026-11-10T18:00:00+06:00",
    duration_seconds: 420,
    start_seconds: null,
  };
}

function fromPinFeature(feature: TravelPinFeature, isFeatured: boolean): SeedPlace {
  const { properties } = feature;
  const displayName = properties.name_en ?? properties.name_bn ?? properties.id;
  return {
    id: properties.id,
    district_id: properties.district_id,
    upazila_id: properties.upazila_id,
    coordinates: [feature.geometry.coordinates[0], feature.geometry.coordinates[1]],
    name_en: properties.name_en,
    name_bn: properties.name_bn,
    category: properties.category,
    best_seasons: [],
    description_en: null,
    description_bn: null,
    address_en: null,
    address_bn: null,
    opening_hours: null,
    entry_fee_note: null,
    phone: null,
    website: null,
    photos:
      properties.thumbnail_url === null
        ? []
        : [buildSyntheticPhoto(properties.thumbnail_url)],
    videos: properties.has_video
      ? [buildSyntheticVideo(properties.id, displayName)]
      : [],
    source: properties.source,
    source_id: `mock/travel/${properties.id}`,
    is_featured: isFeatured,
    rating: properties.rating,
    review_count: properties.rating === null ? null : 1,
    view_count: properties.view_count,
    updated_at: DEFAULT_SEED_UPDATED_AT,
  };
}

function fromSearchItem(
  item: TravelSearchItem,
  existing: SeedPlace | undefined,
): SeedPlace {
  if (existing !== undefined) {
    return {
      ...existing,
      best_seasons: [...item.best_seasons],
    };
  }
  const displayName = item.name_en ?? item.name_bn ?? item.id;
  return {
    id: item.id,
    district_id: item.district_id,
    upazila_id: item.upazila_id,
    coordinates: [item.coordinates[0], item.coordinates[1]],
    name_en: item.name_en,
    name_bn: item.name_bn,
    category: item.category,
    best_seasons: [...item.best_seasons],
    description_en: null,
    description_bn: null,
    address_en: null,
    address_bn: null,
    opening_hours: null,
    entry_fee_note: null,
    phone: null,
    website: null,
    photos:
      item.thumbnail_url === null ? [] : [buildSyntheticPhoto(item.thumbnail_url)],
    videos: item.has_video ? [buildSyntheticVideo(item.id, displayName)] : [],
    source: item.source,
    source_id: `mock/travel/${item.id}`,
    is_featured: false,
    rating: item.rating,
    review_count: item.rating === null ? null : 1,
    view_count: item.view_count,
    updated_at: DEFAULT_SEED_UPDATED_AT,
  };
}

function fromDetailDto(
  detail: TravelPinDetail,
  isFeatured: boolean,
): SeedPlace {
  return {
    id: detail.id,
    district_id: detail.district_id,
    upazila_id: detail.upazila_id,
    coordinates: [detail.coordinates[0], detail.coordinates[1]],
    name_en: detail.name_en,
    name_bn: detail.name_bn,
    category: detail.category,
    best_seasons: [...detail.best_seasons],
    description_en: detail.description_en,
    description_bn: detail.description_bn,
    address_en: detail.address_en,
    address_bn: detail.address_bn,
    opening_hours: detail.opening_hours,
    entry_fee_note: detail.entry_fee_note,
    phone: detail.phone,
    website: detail.website,
    photos: [...detail.photos],
    videos: [...detail.videos],
    source: detail.source,
    source_id: detail.source_id,
    is_featured: isFeatured,
    rating: detail.rating,
    review_count: detail.review_count,
    view_count: detail.view_count,
    updated_at: detail.updated_at,
  };
}

function buildPlaceTags(place: SeedPlace): Record<string, postgres.JSONValue> {
  const tags: Record<string, postgres.JSONValue> = {
    best_seasons: [...place.best_seasons],
  };
  if (place.description_en !== null) tags["description:en"] = place.description_en;
  if (place.description_bn !== null) tags["description:bn"] = place.description_bn;
  if (place.address_en !== null) tags["addr:full"] = place.address_en;
  if (place.address_bn !== null) tags["addr:full:bn"] = place.address_bn;
  if (place.opening_hours !== null) tags.opening_hours = place.opening_hours;
  if (place.entry_fee_note !== null) tags.entry_fee_note = place.entry_fee_note;
  if (place.phone !== null) tags.phone = place.phone;
  if (place.website !== null) tags.website = place.website;
  return tags;
}

/**
 * Loads all Travel contract mocks, validates them against the Zod schemas,
 * and idempotently seeds them into PostGIS (`public.*` and `ugc.place_stats`).
 */
export async function seedContractMocks(
  sql: PgPool,
  geo: GeoDirectory,
  mocksDir: string = DEFAULT_MOCKS_DIR,
): Promise<SeedContractMocksResult> {
  const pins = TravelPinsFeatureCollectionSchema.parse(
    readJsonFile(join(mocksDir, "travel_pins.geojson.json")),
  );
  const fullDetail = TravelPinDetailSchema.parse(
    readJsonFile(join(mocksDir, "travel_pin_detail.json")),
  );
  const minimalDetail = TravelPinDetailSchema.parse(
    readJsonFile(join(mocksDir, "travel_pin_detail_minimal.json")),
  );
  const searchNonEmpty = TravelSearchResponseSchema.parse(
    readJsonFile(join(mocksDir, "travel_search.json")),
  );
  TravelSearchResponseSchema.parse(
    readJsonFile(join(mocksDir, "travel_search_empty.json")),
  );

  const featuredIds = new Set(pins.features.map((f) => f.id));
  const placesById = new Map<string, SeedPlace>();

  for (const feature of pins.features) {
    placesById.set(feature.id, fromPinFeature(feature, true));
  }
  for (const item of searchNonEmpty.items) {
    placesById.set(item.id, fromSearchItem(item, placesById.get(item.id)));
  }
  for (const detail of [fullDetail, minimalDetail]) {
    placesById.set(
      detail.id,
      fromDetailDto(detail, featuredIds.has(detail.id)),
    );
  }

  const places = [...placesById.values()];
  let photoCount = 0;
  const uniqueVideoIds = new Set<string>();

  await sql.begin(async (tx) => {
    for (const place of places) {
      const district = geo.getDistrict(place.district_id);
      if (district === undefined) {
        throw new Error(`Unknown district_id ${place.district_id} in mock place ${place.id}`);
      }
      await tx`
        INSERT INTO public.geo_districts (id, name_en, name_bn, geom)
        VALUES (
          ${district.id},
          ${district.name_en},
          ${district.name_bn},
          ST_GeomFromEWKT(${FALLBACK_DISTRICT_EWKT})
        )
        ON CONFLICT (id) DO NOTHING
      `;

      if (place.upazila_id !== null) {
        const upazila = geo.getUpazila(place.upazila_id);
        if (upazila === undefined || upazila.district_id !== place.district_id) {
          throw new Error(
            `Unknown or mismatched upazila_id ${place.upazila_id} for district ${place.district_id}`,
          );
        }
        await tx`
          INSERT INTO public.geo_upazilas (id, district_id, name_en, name_bn, geom)
          VALUES (
            ${upazila.id},
            ${upazila.district_id},
            ${upazila.name_en},
            ${upazila.name_bn},
            ST_GeomFromEWKT(${FALLBACK_DISTRICT_EWKT})
          )
          ON CONFLICT (id) DO NOTHING
        `;
      }
    }

    await tx`DELETE FROM public.sync_runs WHERE source = 'travel_mock_seed'`;
    await tx`
      INSERT INTO public.sync_runs (source, dataset_version, imported_count, status, started_at, finished_at)
      VALUES (
        'travel_mock_seed',
        ${pins.metadata.dataset_version},
        ${places.length},
        'succeeded',
        ${`${pins.metadata.dataset_version}T06:00:00+06:00`}::timestamptz,
        ${`${pins.metadata.dataset_version}T06:00:00+06:00`}::timestamptz
      )
    `;

    for (const place of places) {
      const nameNorm = normalizeSearchText(place.name_bn ?? place.name_en ?? "");
      const nameRoman = normalizeSearchText(place.name_en ?? "");
      const [lng, lat] = place.coordinates;
      const tagsValue = sql.json(buildPlaceTags(place));
      const license = SOURCE_LICENSE[place.source];

      await tx`
        INSERT INTO public.places (
          id,
          overlay_type,
          source,
          source_id,
          district_id,
          upazila_id,
          geom,
          name_en,
          name_bn,
          name_norm,
          name_roman,
          category,
          cuisines,
          tags,
          source_license,
          is_featured,
          is_active,
          is_hidden
        )
        VALUES (
          ${place.id}::uuid,
          'travel',
          ${place.source},
          ${place.source_id},
          ${place.district_id},
          ${place.upazila_id},
          ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326),
          ${place.name_en},
          ${place.name_bn},
          ${nameNorm},
          ${nameRoman},
          ${place.category},
          '{}'::text[],
          ${tagsValue},
          ${license},
          ${place.is_featured},
          true,
          false
        )
        ON CONFLICT (id) DO UPDATE
          SET source = EXCLUDED.source,
              source_id = EXCLUDED.source_id,
              district_id = EXCLUDED.district_id,
              upazila_id = EXCLUDED.upazila_id,
              geom = EXCLUDED.geom,
              name_en = EXCLUDED.name_en,
              name_bn = EXCLUDED.name_bn,
              name_norm = EXCLUDED.name_norm,
              name_roman = EXCLUDED.name_roman,
              category = EXCLUDED.category,
              cuisines = EXCLUDED.cuisines,
              tags = EXCLUDED.tags,
              source_license = EXCLUDED.source_license,
              is_featured = EXCLUDED.is_featured,
              is_active = EXCLUDED.is_active,
              is_hidden = EXCLUDED.is_hidden
      `;

      await tx`DELETE FROM public.place_photos WHERE place_id = ${place.id}::uuid`;
      for (const [sortOrder, photo] of place.photos.entries()) {
        const s3Key = extractS3KeyFromSignedUrl(photo.thumb_url);
        const sha256 = createHash("sha256")
          .update(`${place.id}:${s3Key}`)
          .digest("hex");
        await tx`
          INSERT INTO public.place_photos (
            place_id,
            s3_key,
            sha256,
            source,
            author,
            license,
            license_url,
            source_page_url,
            width,
            height,
            sort_order
          )
          VALUES (
            ${place.id}::uuid,
            ${s3Key},
            ${sha256},
            ${photo.source},
            ${photo.credit.author},
            ${photo.credit.license},
            ${photo.credit.license_url},
            ${photo.credit.source_page_url},
            ${photo.width},
            ${photo.height},
            ${sortOrder}
          )
        `;
        photoCount += 1;
      }

      await tx`DELETE FROM public.video_place_matches WHERE place_id = ${place.id}::uuid`;
      for (const [order, video] of place.videos.entries()) {
        const confidence = (0.99 - order / 100).toFixed(2);
        const uploadsPlaylistId = `UU${video.channel_id.slice(2)}`;
        await tx`
          INSERT INTO public.youtube_channels (channel_id, uploads_playlist_id, title, overlay_type, is_active)
          VALUES (${video.channel_id}, ${uploadsPlaylistId}, ${video.channel_title}, 'travel', true)
          ON CONFLICT (channel_id) DO UPDATE
            SET title = EXCLUDED.title,
                is_active = true
        `;
        await tx`
          INSERT INTO public.youtube_videos (
            video_id,
            channel_id,
            title,
            published_at,
            duration_seconds,
            is_available,
            last_verified_at
          )
          VALUES (
            ${video.video_id},
            ${video.channel_id},
            ${video.title},
            ${video.published_at}::timestamptz,
            ${video.duration_seconds},
            true,
            ${video.published_at}::timestamptz
          )
          ON CONFLICT (video_id) DO UPDATE
            SET title = EXCLUDED.title,
                published_at = EXCLUDED.published_at,
                duration_seconds = EXCLUDED.duration_seconds,
                is_available = true,
                last_verified_at = EXCLUDED.last_verified_at
        `;
        await tx`
          INSERT INTO public.video_place_matches (
            video_id,
            place_id,
            confidence,
            method,
            start_seconds,
            status
          )
          VALUES (
            ${video.video_id},
            ${place.id}::uuid,
            ${confidence}::numeric(3,2),
            'manual',
            ${video.start_seconds},
            'approved'
          )
          ON CONFLICT (video_id, place_id) DO UPDATE
            SET confidence = EXCLUDED.confidence,
                method = EXCLUDED.method,
                start_seconds = EXCLUDED.start_seconds,
                status = 'approved'
        `;
        uniqueVideoIds.add(video.video_id);
      }

      const reviewCount =
        place.rating !== null && place.review_count !== null && place.review_count > 0
          ? place.review_count
          : 0;
      const reviewSum =
        reviewCount > 0 && place.rating !== null
          ? Math.round(place.rating * reviewCount)
          : 0;

      await tx`
        INSERT INTO ugc.place_stats (
          place_id,
          app_view_count,
          youtube_view_count,
          review_count,
          review_sum
        )
        VALUES (
          ${place.id}::uuid,
          ${place.view_count},
          0,
          ${reviewCount},
          ${reviewSum}
        )
        ON CONFLICT (place_id) DO UPDATE
          SET app_view_count = EXCLUDED.app_view_count,
              youtube_view_count = EXCLUDED.youtube_view_count,
              review_count = EXCLUDED.review_count,
              review_sum = EXCLUDED.review_sum,
              updated_at = now()
      `;

      // Media triggers advance places.updated_at to now(); restore fixture timestamp last.
      await tx`
        UPDATE public.places
        SET updated_at = ${place.updated_at}::timestamptz
        WHERE id = ${place.id}::uuid
      `;
    }
  });

  return {
    placeCount: places.length,
    photoCount,
    videoCount: uniqueVideoIds.size,
  };
}

async function runCli(): Promise<void> {
  const dbUrl = process.argv[2] ?? process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error("Usage: bun run scripts/mocks-to-seed.ts <dbUrl>");
  }
  const sql = createPgPool(dbUrl, { max: 2 });
  try {
    const result = await seedContractMocks(sql, loadGeoDirectory());
    process.stdout.write(`${JSON.stringify(result)}\n`);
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
  await runCli();
}
