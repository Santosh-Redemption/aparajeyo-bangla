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

/** v0.8 (ADR-F15): whether a menu is a brand's or one outlet's. */
export const MENU_SCOPES = ["brand", "outlet"] as const;

/** v0.8 (spec §9.3): the longest dish text, after normalization, and the price range of a menu item. */
export const SEARCH_DISH_MAX = 60;
export const MENU_PRICE_MIN = 10;
export const MENU_PRICE_MAX = 50_000;
/** v0.8 (spec §9.1): a menu not confirmed for this many days is no longer served. */
export const MENU_SERVED_DAYS = 60;
/** v0.8 (spec §9.3): the most matched dishes a search result carries. */
export const MATCHED_DISHES_MAX = 3;

/**
 * v0.8: a menu source's state after its latest sync. A source confirmed in the last 60 days is served whether
 * its latest run was "ok" or "failed"; a "retired" one, removed from the allowlist, is never served.
 */
export const MENU_SOURCE_STATUSES = ["ok", "failed", "retired"] as const;

/** v0.8: the allowlist rule that linked a place to a menu. Name similarity alone never links. */
export const MENU_LINK_RULES = ["chain_feed", "brand_wikidata", "website_hosts"] as const;

/** The launch mode of the district community (contract v0.7, Proposed). Set by FOOD_COMMUNITY_MODE. */
export const COMMUNITY_MODES = ["off", "read_only", "on"] as const;

export const COMMUNITY_POST_TYPES = ["question", "request", "discussion"] as const;

/** The orders of a district's feed. The first is the default. */
export const COMMUNITY_POST_SORTS = ["activity", "newest", "top"] as const;

/** What a client sees of a post or a reply. The database stores the moderation status and the deletion apart. */
export const COMMUNITY_ITEM_STATES = ["published", "pending", "removed", "deleted"] as const;

/** Why someone reports a post or a reply. */
export const COMMUNITY_REPORT_REASONS = ["spam", "scam", "abuse", "private_info", "other"] as const;

/** Lengths of community text, in characters after trimming (contract v0.7, Proposed). */
export const COMMUNITY_TITLE_MIN = 5;
export const COMMUNITY_TITLE_MAX = 100;
export const COMMUNITY_POST_BODY_MAX = 1000;
export const COMMUNITY_REPLY_BODY_MAX = 500;
export const COMMUNITY_NAME_MIN = 2;
export const COMMUNITY_NAME_MAX = 50;

/** Only /api/v1/food/community/* sends these (contract v0.7, Proposed); FOOD_ERROR_CODES stays as it was. */
export const COMMUNITY_ERROR_CODES = [
  "INVALID_COMMUNITY_INPUT", "AUTHOR_TOKEN_REQUIRED", "COMMUNITY_CONTENT_REJECTED",
  "COMMUNITY_LINK_NOT_ALLOWED", "COMMUNITY_PHONE_NOT_ALLOWED", "CONTACT_ACK_REQUIRED", "COMMUNITY_PLACE_INVALID",
  "AUTHOR_BANNED", "NOT_ITEM_AUTHOR", "OWN_ITEM_NOT_ALLOWED", "COMMUNITY_ITEM_NOT_FOUND",
  "THREAD_CLOSED", "EDIT_WINDOW_CLOSED", "COMMUNITY_UNAVAILABLE",
] as const;

// v0.9 (ADR-F16): community dish prices.

/** v0.9: which tier a price comes from. "official" is the brand's own website (ADR-F15), "community" a guest. */
export const MENU_TIERS = ["official", "community"] as const;

/** v0.9: FOOD_COMMUNITY_MENUS_MODE. Equal to COMMUNITY_MODES, and a union of its own so that either can change. */
export const COMMUNITY_MENUS_MODES = ["off", "read_only", "on"] as const;

/** v0.9 (spec §4, D8): the closed list of dish categories. Labels belong to the UI, never to stored text. */
export const DISH_CATEGORIES = [
  "biryani_polao", "rice_bhorta", "curry_dal", "fish_seafood", "kebab_grill", "paratha_naan",
  "street_snacks", "burger_fast_food", "pizza_pasta", "chinese_thai", "indian", "set_platter",
  "sweets_mithai", "bakery_dessert", "tea_coffee", "juice_drinks", "other",
] as const;

/** v0.9: why someone reports a community price. */
export const DISH_PRICE_REPORT_REASONS = ["wrong_price", "not_sold_here", "spam", "abuse", "other"] as const;

/** v0.9: an author's view of their own price (GET .../mine). */
export const DISH_PRICE_STATES = ["published", "pending", "removed", "superseded", "stale", "hidden_by_official"] as const;

/** v0.9: codes only the dish-price routes send; FOOD_ERROR_CODES and COMMUNITY_ERROR_CODES stay as they were. */
export const DISH_PRICE_ERROR_CODES = [
  "INVALID_DISH_PRICE_INPUT", "DISH_TEXT_NOT_ALLOWED", "DISH_PRICE_REJECTED", "OFFICIAL_MENU_PRESENT",
  "DISH_PRICE_NOT_FOUND", "COMMUNITY_MENUS_UNAVAILABLE",
] as const;

/** v0.9 (spec §4, §5.1): the bounds of a community price, in whole taka, and of its text, in characters. */
export const DISH_PRICE_MIN = 10;
export const DISH_PRICE_MAX = 25_000;
export const DISH_NAME_MIN = 2;
export const DISH_NAME_MAX = 60;
export const DISH_OPTION_MAX = 30;
export const DISH_SERVINGS_MAX = 20;
/** v0.9 (spec §5.1): the oldest day a guest may report a price for, in days before today in Dhaka. */
export const DISH_PRICE_OBSERVED_DAYS = 30;
/** v0.9 (ADR-F16, spec §9.1): days a community price is served after it was seen, or last confirmed. */
export const DISH_PRICE_FRESH_DAYS = 90;
/** v0.9 (spec §7.2): the most community dishes a search result carries. */
export const COMMUNITY_DISHES_MAX = 3;
