import { z } from "zod";
import {
  PlaceSourceSchema,
  TravelCategorySchema,
  TravelPhotoSourceSchema,
  TravelSeasonSchema,
} from "../contract/schemas";
import type {
  PlaceSource,
  TravelCategory,
  TravelPhotoSource,
  TravelPinSort,
  TravelSearchSort,
  TravelSeason,
} from "../types";
import { matchCategorySynonyms } from "./category_synonyms";
import { formatDhakaDate, systemClock, type Clock } from "./clock";
import type { PgPool } from "./db";
import type {
  ParsedTravelPinsQuery,
  ParsedTravelSearchQuery,
  TravelPinScope,
} from "./validation";

export const NATIONAL_PINS_CAP = 2000;
export const SCOPED_PINS_CAP = 5000;

/** Domain row returned by a TravelRepository implementation for `/api/v1/pins`. */
export interface TravelPinRow {
  readonly id: string;
  readonly district_id: string;
  readonly upazila_id: string | null;
  readonly name_en: string | null;
  readonly name_bn: string | null;
  readonly name_norm?: string | null;
  readonly name_roman?: string | null;
  readonly category: TravelCategory;
  readonly best_seasons: readonly TravelSeason[];
  readonly source: PlaceSource;
  readonly lng: number;
  readonly lat: number;
  readonly is_featured: boolean;
  readonly is_active: boolean;
  readonly is_hidden: boolean;
  readonly merged_into_id?: string | null;
  readonly overlay_type?: "travel" | "food";
  readonly has_video: boolean;
  readonly video_count: number;
  readonly thumbnail_s3_key: string | null;
  readonly view_count: number;
  readonly youtube_view_count: number;
  readonly rating: number | null;
  readonly review_count: number;
  readonly review_sum: number;
}

export interface TravelPhotoRecord {
  readonly s3_key: string;
  readonly width: number;
  readonly height: number;
  readonly source: TravelPhotoSource;
  readonly author: string;
  readonly license: string;
  readonly license_url: string;
  readonly source_page_url: string;
}

export interface TravelVideoRecord {
  readonly video_id: string;
  readonly title: string;
  readonly channel_id: string;
  readonly channel_title: string;
  readonly published_at: Date | string;
  readonly duration_seconds: number;
  readonly start_seconds: number | null;
}

/** Hydrated detail row returned by `TravelRepository.getPinDetail`. */
export interface TravelPinDetailRow extends TravelPinRow {
  readonly source_id: string;
  readonly description_en: string | null;
  readonly description_bn: string | null;
  readonly address_en: string | null;
  readonly address_bn: string | null;
  readonly opening_hours: string | null;
  readonly entry_fee_note: string | null;
  readonly phone: string | null;
  readonly website: string | null;
  readonly photos: readonly TravelPhotoRecord[];
  readonly videos: readonly TravelVideoRecord[];
  readonly updated_at: Date | string;
}

export interface RecordViewInput {
  readonly placeId: string;
  readonly visitorHash: string;
  readonly hourBucket: string;
}

export interface TravelPinsRepoResult {
  readonly rows: readonly TravelPinRow[];
  readonly truncated: boolean;
  readonly dataset_version: string;
}

export interface TravelSearchRow extends TravelPinRow {
  readonly score: number | null;
}

export interface TravelSearchRepoResult {
  readonly rows: readonly TravelSearchRow[];
  readonly truncated: boolean;
  readonly dataset_version: string;
}

/** Persistence seam for Travel HTTP handlers (implemented in-memory in Phase 1, Postgres in Phase 2). */
export interface TravelRepository {
  listPins(query: ParsedTravelPinsQuery): Promise<TravelPinsRepoResult>;
  getPinDetail(id: string): Promise<TravelPinDetailRow | null>;
  recordView(input: RecordViewInput): Promise<void>;
  searchPlaces(query: ParsedTravelSearchQuery): Promise<TravelSearchRepoResult>;
  getDatasetVersion(): Promise<string>;
}

/** Maximum pin rows returned for the given scope and optional client limit. */
export function resolvePinCap(query: ParsedTravelPinsQuery): number {
  const scopeCap =
    query.scope.kind === "national" ? NATIONAL_PINS_CAP : SCOPED_PINS_CAP;
  return query.limit !== undefined ? Math.min(query.limit, scopeCap) : scopeCap;
}

