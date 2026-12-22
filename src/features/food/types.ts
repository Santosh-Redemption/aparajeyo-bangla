/**
 * Aparajeyo: Food <-> Map Integration Contract Types (v0.2, with the v0.3 review proposal, the v0.4 popularity proposal,
 * the v0.5 place search proposal, the v0.6 multi-source proposal and the v0.7 district community proposal)
 *
 * Zero-dependency TypeScript types shared between the Food track
 * (places-media-sync / geospatial-api) and Product B (Interactive Map).
 * All JSON payloads use snake_case.
 * The rules behind these types are in food_map_integration_contract.md.
 */

/** GeoJSON Point coordinates in [longitude, latitude] (SRID 4326). */
export type LngLat = [number, number];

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

/** Proposed: closed cuisine tags derived from OSM `cuisine` and Overture category. */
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

/**
 * Where a place comes from. v0.6 (Proposed, §11 M5) adds "foursquare", "alltheplaces" and
 * "chain_scraper": an exhaustive `switch` must handle them.
 */
export type PlaceSource = "osm" | "overture" | "foursquare" | "alltheplaces" | "chain_scraper";

/**
 * Only "wikimedia" is stored and returned today. "ugc" is kept for Phase 4
 * (community-ugc) so that consumers can handle it ahead of time. The database
 * accepts only "wikimedia"; this difference is intentional.
 */
export type FoodPhotoSource = "wikimedia" | "ugc";

/* -------------------------------------------------------------------------- */
/* 1. GET /api/v1/pins?overlay=food                                           */
/* -------------------------------------------------------------------------- */

/** v0.4 (Proposed): the order of GET /api/v1/pins. "default" is the v0.2 order. */
export type FoodPinSort = "default" | "most_popular" | "most_viewed" | "top_rated";

/**
 * Query parameters of GET /api/v1/pins.
 *
 * Omit both district_id and bbox to get the national featured set.
 * Food is not bound to the time bar: "date" and "mode" are accepted and
 * ignored, so they are not declared here.
 */
export interface FoodPinsQueryParams {
  overlay: "food";
  /** 6-char HDX COD-AB ADM2_PCODE (e.g. "BD3026"). Cannot be combined with bbox. */
  district_id?: string;
  /**
   * Proposed: "minLng,minLat,maxLng,maxLat" viewport bounding box. Cannot be
   * combined with district_id. Longitudes must be within 87.5-93.5 and
   * latitudes within 20.0-27.0, each min must be less than its max, and each
   * span must be at most 2.0 degrees. The server expands the box outward to
   * the z12 tile grid, so some results can lie outside the requested box.
   */
  bbox?: string;
  /** Comma-separated FoodCategory values. */
  category?: string;
  /** When true, return only places with at least one approved, available video. */
  has_video?: boolean;
  /** v0.4 (Proposed): order of the pins; "default" when omitted. Ties break by name_en, name_bn, then id. */
  sort?: FoodPinSort;
  /**
   * v0.4 (Proposed): return at most this many pins (a plain decimal integer, 1-5000), after sorting.
   * The scope cap (2,000 national / 5,000 district or bbox) still applies.
   */
  limit?: number;
}

export interface FoodPinProperties {
  /**
   * Place ID (matches top-level Feature.id). Shaped like a UUID v4 but derived
   * by hashing (source, source_id), so do not assume it is random.
   */
  id: string;
  /** Constant discriminator for cross-overlay pin routing. */
  pin_type: "food_poi";
  /** 6-char HDX COD-AB ADM2_PCODE (e.g. "BD3026"). */
  district_id: string;
  /** 10-char HDX COD-AB ADM3_PCODE (e.g. "BD30262000"), or null. */
  upazila_id: string | null;
  /** English place name (at least one of name_en / name_bn is non-null). */
  name_en: string | null;
  /** Bangla place name (at least one of name_en / name_bn is non-null). */
  name_bn: string | null;
  category: FoodCategory;
  /** True when the place has at least one approved, available video. */
  has_video: boolean;
  /** HMAC-signed imgproxy URL (~320px thumbnail), or null if no photo. */
  thumbnail_url: string | null;
  source: PlaceSource;
  /**
   * v0.4 (Proposed): deduplicated on-platform views plus this place's share of its videos' YouTube
   * views. 0 when there are none. Equals the detail's view_count.
   */
  view_count: number;
  /** v0.4 (Proposed): average of approved guest reviews, rounded to 1 decimal; null when there are none. Equals the detail's rating. */
  rating: number | null;
}

export interface FoodPinFeature {
  type: "Feature";
  /** Place UUID v4 (matches properties.id for MapLibre promoteId). */
  id: string;
  geometry: {
    type: "Point";
    coordinates: LngLat;
  };
  properties: FoodPinProperties;
}

