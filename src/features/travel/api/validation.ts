import {
  BD_LAT_MAX,
  BD_LAT_MIN,
  BD_LNG_MAX,
  BD_LNG_MIN,
  PINS_LIMIT_MAX,
  PINS_LIMIT_MIN,
  SEARCH_LIMIT_DEFAULT,
  SEARCH_LIMIT_MAX,
  SEARCH_LIMIT_MIN,
  SEARCH_Q_MAX,
  TRAVEL_CATEGORIES,
  TRAVEL_PIN_SORTS,
  TRAVEL_SEARCH_SORTS,
  TRAVEL_SEASONS,
} from "../contract/enums";
import { UuidV4Schema } from "../contract/schemas";
import type {
  TravelCategory,
  TravelPinSort,
  TravelSearchSort,
  TravelSeason,
} from "../types";
import { TravelApiError } from "./errors";
import type { GeoDirectory } from "./geo";
import { normalizeSearchQuery } from "./search_text";
import { type SnappedBbox, snapBboxToZ12 } from "./tiles";

const MAX_BBOX_SPAN_DEG = 2.0;
const SPAN_EPSILON = 1e-12;
const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const PLAIN_INT_RE = /^[1-9][0-9]*$/;

const CATEGORY_SET: ReadonlySet<string> = new Set(TRAVEL_CATEGORIES);
const SEASON_SET: ReadonlySet<string> = new Set(TRAVEL_SEASONS);
const SORT_SET: ReadonlySet<string> = new Set(TRAVEL_PIN_SORTS);
const SEARCH_SORT_SET: ReadonlySet<string> = new Set(TRAVEL_SEARCH_SORTS);

export type TravelPinScope =
  | { readonly kind: "national" }
  | { readonly kind: "district"; readonly districtId: string }
  | {
      readonly kind: "bbox";
      readonly rawBbox: readonly [number, number, number, number];
      readonly snapped: SnappedBbox;
    };

export interface ParsedTravelPinsQuery {
  readonly overlay: "travel";
  readonly scope: TravelPinScope;
  readonly categories: readonly TravelCategory[];
  readonly seasons: readonly TravelSeason[];
  readonly hasVideo: boolean | undefined;
  readonly sort: TravelPinSort;
  readonly limit: number | undefined;
}

export interface ParsedTravelSearchQuery {
  readonly q: string | null;
  readonly districtId: string | null;
  readonly upazilaId: string | null;
  readonly categories: readonly TravelCategory[];
  readonly seasons: readonly TravelSeason[];
  readonly sort: TravelSearchSort;
  readonly limit: number;
}

function isTravelCategory(value: string): value is TravelCategory {
  return CATEGORY_SET.has(value);
}

function isTravelSeason(value: string): value is TravelSeason {
  return SEASON_SET.has(value);
}

function isTravelPinSort(value: string): value is TravelPinSort {
  return SORT_SET.has(value);
}

function isTravelSearchSort(value: string): value is TravelSearchSort {
  return SEARCH_SORT_SET.has(value);
}

function parseCsvEnum<T extends string>(
  raw: string,
  guard: (value: string) => value is T,
  errorCode: "INVALID_CATEGORY" | "INVALID_SEASON",
  fieldName: string,
): T[] {
  const parts = raw.split(",").map((part) => part.trim());
  if (parts.length === 0 || parts.some((part) => part === "")) {
    throw new TravelApiError(400, errorCode, undefined, {
      details: { field: fieldName },
    });
  }
  const unique = new Set<T>();
  for (const part of parts) {
    if (!guard(part)) {
      throw new TravelApiError(400, errorCode, undefined, {
        details: { field: fieldName, value: part },
      });
    }
    unique.add(part);
  }
  return [...unique].sort();
}

function parseBboxParam(raw: string): {
  rawBbox: readonly [number, number, number, number];
  snapped: SnappedBbox;
} {
  const parts = raw.split(",").map((part) => part.trim());
  if (parts.length !== 4 || parts.some((part) => !NUMBER_RE.test(part))) {
    throw new TravelApiError(400, "INVALID_BBOX");
  }
  const nums = parts.map((part) => Number(part));
  const minLng = nums[0];
  const minLat = nums[1];
  const maxLng = nums[2];
  const maxLat = nums[3];
  if (
    minLng === undefined ||
    minLat === undefined ||
    maxLng === undefined ||
    maxLat === undefined ||
    !Number.isFinite(minLng) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLng) ||
    !Number.isFinite(maxLat)
  ) {
    throw new TravelApiError(400, "INVALID_BBOX");
  }
  if (
    minLng < BD_LNG_MIN ||
    maxLng > BD_LNG_MAX ||
    minLat < BD_LAT_MIN ||
    maxLat > BD_LAT_MAX ||
    minLng >= maxLng ||
    minLat >= maxLat ||
    maxLng - minLng > MAX_BBOX_SPAN_DEG + SPAN_EPSILON ||
    maxLat - minLat > MAX_BBOX_SPAN_DEG + SPAN_EPSILON
  ) {
    throw new TravelApiError(400, "INVALID_BBOX");
  }
  const rawBbox: readonly [number, number, number, number] = [
    minLng,
    minLat,
    maxLng,
    maxLat,
  ];
  return { rawBbox, snapped: snapBboxToZ12(rawBbox) };
}

function parseHasVideoParam(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new TravelApiError(400, "INVALID_QUERY", undefined, {
    details: { field: "has_video" },
  });
}

function parseSortParam(raw: string | undefined): TravelPinSort {
  if (raw === undefined) return "default";
  if (!isTravelPinSort(raw)) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field: "sort" },
    });
  }
  return raw;
}

