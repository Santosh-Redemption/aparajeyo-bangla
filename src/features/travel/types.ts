/**
 * Aparajeyo: Travel <-> Map Integration Contract Types (v0.1)
 *
 * Zero-dependency TypeScript types shared between the Travel track
 * (travel-places-media-sync / travel-api) and Product B (Interactive Map).
 * All JSON payloads use snake_case.
 * The rules behind these types are in travel_map_integration_contract.md.
 */

/** GeoJSON Point coordinates in [longitude, latitude] (SRID 4326). */
export type LngLat = [number, number];

export type TravelCategory =
  | "beach_coast"
  | "hill_nature"
  | "heritage_historical"
  | "forest_wildlife"
  | "river_haor"
  | "island"
  | "religious_cultural"
  | "park_resort"
  | "museum_landmark"
  | "other";

/** Recommended visiting season tags for Bangladesh destinations. */
export type TravelSeason = "winter" | "monsoon" | "summer" | "year_round";

export type PlaceSource = "osm" | "overture";

/**
 * Only "wikimedia" is stored in public.place_photos and returned today.
 * "ugc" is kept for Phase 4 (community-ugc) so consumers can handle it
 * ahead of time without breaking changes. The database CHECK on
 * public.place_photos accepts only "wikimedia"; this difference is intentional.
 */
export type TravelPhotoSource = "wikimedia" | "ugc";

/* -------------------------------------------------------------------------- */
/* 1. GET /api/v1/pins?overlay=travel                                         */
/* -------------------------------------------------------------------------- */

/** Ordering mode for GET /api/v1/pins?overlay=travel. */
export type TravelPinSort = "default" | "most_popular" | "most_viewed" | "top_rated";

/**
 * Query parameters of GET /api/v1/pins?overlay=travel.
 *
 * Omit both district_id and bbox to get the national featured set.
 * Static Travel POIs are not bound to the 24-hour time bar: "date" and "mode"
 * are accepted and ignored, so they are not declared here.
 */
export interface TravelPinsQueryParams {
  overlay: "travel";
  /** 6-char HDX COD-AB ADM2_PCODE (e.g. "BD2022"). Cannot be combined with bbox. */
  district_id?: string;
  /**
   * "minLng,minLat,maxLng,maxLat" viewport bounding box. Cannot be combined
   * with district_id. Longitudes must lie within 87.5-93.5 and latitudes
   * within 20.0-27.0, each min must be less than its max, and each span must
   * be at most 2.0 degrees. The server expands the box outward to the z12
   * tile grid, so some results can lie up to one z12 tile outside the box.
   */
  bbox?: string;
  /** Comma-separated TravelCategory values (OR). */
  category?: string;
  /** Comma-separated TravelSeason values (OR against the place's best_seasons). */
  season?: string;
  /** When true, return only places with at least one approved, available video. */
  has_video?: boolean;
  /** Order of the pins; "default" when omitted. Ties break by name_en, name_bn, then id. */
  sort?: TravelPinSort;
  /**
   * Return at most this many pins (plain decimal integer, 1-5000), after sorting.
   * The scope cap (2,000 national / 5,000 district or bbox) still applies.
   */
  limit?: number;
}

export interface TravelPinProperties {
  /**
   * Place ID (matches top-level Feature.id). Shaped like a UUID v4 but derived
   * deterministically from (source, source_id), so do not assume randomness.
   */
  id: string;
  /**
   * Constant discriminator for cross-overlay pin routing.
   * Distinguishes static Travel POIs ("travel_poi") from co-rendered News
   * travel alerts ("news").
   */
  pin_type: "travel_poi";
  /** 6-char HDX COD-AB ADM2_PCODE (e.g. "BD3026"). */
  district_id: string;
  /** 10-char HDX COD-AB ADM3_PCODE (e.g. "BD30262000"), or null. */
  upazila_id: string | null;
  /** English destination name (at least one of name_en / name_bn is non-null). */
  name_en: string | null;
  /** Bangla destination name (at least one of name_en / name_bn is non-null). */
  name_bn: string | null;
  category: TravelCategory;
  /** True when the place has at least one approved, available travel vlog video. */
  has_video: boolean;
  /** HMAC-signed imgproxy URL (~320px thumbnail), or null if no photo exists. */
  thumbnail_url: string | null;
  source: PlaceSource;
  /**
   * Deduplicated on-platform views plus this place's share of its videos'
   * YouTube views. 0 when there are none (never null). Equals detail.view_count.
   */
  view_count: number;
  /**
   * Average of approved guest reviews rounded to 1 decimal, or null when there
   * are none (null in v0.1 until v0.2 guest reviews are enabled).
   */
  rating: number | null;
}