export interface FoodPinsMetadata {
  overlay: "food";
  /** Requested 6-char ADM2_PCODE, or null for national and bbox queries. */
  district_id: string | null;
  /**
   * Number of features returned in this response (equals features.length).
   * It is not the total number of matching places.
   */
  total_count: number;
  /**
   * True when more pins matched than the response holds: the cap was hit (2,000 national / 5,000
   * district or bbox), or the v0.4 `limit` left some out.
   */
  truncated: boolean;
  /**
   * Asia/Dhaka calendar date (YYYY-MM-DD) of the latest successful
   * food_poi_import run.
   */
  dataset_version: string;
  attribution_text: string;
}

export interface FoodPinsFeatureCollection {
  type: "FeatureCollection";
  metadata: FoodPinsMetadata;
  features: FoodPinFeature[];
}

/* -------------------------------------------------------------------------- */
/* 2. GET /api/v1/pins/food/:id                                               */
/* -------------------------------------------------------------------------- */

export interface FoodPhotoCredit {
  author: string;
  /** License short name (e.g. "CC BY-SA 4.0", "CC0 1.0"). */
  license: string;
  license_url: string;
  /** Canonical Wikimedia Commons file page URL (or UGC attribution page). */
  source_page_url: string;
}

export interface FoodPhoto {
  /** HMAC-signed imgproxy URL (~320px). */
  thumb_url: string;
  /** HMAC-signed imgproxy URL (~1280px). */
  url: string;
  /** Original image width in pixels. */
  width: number;
  /** Original image height in pixels. */
  height: number;
  /** "ugc" reserved for Phase 4 (community-ugc). */
  source: FoodPhotoSource;
  credit: FoodPhotoCredit;
}

export interface FoodVideo {
  /** YouTube 11-char video ID (embed via https://www.youtube-nocookie.com/embed/{video_id}). */
  video_id: string;
  title: string;
  channel_id: string;
  channel_title: string;
  /** ISO 8601 timestamp in Asia/Dhaka (+06:00). */
  published_at: string;
  duration_seconds: number;
  /** Chapter start offset in seconds when a food tour visits multiple places, else null. */
  start_seconds: number | null;
}

export interface OsmAttribution {
  text: string;
  url: string;
  license: string;
}

/**
 * v0.6 (Proposed, §11 M6): one credit. A place's `attributions` list one for its own source and one
 * per other source and license that contributed values to it.
 */
export interface Attribution {
  source: PlaceSource;
  /** e.g. "© OpenStreetMap contributors". Render it on the card. */
  text: string;
  url: string;
  /** e.g. "ODbL-1.0", "CDLA-Permissive-2.0", "Apache-2.0", "CC0-1.0", "first-party-facts". */
  license: string;
}

export interface FoodPinDetail {
  /** Same value as the pin's id: hash-derived, shaped like a UUID v4. */
  id: string;
  pin_type: "food_poi";
  district_id: string;
  district_name_en: string;
  district_name_bn: string;
  upazila_id: string | null;
  upazila_name_en: string | null;
  upazila_name_bn: string | null;
  coordinates: LngLat;
  name_en: string | null;
  name_bn: string | null;
  category: FoodCategory;
  cuisines: FoodCuisine[];
  description_en: string | null;
  description_bn: string | null;
  address_en: string | null;
  address_bn: string | null;
  /** Raw OSM opening_hours syntax (e.g. "Mo-Su 11:00-23:00"), or null. */
  opening_hours: string | null;
  phone: string | null;
  website: string | null;
  /** Empty array [] when no photos exist. */
  photos: FoodPhoto[];
  /** Ordered YouTube video IDs matching the `videos` array. */
  youtube_video_ids: string[];
  /** Proposed: enriched video metadata for the Rich Pin Card. */
  videos: FoodVideo[];
  source: PlaceSource;
  /** e.g. "node/123456", "way/789012", or Overture GERS ID. */
  source_id: string;
  /** Required for both OSM and Overture rows. */
  osm_attribution: OsmAttribution;
  /**
   * v0.6 (Proposed, §11 M6): every credit the place carries, its own source first. Optional to
   * render; `osm_attribution` stays mandatory to render.
   */
  attributions: Attribution[];
  /** v0.3 (Proposed): average of approved guest reviews, rounded to 1 decimal; null when there are none. */
  rating: number | null;
  /** v0.3 (Proposed): number of approved guest reviews; null (never 0) when there are none. */
  review_count: number | null;
  /** v0.4 (Proposed): same value as the pin's view_count. */
  view_count: number;
  /** ISO 8601 timestamp in Asia/Dhaka (+06:00). */
  updated_at: string;
  /**
   * v0.8 (Proposed, §13): true when GET /api/v1/pins/food/:id/menu would list at least one menu.
   * Show a menu entry point only when it is true.
   */
  has_menu: boolean;
  /**
   * v0.6 (Proposed, §11 M2): present only when the requested ID was merged into this place; it is
   * the requested ID. The Map may then replace the ID in its URL with `id`.
   */
  merged_from?: string;
}

