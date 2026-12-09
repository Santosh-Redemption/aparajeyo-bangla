// AlertsPort (CONTEXT: Ports): the active Official Alerts list, GET /api/v1/alerts (News <-> Map
// contract v2.3, §2.6 B). The types mirror src/features/news/contract/types.ts §7. They are
// re-declared here, never imported from News code. When they disagree, the News contract wins.

export type AlertCategory =
  | "weather_cyclone"
  | "flood"
  | "earthquake"
  | "agriculture"
  | "health"
  | "cyber"
  | "power"
  | "transport"
  | "fact_check"
  | "unrest"
  | "law_enforcement"
  | "multi_hazard";

export type AlertSeverity = "extreme" | "severe" | "moderate" | "minor";
export type AlertUrgency = "immediate" | "expected" | "future" | "past" | "unknown";
export type AlertCertainty = "observed" | "likely" | "possible" | "unlikely" | "unknown";
export type AlertLocationPrecision = "Exact" | "District-wide" | "National";

export interface AlertDetail {
  id: string;
  pin_type: "alert";
  source_id: string;
  external_id: string;
  source_name_en: string;
  source_name_bn: string;
  agency_en: string;
  agency_bn: string;
  domain: string;
  priority_tier: 1 | 2 | 3;
  alert_category: AlertCategory;
  severity: AlertSeverity;
  urgency: AlertUrgency;
  certainty: AlertCertainty;
  is_high_priority: boolean;
  headline_en: string;
  headline_bn: string;
  summary_en: string;
  summary_bn: string;
  instruction_en: string | null;
  instruction_bn: string | null;
  /** Never copied into a Source or the Composer input (ADR-0004: the LLM never sees URLs). */
  source_url: string | null;
  /** 6-char ADM2_PCODE; null for a National alert. */
  primary_district_id: string | null;
  affected_district_ids: string[];
  location_precision: AlertLocationPrecision;
  coordinates: [number, number] | null;
  /** ISO 8601 in Asia/Dhaka (+06:00). */
  issued_at: string;
  issued_at_epoch: number;
  expires_at: string | null;
  is_active: boolean;
  updated_at: string;
}

export interface AlertListResponse {
  timezone: "Asia/Dhaka";
  total_count: number;
  items: AlertDetail[];
}

export interface AlertsPort {
  /** The active alerts, Localized and National (GET /api/v1/alerts, unfiltered). */
  list(): Promise<AlertListResponse>;
}
