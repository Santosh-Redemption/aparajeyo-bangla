import { canAlertsEscalate, type DataSourceStatus } from '@/config/dataStatus';
import type {
  AlertDetail,
  AlertPinFeature,
  AlertSeverity,
  AlertUpsertedPayload,
} from '@/features/news';
import { formatNumber } from '@/i18n/map';
import type { Language, PriorityIssue, SeverityLevel } from '@/types';

export const SESSION_DISMISSED_ALERTS_KEY = 'ab.dismissedAlerts';

export const SEVERITY_RANK: Readonly<Record<SeverityLevel, number>> = {
  Critical: 3,
  High: 2,
  Advisory: 1,
};

/** Non-colour severity glyphs (SPEC.md §2.4 & WCAG 1.4.1). */
export const SEVERITY_GLYPH: Readonly<Record<SeverityLevel, string>> = {
  Critical: '!',
  High: '▲',
  Advisory: 'i',
};

/** Filters active alerts and orders by severity descending, then recency descending. */
export function sortAlertsBySeverityAndRecency(
  issues: readonly PriorityIssue[]
): PriorityIssue[] {
  return issues
    .filter((issue) => issue.isActive)
    .slice()
    .sort((a, b) => {
      const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (rankDiff !== 0) return rankDiff;
      const timeA = Date.parse(a.timestamp);
      const timeB = Date.parse(b.timestamp);
      const safeA = Number.isFinite(timeA) ? timeA : 0;
      const safeB = Number.isFinite(timeB) ? timeB : 0;
      return safeB - safeA;
    });
}

/** Returns the highest severity present across active alerts, or `null` if none. */
export function getHighestAlertSeverity(
  issues: readonly PriorityIssue[]
): SeverityLevel | null {
  let highest: SeverityLevel | null = null;
  for (const issue of issues) {
    if (!issue.isActive) continue;
    if (!highest || SEVERITY_RANK[issue.severity] > SEVERITY_RANK[highest]) {
      highest = issue.severity;
    }
  }
  return highest;
}

/** Formats a severity badge text label (`! 2`, `▲ 1`, `i 3`) with localized digits. */
export function formatAlertBadgeLabel(
  severity: SeverityLevel | null,
  count: number,
  lang: Language
): string {
  if (!severity || count <= 0) return '';
  return `${SEVERITY_GLYPH[severity]} ${formatNumber(count, lang)}`;
}

export interface EscalatedCriticalSummary {
  leadAlert: PriorityIssue;
  affectedDistricts: string[];
  districtCount: number;
}

/**
 * Computes critical alert escalation summary per SPEC.md §2.4.
 * Returns `null` unless `alertsStatus === 'live'` AND at least one active Critical alert exists.
 */