/* -------------------------------------------------------------------------- */
/* 2b. Guest Reviews (v0.3, Proposed)                                         */
/* -------------------------------------------------------------------------- */

/** A star rating. */
export type FoodReviewRating = 1 | 2 | 3 | 4 | 5;

/** One approved guest review. Reviewer identity (hash, user ID) is never sent. */
export interface FoodReview {
  id: string;
  place_id: string;
  /** 1-50 characters; "Anonymous" when the guest gave no name. */
  author_name: string;
  rating: FoodReviewRating;
  /** 1-500 characters, or null for a rating-only review. */
  comment: string | null;
  /** ISO 8601 timestamp in Asia/Dhaka (+06:00). */
  created_at: string;
  /** ISO 8601 timestamp in Asia/Dhaka (+06:00). Later than created_at when the guest edited the review. */
  updated_at: string;
}

/** GET /api/v1/pins/food/:id/reviews */
export interface FoodReviewsResponse {
  place_id: string;
  /** Same value as FoodPinDetail.rating. */
  rating: number | null;
  /** Same value as FoodPinDetail.review_count. */
  review_count: number | null;
  /** Number of approved reviews across all pages (0 when there are none). */
  total_count: number;
  /** Newest first. */
  reviews: FoodReview[];
  /** v0.6 (Proposed, §11 M2): the requested ID, present only when it was merged into place_id. */
  merged_from?: string;
}

/** Body of POST /api/v1/pins/food/:id/reviews. Unknown keys are rejected. */
export interface SubmitFoodReviewInput {
  rating: FoodReviewRating;
  /** Trimmed; at most 50 characters. Blank or omitted becomes "Anonymous". */
  author_name?: string;
  /** Trimmed; at most 500 characters. Blank or omitted makes a rating-only review. */
  comment?: string;
  /**
   * A random per-device ID (16-128 chars of A-Z a-z 0-9 _ -) kept by the client.
   * The same token on the same place updates the earlier review instead of adding one.
   */
  reviewer_token?: string;
}

/**
 * Where a submitted review stands. `approved`: public now. `pending`: held for a moderator, so it is
 * not in the list or the aggregates yet. `rejected`: a moderator took it down.
 */
export type FoodReviewStatus = 'approved' | 'pending' | 'rejected';

/** Response of POST /api/v1/pins/food/:id/reviews (201 created, 200 updated). */
export interface SubmitFoodReviewResponse {
  review: FoodReview;
  /** The place's new average after this review. */
  rating: number | null;
  /** The place's new approved review count after this review. */
  review_count: number | null;
  /** The saved review's status. Absent from servers older than v0.3.1: treat it as `approved`. */
  status?: FoodReviewStatus;
  /**
   * v0.6 (Proposed, §11 M2): the requested ID, present only when it was merged into another place;
   * the review was stored on that place (`review.place_id`).
   */
  merged_from?: string;
}

/* -------------------------------------------------------------------------- */
/* 2c. GET /api/v1/food/search (v0.5, Proposed)                               */
/* -------------------------------------------------------------------------- */

/** v0.5 (Proposed): "relevance" needs `q` (v0.8: or `dish`). The other values keep their v0.4 meaning. */
export type FoodSearchSort = "relevance" | FoodPinSort;

/**
 * v0.5 (Proposed): query parameters of GET /api/v1/food/search.
 * At least one of q, district_id, upazila_id, category, cuisine, dish or max_price_bdt is required.
 */
export interface FoodSearchQueryParams {
  /** 1-100 characters after trimming. Bangla script, English or Banglish. */
  q?: string;
  /** 6-char HDX COD-AB ADM2_PCODE (e.g. "BD6091"). */
  district_id?: string;
  /** 10-char HDX COD-AB ADM3_PCODE (e.g. "BD60915000"). Must lie in district_id when both are sent. */
  upazila_id?: string;
  /** Comma-separated FoodCategory values. */
  category?: string;
  /** Comma-separated FoodCuisine values. A place matches if it has any of them. */
  cuisine?: string;
  /** Defaults to "relevance" when q is present, otherwise "default". */
  sort?: FoodSearchSort;
  /** Plain decimal integer, 1-20. Default 10. */
  limit?: number;
  /**
   * v0.8 (Proposed, §13): a dish, 1-60 characters after trimming, in Bangla script, English or
   * Banglish. A place matches when one of its served menu items does. Counts as a filter.
   */
  dish?: string;
  /**
   * v0.8 (Proposed, §13): plain decimal integer, 10-50000. A place matches when one of its served menu
   * items (the matching one, with `dish`) costs at most this many taka. Counts as a filter.
   */
  max_price_bdt?: number;
  /**
   * v0.9 (Proposed, §2.9): only "true". Also returns community-reported prices, in `community_dishes`, for
   * places without an official menu. Any other value answers 400 INVALID_QUERY. Absent means v0.8.
   */
  include_community?: "true";
}

