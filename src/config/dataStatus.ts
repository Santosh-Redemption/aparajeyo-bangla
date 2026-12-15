import { getNewsApiBaseUrl } from '@/features/news';

export type DataSourceStatus = 'live' | 'sample' | 'hidden';

export type DataSourceKey =
  | 'alerts'
  | 'news'
  | 'food'
  | 'districtFacts'
  | 'travel'
  | 'weather';

export type DataStatusMap = Record<DataSourceKey, DataSourceStatus>;

/**
 * Per-source truthfulness configuration initialized from `docs/map-ui-v2/BASELINE.md §5`:
 * - `food` is backed by the live Food API.
 * - `alerts`, `news`, and `districtFacts` are currently served from `src/data/mockData.ts`,
 *   so they are tagged `'sample'` (shown with a "Sample data" badge and never escalated).
 */
export const DATA_STATUS: Readonly<DataStatusMap> = {
  alerts: 'hidden',
  news: 'sample',
  food: 'live',
  districtFacts: 'sample',
  travel: 'live',
  weather: 'live',
};

const ALLOW_E2E_STATUS_OVERRIDE =
  process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_E2E === '1';

function parseDataStatus(raw: string | null | undefined): DataSourceStatus | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'live' || v === 'sample' || v === 'hidden') return v;
  return null;
}

/**
 * Returns the configured status for a data source.
 * In dev/E2E builds (`NEXT_PUBLIC_E2E=1`), `?alertsStatus=live|sample|hidden`
 * allows tests to exercise live-critical alert fixtures without affecting production.
 */
export function getDataStatus(
  source: DataSourceKey,
  override?: Partial<DataStatusMap>,
  search?: string | null
): DataSourceStatus {
  if (override?.[source]) {
    return override[source];
  }

  if (
    ALLOW_E2E_STATUS_OVERRIDE &&
    (source === 'alerts' || source === 'weather' || source === 'travel')
  ) {
    const query =
      search !== undefined
        ? search
        : typeof window !== 'undefined'
          ? window.location.search
          : null;
    if (query) {
      try {
        const paramName =
          source === 'alerts'
            ? 'alertsStatus'
            : source === 'weather'
              ? 'weatherStatus'
              : 'travelStatus';
        const parsed = parseDataStatus(new URLSearchParams(query).get(paramName));
        if (parsed) return parsed;
      } catch {
        // Ignore malformed query string
      }
    }
  }

  if ((source === 'news' || source === 'alerts') && getNewsApiBaseUrl() !== null) {
    return 'live';
  }

  return DATA_STATUS[source];
}

export function isSampleSource(
  source: DataSourceKey,
  override?: Partial<DataStatusMap>,
  search?: string | null
): boolean {
  return getDataStatus(source, override, search) === 'sample';
}

export function isHiddenSource(
  source: DataSourceKey,
  override?: Partial<DataStatusMap>,
  search?: string | null
): boolean {
  return getDataStatus(source, override, search) === 'hidden';
}

/** Only `'live'` alert sources may escalate (SPEC.md §2.4). `'sample'` data never escalates. */
export function canAlertsEscalate(status: DataSourceStatus): boolean {
  return status === 'live';
}