export interface TravelPinFeature {
  type: "Feature";
  /** Place UUID v4 (matches properties.id for MapLibre promoteId: "id"). */
  id: string;
  geometry: {
    type: "Point";
    coordinates: LngLat;
  };
  properties: TravelPinProperties;
}

export interface TravelPinsMetadata {
  overlay: "travel";
  /** Requested 6-char ADM2_PCODE, or null for national and bbox queries. */
  district_id: string | null;
  /**
   * Number of features returned in this response (equals features.length).
   * Not the total number of matching places in the database.
   */
  total_count: number;
  /**
   * True when more pins matched than the response holds: either the scope cap
   * (2,000 national / 5,000 district or bbox) was hit, or `limit` left some out.
   */
  truncated: boolean;
  /**
   * Asia/Dhaka calendar date (YYYY-MM-DD) of the latest successful
   * travel_poi_import run in sync_runs.
   */
  dataset_version: string;
  attribution_text: string;
}

export interface TravelPinsFeatureCollection {
  type: "FeatureCollection";
  metadata: TravelPinsMetadata;
  features: TravelPinFeature[];
}

/* -------------------------------------------------------------------------- */
/* 2. GET /api/v1/pins/travel/:id                                             */
/* -------------------------------------------------------------------------- */

export interface TravelPhotoCredit {
  author: string;
  /** License short name (e.g. "CC BY-SA 4.0", "CC0 1.0"). */
  license: string;
  license_url: string;
  /** Canonical Wikimedia Commons file page URL (never a raw upload.wikimedia.org hotlink). */
  source_page_url: string;
}

export interface TravelPhoto {
  /** HMAC-signed imgproxy URL (~320px). */
  thumb_url: string;
  /** HMAC-signed imgproxy URL (~1280px). */
  url: string;
  /** Original image width in pixels. */
  width: number;
  /** Original image height in pixels. */
  height: number;
  /** "ugc" reserved for Phase 4 (community-ugc). */
  source: TravelPhotoSource;
  credit: TravelPhotoCredit;
}

export interface TravelVideo {
  /** YouTube 11-char video ID (embed via https://www.youtube-nocookie.com/embed/{video_id}). */
  video_id: string;
  title: string;
  /** 24-char YouTube channel ID starting with "UC". */
  channel_id: string;
  channel_title: string;
  /** ISO 8601 timestamp in Asia/Dhaka (+06:00). */
  published_at: string;
  duration_seconds: number;
  /** Chapter start offset in seconds when a multi-spot vlog visits several destinations, else null. */
  start_seconds: number | null;
}

export interface OsmAttribution {
  text: string;
  url: string;
  license: string;
}

export interface TravelPinDetail {
  /** Same value as the pin's id: hash-derived, shaped like a UUID v4. */
  id: string;
  pin_type: "travel_poi";
  district_id: string;
  district_name_en: string;
  district_name_bn: string;
  upazila_id: string | null;
  upazila_name_en: string | null;
  upazila_name_bn: string | null;
  coordinates: LngLat;
  name_en: string | null;
  name_bn: string | null;
  category: TravelCategory;
  /** Recommended visiting seasons; [] when unspecified. */
  best_seasons: TravelSeason[];
  description_en: string | null;
  description_bn: string | null;
  address_en: string | null;
  address_bn: string | null;
  /** Raw OSM opening_hours syntax (e.g. "Tu-Sa 09:00-17:00"), or null. */
  opening_hours: string | null;
  /** Human-readable ticket/entry-fee note from OSM fee/charge tags or editorial override, or null. */
  entry_fee_note: string | null;
  phone: string | null;
  website: string | null;
  /** Empty array [] when no photos exist. */
  photos: TravelPhoto[];
  /** Ordered YouTube video IDs matching the `videos` array. */
  youtube_video_ids: string[];
  /** Enriched video metadata for the Travel Rich Pin Card. */
  videos: TravelVideo[];
  source: PlaceSource;
  /** e.g. "node/123456", "way/789012", or Overture GERS ID. */
  source_id: string;
  /** Required for both OSM and Overture rows. */
  osm_attribution: OsmAttribution;
  /** Average of approved guest reviews rounded to 1 decimal; null when there are none. */
  rating: number | null;
  /** Number of approved guest reviews; null (never 0) when there are none. */
  review_count: number | null;
  /** Same value as the pin's view_count (0 when none). */
  view_count: number;
  /** ISO 8601 timestamp in Asia/Dhaka (+06:00). */
  updated_at: string;
}