/** v0.5 (Proposed): the normalized request after defaults are applied, echoed in the response. */
export interface FoodSearchEcho {
  /** The normalized q, or null when absent. */
  q: string | null;
  district_id: string | null;
  upazila_id: string | null;
  category: FoodCategory[];
  cuisine: FoodCuisine[];
  sort: FoodSearchSort;
  limit: number;
  /** v0.8 (Proposed, §13): the normalized dish; present only when it was sent. */
  dish?: string;
  /** v0.8 (Proposed, §13): present only when it was sent. */
  max_price_bdt?: number;
  /** v0.9 (Proposed, §2.9): present only when it was sent. */
  include_community?: true;
}

/** v0.5 (Proposed): one result: every FoodPinProperties field, plus coordinates, cuisines and score. */
export interface FoodSearchItem extends FoodPinProperties {
  /** [longitude, latitude], the same point as the pin's geometry. */
  coordinates: LngLat;
  /** The place's cuisines, [] when none. The same value as FoodPinDetail.cuisines. */
  cuisines: FoodCuisine[];
  /**
   * 0-1 text-match score; null when q and dish are absent. With dish, the best dish similarity, or the
   * higher of the two when q is sent too. Compare only within one response.
   */
  score: number | null;
  /**
   * v0.8 (Proposed, §13): up to 3 of the place's served menu items that match, most similar first,
   * then cheapest. Present only when dish or max_price_bdt was sent.
   */
  matched_dishes?: FoodMatchedDish[];
  /**
   * v0.9 (Proposed, §2.9): up to 3 community-reported prices that match, most similar first, then
   * cheapest. Present only with include_community=true and dish or max_price_bdt, unless the server's
   * community mode is "off". A place has official or community dishes, never both.
   */
  community_dishes?: FoodCommunityMatchedDish[];
}

/** v0.8 (Proposed, §13): a menu item that matched a dish search, with the menu it comes from. */
export interface FoodMatchedDish {
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number;
  /** When the source's menu was last confirmed: ISO 8601 in Asia/Dhaka (+06:00). */
  observed_at: string;
  /** The brand whose menu lists it. Cite it with the price. */
  brand: string;
  /** True when the brand says prices differ by branch: say "from the brand's menu". */
  prices_may_vary: boolean;
}

/** v0.5 (Proposed): response of GET /api/v1/food/search. */
export interface FoodSearchResponse {
  query: FoodSearchEcho;
  /** Number of items in this response (equals items.length), not the number of all matches. */
  total_count: number;
  /** True when more places matched than `limit`. */
  truncated: boolean;
  /** Asia/Dhaka date (YYYY-MM-DD) of the latest successful food_poi_import run. */
  dataset_version: string;
  /** OSM/ODbL and Overture attribution. Show it whenever a result is cited. */
  attribution_text: string;
  items: FoodSearchItem[];
}

/* -------------------------------------------------------------------------- */
/* 2d. GET /api/v1/food/licenses (v0.6, Proposed)                             */
/* -------------------------------------------------------------------------- */

/** v0.6 (Proposed, §11 M8): the license of one source, for an optional /licenses page. */
export interface SourceLicense {
  source: PlaceSource;
  /** e.g. "Open Database License 1.0". */
  name: string;
  /** e.g. "ODbL-1.0"; null when the terms have no SPDX ID (first-party facts). */
  spdx_id: string | null;
  url: string;
  /** The credit to show, as in `Attribution.text`. */
  credit: string;
  /** The full license text where the license requires it to be shipped (Apache-2.0), else null. */
  license_text: string | null;
  /** The upstream NOTICE text, or null when the upstream ships none. */
  notice_text: string | null;
}

/** v0.6 (Proposed, §11 M8): GET /api/v1/food/licenses, one entry per source. */
export interface FoodLicensesResponse {
  licenses: SourceLicense[];
}

/* -------------------------------------------------------------------------- */
/* 2e. District food community (v0.7, Proposed)                               */
/* -------------------------------------------------------------------------- */

/**
 * v0.7 (Proposed, §12): the launch mode. `off`: hide the community. `read_only`: hide every form and
 * button that writes, except an author's own delete.
 */
export type CommunityMode = "off" | "read_only" | "on";

/**
 * question: ask locals. request: a custom order, such as a birthday cake. discussion: shown as
 * "Reviews & Tips" / "রিভিউ ও টিপস". Star ratings stay on the place card (FoodReview).
 */
export type CommunityPostType = "question" | "request" | "discussion";

/** activity: latest reply or post first. newest: latest post first. top: most upvoted first. */
export type CommunityPostSort = "activity" | "newest" | "top";

/**
 * published: public. pending: waiting for a moderator; sent only to its author. removed: rejected by
 * a moderator; sent only to its author, without its text. deleted: deleted by its author; a post
 * that still has replies is sent without its text.
 */