export function getEscalatedCriticalAlert(
  issues: readonly PriorityIssue[],
  alertsStatus: DataSourceStatus
): EscalatedCriticalSummary | null {
  if (!canAlertsEscalate(alertsStatus)) return null;

  const critical = sortAlertsBySeverityAndRecency(issues).filter(
    (issue) => issue.severity === 'Critical'
  );
  if (critical.length === 0) return null;

  const affectedSet = new Set<string>();
  for (const issue of critical) {
    if (issue.districtCode) affectedSet.add(issue.districtCode);
  }

  return {
    leadAlert: critical[0],
    affectedDistricts: Array.from(affectedSet),
    districtCount: affectedSet.size,
  };
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getDefaultSessionStorage(): StorageLike | null {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Reads dismissed alert IDs from sessionStorage (safe in SSR / restricted storage). */
export function readDismissedAlertIds(storage?: StorageLike | null): Set<string> {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return new Set();
  try {
    const raw = store.getItem(SESSION_DISMISSED_ALERTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

/** Persists a dismissed alert ID in sessionStorage for the current tab session. */
export function dismissAlertId(
  alertId: string,
  storage?: StorageLike | null
): Set<string> {
  const next = readDismissedAlertIds(storage);
  next.add(alertId);
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (store) {
    try {
      store.setItem(SESSION_DISMISSED_ALERTS_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/* Contract v2.2 Official Public-Safety Alert Helpers                         */
/* -------------------------------------------------------------------------- */

export const ALERT_SEVERITY_RANK: Readonly<Record<AlertSeverity, number>> = {
  extreme: 4,
  severe: 3,
  moderate: 2,
  minor: 1,
};

export const OFFICIAL_ALERT_SEVERITY_GLYPH: Readonly<Record<AlertSeverity, string>> = {
  extreme: '!',
  severe: '!',
  moderate: '▲',
  minor: 'i',
};

/** Maps v2.2 CAP AlertSeverity to the UI SeverityLevel token scale. */
export function alertSeverityToLevel(severity: AlertSeverity): SeverityLevel {
  if (severity === 'extreme' || severity === 'severe') return 'Critical';
  if (severity === 'moderate') return 'High';
  return 'Advisory';
}

/** Filters active v2.2 official alerts and sorts by priority, severity, then recency descending. */
export function sortOfficialAlerts(alerts: readonly AlertDetail[]): AlertDetail[] {
  return alerts
    .filter((a) => a.is_active)
    .slice()
    .sort((a, b) => {
      const priorityDiff = Number(b.is_high_priority) - Number(a.is_high_priority);
      if (priorityDiff !== 0) return priorityDiff;
      const sevDiff = ALERT_SEVERITY_RANK[b.severity] - ALERT_SEVERITY_RANK[a.severity];
      if (sevDiff !== 0) return sevDiff;
      return b.issued_at_epoch - a.issued_at_epoch;
    });
}

/** Returns the highest AlertSeverity among active v2.2 official alerts, or `null`. */
export function getHighestOfficialAlertSeverity(
  alerts: readonly AlertDetail[]
): AlertSeverity | null {
  let highest: AlertSeverity | null = null;
  for (const alert of alerts) {
    if (!alert.is_active) continue;
    if (!highest || ALERT_SEVERITY_RANK[alert.severity] > ALERT_SEVERITY_RANK[highest]) {
      highest = alert.severity;
    }
  }
  return highest;
}

export interface EscalatedOfficialAlertSummary {
  leadAlert: AlertDetail;
  affectedDistrictPcodes: string[];
  districtCount: number;
}

/**
 * Escalates live high-priority extreme/severe official alerts for banner display.
 * Returns `null` unless `alertsStatus === 'live'` and a qualifying active alert exists.
 */
export function getEscalatedOfficialAlert(
  alerts: readonly AlertDetail[],
  alertsStatus: DataSourceStatus
): EscalatedOfficialAlertSummary | null {
  if (!canAlertsEscalate(alertsStatus)) return null;

  const qualifying = sortOfficialAlerts(alerts).filter(
    (a) => a.is_high_priority && (a.severity === 'extreme' || a.severity === 'severe')
  );
  if (qualifying.length === 0) return null;

  const affectedSet = new Set<string>();
  for (const alert of qualifying) {
    if (alert.primary_district_id) affectedSet.add(alert.primary_district_id);
    for (const pcode of alert.affected_district_ids) {
      if (pcode) affectedSet.add(pcode);
    }
  }

  return {
    leadAlert: qualifying[0],
    affectedDistrictPcodes: Array.from(affectedSet),
    districtCount: affectedSet.size,
  };
}

function toEpochSeconds(iso: string, fallbackEpoch?: number): number {
  const parsed = Date.parse(iso);
  if (Number.isFinite(parsed)) {
    return Math.floor(parsed / 1000);
  }
  return fallbackEpoch ?? Math.floor(Date.now() / 1000);
}

/** Converts an SSE `alert_upserted` payload into a full `AlertDetail`, preserving source metadata if known. */
export function alertUpsertedToDetail(
  payload: AlertUpsertedPayload,
  existing?: AlertDetail | null
): AlertDetail {
  return {
    id: payload.id,
    pin_type: 'alert',
    source_id: payload.source_id,
    external_id: payload.external_id,
    source_name_en: existing?.source_name_en ?? payload.source_id,
    source_name_bn: existing?.source_name_bn ?? payload.source_id,
    agency_en: existing?.agency_en ?? payload.source_id,
    agency_bn: existing?.agency_bn ?? payload.source_id,
    domain: existing?.domain ?? '',
    priority_tier: existing?.priority_tier ?? 1,
    alert_category: payload.alert_category,
    severity: payload.severity,
    urgency: payload.urgency,
    certainty: payload.certainty,
    is_high_priority: payload.is_high_priority,
    headline_en: payload.headline_en,
    headline_bn: payload.headline_bn,
    summary_en: payload.summary_en,
    summary_bn: payload.summary_bn,
    instruction_en: payload.instruction_en,
    instruction_bn: payload.instruction_bn,
    source_url: payload.source_url,
    primary_district_id: payload.district_id,
    affected_district_ids: payload.affected_district_ids,
    location_precision: payload.location_precision,
    coordinates: payload.coordinates,
    issued_at: payload.issued_at,
    issued_at_epoch: toEpochSeconds(payload.issued_at, existing?.issued_at_epoch),
    expires_at: payload.expires_at,
    is_active: payload.is_active,
    updated_at: payload.issued_at,
  };
}

/** Converts a localized active `AlertDetail` into an `AlertPinFeature` (`null` for National/inactive). */
export function alertDetailToFeature(detail: AlertDetail): AlertPinFeature | null {
  if (!detail.is_active || detail.location_precision === 'National' || detail.coordinates === null) {
    return null;
  }
  return {
    type: 'Feature',
    id: detail.id,
    geometry: {
      type: 'Point',
      coordinates: detail.coordinates,
    },
    properties: {
      id: detail.id,
      pin_type: 'alert',
      source_id: detail.source_id,
      agency_en: detail.agency_en,
      agency_bn: detail.agency_bn,
      alert_category: detail.alert_category,
      severity: detail.severity,
      urgency: detail.urgency,
      certainty: detail.certainty,
      is_high_priority: detail.is_high_priority,
      priority_tier: detail.priority_tier,
      district_id: detail.primary_district_id,
      affected_district_ids: detail.affected_district_ids,
      location_precision: detail.location_precision,
      issued_at: detail.issued_at,
      issued_at_epoch: detail.issued_at_epoch,
      expires_at: detail.expires_at,
      headline_en: detail.headline_en,
      headline_bn: detail.headline_bn,
    },
  };
}

/** Converts an SSE `alert_upserted` payload into an `AlertPinFeature` (`null` for National/inactive). */
export function alertUpsertedToFeature(
  payload: AlertUpsertedPayload,
  existingFeature?: AlertPinFeature | null,
  existingDetail?: AlertDetail | null
): AlertPinFeature | null {
  if (!payload.is_active || payload.location_precision === 'National' || payload.coordinates === null) {
    return null;
  }
  return {
    type: 'Feature',
    id: payload.id,
    geometry: {
      type: 'Point',
      coordinates: payload.coordinates,
    },
    properties: {
      id: payload.id,
      pin_type: 'alert',
      source_id: payload.source_id,
      agency_en: existingFeature?.properties.agency_en ?? existingDetail?.agency_en ?? payload.source_id,
      agency_bn: existingFeature?.properties.agency_bn ?? existingDetail?.agency_bn ?? payload.source_id,
      alert_category: payload.alert_category,
      severity: payload.severity,
      urgency: payload.urgency,
      certainty: payload.certainty,
      is_high_priority: payload.is_high_priority,
      priority_tier: existingFeature?.properties.priority_tier ?? existingDetail?.priority_tier ?? 1,
      district_id: payload.district_id,
      affected_district_ids: payload.affected_district_ids,
      location_precision: payload.location_precision,
      issued_at: payload.issued_at,
      issued_at_epoch: toEpochSeconds(
        payload.issued_at,
        existingFeature?.properties.issued_at_epoch ?? existingDetail?.issued_at_epoch
      ),
      expires_at: payload.expires_at,
      headline_en: payload.headline_en,
      headline_bn: payload.headline_bn,
    },
  };
}
