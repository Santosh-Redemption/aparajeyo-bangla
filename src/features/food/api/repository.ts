// SQL only (Guide Appendix A.12). Rows are mapped to DTOs in mappers.ts.
// Baseline identifiers differ from the appendix: geo tables are keyed by `id`, and sync_runs has
// no `job` column (the POI importer is its only writer).
import type {
  FoodCategory, FoodCommunityDish, FoodCommunityMatchedDish, FoodCuisine, FoodPhotoSource, FoodPinSort,
  FoodReviewRating, FoodReviewStatus, FoodSearchEcho, MenuScope, PlaceSource,
} from "../types";
import type { PgPool } from "./db";
import type { ServedSince } from "./dish_price_repository";
import type { ModerationAudit } from "./moderation";
import type { TileRange } from "./tiles";
import { COMMUNITY_DISHES_MAX, MATCHED_DISHES_MAX } from "../contract/enums";

export type PinScope =
  | { kind: "district"; id: string }
  | { kind: "bbox"; tiles: TileRange }
  | { kind: "featured" };

export interface PinFilters {
  category?: readonly string[];
  has_video?: boolean;
  sort?: FoodPinSort;
  limit?: number;
}

// Enum columns carry the contract types: the CHECK constraints in db/migrations enforce them.
export interface PinRow {
  id: string;
  district_id: string;
  upazila_id: string | null;
  name_en: string | null;
  name_bn: string | null;
  category: FoodCategory;
  source: PlaceSource;
  lng: number;
  lat: number;
  has_video: boolean;
  thumb_s3_key: string | null;
  view_count: number;
  rating: number | null;
  /** Whose credits the place carries: its own source and every source merged into it (ADR-F09). */
  credits: PlaceSource[];
}

/** A source and license that contributed to a place, other than its own (place_source_records, ADR-F03). */
export interface ContributorRow {
  source: PlaceSource;
  license: string;
  /** The chain of a chain_scraper record (its source_id's `<chain>:` prefix), else null (v0.6 B-6). */
  chain: string | null;
}

/** v0.8: a served menu item that matched a dish search, with its menu's brand. */
export interface MatchedDishRow {
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number;
  observed_at: string;
  brand: string;
  prices_may_vary: boolean;
}

/** v0.9: a current community price that matched a dish or budget search. */
export type CommunityMatchedDishRow = Omit<FoodCommunityMatchedDish, "tier">;

/** v0.9: a current community price of a place, with the one before it when that one differs. */
export type CommunityDishRow = Omit<FoodCommunityDish, "tier">;

/** A search result row: a pin, plus its cuisines and text-match score (null without q and dish). */
export interface SearchRow extends PinRow {
  cuisines: FoodCuisine[];
  score: number | null;
  /** v0.8: up to 3 dishes, selected only when dish or max_price_bdt was sent. */
  matched_dishes?: MatchedDishRow[];
  /** v0.9: up to 3 community prices, selected only when the request asked for them. Null: none matched. */
  community_dishes?: CommunityMatchedDishRow[] | null;
}

/**
 * v0.8 (spec §9.1): one served menu item of a place, with its menu. A visible place without a menu
 * is one row whose menu columns are all null.
 */
export interface MenuRow {
  menu_source_id: string | null;
  brand: string | null;
  brand_bn: string | null;
  scope: MenuScope | null;
  outlet_label: string | null;
  prices_may_vary: boolean | null;
  menu_url: string | null;
  menu_observed_at: string | null;
  category: string | null;
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number | null;
  position: number | null;
  observed_at: string | null;
}

const FEATURED_CAP = 2000;
const SCOPED_CAP = 5000;

const pinCap = (scope: PinScope) => (scope.kind === "featured" ? FEATURED_CAP : SCOPED_CAP);

/** How many pins a response may hold: the client's `limit`, never above the scope's cap. */
export const pinLimit = (scope: PinScope, limit?: number) => Math.min(limit ?? Infinity, pinCap(scope));