export type CommunityItemState = "published" | "pending" | "removed" | "deleted";

/** Query parameters of GET /api/v1/food/community/posts. */
export interface CommunityPostsQueryParams {
  /** 6-char ADM2_PCODE. Required: there is no national feed. */
  district_id: string;
  type?: CommunityPostType;
  /** "true": only published questions and requests that are not resolved. */
  open?: "true";
  /** "true": only this author's posts, pending and removed ones included. Needs X-Author-Token. */
  mine?: "true";
  /** Default "activity". */
  sort?: CommunityPostSort;
  /** The previous page's next_cursor. It is valid only with the same sort. */
  cursor?: string;
  /** Plain decimal integer, 1-50. Default 20. */
  limit?: number;
}

/** The tagged place. Enough for a mini-card and for opening the place on the Map. */
export interface CommunityPlaceCard {
  id: string;
  /** Usually the post's district. It can differ after a merge across a district border. */
  district_id: string;
  /** At least one of name_en / name_bn is non-null. */
  name_en: string | null;
  name_bn: string | null;
  category: FoodCategory;
  /** HMAC-signed imgproxy URL (~320px), or null. */
  thumbnail_url: string | null;
  /** Average of approved guest reviews; null when there are none. */
  rating: number | null;
  coordinates: LngLat;
  /** The place's data credit. Show it wherever the card is shown. */
  attribution_text: string;
}

export interface CommunityPost {
  id: string;
  district_id: string;
  type: CommunityPostType;
  state: CommunityItemState;
  /** 5-100 characters. Null when state is "removed" or "deleted". */
  title: string | null;
  /** Up to 1,000 characters of plain text. Null when empty, "removed" or "deleted". */
  body: string | null;
  /** 2-50 characters, or null: show "Guest" / "অতিথি". */
  author_name: string | null;
  /** 4 hex characters, stable within this thread only. Null when "removed" or "deleted". */
  author_tag: string | null;
  /** Null when there is no tag, or when the place is hidden or gone. */
  place: CommunityPlaceCard | null;
  /** Always false for a discussion. A resolved request takes no new replies. */
  is_resolved: boolean;
  vote_count: number;
  /** Published replies. Can include expired contact replies until the monthly purge. */
  reply_count: number;
  /** Whether this browser's token upvoted the post. */
  has_voted: boolean;
  is_mine: boolean;
  /** For the author while the text can be edited (15 minutes); otherwise null. */
  editable_until: string | null;
  /** When the text was last edited, or null. */
  edited_at: string | null;
  /** ISO 8601 timestamps in Asia/Dhaka (+06:00), like every timestamp here. */
  created_at: string;
  last_activity_at: string;
  /** Requests only: 60 days after last_activity_at. Null for the other types. */
  expires_at: string | null;
}

export interface CommunityReply {
  id: string;
  post_id: string;
  /** Never "deleted": a deleted reply is not sent. */
  state: Exclude<CommunityItemState, "deleted">;
  /** 1-500 characters of plain text. Null when state is "removed". */
  body: string | null;
  author_name: string | null;
  /** The same author has the same tag on the post and on every reply of this thread. */
  author_tag: string | null;
  /** True when the post's author wrote this reply. */
  is_op: boolean;
  place: CommunityPlaceCard | null;
  vote_count: number;
  has_voted: boolean;
  is_mine: boolean;
  editable_until: string | null;
  edited_at: string | null;
  created_at: string;
  /** A reply with contact details: 60 days after created_at. Otherwise null. */
  expires_at: string | null;
}

/** GET /api/v1/food/community/posts. With mode "off": 0, [] and null. */
export interface CommunityPostsResponse {
  mode: CommunityMode;
  /** Published, not deleted, not expired posts of the district. Ignores the filters. */
  district_post_count: number;
  items: CommunityPost[];
  next_cursor: string | null;
}

/** GET /api/v1/food/community/posts/:id/replies, oldest first. */
export interface CommunityRepliesResponse {
  items: CommunityReply[];
  next_cursor: string | null;
}

/** GET /api/v1/food/community/posts/:id. With mode "off" the answer is 503, so `post` is never null. */
export interface CommunityPostDetail {
  mode: Exclude<CommunityMode, "off">;
  post: CommunityPost;
  /** The first page of replies. */
  replies: CommunityRepliesResponse;
}

/** Body of POST /api/v1/food/community/posts. Unknown keys are rejected; text is trimmed first. */
export interface CreateCommunityPostInput {
  /** A UUID made once per draft. Sending it again returns the first result. */
  client_id: string;
  district_id: string;
  type: CommunityPostType;
  /** 5-100 characters. No phone numbers or links. */
  title: string;
  /** Up to 1,000 characters. */
  body?: string;
  /** 2-50 characters. No phone numbers or links. Blank or omitted means no name. */
  author_name?: string;
  /** A visible place in district_id. */
  place_id?: string;
  /** Must be true when the text has a phone number or a link. */
  contact_ack?: boolean;
}