function parsePlainIntInRange(
  raw: string,
  min: number,
  max: number,
  field: string,
): number {
  if (!PLAIN_INT_RE.test(raw)) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field },
    });
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field },
    });
  }
  return value;
}

function parseLimitParam(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  return parsePlainIntInRange(raw, PINS_LIMIT_MIN, PINS_LIMIT_MAX, "limit");
}

/**
 * Validates and normalizes `GET /api/v1/pins?overlay=travel` query parameters
 * against Travel Integration Contract §2.1 and HDX COD-AB geo codes.
 * Note: `date` and `mode` are accepted and ignored (`time_binding: "none"`).
 */
export function parseTravelPinsQuery(
  rawQuery: Readonly<Record<string, string | undefined>>,
  geo: GeoDirectory,
): ParsedTravelPinsQuery {
  if (rawQuery.overlay !== "travel") {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field: "overlay" },
    });
  }

  if (rawQuery.district_id !== undefined && rawQuery.bbox !== undefined) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field: "scope" },
    });
  }

  let scope: TravelPinScope = { kind: "national" };
  if (rawQuery.district_id !== undefined) {
    if (!geo.hasDistrict(rawQuery.district_id)) {
      throw new TravelApiError(400, "INVALID_DISTRICT");
    }
    scope = { kind: "district", districtId: rawQuery.district_id };
  } else if (rawQuery.bbox !== undefined) {
    const parsedBbox = parseBboxParam(rawQuery.bbox);
    scope = { kind: "bbox", ...parsedBbox };
  }

  const categories =
    rawQuery.category !== undefined
      ? parseCsvEnum(rawQuery.category, isTravelCategory, "INVALID_CATEGORY", "category")
      : [];
  const seasons =
    rawQuery.season !== undefined
      ? parseCsvEnum(rawQuery.season, isTravelSeason, "INVALID_SEASON", "season")
      : [];
  const hasVideo = parseHasVideoParam(rawQuery.has_video);
  const sort = parseSortParam(rawQuery.sort);
  const limit = parseLimitParam(rawQuery.limit);

  return {
    overlay: "travel",
    scope,
    categories,
    seasons,
    hasVideo,
    sort,
    limit,
  };
}

/**
 * Validates `:id` path parameter as a strict UUID v4 and normalizes it to lowercase
 * so cache keys and view deduplication keys treat both cases identically.
 */
export function parseTravelPlaceId(rawId: string): string {
  const checked = UuidV4Schema.safeParse(rawId);
  if (!checked.success) {
    throw new TravelApiError(400, "INVALID_ID");
  }
  return checked.data.toLowerCase();
}

/**
 * Validates and normalizes `GET /api/v1/travel/search` query parameters
 * against Travel Integration Contract §2.4 and HDX COD-AB geo codes.
 */
export function parseTravelSearchQuery(
  rawQuery: Readonly<Record<string, string | undefined>>,
  geo: GeoDirectory,
): ParsedTravelSearchQuery {
  const q = rawQuery.q !== undefined ? normalizeSearchQuery(rawQuery.q) : null;
  if (q !== null && q.length > SEARCH_Q_MAX) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field: "q" },
    });
  }

  let districtId: string | null = null;
  if (rawQuery.district_id !== undefined) {
    if (!geo.hasDistrict(rawQuery.district_id)) {
      throw new TravelApiError(400, "INVALID_DISTRICT");
    }
    districtId = rawQuery.district_id;
  }

  let upazilaId: string | null = null;
  if (rawQuery.upazila_id !== undefined) {
    if (!geo.hasUpazila(rawQuery.upazila_id)) {
      throw new TravelApiError(400, "INVALID_UPAZILA");
    }
    upazilaId = rawQuery.upazila_id;
  }

  if (
    districtId !== null &&
    upazilaId !== null &&
    !geo.isUpazilaInDistrict(upazilaId, districtId)
  ) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field: "scope" },
    });
  }

  const categories =
    rawQuery.category !== undefined
      ? parseCsvEnum(rawQuery.category, isTravelCategory, "INVALID_CATEGORY", "category")
      : [];
  const seasons =
    rawQuery.season !== undefined
      ? parseCsvEnum(rawQuery.season, isTravelSeason, "INVALID_SEASON", "season")
      : [];

  if (
    q === null &&
    districtId === null &&
    upazilaId === null &&
    categories.length === 0 &&
    seasons.length === 0
  ) {
    throw new TravelApiError(400, "INVALID_QUERY", undefined, {
      details: { field: "filter" },
    });
  }

  let sort: TravelSearchSort;
  if (rawQuery.sort !== undefined) {
    if (!isTravelSearchSort(rawQuery.sort)) {
      throw new TravelApiError(400, "INVALID_QUERY", undefined, {
        details: { field: "sort" },
      });
    }
    if (rawQuery.sort === "relevance" && q === null) {
      throw new TravelApiError(400, "INVALID_QUERY", undefined, {
        details: { field: "sort" },
      });
    }
    sort = rawQuery.sort;
  } else {
    sort = q !== null ? "relevance" : "default";
  }

  const limit =
    rawQuery.limit === undefined
      ? SEARCH_LIMIT_DEFAULT
      : parsePlainIntInRange(
          rawQuery.limit,
          SEARCH_LIMIT_MIN,
          SEARCH_LIMIT_MAX,
          "limit",
        );

  return {
    q,
    districtId,
    upazilaId,
    categories,
    seasons,
    sort,
    limit,
  };
}