export interface PlaceRow {
  id: string;
  district_id: string;
  district_name_en: string;
  district_name_bn: string;
  upazila_id: string | null;
  upazila_name_en: string | null;
  upazila_name_bn: string | null;
  lng: number;
  lat: number;
  name_en: string | null;
  name_bn: string | null;
  category: FoodCategory;
  cuisines: FoodCuisine[];
  tags: Record<string, unknown>;
  source: PlaceSource;
  source_id: string;
  source_license: string;
  /** The other sources and licenses merged into this place, each once (ADR-F03). */
  contributors: ContributorRow[];
  youtube_video_ids: string[];
  updated_at: string;
  view_count: number;
  /** v0.8: whether the place serves a menu (the menu route would list one). */
  has_menu: boolean;
}

/** A row of ugc.place_reviews as the API sends it. The rating CHECK constraint enforces 1-5. */
export interface ReviewRow {
  id: string;
  place_id: string;
  author_name: string;
  rating: FoodReviewRating;
  comment: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewWrite {
  placeId: string;
  reviewerHash: string;
  authorName: string;
  rating: FoodReviewRating;
  comment: string | null;
  /** approved: public at once; pending: held for a moderator. */
  status: Exclude<FoodReviewStatus, "rejected">;
  /** Written to the moderation_* columns. */
  moderation: ModerationAudit;
}

/**
 * Aggregates of a place's approved reviews, read from ugc.place_stats: a trigger on ugc.place_reviews keeps
 * them in the review's own transaction. review_avg is null when the count is 0.
 */
export interface ReviewStatsRow {
  review_avg: number | null;
  review_count: number;
}

export interface PhotoRow {
  s3_key: string;
  width: number;
  height: number;
  source: FoodPhotoSource;
  author: string;
  license: string;
  license_url: string;
  source_page_url: string;
}

export interface VideoRow {
  video_id: string;
  title: string;
  channel_id: string;
  channel_title: string;
  published_at: string;
  duration_seconds: number;
  start_seconds: number | null;
}

/**
 * v0.8 (spec §9.1): the menu items a place `p` serves, aliased l, s and i: linked, of a source confirmed
 * since `servedSince` (the API clock minus 60 days, never SQL now()) and not retired, and still on its
 * page. The menu route, has_menu, dish search and rule P1 (v0.9) all read this one fragment, so they cannot
 * disagree.
 */
export const servedMenuItemsOf = (sql: PgPool, servedSince: Date) => sql`
  place_menu_links l
  JOIN menu_sources s ON s.id = l.menu_source_id AND s.last_ok_at >= ${servedSince} AND s.status <> 'retired'
  JOIN menu_items i ON i.menu_source_id = s.id AND i.is_active`;

/** v0.9: whether the price `d` was seen or confirmed since `freshSince` (the API clock minus 90 days). */
export const isFreshPriceOf = (sql: PgPool, freshSince: Date) => sql`
  greatest(d.observed_on::timestamp AT TIME ZONE 'Asia/Dhaka', d.last_confirmed_at) >= ${freshSince}`;

/** v0.9: the author of the price `d` is under no ban now (ugc.community_bans, as for their writes). */
export const isNotBannedOf = (sql: PgPool) => sql`
  NOT EXISTS (SELECT 1 FROM ugc.community_bans b
              WHERE b.author_token_hash = d.author_token_hash AND (b.expires_at IS NULL OR b.expires_at > now()))`;

/** v0.9: not waiting for a moderator, rejected, deleted, purged or replaced. The partial indexes of 0028. */
const isLivePriceOf = (sql: PgPool) => sql`
  d.moderation_status = 'approved' AND d.deleted_at IS NULL AND d.purged_at IS NULL AND d.superseded_at IS NULL`;

/**
 * v0.9 (spec §9.1): the community prices everyone may see at the place `placeId` (SQL), ranked per dish,
 * the current one first. None where an official menu is served (rule P1). The menu route and dish search
 * both read this one fragment, so they cannot disagree.
 */
const communityDishesOf = (sql: PgPool, placeId: ReturnType<PgPool>, since: ServedSince) => sql`
  SELECT d.*, row_number() OVER (PARTITION BY d.dish_key ORDER BY d.observed_on DESC, d.created_at DESC, d.id) AS rank
  FROM ugc.community_dish_prices d
  WHERE d.place_id = ${placeId} AND ${isLivePriceOf(sql)} AND ${isFreshPriceOf(sql, since.prices)}
    AND ${isNotBannedOf(sql)}
    AND NOT EXISTS (SELECT 1 FROM ${servedMenuItemsOf(sql, since.menus)} WHERE l.place_id = ${placeId})`;

export function createFoodRepository(sql: PgPool) {
  let datasetMemo: { epoch: number; value: string } | null = null;

  function scopeFragment(scope: PinScope) {
    if (scope.kind === "district") return sql`AND p.district_id = ${scope.id}`;
    if (scope.kind === "bbox") {
      const [west, south, east, north] = scope.tiles.envelope;
      return sql`AND p.eff_geom && ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)`;
    }
    // Must imply the predicate of the partial index places_food_featured_ix.
    return sql`AND (p.is_featured OR cardinality(p.youtube_video_ids) > 0)`;
  }

  /** The ReviewRow columns of ugc.place_reviews, timestamps in Asia/Dhaka. */
  const reviewColumns = () => sql`
    id, place_id, author_name, rating, comment,
    to_char(created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS created_at,
    to_char(updated_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS updated_at`;

  /** Joins `ps`, the ugc.place_stats row of place `p`. A place without one has no views and no reviews. */
  const placeStatsJoin = () => sql`LEFT JOIN ugc.place_stats ps ON ps.place_id = p.id`;
  /** One expression for pins and detail, so that a badge and its card show the same number. */
  const viewCountColumn = () => sql`coalesce(ps.view_count, 0)::float8 AS view_count`;
  /** PinRow.credits of `p`: its own row and its place_source_records, an ODbL one credited to OSM (ADR-F02). */
  const creditsColumn = () => sql`ARRAY(
      SELECT DISTINCT CASE WHEN c.license = 'ODbL-1.0' THEN 'osm' ELSE c.source END
      FROM (SELECT p.source, p.source_license AS license
            UNION ALL
            SELECT r.source, r.license FROM place_source_records r WHERE r.place_id = p.id) c
    ) AS credits`;
  /** The ReviewStatsRow columns of `ps`; 0 and null without a row. */
  const reviewStatsColumns = () => sql`ps.rating::float8 AS review_avg, coalesce(ps.review_count, 0) AS review_count`;

  const servedMenuItems = (servedSince: Date) => servedMenuItemsOf(sql, servedSince);

  /** The tie-breakers every order ends in (contract §2.1): names, missing ones last, then id. */
  const byName = () => sql`p.eff_name_en NULLS LAST, p.eff_name_bn NULLS LAST, p.id`;

  /** The v0.4 popularity orders over `p` and `ps`; null for "default", whose order depends on the caller. */
  function popularityOrder(sort: FoodPinSort) {
    if (sort === "most_viewed") {
      return sql`coalesce(ps.view_count, 0) DESC, coalesce(ps.popularity_score, 0) DESC, ${byName()}`;
    }
    if (sort === "most_popular") {
      return sql`coalesce(ps.popularity_score, 0) DESC, coalesce(ps.view_count, 0) DESC,
        coalesce(ps.review_count, 0) DESC, ${byName()}`;
    }
    if (sort === "top_rated") {
      // The Bayesian score, so one 5-star review does not beat many good ones. Unrated places last.
      return sql`ps.rating_score DESC NULLS LAST, coalesce(ps.review_count, 0) DESC,
        coalesce(ps.view_count, 0) DESC, ${byName()}`;
    }
    return null;
  }

  /** The BST calendar date of the latest successful import, or null when there is none. Not memoized. */
  async function readDatasetVersion(): Promise<string | null> {
    const [row] = await sql<{ dataset_version: string | null }[]>`
      SELECT to_char(max(finished_at) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS dataset_version
      FROM sync_runs
      WHERE status = 'succeeded'`;
    return row?.dataset_version ?? null;
  }

  return {
    readDatasetVersion,

    /**
     * The NOTICE text of the Foursquare release that the latest successful import read, or null when
     * no import recorded one (v0.6 B-4, ADR-F09).
     */
    async findFoursquareNotice(): Promise<string | null> {
      const [row] = await sql<{ notice: string | null }[]>`
        SELECT notes->>'foursquare_notice' AS notice
        FROM sync_runs
        WHERE source = 'food_poi_import' AND status = 'succeeded' AND notes ? 'foursquare_notice'
        ORDER BY finished_at DESC NULLS LAST, id DESC
        LIMIT 1`;
      return row?.notice ?? null;
    },

    /** `readDatasetVersion`, memoized per epoch value. */
    async getDatasetVersion(epoch: number): Promise<string | null> {
      if (datasetMemo?.epoch === epoch) return datasetMemo.value;
      const value = await readDatasetVersion();
      if (value !== null) datasetMemo = { epoch, value };
      return value;
    },

    /** Returns up to cap + 1 rows so the caller can detect truncation. */
    async findPins(scope: PinScope, filters: PinFilters = {}): Promise<PinRow[]> {
      const order =
        (filters.sort === undefined ? null : popularityOrder(filters.sort)) ??
        (scope.kind === "featured"
          ? sql`p.is_featured DESC, cardinality(p.youtube_video_ids) DESC, p.eff_name_en NULLS LAST, p.id`
          : byName());
      return await sql<PinRow[]>`
        SELECT p.id, p.district_id, p.upazila_id,
               p.eff_name_en AS name_en, p.eff_name_bn AS name_bn,
               p.category, p.source,
               ST_X(p.eff_geom) AS lng, ST_Y(p.eff_geom) AS lat,
               cardinality(p.youtube_video_ids) > 0 AS has_video,
               p.wikimedia_s3_keys ->> 0 AS thumb_s3_key,
               ${viewCountColumn()},
               ps.rating::float8 AS rating,
               ${creditsColumn()}
        FROM places p
        ${placeStatsJoin()}
        WHERE p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden
          ${scopeFragment(scope)}
          ${filters.category ? sql`AND p.category = ANY (${[...filters.category]}::text[])` : sql``}
          ${filters.has_video ? sql`AND cardinality(p.youtube_video_ids) > 0` : sql``}
        ORDER BY ${order}
        LIMIT ${pinLimit(scope, filters.limit) + 1}`;
    },

    /**
     * GET /api/v1/food/search (contract v0.5). Returns up to limit + 1 rows so the caller can detect truncation.
     * `namedCuisine` is the cuisine that q names as a whole (cuisine_synonyms.ts), or null: its places match
     * with score 1.
     */
    async findSearch(
      query: FoodSearchEcho,
      // communitySince: set to add community prices that are fresh since then (v0.9, include_community).
      options: { wordSimilarity: number; namedCuisine: FoodCuisine | null; servedSince: Date; communitySince?: Date },
    ): Promise<SearchRow[]> {
      const { q } = query;
      const dish = query.dish ?? null;
      const maxPrice = query.max_price_bdt ?? null;
      // `<%` is the pg_trgm operator form of word_similarity >= the threshold: only it can use the
      // places_name_trgm and places_roman_trgm GIN indexes. The threshold is set for this transaction only.
      // `&&` (not = ANY) is what a GIN index on cuisines serves.
      const cuisineHit = options.namedCuisine === null
        ? sql`false`
        : sql`p.cuisines && ARRAY[${options.namedCuisine}]::text[]`;
      const textMatch = q === null
        ? sql``
        : sql`AND (${q}::text <% p.name_norm OR ${q}::text <% p.name_roman OR ${cuisineHit})`;
      const nameScore = q === null
        ? sql`NULL::float8`
        : sql`CASE WHEN ${cuisineHit} THEN 1
                ELSE greatest(word_similarity(${q}::text, p.name_norm), word_similarity(${q}::text, p.name_roman))
              END::float8`;
      // v0.8 (spec §9.3): with dish or max_price_bdt, one LATERAL sub-select per place picks its best 3
      // served dishes, in this statement (no query per place). Without them nothing here is emitted, so a
      // v0.5 request runs the v0.5 statement.
      const dishes = dish === null && maxPrice === null ? null : {
        similarity: dish === null
          ? sql`NULL::float8`
          : sql`greatest(word_similarity(${dish}::text, i.dish_name_norm),
                         coalesce(word_similarity(${dish}::text, i.dish_name_roman), 0))::float8`,
        match: dish === null ? sql`` : sql`AND (${dish}::text <% i.dish_name_norm OR ${dish}::text <% i.dish_name_roman)`,
        cap: maxPrice === null ? sql`` : sql`AND i.price_bdt <= ${maxPrice}`,
      };
      const dishJoin = dishes === null ? sql`` : sql`
        CROSS JOIN LATERAL (
          SELECT jsonb_agg(jsonb_build_object(
                   'name_en', d.dish_name_en, 'name_bn', d.dish_name_bn, 'option', d.option, 'servings', d.servings,
                   'price_bdt', d.price_bdt, 'observed_at', d.observed_at, 'brand', d.brand,
                   'prices_may_vary', d.prices_may_vary)
                 ORDER BY d.similarity DESC NULLS LAST, d.price_bdt, d.menu_source_id, d.item_key) AS matched_dishes,
                 max(d.similarity) AS dish_score
          FROM (
            SELECT i.dish_name_en, i.dish_name_bn, i.option, i.servings, i.price_bdt, i.item_key,
                   to_char(s.last_ok_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS observed_at,
                   s.brand, s.prices_may_vary, s.id AS menu_source_id, ${dishes.similarity} AS similarity
            FROM ${servedMenuItems(options.servedSince)}
            WHERE l.place_id = p.id ${dishes.match} ${dishes.cap}
            ORDER BY similarity DESC NULLS LAST, i.price_bdt, s.id, i.item_key
            LIMIT ${MATCHED_DISHES_MAX}
          ) d
        ) md`;
      // v0.9 (spec §9.3): a second LATERAL picks the best 3 current community prices of the place. It exists
      // only with include_community, so without it the statement is the v0.8 one.
      const community = dishes === null || options.communitySince === undefined ? null : {
        since: { menus: options.servedSince, prices: options.communitySince },
        similarity: dish === null
          ? sql`NULL::float8`
          : sql`greatest(word_similarity(${dish}::text, d.dish_name_norm),
                         coalesce(word_similarity(${dish}::text, d.dish_name_roman), 0))::float8`,
        match: dish === null ? sql`` : sql`AND (${dish}::text <% d.dish_name_norm OR ${dish}::text <% d.dish_name_roman)`,
        cap: maxPrice === null ? sql`` : sql`AND d.price_bdt <= ${maxPrice}`,
      };
      // Matched after ranking: an older price of a dish never stands in for its current one.
      const communityJoin = community === null ? sql`` : sql`
        CROSS JOIN LATERAL (
          SELECT jsonb_agg(jsonb_build_object(
                   'name_en', c.dish_name_en, 'name_bn', c.dish_name_bn, 'option', c.option, 'servings', c.servings,
                   'price_bdt', c.price_bdt, 'observed_on', to_char(c.observed_on, 'YYYY-MM-DD'),
                   'confirmations', c.confirmation_count)
                 ORDER BY c.similarity DESC NULLS LAST, c.price_bdt, c.id) AS community_dishes,
                 max(c.similarity) AS community_score
          FROM (
            SELECT d.*, ${community.similarity} AS similarity
            FROM (${communityDishesOf(sql, sql`p.id`, community.since)}) d
            WHERE d.rank = 1 ${community.match} ${community.cap}
            ORDER BY similarity DESC NULLS LAST, d.price_bdt, d.id
            LIMIT ${COMMUNITY_DISHES_MAX}
          ) c
        ) mc`;
      // The LATERAL runs once per place, so no index on dish names can drive it. This uncorrelated list of the
      // menus with a matching dish can: ARRAY() is planned on its own, so it is served by menu_items_norm_trgm
      // and menu_items_roman_trgm. It may name too many places (stale or retired menus); the LATERAL decides.
      const dishPlaces = dishes === null || dish === null ? sql`` : sql`
        AND p.id IN (SELECT l.place_id FROM place_menu_links l WHERE l.menu_source_id = ANY (ARRAY(
              SELECT DISTINCT i.menu_source_id FROM menu_items i WHERE i.is_active ${dishes.match} ${dishes.cap}))
          ${community === null ? sql`` : sql`
            UNION ALL
            SELECT d.place_id FROM ugc.community_dish_prices d
            WHERE ${isLivePriceOf(sql)} ${community.match} ${community.cap}`})`;
      // With dish, the score is the best dish similarity, or the higher of it and the name's with q too.
      const dishScore = community === null ? sql`md.dish_score` : sql`greatest(md.dish_score, mc.community_score)`;
      const score = dish === null ? nameScore : q === null ? dishScore : sql`greatest(${nameScore}, ${dishScore})`;
      // `score` is the output column: relevance needs q, so it is never null here.
      // "default" is the scoped (name) order of GET /api/v1/pins.
      const order = query.sort === "relevance"
        ? sql`score DESC, ${popularityOrder("most_popular")}`
        : popularityOrder(query.sort) ?? byName();
      return await sql.begin(async (tx) => {
        await tx`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(options.wordSimilarity)}, true)`;
        return await tx<SearchRow[]>`
        SELECT p.id, p.district_id, p.upazila_id,
               p.eff_name_en AS name_en, p.eff_name_bn AS name_bn,
               p.category, p.cuisines, p.source,
               ST_X(p.eff_geom) AS lng, ST_Y(p.eff_geom) AS lat,
               cardinality(p.youtube_video_ids) > 0 AS has_video,
               p.wikimedia_s3_keys ->> 0 AS thumb_s3_key,
               ${viewCountColumn()},
               ps.rating::float8 AS rating,
               ${creditsColumn()},
               ${score} AS score
               ${dishes === null ? sql`` : sql`, md.matched_dishes`}
               ${community === null ? sql`` : sql`, mc.community_dishes`}
        FROM places p
        ${placeStatsJoin()}
        ${dishJoin}
        ${communityJoin}
        WHERE p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden
          ${dishes === null ? sql`` : community === null
            ? sql`AND md.matched_dishes IS NOT NULL`
            : sql`AND (md.matched_dishes IS NOT NULL OR mc.community_dishes IS NOT NULL)`}
          ${dishPlaces}
          ${query.district_id === null ? sql`` : sql`AND p.district_id = ${query.district_id}`}
          ${query.upazila_id === null ? sql`` : sql`AND p.upazila_id = ${query.upazila_id}`}
          ${query.category.length === 0 ? sql`` : sql`AND p.category = ANY (${query.category}::text[])`}
          ${query.cuisine.length === 0 ? sql`` : sql`AND p.cuisines && ${query.cuisine}::text[]`}
          ${textMatch}
        ORDER BY ${order}
        LIMIT ${query.limit + 1}`;
      });
    },

    /**
     * The place a merged ID was merged into, or null when the ID is not merged (or unknown). One lookup is
     * enough: merge_places keeps every merged_into one step deep (ADR-F05).
     */
    async findSurvivor(id: string): Promise<string | null> {
      const [row] = await sql<{ merged_into: string }[]>`
        SELECT merged_into FROM places
        WHERE id = ${id} AND overlay_type = 'food' AND merged_into IS NOT NULL`;
      return row?.merged_into ?? null;
    },

    async findDetail(
      id: string,
      servedSince: Date,
    ): Promise<{ place: PlaceRow & ReviewStatsRow; photos: PhotoRow[]; videos: VideoRow[] } | null> {
      const [place] = await sql<(PlaceRow & ReviewStatsRow)[]>`
        SELECT p.id, p.district_id, gd.name_en AS district_name_en, gd.name_bn AS district_name_bn,
               p.upazila_id, gu.name_en AS upazila_name_en, gu.name_bn AS upazila_name_bn,
               ST_X(p.eff_geom) AS lng, ST_Y(p.eff_geom) AS lat,
               p.eff_name_en AS name_en, p.eff_name_bn AS name_bn, p.category, p.cuisines, p.tags,
               p.source, p.source_id, p.source_license, p.youtube_video_ids,
               COALESCE((
                 SELECT jsonb_agg(DISTINCT jsonb_build_object(
                   'source', r.source, 'license', r.license,
                   'chain', CASE WHEN r.source = 'chain_scraper' THEN split_part(r.source_id, ':', 1) END))
                 FROM place_source_records r
                 WHERE r.place_id = p.id AND (r.source, r.source_id) <> (p.source, p.source_id)
               ), '[]'::jsonb) AS contributors,
               to_char(p.updated_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS updated_at,
               ${reviewStatsColumns()},
               ${viewCountColumn()},
               EXISTS (SELECT 1 FROM ${servedMenuItems(servedSince)} WHERE l.place_id = p.id) AS has_menu
        FROM places p
        JOIN geo_districts gd ON gd.id = p.district_id
        LEFT JOIN geo_upazilas gu ON gu.id = p.upazila_id
        ${placeStatsJoin()}
        WHERE p.id = ${id} AND p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden`;
      if (!place) return null;

      const [photos, videos] = await Promise.all([
        sql<PhotoRow[]>`
          SELECT s3_key, width, height, source, author, license, license_url, source_page_url
          FROM place_photos WHERE place_id = ${id} ORDER BY sort_order, id`,
        // An empty array has no inferable parameter type, and needs no query.
        place.youtube_video_ids.length === 0
          ? Promise.resolve<VideoRow[]>([])
          : sql<VideoRow[]>`
              SELECT v.video_id, v.title, v.channel_id, c.title AS channel_title,
                     to_char(v.published_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS published_at,
                     v.duration_seconds, m.start_seconds
              FROM unnest(${place.youtube_video_ids}::text[]) WITH ORDINALITY AS u(video_id, ord)
              JOIN youtube_videos v ON v.video_id = u.video_id
              JOIN youtube_channels c ON c.channel_id = v.channel_id
              JOIN video_place_matches m ON m.video_id = u.video_id AND m.place_id = ${id}
              ORDER BY u.ord`,
      ]);
      return { place, photos, videos };
    },

    /**
     * v0.8 (spec §9.1): the served menu items of a visible food place, outlet menus first, then by menu
     * and page order; null when the place is not visible. A place without a menu is one all-null row.
     */
    async findMenu(id: string, servedSince: Date): Promise<MenuRow[] | null> {
      const rows = await sql<MenuRow[]>`
        SELECT s.id AS menu_source_id, s.brand, s.brand_bn, s.scope, s.outlet_label, s.prices_may_vary,
               s.menu_url,
               to_char(s.last_ok_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS menu_observed_at,
               i.category, i.dish_name_en AS name_en, i.dish_name_bn AS name_bn, i.option, i.servings,
               i.price_bdt, i.position,
               to_char(i.observed_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS observed_at
        FROM places p
        LEFT JOIN (${servedMenuItems(servedSince)}) ON l.place_id = p.id
        WHERE p.id = ${id} AND p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden
        ORDER BY s.scope = 'outlet' DESC, s.id, i.position`;
      return rows.length === 0 ? null : rows;
    },

    /** v0.9 (spec §9.2): the current community price of each dish of a place, cheapest first. */
    async findCommunityMenu(placeId: string, since: ServedSince): Promise<CommunityDishRow[]> {
      return await sql<CommunityDishRow[]>`
        WITH visible AS (${communityDishesOf(sql, sql`${placeId}::uuid`, since)})
        SELECT c.id, c.category, c.dish_name_en AS name_en, c.dish_name_bn AS name_bn, c.option, c.servings,
               c.price_bdt, to_char(c.observed_on, 'YYYY-MM-DD') AS observed_on,
               to_char(c.last_confirmed_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD"T"HH24:MI:SS"+06:00"') AS last_confirmed_at,
               c.confirmation_count AS confirmations,
               e.price_bdt AS earlier_price_bdt, to_char(e.observed_on, 'YYYY-MM-DD') AS earlier_observed_on
        FROM visible c
        LEFT JOIN visible e ON e.dish_key = c.dish_key AND e.rank = 2 AND e.price_bdt <> c.price_bdt
        WHERE c.rank = 1
        ORDER BY c.price_bdt, coalesce(c.dish_name_en, c.dish_name_bn), c.id`;
    },

    /**
     * Inserts the reviewer's review of a visible food place, or updates the one they already wrote.
     * Null when the place does not exist, is not food, or is inactive or hidden: nothing is written.
     */
    async upsertReview(
      review: ReviewWrite,
    ): Promise<(ReviewRow & { status: FoodReviewStatus; inserted: boolean }) | null> {
      const m = review.moderation;
      // An edit is moderated like a new review: it takes the new status and audit, never the old ones.
      const [row] = await sql<(ReviewRow & { status: FoodReviewStatus; inserted: boolean })[]>`
        INSERT INTO ugc.place_reviews (
          place_id, reviewer_hash, author_name, rating, comment, status,
          moderation_source, moderation_category, moderation_confidence, moderation_reason,
          moderation_judge, moderation_degraded)
        SELECT p.id, ${review.reviewerHash}, ${review.authorName}, ${review.rating}, ${review.comment},
               ${review.status}, ${m.source}, ${m.category}, ${m.confidence}, ${m.reason}, ${m.judge}, ${m.degraded}
        FROM places p
        WHERE p.id = ${review.placeId} AND p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden
        ON CONFLICT ON CONSTRAINT place_reviews_one_per_reviewer DO UPDATE
          SET author_name = EXCLUDED.author_name, rating = EXCLUDED.rating, comment = EXCLUDED.comment,
              status = EXCLUDED.status,
              moderation_source = EXCLUDED.moderation_source,
              moderation_category = EXCLUDED.moderation_category,
              moderation_confidence = EXCLUDED.moderation_confidence,
              moderation_reason = EXCLUDED.moderation_reason,
              moderation_judge = EXCLUDED.moderation_judge,
              moderation_degraded = EXCLUDED.moderation_degraded,
              updated_at = now()
        RETURNING ${reviewColumns()}, status, (xmax = 0) AS inserted`;
      return row ?? null;
    },

    /**
     * Counts one on-platform view of a visible food place. Nothing is written when the place does not
     * exist, is not food, or is inactive or hidden.
     */
    async recordView(placeId: string): Promise<void> {
      await sql`
        INSERT INTO ugc.place_stats AS s (place_id, app_view_count)
        SELECT p.id, 1
        FROM places p
        WHERE p.id = ${placeId} AND p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden
        ON CONFLICT (place_id) DO UPDATE SET app_view_count = s.app_view_count + 1, updated_at = now()`;
    },

    /** A page of approved reviews, newest first, with the aggregates; null when the place is not visible. */
    async findReviews(
      placeId: string,
      page: { limit: number; offset: number },
    ): Promise<{ stats: ReviewStatsRow; reviews: ReviewRow[] } | null> {
      const [stats] = await sql<ReviewStatsRow[]>`
        SELECT ${reviewStatsColumns()}
        FROM places p
        ${placeStatsJoin()}
        WHERE p.id = ${placeId} AND p.overlay_type = 'food' AND p.is_active AND NOT p.is_hidden`;
      if (!stats) return null;
      const reviews = await sql<ReviewRow[]>`
        SELECT ${reviewColumns()}
        FROM ugc.place_reviews
        WHERE place_id = ${placeId} AND status = 'approved'
        ORDER BY created_at DESC, id DESC
        LIMIT ${page.limit} OFFSET ${page.offset}`;
      return { stats, reviews };
    },

    async findReviewStats(placeId: string): Promise<ReviewStatsRow> {
      const [row] = await sql<ReviewStatsRow[]>`
        SELECT ${reviewStatsColumns()}
        FROM (SELECT ${placeId}::uuid AS id) p
        ${placeStatsJoin()}`;
      return row ?? { review_avg: null, review_count: 0 };
    },
  };
}

export type FoodRepository = ReturnType<typeof createFoodRepository>;
