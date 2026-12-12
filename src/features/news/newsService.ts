import type {
  AlertCategory,
  AlertDetail,
  AlertExpiredPayload,
  AlertListResponse,
  AlertOverlayFeatureCollection,
  AlertSeverity,
  AlertUpsertedPayload,
  ApiErrorResponse,
  ClusterRemovedPayload,
  DevelopingEventDetail,
  DevelopingEventListResponse,
  DevelopingEventRetiredPayload,
  DevelopingEventSummary,
  NewsClusterListResponse,
  NewsDaySliceFeatureCollection,
  NewsPinDetail,
  NewsPinFeature,
} from './contract/types';
import { isValidBstDate } from './bst';

export type NewsFetch = (request: Request) => Response | Promise<Response>;

export type NewsClientErrorCode =
  | 'INVALID_DATE'
  | 'INVALID_ID'
  | 'INVALID_PARAMETER'
  | 'CLUSTER_NOT_FOUND'
  | 'ALERT_NOT_FOUND'
  | 'EVENT_NOT_FOUND'
  | 'INTERNAL_ERROR'
  | 'UPSTREAM_UNAVAILABLE';

export class NewsApiError extends Error {
  readonly status: number;
  readonly code: NewsClientErrorCode | string;

  constructor(status: number, code: NewsClientErrorCode | string, message: string) {
    super(message);
    this.name = 'NewsApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Returns true when an error indicates the connected News API does not yet
 * implement Contract v2.2 Official Alerts endpoints (e.g. pre-v2.2 400/404).
 */
export function isAlertsUnsupportedError(err: unknown): boolean {
  return (
    err instanceof NewsApiError &&
    (err.status === 404 ||
      (err.status === 400 && err.code === 'INVALID_PARAMETER'))
  );
}

export interface NewsServiceDeps {
  baseUrl: string;
  fetch?: NewsFetch;
  /** Maximum ETag entries kept in memory per service instance. */
  cacheCapacity?: number;
  /** Request timeout in milliseconds. */
  timeoutMs?: number;
  /** Invoked when stale cached data is returned due to upstream failure. */
  onStale?: (stale: { url: string; error: NewsApiError }) => void;
}

export type NewsStreamChannel =
  | 'news:breaking'
  | 'events:developing'
  | 'alerts:high'
  | 'alerts:all'
  | `district:${string}`;

export interface NewsStreamCallbacks {
  channels?: readonly (NewsStreamChannel | string)[];
  onUpserted?: (feature: NewsPinFeature) => void;
  onNationalUpserted?: (detail: NewsPinDetail) => void;
  onRemoved?: (payload: ClusterRemovedPayload) => void;
  onAlertUpserted?: (payload: AlertUpsertedPayload) => void;
  onAlertExpired?: (payload: AlertExpiredPayload) => void;
  onDevelopingEventUpserted?: (summary: DevelopingEventSummary) => void;
  onDevelopingEventRetired?: (payload: DevelopingEventRetiredPayload) => void;
  onStatusChange?: (connected: boolean) => void;
  onError?: (err: Event) => void;
}

export interface AlertsOverlayOptions {
  highPriorityOnly?: boolean;
  districtId?: string;
  category?: AlertCategory;
  severity?: AlertSeverity;
}

export interface AlertsListOptions {
  highPriorityOnly?: boolean;
  districtId?: string;
  category?: AlertCategory;
  severity?: AlertSeverity;
  limit?: number;
}

export const DEFAULT_NEWS_PORTAL_BASE_URL = 'https://news.aparajeyo.com';

/**
 * Resolves `NEXT_PUBLIC_NEWS_API_BASE_URL` without a trailing slash.
 * Returns `null` gracefully when unset so the app can fall back to legacy data.
 */
export function getNewsApiBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_NEWS_API_BASE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, '');
}

/**
 * Resolves `NEXT_PUBLIC_NEWS_PORTAL_BASE_URL` without a trailing slash,
 * falling back cleanly to `DEFAULT_NEWS_PORTAL_BASE_URL` when unset.
 */
export function getNewsPortalBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_NEWS_PORTAL_BASE_URL?.trim();
  if (!raw) return DEFAULT_NEWS_PORTAL_BASE_URL;
  return raw.replace(/\/+$/, '');
}

/** Canonical News Portal Official Alerts directory URL (`{NEWS_PORTAL_BASE_URL}/alerts`). */
export function getPortalAlertsUrl(): string {
  return `${getNewsPortalBaseUrl()}/alerts`;
}