/* -------------------------------------------------------------------------- */
/* 3. GET /api/v1/travel/search                                               */
/* -------------------------------------------------------------------------- */

/** "relevance" requires `q`; the other values match TravelPinSort. */
export type TravelSearchSort = "relevance" | TravelPinSort;

/**
 * Query parameters of GET /api/v1/travel/search.
 * At least one of q, district_id, upazila_id, category, or season is required.
 */
export interface TravelSearchQueryParams {
  /** 1-100 characters after trimming. Bangla script, English, or Banglish. */
  q?: string;
  /** 6-char HDX COD-AB ADM2_PCODE (e.g. "BD6091"). */
  district_id?: string;
  /** 10-char HDX COD-AB ADM3_PCODE (e.g. "BD60910041"). Must lie in district_id when both are sent. */
  upazila_id?: string;
  /** Comma-separated TravelCategory values (OR). */
  category?: string;
  /** Comma-separated TravelSeason values (OR). */
  season?: string;
  /** Defaults to "relevance" when q is present, otherwise "default". */
  sort?: TravelSearchSort;
  /** Plain decimal integer, 1-20. Default 10. */
  limit?: number;
}

/** Normalized request after defaults are applied, echoed in the search response. */
export interface TravelSearchEcho {
  /** Normalized q, or null when absent. */
  q: string | null;
  district_id: string | null;
  upazila_id: string | null;
  category: TravelCategory[];
  season: TravelSeason[];
  sort: TravelSearchSort;
  limit: number;
}

/** One search result: every TravelPinProperties field, plus coordinates, best_seasons, and score. */
export interface TravelSearchItem extends TravelPinProperties {
  /** [longitude, latitude], identical to the pin's geometry.coordinates. */
  coordinates: LngLat;
  /** Recommended visiting seasons, [] when unspecified (same as TravelPinDetail.best_seasons). */
  best_seasons: TravelSeason[];
  /** 0-1 text/category match score; null when q is absent. Compare only within one response. */
  score: number | null;
}

/** Response of GET /api/v1/travel/search. */
export interface TravelSearchResponse {
  query: TravelSearchEcho;
  /** Number of items in this response (equals items.length), not total corpus matches. */
  total_count: number;
  /** True when more places matched than `limit`. */
  truncated: boolean;
  /** Asia/Dhaka date (YYYY-MM-DD) of the latest successful travel_poi_import run. */
  dataset_version: string;
  /** OSM/ODbL and Overture attribution. Show whenever a result is cited. */
  attribution_text: string;
  items: TravelSearchItem[];
}

/* -------------------------------------------------------------------------- */
/* 4. Standard Error Envelope                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Closed union of every error code the Travel API can send in v0.1, allowing
 * exhaustive switch statements on the client.
 *
 * "UPSTREAM_UNAVAILABLE" is deliberately omitted: the server never sends it.
 * The Travel client (travelService.ts) synthesizes it on network/timeout
 * failures as TravelClientErrorCode = TravelErrorCode | "UPSTREAM_UNAVAILABLE".
 */
export type TravelErrorCode =
  | "INVALID_ID"
  | "INVALID_DISTRICT"
  | "INVALID_UPAZILA"
  | "INVALID_BBOX"
  | "INVALID_CATEGORY"
  | "INVALID_SEASON"
  | "INVALID_QUERY"
  | "TRAVEL_PLACE_NOT_FOUND"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export interface ApiErrorResponse {
  error: {
    code: TravelErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}
