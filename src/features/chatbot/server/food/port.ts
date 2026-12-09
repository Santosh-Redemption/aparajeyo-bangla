// FoodSearchPort (CONTEXT: Ports): Food lookup by text, district, upazila, category and cuisine.
// The types mirror the proposed Food v0.5 GET /api/v1/food/search (Docs repo:
// contracts/rag_chatbot/food_v0.5_search_proposal.md + food_v0.5_search_types.ts). They are
// re-declared here, never imported from Food code. When they disagree, the proposal wins.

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

/** The request. At least one of q, district_id, upazila_id, category or cuisine is required. */
export interface FoodSearchParams {
  q?: string;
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
  source: "osm" | "overture";
  view_count: number;
  rating: number | null;
  coordinates: [number, number];
  cuisines: FoodCuisine[];
  score: number | null;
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
