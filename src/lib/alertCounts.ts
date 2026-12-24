import { formatCappedCount, formatNumber } from '@/i18n/map';
import type { Language } from '@/types';

/** The most alerts one list request returns. A full page means there may be more. */
export const ALERTS_FETCH_LIMIT = 100;

export function isAlertListTruncated(loaded: number, totalCount: number | undefined): boolean {
  // More than the cap can only come from a server that ignored it, and then the list is whole
  return loaded === ALERTS_FETCH_LIMIT || (totalCount ?? 0) > loaded;
}

export interface AlertCount {
  count: number;
  /** `count` is a floor, written with a "+". */
  capped: boolean;
}

/** The one active-alert number for the bell, the Layers menu and the filter strip. */
export function countActiveAlerts(
  alerts: readonly { is_active: boolean }[],
  status: { unsupported: boolean; truncated?: boolean; reportedTotal?: number | null }
): AlertCount {
  if (status.unsupported) return { count: 0, capped: false };
  const listed = alerts.filter((a) => a.is_active).length;
  const total = status.reportedTotal ?? 0;
  if (status.truncated && total > listed) return { count: total, capped: false };
  return { count: listed, capped: Boolean(status.truncated) };
}

export function formatAlertCount(count: number, capped: boolean, language: Language): string {
  return formatCappedCount(count, capped, language);
}

/** The number with its unit, so it is never taken for a count of districts. */
export function formatAlertCountLabel(count: number, capped: boolean, language: Language): string {
  const n = formatAlertCount(count, capped, language);
  if (language === 'bn') return `${n} সতর্কতা`;
  return `${n} ${count === 1 && !capped ? 'alert' : 'alerts'}`;
}

export function formatDistrictCountLabel(count: number, language: Language): string {
  const n = formatNumber(count, language);
  if (language === 'bn') return `${n} জেলা`;
  return `${n} ${count === 1 ? 'district' : 'districts'}`;
}
