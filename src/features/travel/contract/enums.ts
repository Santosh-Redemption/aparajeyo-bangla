/**
 * Single-source-of-truth closed enums and numeric bounds for the Travel API
 * contract (v0.1). Every tuple here matches travel_enums.json and types.ts
 * 1-to-1 (enforced by enum_parity.test.ts and contract_equality.test.ts).
 */

export const TRAVEL_CATEGORIES = [
  "beach_coast",
  "hill_nature",
  "heritage_historical",
  "forest_wildlife",
  "river_haor",
  "island",
  "religious_cultural",
  "park_resort",
  "museum_landmark",
  "other",
] as const;

export const TRAVEL_SEASONS = [
  "winter",
  "monsoon",
  "summer",
  "year_round",
] as const;

export const PLACE_SOURCES = ["osm", "overture"] as const;

/**
 * Only "wikimedia" is stored in public.place_photos today.
 * "ugc" is reserved for Phase 4 (community-ugc).
 */
export const TRAVEL_PHOTO_SOURCES = ["wikimedia", "ugc"] as const;

/** Ordering modes for GET /api/v1/pins?overlay=travel. */
export const TRAVEL_PIN_SORTS = [
  "default",
  "most_popular",
  "most_viewed",
  "top_rated",
] as const;

/** Ordering modes for GET /api/v1/travel/search. "relevance" requires q. */
export const TRAVEL_SEARCH_SORTS = ["relevance", ...TRAVEL_PIN_SORTS] as const;

/** Closed server error codes (v0.1). Excludes client-only UPSTREAM_UNAVAILABLE. */
export const TRAVEL_ERROR_CODES = [
  "INVALID_ID",
  "INVALID_DISTRICT",
  "INVALID_UPAZILA",
  "INVALID_BBOX",
  "INVALID_CATEGORY",
  "INVALID_SEASON",
  "INVALID_QUERY",
  "TRAVEL_PLACE_NOT_FOUND",
  "NOT_FOUND",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;

/** Bangladesh geographic bounding box (SRID 4326). */
export const BD_LNG_MIN = 87.5;
export const BD_LNG_MAX = 93.5;
export const BD_LAT_MIN = 20.0;
export const BD_LAT_MAX = 27.0;

/** Bounds for GET /api/v1/pins?overlay=travel `limit` (inclusive). */
export const PINS_LIMIT_MIN = 1;
export const PINS_LIMIT_MAX = 5000;

/** Bounds for GET /api/v1/travel/search `limit` and `q` (inclusive). */
export const SEARCH_LIMIT_MIN = 1;
export const SEARCH_LIMIT_MAX = 20;
export const SEARCH_LIMIT_DEFAULT = 10;
export const SEARCH_Q_MAX = 100;