/** Canonical News Portal cluster page URL (`{NEWS_PORTAL_BASE_URL}/cluster/:id`). */
export function getPortalClusterUrl(id: string): string {
  return `${getNewsPortalBaseUrl()}/cluster/${encodeURIComponent(id)}`;
}

/** Canonical News Portal developing event dossier URL (`{NEWS_PORTAL_BASE_URL}/events/:id`). */
export function getPortalEventUrl(id: string): string {
  return `${getNewsPortalBaseUrl()}/events/${encodeURIComponent(id)}`;
}

const BODILESS_STATUSES: ReadonlySet<number> = new Set([101, 103, 204, 205, 304]);

async function toApiError(res: Response): Promise<NewsApiError> {
  const body = (await res.json().catch(() => undefined)) as Partial<ApiErrorResponse> | undefined;
  const code = body?.error?.code;
  const message = body?.error?.message;
  if (typeof code === 'string' && typeof message === 'string') {
    return new NewsApiError(res.status, code, message);
  }
  return new NewsApiError(
    res.status,
    'INTERNAL_ERROR',
    `News API request failed with HTTP ${res.status}.`
  );
}

function unavailable(err: unknown): NewsApiError {
  const reason = err instanceof Error ? err.message : String(err);
  return new NewsApiError(0, 'UPSTREAM_UNAVAILABLE', `News API request failed: ${reason}`);
}

async function exchange(send: NewsFetch, request: Request): Promise<Response> {
  const res = await send(request);
  const body = BODILESS_STATUSES.has(res.status) ? null : await res.arrayBuffer();
  return new Response(body, { status: res.status, headers: res.headers });
}

interface CacheEntry {
  etag: string;
  body: string;
}