/**
 * Bayesian weighted rating `(review_sum + 17.5) / (review_count + 5)` (Contract §2.1).
 * Returns `null` when a place has zero approved reviews so unreviewed places sort last.
 */
export function computeBayesianRating(
  reviewCount: number,
  reviewSum: number,
): number | null {
  if (reviewCount <= 0) return null;
  return (reviewSum + 17.5) / (reviewCount + 5);
}

/**
 * Popularity score (Contract §2.1):
 * `ln(1 + app_view_count) + 0.5 * ln(1 + youtube_view_count) + 2 * ln(1 + review_count) * (B - 1) / 4`.
 */
export function computePopularityScore(stats: {
  readonly view_count: number;
  readonly youtube_view_count: number;
  readonly review_count: number;
  readonly review_sum: number;
}): number {
  const appViews = Math.max(0, stats.view_count);
  const ytViews = Math.max(0, stats.youtube_view_count);
  const reviews = Math.max(0, stats.review_count);
  const bayesian =
    reviews > 0 ? (stats.review_sum + 17.5) / (reviews + 5) : 3.5;

  return (
    Math.log1p(appViews) +
    0.5 * Math.log1p(ytViews) +
    (2 * Math.log1p(reviews) * (bayesian - 1)) / 4
  );
}

function compareStringsNullsLast(a: string | null, b: string | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareTieBreakers(a: TravelPinRow, b: TravelPinRow): number {
  const byEn = compareStringsNullsLast(a.name_en, b.name_en);
  if (byEn !== 0) return byEn;
  const byBn = compareStringsNullsLast(a.name_bn, b.name_bn);
  if (byBn !== 0) return byBn;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function compareDesc(a: number, b: number): number {
  if (a > b) return -1;
  if (a < b) return 1;
  return 0;
}

function comparePinsForSort(
  a: TravelPinRow,
  b: TravelPinRow,
  sort: TravelPinSort,
  scopeKind: TravelPinScope["kind"],
): number {
  if (sort === "default") {
    if (scopeKind === "national") {
      const featDiff = Number(b.is_featured) - Number(a.is_featured);
      if (featDiff !== 0) return featDiff;
      const vidDiff = compareDesc(a.video_count, b.video_count);
      if (vidDiff !== 0) return vidDiff;
    }
    return compareTieBreakers(a, b);
  }

  if (sort === "most_viewed") {
    const viewDiff = compareDesc(a.view_count, b.view_count);
    if (viewDiff !== 0) return viewDiff;
    const popDiff = compareDesc(
      computePopularityScore(a),
      computePopularityScore(b),
    );
    if (popDiff !== 0) return popDiff;
    return compareTieBreakers(a, b);
  }

  if (sort === "most_popular") {
    const popDiff = compareDesc(
      computePopularityScore(a),
      computePopularityScore(b),
    );
    if (popDiff !== 0) return popDiff;
    const viewDiff = compareDesc(a.view_count, b.view_count);
    if (viewDiff !== 0) return viewDiff;
    const revDiff = compareDesc(a.review_count, b.review_count);
    if (revDiff !== 0) return revDiff;
    return compareTieBreakers(a, b);
  }

  // "top_rated": unreviewed places (null Bayesian rating) always sort last.
  const bayesA = computeBayesianRating(a.review_count, a.review_sum);
  const bayesB = computeBayesianRating(b.review_count, b.review_sum);
  if (bayesA === null && bayesB !== null) return 1;
  if (bayesA !== null && bayesB === null) return -1;
  if (bayesA !== null && bayesB !== null) {
    const bayesDiff = compareDesc(bayesA, bayesB);
    if (bayesDiff !== 0) return bayesDiff;
  }
  const revDiff = compareDesc(a.review_count, b.review_count);
  if (revDiff !== 0) return revDiff;
  const viewDiff = compareDesc(a.view_count, b.view_count);
  if (viewDiff !== 0) return viewDiff;
  return compareTieBreakers(a, b);
}

/** Sorts travel pin rows deterministically according to Contract §2.1. */
export function sortTravelPinRows(
  rows: readonly TravelPinRow[],
  sort: TravelPinSort,
  scopeKind: TravelPinScope["kind"],
): TravelPinRow[] {
  return [...rows].sort((a, b) => comparePinsForSort(a, b, sort, scopeKind));
}

/** Sorts travel search rows deterministically according to Contract §2.4. */
export function sortTravelSearchRows(
  rows: readonly TravelSearchRow[],
  sort: TravelSearchSort,
): TravelSearchRow[] {
  return [...rows].sort((a, b) => {
    if (sort === "relevance") {
      const scoreDiff = compareDesc(a.score ?? -1, b.score ?? -1);
      if (scoreDiff !== 0) return scoreDiff;
      return comparePinsForSort(a, b, "most_popular", "district");
    }
    return comparePinsForSort(a, b, sort, "district");
  });
}

const DATE_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DateOrIsoSchema = z.union([z.date(), z.string()]);

const PgPinRowSchema = z.object({
  id: z.string(),
  district_id: z.string(),
  upazila_id: z.string().nullable(),
  name_en: z.string().nullable(),
  name_bn: z.string().nullable(),
  category: TravelCategorySchema,
  best_seasons: z.array(TravelSeasonSchema),
  source: PlaceSourceSchema,
  lng: z.number(),
  lat: z.number(),
  is_featured: z.boolean(),
  is_active: z.boolean(),
  is_hidden: z.boolean(),
  has_video: z.boolean(),
  video_count: z.number().int(),
  thumbnail_s3_key: z.string().nullable(),
  view_count: z.number().int(),
  youtube_view_count: z.number().int(),
  rating: z.number().nullable(),
  review_count: z.number().int(),
  review_sum: z.number().int(),
});

const PgDetailPlaceRowSchema = PgPinRowSchema.extend({
  source_id: z.string(),
  description_en: z.string().nullable(),
  description_bn: z.string().nullable(),
  address_en: z.string().nullable(),
  address_bn: z.string().nullable(),
  opening_hours: z.string().nullable(),
  entry_fee_note: z.string().nullable(),
  phone: z.string().nullable(),
  website: z.string().nullable(),
  updated_at: DateOrIsoSchema,
});

const PgPhotoRowSchema = z.object({
  s3_key: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  source: TravelPhotoSourceSchema,
  author: z.string(),
  license: z.string(),
  license_url: z.string(),
  source_page_url: z.string(),
});

const PgVideoRowSchema = z.object({
  video_id: z.string(),
  title: z.string(),
  channel_id: z.string(),
  channel_title: z.string(),
  published_at: DateOrIsoSchema,
  duration_seconds: z.number().int(),
  start_seconds: z.number().int().nullable(),
});

const PgSearchRowSchema = PgPinRowSchema.extend({
  score: z.number().nullable(),
});

const DatasetVersionRowSchema = z.object({
  dataset_version: z.string().nullable(),
  finished_ymd: z.string().nullable(),
});

/**
 * PostGIS-backed `TravelRepository` querying shared `public.places` (`overlay_type = 'travel'`)
 * and `ugc.place_stats` with ODbL boundary isolation.
 */
export function createPgTravelRepository(
  sql: PgPool,
  clock: Clock = systemClock,
): TravelRepository {
  const tieBreakers = () =>
    sql`p.eff_name_en ASC NULLS LAST, p.eff_name_bn ASC NULLS LAST, p.id ASC`;

  const pinSelectColumns = () => sql`
    p.id::text AS id,
    p.district_id::text AS district_id,
    p.upazila_id::text AS upazila_id,
    p.eff_name_en AS name_en,
    p.eff_name_bn AS name_bn,
    p.category,
    COALESCE(p.tags -> 'best_seasons', '[]'::jsonb) AS best_seasons,
    p.source,
    ST_X(p.eff_geom)::float8 AS lng,
    ST_Y(p.eff_geom)::float8 AS lat,
    p.is_featured,
    p.is_active,
    p.is_hidden,
    (cardinality(p.youtube_video_ids) > 0) AS has_video,
    cardinality(p.youtube_video_ids)::integer AS video_count,
    p.wikimedia_s3_keys ->> 0 AS thumbnail_s3_key,
    COALESCE(s.view_count, 0)::float8 AS view_count,
    COALESCE(s.youtube_view_count, 0)::float8 AS youtube_view_count,
    s.rating::float8 AS rating,
    COALESCE(s.review_count, 0)::integer AS review_count,
    COALESCE(s.review_sum, 0)::integer AS review_sum
  `;

  function buildOrderClause(
    sort: TravelPinSort,
    scopeKind: TravelPinScope["kind"],
  ) {
    if (sort === "most_viewed") {
      return sql`COALESCE(s.view_count, 0) DESC, COALESCE(s.popularity_score, 0) DESC, ${tieBreakers()}`;
    }
    if (sort === "most_popular") {
      return sql`COALESCE(s.popularity_score, 0) DESC, COALESCE(s.view_count, 0) DESC, COALESCE(s.review_count, 0) DESC, ${tieBreakers()}`;
    }
    if (sort === "top_rated") {
      return sql`s.rating_score DESC NULLS LAST, COALESCE(s.review_count, 0) DESC, COALESCE(s.view_count, 0) DESC, ${tieBreakers()}`;
    }
    if (scopeKind === "national") {
      return sql`p.is_featured DESC, cardinality(p.youtube_video_ids) DESC, ${tieBreakers()}`;
    }
    return tieBreakers();
  }

  function buildScopeFilter(scope: TravelPinScope) {
    if (scope.kind === "district") {
      return sql`AND p.district_id = ${scope.districtId}`;
    }
    if (scope.kind === "bbox") {
      const { minLng, minLat, maxLng, maxLat } = scope.snapped;
      return sql`AND ST_Intersects(p.eff_geom, ST_MakeEnvelope(${minLng}, ${minLat}, ${maxLng}, ${maxLat}, 4326))`;
    }
    return sql`AND (p.is_featured OR cardinality(p.youtube_video_ids) > 0)`;
  }

  async function getDatasetVersion(): Promise<string> {
    const rawRows = await sql`
      SELECT dataset_version,
             to_char(finished_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS finished_ymd
      FROM public.sync_runs
      WHERE source LIKE 'travel%'
        AND status = 'succeeded'
      ORDER BY finished_at DESC NULLS LAST, id DESC
      LIMIT 1
    `;
    const rows = z.array(DatasetVersionRowSchema).parse(rawRows);
    const first = rows[0];
    if (first?.dataset_version && DATE_YMD_REGEX.test(first.dataset_version)) {
      return first.dataset_version;
    }
    if (first?.finished_ymd && DATE_YMD_REGEX.test(first.finished_ymd)) {
      return first.finished_ymd;
    }
    return formatDhakaDate(clock.now());
  }

  return {
    getDatasetVersion,

    async listPins(query: ParsedTravelPinsQuery): Promise<TravelPinsRepoResult> {
      const cap = resolvePinCap(query);
      const categoriesFilter =
        query.categories.length > 0
          ? sql`AND p.category = ANY(${[...query.categories]}::text[])`
          : sql``;
      const seasonsFilter =
        query.seasons.length > 0
          ? sql`AND (p.tags -> 'best_seasons') ?| ${[...query.seasons]}::text[]`
          : sql``;
      const hasVideoFilter =
        query.hasVideo === true
          ? sql`AND cardinality(p.youtube_video_ids) > 0`
          : query.hasVideo === false
            ? sql`AND cardinality(p.youtube_video_ids) = 0`
            : sql``;

      const [datasetVersion, rawRows] = await Promise.all([
        getDatasetVersion(),
        sql`
          SELECT ${pinSelectColumns()}
          FROM public.places p
          LEFT JOIN ugc.place_stats s ON s.place_id = p.id
          WHERE p.overlay_type = 'travel'
            AND p.is_active
            AND NOT p.is_hidden
            ${buildScopeFilter(query.scope)}
            ${categoriesFilter}
            ${seasonsFilter}
            ${hasVideoFilter}
          ORDER BY ${buildOrderClause(query.sort, query.scope.kind)}
          LIMIT ${cap + 1}
        `,
      ]);

      const parsed = z.array(PgPinRowSchema).parse(rawRows);
      return {
        rows: parsed.slice(0, cap),
        truncated: parsed.length > cap,
        dataset_version: datasetVersion,
      };
    },

    async getPinDetail(id: string): Promise<TravelPinDetailRow | null> {
      const rawPlaceRows = await sql`
        SELECT ${pinSelectColumns()},
               p.source_id,
               p.tags ->> 'description:en' AS description_en,
               p.tags ->> 'description:bn' AS description_bn,
               p.tags ->> 'addr:full' AS address_en,
               p.tags ->> 'addr:full:bn' AS address_bn,
               p.tags ->> 'opening_hours' AS opening_hours,
               p.tags ->> 'entry_fee_note' AS entry_fee_note,
               p.tags ->> 'phone' AS phone,
               p.tags ->> 'website' AS website,
               p.updated_at
        FROM public.places p
        LEFT JOIN ugc.place_stats s ON s.place_id = p.id
        WHERE p.id = ${id}::uuid
          AND p.overlay_type = 'travel'
          AND p.is_active
          AND NOT p.is_hidden
      `;
      const place = z.array(PgDetailPlaceRowSchema).parse(rawPlaceRows)[0];
      if (!place) {
        return null;
      }

      const [rawPhotos, rawVideos] = await Promise.all([
        sql`
          SELECT s3_key,
                 width::integer AS width,
                 height::integer AS height,
                 source,
                 author,
                 license,
                 license_url,
                 source_page_url
          FROM public.place_photos
          WHERE place_id = ${id}::uuid
          ORDER BY sort_order ASC, id ASC
        `,
        sql`
          SELECT v.video_id,
                 v.title,
                 v.channel_id,
                 c.title AS channel_title,
                 v.published_at,
                 v.duration_seconds::integer AS duration_seconds,
                 m.start_seconds::integer AS start_seconds
          FROM public.video_place_matches m
          JOIN public.youtube_videos v ON v.video_id = m.video_id
          JOIN public.youtube_channels c ON c.channel_id = v.channel_id
          WHERE m.place_id = ${id}::uuid
            AND m.status IN ('auto_approved', 'approved')
            AND v.is_available
          ORDER BY m.confidence DESC, v.published_at DESC, m.video_id ASC
        `,
      ]);

      return {
        ...place,
        photos: z.array(PgPhotoRowSchema).parse(rawPhotos),
        videos: z.array(PgVideoRowSchema).parse(rawVideos),
      };
    },

    async recordView(input: RecordViewInput): Promise<void> {
      await sql`
        SELECT ugc.record_travel_view(
          ${input.placeId}::uuid,
          ${input.visitorHash}::character(64),
          ${input.hourBucket}::text
        )
      `;
    },

    async searchPlaces(
      query: ParsedTravelSearchQuery,
    ): Promise<TravelSearchRepoResult> {
      const synonymCategories =
        query.q !== null ? [...matchCategorySynonyms(query.q)] : [];
      const synonymFilter =
        synonymCategories.length > 0
          ? sql`p.category = ANY(${synonymCategories}::text[])`
          : sql`false`;
      const districtFilter =
        query.districtId !== null
          ? sql`AND p.district_id = ${query.districtId}`
          : sql``;
      const upazilaFilter =
        query.upazilaId !== null
          ? sql`AND p.upazila_id = ${query.upazilaId}`
          : sql``;
      const categoriesFilter =
        query.categories.length > 0
          ? sql`AND p.category = ANY(${[...query.categories]}::text[])`
          : sql``;
      const seasonsFilter =
        query.seasons.length > 0
          ? sql`AND (p.tags -> 'best_seasons') ?| ${[...query.seasons]}::text[]`
          : sql``;

      const textFilter =
        query.q === null
          ? sql``
          : sql`AND (${query.q}::text <% p.name_norm OR ${query.q}::text <% p.name_roman OR ${synonymFilter})`;
      const scoreExpr =
        query.q === null
          ? sql`NULL::float8`
          : sql`round(LEAST(1.0, GREATEST(word_similarity(${query.q}::text, p.name_norm), word_similarity(${query.q}::text, p.name_roman), CASE WHEN ${synonymFilter} THEN 1.0 ELSE 0.0 END))::numeric, 4)::float8`;
      const orderClause =
        query.sort === "relevance"
          ? sql`score DESC NULLS LAST, ${buildOrderClause("most_popular", "district")}`
          : buildOrderClause(query.sort, "district");

      const [datasetVersion, rawRows] = await Promise.all([
        getDatasetVersion(),
        sql.begin(async (tx) => {
          if (query.q !== null) {
            await tx`SELECT set_config('pg_trgm.word_similarity_threshold', '0.3', true)`;
          }
          return await tx`
            SELECT ${pinSelectColumns()},
                   ${scoreExpr} AS score
            FROM public.places p
            LEFT JOIN ugc.place_stats s ON s.place_id = p.id
            WHERE p.overlay_type = 'travel'
              AND p.is_active
              AND NOT p.is_hidden
              ${districtFilter}
              ${upazilaFilter}
              ${categoriesFilter}
              ${seasonsFilter}
              ${textFilter}
            ORDER BY ${orderClause}
            LIMIT ${query.limit + 1}
          `;
        }),
      ]);

      const parsed = z.array(PgSearchRowSchema).parse(rawRows);
      return {
        rows: parsed.slice(0, query.limit),
        truncated: parsed.length > query.limit,
        dataset_version: datasetVersion,
      };
    },
  };
}
