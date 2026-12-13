export const FOOD_CATEGORIES = [
  "restaurant", "street_food", "cafe", "tea_stall", "sweets_bakery",
  "fast_food", "food_court", "dessert", "other",
] as const;

export const FOOD_CUISINES = [
  "bangladeshi", "biryani_kacchi", "fish_seafood", "kebab_grill", "pitha",
  "mishti", "chinese_thai", "indian", "western", "other",
] as const;

// v0.6 B-1 (contract §11 M5).
export const PLACE_SOURCES = ["osm", "overture", "foursquare", "alltheplaces", "chain_scraper"] as const;

/** "ugc" is reserved for Phase 4. The SQL CHECK accepts only 'wikimedia' (R13, contract C11). */
export const FOOD_PHOTO_SOURCES = ["wikimedia", "ugc"] as const;

/** Star ratings a guest review can carry (contract v0.3, Proposed). */
export const FOOD_REVIEW_RATINGS = [1, 2, 3, 4, 5] as const;

/** The order of GET /api/v1/pins (contract v0.4, Proposed). "default" is the v0.2 order. */
export const FOOD_PIN_SORTS = ["default", "most_popular", "most_viewed", "top_rated"] as const;

/** The bounds of the `limit` of GET /api/v1/pins (contract v0.4, Proposed): whole numbers, inclusive. */
export const PINS_LIMIT_MIN = 1;
export const PINS_LIMIT_MAX = 5000;

/** The order of GET /api/v1/food/search (contract v0.5, Proposed). "relevance" needs q. */
export const FOOD_SEARCH_SORTS = ["relevance", ...FOOD_PIN_SORTS] as const;

/** The bounds of GET /api/v1/food/search (contract v0.5, Proposed): `limit` inclusive, `q` in characters. */
export const SEARCH_LIMIT_MIN = 1;
export const SEARCH_LIMIT_MAX = 20;
export const SEARCH_LIMIT_DEFAULT = 10;
export const SEARCH_Q_MAX = 100;

export const FOOD_ERROR_CODES = [
  "INVALID_ID", "INVALID_DISTRICT", "INVALID_BBOX", "INVALID_CATEGORY", "INVALID_QUERY",
  "FOOD_PLACE_NOT_FOUND", "NOT_FOUND", "INTERNAL_ERROR",
  // Guest reviews (contract v0.3, Proposed).
  "INVALID_REVIEW", "REVIEW_INAPPROPRIATE_CONTENT", "RATE_LIMITED",
  // Place search (contract v0.5, Proposed). Only GET /api/v1/food/search sends them.
  "INVALID_UPAZILA", "INVALID_CUISINE",
] as const;
