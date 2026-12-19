import { canAlertsEscalate, type DataSourceStatus } from '@/config/dataStatus';
import {
  ALERT_OVERLAY_SPEC,
  type AlertCategory,
  type AlertDetail,
  type AlertOverlayFeatureCollection,
  type AlertPinFeature,
  type AlertPinProperties,
  type AlertSeverity,
  type AlertUpsertedPayload,
  type LngLat,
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
  if (typeof window === 'undefined') return null;
  try {
    // Reading `window.sessionStorage` itself can throw SecurityError when site data is blocked.
    if (typeof window.sessionStorage === 'undefined') return null;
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

export const NATIONAL_ALERT_ANCHOR: LngLat = [90.3563, 23.685];

const GOLDEN_ANGLE_RAD = 2.399963229728653;

function roundCoord(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Computes deterministic non-overlapping coordinates around `NATIONAL_ALERT_ANCHOR`
 * so multiple National alerts remain individually visible and clickable on the map.
 */
export function computeNationalAlertCoordinates(index: number, total: number): LngLat {
  if (total <= 1) {
    return NATIONAL_ALERT_ANCHOR;
  }
  const angle = index * GOLDEN_ANGLE_RAD;
  const radius = 0.055 * Math.sqrt(index + 1);
  const cosLat = Math.cos((NATIONAL_ALERT_ANCHOR[1] * Math.PI) / 180);
  const lng = NATIONAL_ALERT_ANCHOR[0] + (radius * Math.cos(angle)) / cosLat;
  const lat = NATIONAL_ALERT_ANCHOR[1] + radius * Math.sin(angle);
  return [roundCoord(lng), roundCoord(lat)];
}

/**
 * Merges localized GeoJSON alert pins with active National alerts from `alertsList`,
 * assigning deterministic central coordinates so National alerts render as map pins too.
 */
export function mergeAlertsOverlayWithNational(
  overlay: AlertOverlayFeatureCollection | null,
  alertsList: readonly AlertDetail[]
): AlertOverlayFeatureCollection | null {
  const localizedFeatures: AlertPinFeature[] = [];
  const seenIds = new Set<string>();

  if (overlay) {
    for (const f of overlay.features) {
      if (
        f.properties?.pin_type === ALERT_OVERLAY_SPEC.pin_type &&
        f.geometry?.type === 'Point' &&
        Array.isArray(f.geometry.coordinates) &&
        f.geometry.coordinates.length === 2 &&
        typeof f.geometry.coordinates[0] === 'number' &&
        Number.isFinite(f.geometry.coordinates[0]) &&
        typeof f.geometry.coordinates[1] === 'number' &&
        Number.isFinite(f.geometry.coordinates[1])
      ) {
        localizedFeatures.push(f);
        seenIds.add(f.id);
      }
    }
  }

  const nationalAlerts = sortOfficialAlerts(alertsList).filter(
    (alert) => alert.is_active && alert.location_precision === 'National' && !seenIds.has(alert.id)
  );

  const nationalFeatures: AlertPinFeature[] = nationalAlerts.map((alert, idx) => ({
    type: 'Feature',
    id: alert.id,
    geometry: {
      type: 'Point',
      coordinates: computeNationalAlertCoordinates(idx, nationalAlerts.length),
    },
    properties: {
      id: alert.id,
      pin_type: 'alert',
      source_id: alert.source_id,
      agency_en: alert.agency_en,
      agency_bn: alert.agency_bn,
      alert_category: alert.alert_category,
      severity: alert.severity,
      urgency: alert.urgency,
      certainty: alert.certainty,
      is_high_priority: alert.is_high_priority,
      priority_tier: alert.priority_tier,
      district_id: null,
      affected_district_ids: alert.affected_district_ids,
      location_precision: 'National',
      issued_at: alert.issued_at,
      issued_at_epoch: alert.issued_at_epoch,
      expires_at: alert.expires_at,
      headline_en: alert.headline_en,
      headline_bn: alert.headline_bn,
    },
  }));

  if (!overlay && nationalFeatures.length === 0) {
    return null;
  }

  const features = [...localizedFeatures, ...nationalFeatures];
  return {
    type: 'FeatureCollection',
    metadata: overlay?.metadata
      ? { ...overlay.metadata, total_count: features.length }
      : {
          overlay: 'alerts',
          timezone: 'Asia/Dhaka',
          high_priority_only: false,
          total_count: features.length,
        },
    features,
  };
}

export interface AlertOverlayFilters {
  /** Empty array = all categories enabled; non-empty = show ONLY selected categories. */
  categories: readonly AlertCategory[];
  /** Empty array = all severities enabled; non-empty = show ONLY selected severities. */
  severities: readonly AlertSeverity[];
  /** When true, show only `is_high_priority === true` alerts. */
  highPriorityOnly: boolean;
  /** When false, exclude `location_precision === 'National'` pins from the map. */
  showNational: boolean;
}

export const DEFAULT_ALERT_FILTERS: AlertOverlayFilters = {
  categories: [],
  severities: [],
  highPriorityOnly: false,
  showNational: true,
};

/** Returns true if an alert matches all active overlay filters. */
export function matchesAlertFilters(
  alert: Pick<
    AlertPinProperties,
    'alert_category' | 'severity' | 'is_high_priority' | 'location_precision'
  >,
  filters: AlertOverlayFilters
): boolean {
  if (
    filters.categories.length > 0 &&
    !filters.categories.includes(alert.alert_category)
  ) {
    return false;
  }
  if (
    filters.severities.length > 0 &&
    !filters.severities.includes(alert.severity)
  ) {
    return false;
  }
  if (filters.highPriorityOnly && !alert.is_high_priority) {
    return false;
  }
  if (!filters.showNational && alert.location_precision === 'National') {
    return false;
  }
  return true;
}

/** Filters active `AlertDetail` items against the current alert overlay filters. */
export function filterAlertsList(
  alerts: readonly AlertDetail[],
  filters: AlertOverlayFilters
): AlertDetail[] {
  return alerts.filter((a) => a.is_active && matchesAlertFilters(a, filters));
}

/** Filters GeoJSON alert pins against the current alert overlay filters. */
export function filterAlertOverlayFeatures(
  fc: AlertOverlayFeatureCollection | null,
  filters: AlertOverlayFilters
): AlertOverlayFeatureCollection | null {
  if (!fc) return null;
  const filtered = fc.features.filter((f) => matchesAlertFilters(f.properties, filters));
  if (filtered.length === fc.features.length) return fc;
  return {
    ...fc,
    metadata: {
      ...fc.metadata,
      total_count: filtered.length,
    },
    features: filtered,
  };
}

/** Counts active alerts per `AlertCategory`. */
export function countAlertsByCategory(
  alerts: readonly AlertDetail[]
): Partial<Record<AlertCategory, number>> {
  const counts: Partial<Record<AlertCategory, number>> = {};
  for (const alert of alerts) {
    if (!alert.is_active) continue;
    counts[alert.alert_category] = (counts[alert.alert_category] ?? 0) + 1;
  }
  return counts;
}

/** Returns true if any non-default alert overlay filter is active. */
export function hasActiveAlertFilters(filters: AlertOverlayFilters): boolean {
  return (
    filters.categories.length > 0 ||
    filters.severities.length > 0 ||
    filters.highPriorityOnly ||
    !filters.showNational
  );
}

const PORTAL_EVENT_URL_RE = /\/events\/([0-9a-f-]{36})$/i;

/**
 * Extracts the Developing Event UUID from an event-scoped official alert
 * (`external_id = "event:<uuid>"` or `source_url` ending in `/events/<uuid>`).
 */
export function extractEventIdFromAlert(
  alert: Pick<AlertDetail, 'external_id' | 'source_url'>
): string | null {
  if (typeof alert.external_id === 'string' && alert.external_id.startsWith('event:')) {
    const id = alert.external_id.slice('event:'.length).trim();
    return id || null;
  }
  if (typeof alert.source_url === 'string') {
    const match = PORTAL_EVENT_URL_RE.exec(alert.source_url.trim());
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

/**
 * Suppresses `CriticalAlertBanner` on `map` & `news` lenses when the escalated
 * alert belongs to the currently visible `DevelopingEventBanner` spotlight.
 */
export function shouldSuppressCriticalAlertForSpotlight(params: {
  lens: 'map' | 'food' | 'news' | 'travel';
  spotlightEventId: string | null;
  activeDevelopingEventId: string | null;
  leadAlert: Pick<AlertDetail, 'external_id' | 'source_url'> | null;
}): boolean {
  if (params.lens === 'food' || params.lens === 'travel') return false;
  if (!params.spotlightEventId || params.activeDevelopingEventId !== null || !params.leadAlert) {
    return false;
  }
  return extractEventIdFromAlert(params.leadAlert) === params.spotlightEventId;
}