/**
 * Body of PATCH /api/v1/food/community/posts/:id. At least one key. Every key except is_resolved is
 * an edit, allowed for 15 minutes. type and district_id can never change, so they are unknown keys.
 */
export interface UpdateCommunityPostInput {
  title?: string;
  /** null or blank removes the body. */
  body?: string | null;
  /** null or blank removes the name. */
  author_name?: string | null;
  /** null removes the tag. */
  place_id?: string | null;
  /** Questions and requests only. No time limit. */
  is_resolved?: boolean;
  contact_ack?: boolean;
}

/** Body of POST /api/v1/food/community/posts/:id/replies. */
export interface CreateCommunityReplyInput {
  client_id: string;
  /** 1-500 characters. */
  body: string;
  author_name?: string;
  /** A visible place in the post's district. */
  place_id?: string;
  contact_ack?: boolean;
}

/** Body of PATCH /api/v1/food/community/replies/:id. At least one key besides contact_ack. */
export interface UpdateCommunityReplyInput {
  body?: string;
  author_name?: string | null;
  place_id?: string | null;
  contact_ack?: boolean;
}

/** Response of creating (201, or 200 for a repeated client_id) and updating (200) a post. */
export interface CommunityPostResponse {
  post: CommunityPost;
}

/** Response of creating (201, or 200 for a repeated client_id) and updating (200) a reply. */
export interface CommunityReplyResponse {
  reply: CommunityReply;
}

/** Response of PUT and DELETE …/vote (200). */
export interface CommunityVoteResponse {
  vote_count: number;
  has_voted: boolean;
}

export type CommunityReportReason = "spam" | "scam" | "abuse" | "private_info" | "other";

/** Body of POST …/report. The answer is 204. */
export interface ReportCommunityItemInput {
  reason: CommunityReportReason;
}

/* -------------------------------------------------------------------------- */
/* 2f. GET /api/v1/pins/food/:id/menu (v0.8, Proposed)                        */
/* -------------------------------------------------------------------------- */

/** v0.8 (Proposed, §13): a brand's own menu, or one outlet's. */
export type MenuScope = "brand" | "outlet";

/** v0.8 (Proposed, §13): the state of a menu source after its latest run. Not sent by the API. */
export type MenuSourceStatus = "ok" | "failed" | "retired";

/** v0.8 (Proposed, §13): the rule that linked a menu to a place. Not sent by the API. */
export type MenuLinkRule = "chain_feed" | "brand_wikidata" | "website_hosts";

/**
 * v0.8 (Proposed, §2.8, ADR-F15): the credit of a menu. Facts (names and prices) read from the brand's
 * own website. Render the text with a link to `url` wherever a price is shown.
 */
export interface MenuAttribution {
  /** "Menu: <Brand> website". */
  text: string;
  /** The brand's menu page. */
  url: string;
  license: "first-party-facts";
}

export interface FoodMenuItem {
  category: string | null;
  /** At least one of name_en and name_bn is set. */
  name_en: string | null;
  name_bn: string | null;
  /** A portion or variant, e.g. "Regular", "3 persons", "Combo". */
  option: string | null;
  servings: number | null;
  /** Whole taka, 10-50000. */
  price_bdt: number;
  /** When this item was last seen on the menu: ISO 8601 in Asia/Dhaka (+06:00). */
  observed_at: string;
}

/** Items of one category, cheapest first. */
export interface FoodMenuSection {
  category: string | null;
  items: FoodMenuItem[];
}

export interface FoodMenu {
  /** e.g. "kacchi_bhai" or "kiva_han:gulshan_1". */
  menu_source_id: string;
  brand: string;
  brand_bn: string | null;
  scope: MenuScope;
  /** The outlet's name for an outlet menu, else null. */
  outlet_label: string | null;
  /** True when the brand says prices differ by branch. */
  prices_may_vary: boolean;
  /** The menu page. */
  source_url: string;
  /** When the menu was last confirmed: ISO 8601 in Asia/Dhaka (+06:00). */
  observed_at: string;
  attribution: MenuAttribution;
  /** In the order of the menu page. */
  sections: FoodMenuSection[];
}

/**
 * v0.8 (Proposed, §13): response of GET /api/v1/pins/food/:id/menu. A place without a menu answers 200
 * with `menus: []`. Outlet menus come first. Only menus confirmed within the last 60 days are listed.
 */
export interface FoodPlaceMenuResponse {
  place_id: string;
  /** Present only when the requested ID was merged into place_id. */
  merged_from?: string;
  menus: FoodMenu[];
  /** v0.9 (Proposed, §2.9): present only with ?include=community. */
  community?: FoodCommunityMenu;
}

