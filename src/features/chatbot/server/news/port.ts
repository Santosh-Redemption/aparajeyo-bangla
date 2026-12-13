// NewsSearchPort (CONTEXT: Ports): hybrid cluster search. The types mirror the proposed News v2.4
// GET /api/v1/news/search (Docs repo: contracts/rag_chatbot/news_v2.4_search_proposal.md +
// news_v2.4_search_types.ts, revised 2026-12-09) and the v2.3 NewsPinDetail it extends
// (contracts/news_map/types.ts). They are re-declared here, never imported from News code. When
// they disagree, the proposal wins.

export type NewsCategory =
  | "transport"
  | "weather_disaster"
  | "civic"
  | "crime"
  | "economy"
  | "politics"
  | "health"
  | "education"
  | "other";

export type LocationPrecision = "Exact" | "Upazila" | "District-wide" | "National";
export type OutletScope = "international" | "national" | "local";
export type LanguageCode = "bn" | "en";
export type NewsSearchSort = "relevance" | "recent";
export type NewsSearchRetrievalMode = "lexical_hybrid" | "dense_hybrid" | "lexical_fallback";

/**
 * The request (proposal §2.1). Lists are arrays here; the HTTP adapter sends them
 * comma-separated. Left-out fields take the endpoint's defaults.
 */
export interface NewsSearchParams {
  /** 1-200 characters after trimming. */
  q: string;
  /** The Planner's other-language query (bilingual expansion), 1-200 characters. */
  q_alt?: string;
  lang?: LanguageCode;
  /** 6-char ADM2_PCODE. */
  district_id?: string;
  /** Also match clusters that only mention district_id (corridor/flood stories). Endpoint default: true. */
  include_mentioned_districts?: boolean;
  /** 10-char ADM3_PCODE; lies in district_id when both are sent. */
  upazila_id?: string;
  category?: NewsCategory[];
  /** YYYY-MM-DD (Asia/Dhaka), inclusive. */
  from?: string;
  /** YYYY-MM-DD (Asia/Dhaka), inclusive, not after today (BST); to - from <= 29 days. */
  to?: string;
  travel_alerts_only?: boolean;
  /** Endpoint default: false. */
  include_claims?: boolean;
  sort?: NewsSearchSort;
  /** 1-10. */
  limit?: number;
}

export interface CoverageBreakdown {
  international_count: number;
  national_count: number;
  local_count: number;
  unique_original_count: number;
  syndicated_duplicate_count: number;
}

export interface FactAttribution {
  claim_en: string;
  claim_bn: string;
  outlet_ids: string[];
}

/** One original article. v2.6 returns non-wire articles only (is_wire_duplicate: false). */
export interface ArticleSource {
  outlet_id: string;
  outlet_name_en: string;
  outlet_name_bn: string;
  outlet_scope: OutletScope;
  language: LanguageCode;
  is_wire_duplicate: boolean;
  title: string;
  /** Never copied into a Source or the Composer input (ADR-0004: the LLM never sees URLs). */
  url: string;
  published_time: string;
}

/** One cluster: v2.3 NewsPinDetail parity, plus score and cluster_languages (proposal §2.3). */
export interface NewsSearchItem {
  id: string;
  pin_type: "news";
  /** 6-char ADM2_PCODE; null for a National cluster. */
  district_id: string | null;
  district_name_en: string | null;
  district_name_bn: string | null;
  upazila_id: string | null;
  upazila_name_en: string | null;
  upazila_name_bn: string | null;
  locality_name_en?: string | null;
  locality_name_bn?: string | null;
  location_precision: LocationPrecision;
  resolved_landmark: string | null;
  coordinates: [number, number] | null;
  category: NewsCategory;
  subcategory?: string | null;
  is_travel_alert: boolean;
  /** ISO 8601 in Asia/Dhaka (+06:00). */
  event_time: string;
  event_time_epoch: number;
  event_time_confidence: "high" | "medium" | "fallback";
  event_time_evidence?: string | null;
  published_time: string;
  headline_en: string;
  headline_bn: string;
  summary_en: string;
  summary_bn: string;
  /** Equal-weight, breadth-aware Corroboration Index, 0-100. */
  corroboration_index: number;
  coverage_breakdown: CoverageBreakdown;
  /** Present only when include_claims=true. */
  fact_attributions?: FactAttribution[];
  sources: ArticleSource[];
  /** Never copied into a Source or the Composer input (ADR-0004). */
  portal_url: string;
  cluster_languages: LanguageCode[];
  score: number;
}

/** The request after normalization and defaults (proposal §2.3). */
export interface NewsSearchEcho {
  q: string;
  q_alt: string | null;
  lang: LanguageCode;
  division_id: string | null;
  district_id: string | null;
  include_mentioned_districts: boolean;
  upazila_id: string | null;
  category: NewsCategory[];
  from: string;
  to: string;
  precision: LocationPrecision[];
  min_corroboration: number | null;
  travel_alerts_only: boolean;
  include_claims: boolean;
  sort: NewsSearchSort;
  limit: number;
}

export interface NewsSearchResponse {
  query: NewsSearchEcho;
  timezone: "Asia/Dhaka";
  retrieval_mode: NewsSearchRetrievalMode;
  /** items.length, never the corpus match count. */
  total_count: number;
  items: NewsSearchItem[];
}

/** A search result with the response metadata the chatbot reads. */
export interface NewsSearchResult {
  response: NewsSearchResponse;
  /**
   * When Product A ran the search: the X-Query-Time header (ISO 8601 +06:00), or null when it is
   * missing. Kept out of the JSON body upstream so the body ETag stays stable (proposal §2.3).
   */
  query_time: string | null;
}

export interface NewsSearchPort {
  search(params: NewsSearchParams): Promise<NewsSearchResult>;
}
