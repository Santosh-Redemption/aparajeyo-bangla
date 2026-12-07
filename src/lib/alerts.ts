import { canAlertsEscalate, type DataSourceStatus } from '@/config/dataStatus';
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