/* -------------------------------------------------------------------------- */
/* 2g. Community dish prices (v0.9, Proposed, ADR-F16)                        */
/* -------------------------------------------------------------------------- */

/** v0.9 (Proposed): which tier a price comes from. "official": the brand's own website (ADR-F15). "community": a guest. */
export type MenuTier = "official" | "community";

/** v0.9 (Proposed): FOOD_COMMUNITY_MENUS_MODE. */
export type CommunityMenusMode = "off" | "read_only" | "on";

/** v0.9 (Proposed): closed list of dish categories. Labels are the UI's (i18n), never stored text. */
export type DishCategory =
  | "biryani_polao" | "rice_bhorta" | "curry_dal" | "fish_seafood" | "kebab_grill" | "paratha_naan"
  | "street_snacks" | "burger_fast_food" | "pizza_pasta" | "chinese_thai" | "indian" | "set_platter"
  | "sweets_mithai" | "bakery_dessert" | "tea_coffee" | "juice_drinks" | "other";

export type DishPriceReportReason = "wrong_price" | "not_sold_here" | "spam" | "abuse" | "other";

/** v0.9 (Proposed): an author's view of their own price (GET .../mine). */
export type DishPriceState =
  | "published" | "pending" | "removed" | "superseded" | "stale" | "hidden_by_official";

/** v0.9 (Proposed): the credit of community prices. Render it wherever one is shown. */
export interface CommunityMenuAttribution {
  /** "Community-reported prices". */
  text: string;
  /** "ব্যবহারকারীর দেওয়া দাম". */
  text_bn: string;
  license: "community-ugc";
}

/** v0.9 (Proposed): one current community price. Always render with "Community-reported · <observed_on>". */
export interface FoodCommunityDish {
  id: string;
  tier: "community";
  category: DishCategory;
  /** Exactly one of name_en and name_bn is set. */
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  /** Whole taka, 10-25000. */
  price_bdt: number;
  /** The day a guest saw this price, YYYY-MM-DD in Asia/Dhaka. */
  observed_on: string;
  /** The latest counted "Still accurate", ISO 8601 in Asia/Dhaka (+06:00), or null. */
  last_confirmed_at: string | null;
  /** Other guests who confirmed it. */
  confirmations: number;
  /** A differing earlier community price for the same dish, or null. */
  earlier_price_bdt: number | null;
  earlier_observed_on: string | null;
}

export interface FoodCommunityMenuSection {
  category: DishCategory;
  /** Cheapest first. */
  items: FoodCommunityDish[];
}

export interface FoodCommunityMenu {
  mode: CommunityMenusMode;
  /** True only when mode is "on" and the place serves no official menu. */
  accepts_submissions: boolean;
  closed_reason: "official_menu" | "mode" | null;
  /** In DishCategory order. Empty when closed by an official menu or when mode is "off". */
  sections: FoodCommunityMenuSection[];
  attribution: CommunityMenuAttribution;
}

/** v0.9 (Proposed): a community price that matched a dish or budget search. Never credit it to a brand or website. */
export interface FoodCommunityMatchedDish {
  tier: "community";
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number;
  observed_on: string;
  confirmations: number;
}

/** v0.9 (Proposed): POST /api/v1/pins/food/:id/dish-prices. Strict: unknown keys are refused. */
export interface CreateDishPriceInput {
  /** UUID v4, made once per draft. A repeated submission returns the first row. */
  client_id: string;
  category: DishCategory;
  /** 2-60 characters after trimming. */
  dish_name: string;
  /** 1-30 characters. */
  option?: string | null;
  /** 1-20. */
  servings?: number | null;
  /** Integer taka, 10-25000. */
  price_bdt: number;
  /** YYYY-MM-DD: today in Asia/Dhaka back to today minus 30 days. Default today. */
  observed_on?: string;
}

export interface OwnDishPrice {
  id: string;
  place_id: string;
  category: DishCategory;
  /** null once removed. */
  name_en: string | null;
  name_bn: string | null;
  option: string | null;
  servings: number | null;
  price_bdt: number;
  observed_on: string;
  state: DishPriceState;
  /** ISO 8601 in Asia/Dhaka (+06:00). */
  created_at: string;
}

export interface DishPriceResponse {
  dish_price: OwnDishPrice;
}

/** GET /api/v1/food/dish-prices/mine?place_id=<uuid>. With mode "off": `{ mode: "off", items: [] }`. */
export interface OwnDishPricesResponse {
  mode: CommunityMenusMode;
  items: OwnDishPrice[];
}

export interface ConfirmDishPriceResponse {
  confirmed: true;
  /** False for a repeat by the same token, an unknown network, or a network that counted in the last 7 days. */
  counted: boolean;
}

export interface ReportDishPriceInput {
  reason: DishPriceReportReason;
}

