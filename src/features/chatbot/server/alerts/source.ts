// Alerts Retrieval: picks Official Alerts from the AlertsPort list and turns them into numbered
// alert Sources (contract §5.1) plus what the Composer may read about each one.
// Pinned Alert (CONTEXT: Grounding; ADR-0004): active, extreme or severe, and the resolved
// district is its primary_district_id or in affected_district_ids. ADR-0004: source_url never
// reaches a Source or the Composer.
import type { ChatLang, Source } from "../../contract/schemas";
import { alertLink } from "../grounding/deepLinks";
import type { RetrievedSource } from "../grounding/sourceBlocks";
import { placeByPcode } from "../gazetteer/resolve";
import type { AlertCategory, AlertDetail, AlertSeverity } from "./port";

/** How many alerts become Sources, per use (pinned, or an alerts_check answer). */
export const ALERT_SOURCE_LIMIT = 5;

const PINNED_SEVERITIES = new Set(["extreme", "severe"]);
const SEVERITY_RANK: Record<AlertSeverity, number> = { extreme: 3, severe: 2, moderate: 1, minor: 0 };

/** The Planner's alerts_check filters (CONTEXT: Plan). */
export interface AlertQuery {
  /** Any of them matches; empty or absent means every category. */
  categories?: AlertCategory[];
  /** The lowest severity to include; absent means every severity. */
  min_severity?: AlertSeverity | null;
}

/** Most severe first, then newest. */
const bySeverityThenNewest = (a: AlertDetail, b: AlertDetail) =>
  SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.issued_at_epoch - a.issued_at_epoch;

/** Active now: the list says so and expires_at, when set, is still ahead. */
export function isActive(alert: AlertDetail, now: Date): boolean {
  return alert.is_active && (alert.expires_at === null || new Date(alert.expires_at).getTime() > now.getTime());
}

export function coversDistrict(alert: AlertDetail, districtPcode: string): boolean {
  return alert.primary_district_id === districtPcode || alert.affected_district_ids.includes(districtPcode);
}

export function isPinned(alert: AlertDetail, districtPcode: string | null, now: Date): boolean {
  return (
    districtPcode !== null &&
    PINNED_SEVERITIES.has(alert.severity) &&
    isActive(alert, now) &&
    coversDistrict(alert, districtPcode)
  );
}

/** The Pinned Alerts for a district. */
export function pinnedAlerts(items: AlertDetail[], districtPcode: string | null, now: Date): AlertDetail[] {
  return items.filter((a) => isPinned(a, districtPcode, now)).sort(bySeverityThenNewest).slice(0, ALERT_SOURCE_LIMIT);
}

/**
 * alerts_check: the active alerts matching the Plan's filters. With a district, only alerts
 * covering it; with none (a national question), every alert, National ones included.
 */
export function matchAlerts(items: AlertDetail[], query: AlertQuery, districtPcode: string | null, now: Date): AlertDetail[] {
  const minRank = query.min_severity ? SEVERITY_RANK[query.min_severity] : 0;
  return items
    .filter(
      (a) =>
        isActive(a, now) &&
        (districtPcode === null || coversDistrict(a, districtPcode)) &&
        (!query.categories?.length || query.categories.includes(a.alert_category)) &&
        SEVERITY_RANK[a.severity] >= minRank,
    )
    .sort(bySeverityThenNewest)
    .slice(0, ALERT_SOURCE_LIMIT);
}

export function toAlertSources(
  alerts: AlertDetail[],
  firstN: number,
  lang: ChatLang,
  pinned: (alert: AlertDetail) => boolean,
): RetrievedSource[] {
  return alerts.map((alert, i) => {
    const source: Source = {
      n: firstN + i,
      type: "alert",
      id: alert.id,
      title_en: alert.headline_en || alert.headline_bn,
      title_bn: alert.headline_bn || alert.headline_en,
      timestamp: alert.issued_at,
      district_id: alert.primary_district_id,
      deep_link: alertLink(alert.id),
      attribution: lang === "bn" ? alert.agency_bn || alert.agency_en : alert.agency_en || alert.agency_bn,
      severity: alert.severity,
      pinned: pinned(alert),
      expires_at: alert.expires_at,
    };
    return { source, content: composerContent(alert, lang) };
  });
}

function composerContent(alert: AlertDetail, lang: ChatLang) {
  const bn = lang === "bn";
  const districtName = (pcode: string) => {
    const place = placeByPcode(pcode);
    return place ? (bn ? place.name_bn : place.name_en) : pcode;
  };
  return {
    headline: bn ? alert.headline_bn || alert.headline_en : alert.headline_en || alert.headline_bn,
    summary: bn ? alert.summary_bn || alert.summary_en : alert.summary_en || alert.summary_bn,
    instruction: bn ? (alert.instruction_bn ?? alert.instruction_en) : (alert.instruction_en ?? alert.instruction_bn),
    agency: bn ? alert.agency_bn : alert.agency_en,
    category: alert.alert_category,
    severity: alert.severity,
    urgency: alert.urgency,
    issued_at: alert.issued_at,
    expires_at: alert.expires_at,
    areas:
      alert.location_precision === "National"
        ? "national"
        : [...new Set([alert.primary_district_id, ...alert.affected_district_ids])].filter((p) => p !== null).map(districtName),
  };
}
