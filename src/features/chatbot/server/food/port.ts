// FoodSearchPort (CONTEXT: Ports): Food lookup by text, district, upazila, category and cuisine.
// The types mirror Food GET /api/v1/food/search: v0.5 (Docs repo: contracts/rag_chatbot/
// food_v0.5_search_proposal.md), v0.6 widened sources and v0.8 dish and budget search, v0.9 community prices (Docs repo:
// contracts/food_map/CHATBOT_HANDOFF.md, types.ts). They are re-declared here, never imported from
// Food code. When they disagree, the Food contract wins.

export type FoodCategory =
  | "restaurant"
  | "street_food"
  | "cafe"
  | "tea_stall"
  | "sweets_bakery"
  | "fast_food"
  | "food_court"
  | "dessert"
  | "other";

export type FoodCuisine =
  | "bangladeshi"
  | "biryani_kacchi"
  | "fish_seafood"
  | "kebab_grill"
  | "pitha"
  | "mishti"
  | "chinese_thai"
  | "indian"
  | "western"
  | "other";

export type FoodSearchSort = "relevance" | "default" | "most_popular" | "most_viewed" | "top_rated";

/** The request. At least one of q, dish, max_price_bdt, district_id, upazila_id, category or cuisine is required. */
export interface FoodSearchParams {
  q?: string;
  /** v0.8: a dish in Bangla, English or Banglish, 1-60 characters. Only places whose brand menu lists it. */
  dish?: string;
  /** v0.8: whole taka, 10-50000. Only places with a (matching) dish at or under it. */
  max_price_bdt?: number;
  /** v0.9: also return community-reported prices, in community_dishes. Sent with dish or max_price_bdt only. */
  include_community?: true;
  /** 6-char ADM2_PCODE. */
  district_id?: string;
  /** 10-char ADM3_PCODE; lies in district_id when both are sent. */
  upazila_id?: string;
  category?: FoodCategory[];
  /** A place matches if it has any of them. */
  cuisine?: FoodCuisine[];
  sort?: FoodSearchSort;
  /** 1-20. */
  limit: number;
}

/** v0.8: a menu item that matched a dish or budget search. */
export interface FoodMatchedDish {
  name_en: string | null;
  name_bn: string | null;
  /** e.g. "1 person". */
  option: string | null;
  servings: number | null;
  price_bdt: number;
  /** ISO 8601 in Asia/Dhaka (+06:00): when the brand's menu was last confirmed. */
  observed_at: string;
  brand: string;
  /** True when prices differ by branch. */
  prices_may_vary: boolean;
}

/** v0.9: a guest-reported price that matched a dish or budget search. Never credit it to a brand or website. */
export interface FoodCommunityMatchedDish {
  tier: "community";
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number;
  /** YYYY-MM-DD in Asia/Dhaka: the day the guest saw the price. */
  observed_on: string;
  /** Counted "Still accurate" confirmations. */
  confirmations: number;
  /** The previous report of the same dish, when its price differed. In the menu route; optional in search. */
  earlier_price_bdt?: number | null;
  earlier_observed_on?: string | null;
}

/** v0.6 widened the sources; the chatbot never branches on it. */
export type FoodPlaceSource = "osm" | "overture" | "foursquare" | "alltheplaces" | "chain_scraper";

/** One result. Review text is never part of it (ADR-0009). */
export interface FoodSearchItem {
  id: string;
  pin_type: "food_poi";
  district_id: string;
  upazila_id: string | null;
  name_en: string | null;
  name_bn: string | null;
  category: FoodCategory;
  has_video: boolean;
  thumbnail_url: string | null;
  source: FoodPlaceSource;
  view_count: number;
  rating: number | null;
  coordinates: [number, number];
  cuisines: FoodCuisine[];
  score: number | null;
  /** v0.8: up to 3 dishes, most similar first, then cheapest. Present only for dish or budget searches. */
  matched_dishes?: FoodMatchedDish[];
  /** v0.9: up to 3 community prices. Present only with include_community=true, unless community mode is off. */
  community_dishes?: FoodCommunityMatchedDish[];
}

export interface FoodSearchResponse {
  total_count: number;
  truncated: boolean;
  /** YYYY-MM-DD. */
  dataset_version: string;
  /** OSM/ODbL + Overture attribution; shown whenever a result is cited. */
  attribution_text: string;
  items: FoodSearchItem[];
}

export interface FoodSearchPort {
  search(params: FoodSearchParams): Promise<FoodSearchResponse>;
}