/**
 * v0.9 (Proposed): codes only the dish-price routes send. A separate closed union, so existing switches
 * still compile. The routes also send AUTHOR_TOKEN_REQUIRED, AUTHOR_BANNED, NOT_ITEM_AUTHOR and
 * OWN_ITEM_NOT_ALLOWED (CommunityErrorCode), and INVALID_ID, INVALID_QUERY, FOOD_PLACE_NOT_FOUND,
 * RATE_LIMITED and INTERNAL_ERROR.
 */
export type DishPriceErrorCode =
  /** 400: body not JSON, unknown key, value missing or out of range. */
  | "INVALID_DISH_PRICE_INPUT"
  /** 400: a link or phone number in the name or option. */
  | "DISH_TEXT_NOT_ALLOWED"
  /** 400: moderation refused the text; the reason is never sent. */
  | "DISH_PRICE_REJECTED"
  /** 409: the place serves an official menu (rule P1). */
  | "OFFICIAL_MENU_PRESENT"
  /** 404: no such price, or not visible to this caller. */
  | "DISH_PRICE_NOT_FOUND"
  /** 503: mode off, or read_only for this write. */
  | "COMMUNITY_MENUS_UNAVAILABLE";

/* -------------------------------------------------------------------------- */
/* 3. Standard Error Envelope                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Every error code the Food API can send. The union is closed, so an
 * exhaustive switch is possible.
 *
 * "UPSTREAM_UNAVAILABLE" is deliberately not listed: the server never sends it.
 * The Food client (foodService.ts) creates it when it cannot get a response,
 * and declares it in its own FoodClientErrorCode type.
 */
export type FoodErrorCode =
  | "INVALID_ID"
  | "INVALID_DISTRICT"
  | "INVALID_BBOX"
  | "INVALID_CATEGORY"
  | "INVALID_QUERY"
  | "FOOD_PLACE_NOT_FOUND"
  | "NOT_FOUND"
  | "INTERNAL_ERROR"
  /** v0.3 (Proposed): the review body is malformed or out of range. */
  | "INVALID_REVIEW"
  /** v0.3 (Proposed): the review's name or comment failed moderation (abuse, links, phone numbers). */
  | "REVIEW_INAPPROPRIATE_CONTENT"
  /** v0.3 (Proposed): too many reviews from this device or network; retry after the Retry-After header. */
  | "RATE_LIMITED"
  /** v0.5 (Proposed): upazila_id is not a known ADM3_PCODE. Only GET /api/v1/food/search sends it. */
  | "INVALID_UPAZILA"
  /** v0.5 (Proposed): cuisine is empty or has a value that is not a FoodCuisine. Only search sends it. */
  | "INVALID_CUISINE";

export interface ApiErrorResponse {
  error: {
    code: FoodErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

/**
 * v0.7 (Proposed, §12): the codes that only /api/v1/food/community/* sends. They are a separate closed
 * union, so an exhaustive switch over FoodErrorCode still compiles. A community route can also send
 * INVALID_ID, INVALID_DISTRICT, INVALID_QUERY, RATE_LIMITED and INTERNAL_ERROR.
 */
export type CommunityErrorCode =
  /** 400: the body is not JSON, has an unknown key, or a value out of range. */
  | "INVALID_COMMUNITY_INPUT"
  /** 400: X-Author-Token is missing or malformed. */
  | "AUTHOR_TOKEN_REQUIRED"
  /** 400: the text failed moderation. The reason is never sent. */
  | "COMMUNITY_CONTENT_REJECTED"
  /** 400: a link that is not https:// on an allowed host, or a link in a title or name. */
  | "COMMUNITY_LINK_NOT_ALLOWED"
  /** 400: a phone number in a title, a name, or the body of a question or discussion. */
  | "COMMUNITY_PHONE_NOT_ALLOWED"
  /** 400: the text has contact details and contact_ack is not true. */
  | "CONTACT_ACK_REQUIRED"
  /** 400: place_id is unknown, not visible, or in another district. */
  | "COMMUNITY_PLACE_INVALID"
  /** 403: a moderator blocked this author from posting. */
  | "AUTHOR_BANNED"
  /** 403: the item belongs to another author. */
  | "NOT_ITEM_AUTHOR"
  /** 403: authors cannot upvote or report their own items. */
  | "OWN_ITEM_NOT_ALLOWED"
  /** 404: no such post or reply, or the caller cannot see it. */
  | "COMMUNITY_ITEM_NOT_FOUND"
  /** 409: the thread takes no replies: a resolved request, or a deleted post. */
  | "THREAD_CLOSED"
  /** 409: the 15 minutes for editing are over. */
  | "EDIT_WINDOW_CLOSED"
  /** 503: the community is off, or read-only for this write. */
  | "COMMUNITY_UNAVAILABLE";

/** v0.7 (Proposed): the error envelope of the community routes. */
export interface CommunityApiErrorResponse {
  error: {
    code: FoodErrorCode | CommunityErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}