function answerWith(entry: CacheEntry): Response {
  return new Response(entry.body, {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function withEtagCache(
  send: NewsFetch,
  capacity: number,
  timeoutMs: number,
  onStale?: NewsServiceDeps['onStale']
): (request: Request) => Promise<Response> {
  const entries = new Map<string, CacheEntry>();

  function store(url: string, entry: CacheEntry) {
    entries.delete(url);
    entries.set(url, entry);
    for (const oldest of entries.keys()) {
      if (entries.size <= capacity) break;
      entries.delete(oldest);
    }
  }

  async function remember(url: string, res: Response): Promise<Response> {
    const etag = res.headers.get('ETag');
    if (res.status !== 200 || !etag) {
      if (res.status >= 400 && res.status < 500) {
        entries.delete(url);
      }
      return res;
    }
    const body = await res.text();
    store(url, { etag, body });
    return new Response(body, { status: res.status, headers: res.headers });
  }

  async function staleOrThrow(
    url: string,
    entry: CacheEntry | undefined,
    failure: Response | NewsApiError
  ): Promise<Response> {
    if (!entry) {
      if (failure instanceof Response) return failure;
      throw failure;
    }
    const err = failure instanceof Response ? await toApiError(failure) : failure;
    onStale?.({ url, error: err });
    return answerWith(entry);
  }

  return async (request: Request) => {
    const { url } = request;
    const entry = entries.get(url);
    if (entry) {
      request.headers.set('If-None-Match', entry.etag);
    }

    const sendWithTimeout = async (req: Request) => {
      const signal = AbortSignal.timeout(timeoutMs);
      return exchange(send, new Request(req, { signal }));
    };

    let res: Response;
    try {
      res = await sendWithTimeout(request);
    } catch (err) {
      return staleOrThrow(url, entry, err instanceof NewsApiError ? err : unavailable(err));
    }

    if (res.status >= 500) {
      return staleOrThrow(url, entry, res);
    }

    if (res.status !== 304) {
      return remember(url, res);
    }

    if (entry) {
      store(url, entry);
      return answerWith(entry);
    }

    const retry = new Request(request);
    retry.headers.delete('If-None-Match');
    return remember(url, await sendWithTimeout(retry));
  };
}

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

const STREAM_EVENT_TYPES = [
  'cluster_upserted',
  'national_cluster_upserted',
  'cluster_removed',
  'alert_upserted',
  'alert_expired',
  'developing_event_upserted',
  'developing_event_retired',
] as const;

/**
 * Parses a single Contract v2.2 SSE event payload and dispatches the matching callback.
 * Returns `true` when the payload matched a known event schema and was dispatched.
 */
export function dispatchNewsStreamEvent(
  eventType: string,
  rawData: string,
  callbacks: NewsStreamCallbacks
): boolean {
  switch (eventType) {
    case 'cluster_upserted': {
      const parsed = safeParseJson<NewsPinFeature>(rawData);
      if (parsed && parsed.type === 'Feature' && typeof parsed.id === 'string') {
        callbacks.onUpserted?.(parsed);
        return true;
      }
      return false;
    }
    case 'national_cluster_upserted': {
      const parsed = safeParseJson<NewsPinDetail>(rawData);
      if (parsed && typeof parsed.id === 'string') {
        callbacks.onNationalUpserted?.(parsed);
        return true;
      }
      return false;
    }
    case 'cluster_removed': {
      const parsed = safeParseJson<ClusterRemovedPayload>(rawData);
      if (parsed && typeof parsed.id === 'string') {
        callbacks.onRemoved?.(parsed);
        return true;
      }
      return false;
    }
    case 'alert_upserted': {
      const parsed = safeParseJson<AlertUpsertedPayload>(rawData);
      if (parsed && typeof parsed.id === 'string') {
        callbacks.onAlertUpserted?.(parsed);
        return true;
      }
      return false;
    }
    case 'alert_expired': {
      const parsed = safeParseJson<AlertExpiredPayload>(rawData);
      if (parsed && typeof parsed.id === 'string') {
        callbacks.onAlertExpired?.(parsed);
        return true;
      }
      return false;
    }
    case 'developing_event_upserted': {
      const parsed = safeParseJson<DevelopingEventSummary>(rawData);
      if (parsed && typeof parsed.id === 'string') {
        callbacks.onDevelopingEventUpserted?.(parsed);
        return true;
      }
      return false;
    }
    case 'developing_event_retired': {
      const parsed = safeParseJson<DevelopingEventRetiredPayload>(rawData);
      if (parsed && typeof parsed.id === 'string') {
        callbacks.onDevelopingEventRetired?.(parsed);
        return true;
      }
      return false;
    }
    default:
      return false;
  }
}

function appendAlertFilterParams(
  params: URLSearchParams,
  opts?: AlertsOverlayOptions | AlertsListOptions
): void {
  if (!opts) return;
  if (opts.highPriorityOnly !== undefined) {
    params.set('high_priority_only', String(opts.highPriorityOnly));
  }
  if (opts.districtId) params.set('district_id', opts.districtId);
  if (opts.category) params.set('category', opts.category);
  if (opts.severity) params.set('severity', opts.severity);
}

export function createNewsService({
  baseUrl,
  fetch: send = (request) => fetch(request),
  cacheCapacity = 64,
  timeoutMs = 8000,
  onStale,
}: NewsServiceDeps) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const cachedSend = withEtagCache(send, cacheCapacity, timeoutMs, onStale);

  async function getJson<T>(url: string): Promise<T> {
    const request = new Request(url, { method: 'GET', cache: 'no-store' });
    const res = await cachedSend(request);
    if (!res.ok) {
      throw await toApiError(res);
    }
    return (await res.json()) as T;
  }

  return {
    /** Full-day GeoJSON pin slice (`GET /api/v1/pins?overlay=news&date=YYYY-MM-DD&mode=day_slice`). */
    async getDaySlice(
      date: string,
      opts?: { districtId?: string; travelAlertsOnly?: boolean }
    ): Promise<NewsDaySliceFeatureCollection> {
      if (!isValidBstDate(date)) {
        throw new NewsApiError(400, 'INVALID_DATE', `Invalid BST date: ${date}`);
      }
      const params = new URLSearchParams({
        overlay: 'news',
        date,
        mode: 'day_slice',
      });
      if (opts?.districtId) params.set('district_id', opts.districtId);
      if (opts?.travelAlertsOnly) params.set('travel_alerts_only', 'true');
      return getJson<NewsDaySliceFeatureCollection>(
        `${normalizedBase}/api/v1/pins?${params.toString()}`
      );
    },

    /** Rich Pin Card detail (`GET /api/v1/pins/news/:id`). */
    async getPinDetail(id: string): Promise<NewsPinDetail> {
      return getJson<NewsPinDetail>(
        `${normalizedBase}/api/v1/pins/news/${encodeURIComponent(id)}`
      );
    },

    /** National non-localized clusters (`GET /api/v1/news/clusters?precision=National&date=YYYY-MM-DD`). */
    async getNationalClusters(
      date: string,
      opts?: { limit?: number; cursor?: string }
    ): Promise<NewsClusterListResponse> {
      if (!isValidBstDate(date)) {
        throw new NewsApiError(400, 'INVALID_DATE', `Invalid BST date: ${date}`);
      }
      const params = new URLSearchParams({
        precision: 'National',
        date,
      });
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      if (opts?.cursor) params.set('cursor', opts.cursor);
      return getJson<NewsClusterListResponse>(
        `${normalizedBase}/api/v1/news/clusters?${params.toString()}`
      );
    },

    /** GeoJSON Official Public-Safety Alerts map overlay (`GET /api/v1/pins?overlay=alerts&mode=day_slice`). */
    async getAlertsOverlay(
      opts?: AlertsOverlayOptions
    ): Promise<AlertOverlayFeatureCollection> {
      const params = new URLSearchParams({
        overlay: 'alerts',
        mode: 'day_slice',
      });
      appendAlertFilterParams(params, opts);
      return getJson<AlertOverlayFeatureCollection>(
        `${normalizedBase}/api/v1/pins?${params.toString()}`
      );
    },

    /** Active Official Public-Safety Alerts list including National alerts (`GET /api/v1/alerts`). */
    async getAlertsList(opts?: AlertsListOptions): Promise<AlertListResponse> {
      const params = new URLSearchParams();
      appendAlertFilterParams(params, opts);
      if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
      const qs = params.toString();
      return getJson<AlertListResponse>(
        `${normalizedBase}/api/v1/alerts${qs ? `?${qs}` : ''}`
      );
    },

    /** Single Official Public-Safety Alert detail (`GET /api/v1/alerts/:id`). */
    async getAlertDetail(id: string): Promise<AlertDetail> {
      return getJson<AlertDetail>(
        `${normalizedBase}/api/v1/alerts/${encodeURIComponent(id)}`
      );
    },

    /** Active & Spotlight Developing Events list (`GET /api/v1/news/events`). */
    async getDevelopingEvents(opts?: {
      includeRecent?: boolean;
      limit?: number;
    }): Promise<DevelopingEventListResponse> {
      const params = new URLSearchParams();
      if (opts?.includeRecent !== undefined) {
        params.set('include_recent', String(opts.includeRecent));
      }
      if (opts?.limit !== undefined) {
        params.set('limit', String(opts.limit));
      }
      const qs = params.toString();
      return getJson<DevelopingEventListResponse>(
        `${normalizedBase}/api/v1/news/events${qs ? `?${qs}` : ''}`
      );
    },

    /** Full Developing Event timeline detail (`GET /api/v1/news/events/:id`). */
    async getDevelopingEventDetail(eventId: string): Promise<DevelopingEventDetail> {
      return getJson<DevelopingEventDetail>(
        `${normalizedBase}/api/v1/news/events/${encodeURIComponent(eventId)}`
      );
    },

    /**
     * Subscribes to Product A's SSE push stream (`/api/v1/events/stream`).
     * Supports `news:breaking`, `district:{BBS_PCODE}`, `alerts:high`, and `alerts:all`.
     * Returns a cleanup function that closes the EventSource.
     */
    connectStream(callbacks: NewsStreamCallbacks): () => void {
      const {
        channels = ['news:breaking'],
        onStatusChange,
        onError,
      } = callbacks;
      if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
        return () => {};
      }
      const params = new URLSearchParams({
        channels: channels.join(','),
      });
      const es = new EventSource(`${normalizedBase}/api/v1/events/stream?${params.toString()}`);

      const handleOpen = () => {
        onStatusChange?.(true);
      };

      const handleError = (evt: Event) => {
        onStatusChange?.(false);
        onError?.(evt);
      };

      const listeners = STREAM_EVENT_TYPES.map((eventType) => {
        const handler = ((evt: MessageEvent<string>) => {
          dispatchNewsStreamEvent(eventType, evt.data, callbacks);
        }) as EventListener;
        es.addEventListener(eventType, handler);
        return { eventType, handler };
      });

      es.addEventListener('open', handleOpen);
      es.addEventListener('error', handleError);

      return () => {
        es.removeEventListener('open', handleOpen);
        es.removeEventListener('error', handleError);
        for (const { eventType, handler } of listeners) {
          es.removeEventListener(eventType, handler);
        }
        es.close();
        onStatusChange?.(false);
      };
    },
  };
}

export type NewsService = ReturnType<typeof createNewsService>;
