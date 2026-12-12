import type {
  PlaceSource,
  TravelCategory,
  TravelPhotoSource,
  TravelPinSort,
  TravelSearchSort,
  TravelSeason,
} from "../types";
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
