import type {
  ApiErrorResponse,
  ClusterRemovedPayload,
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
  | 'CLUSTER_NOT_FOUND'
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

export interface NewsStreamCallbacks {
  channels?: string[];
  onUpserted?: (feature: NewsPinFeature) => void;
  onNationalUpserted?: (detail: NewsPinDetail) => void;
  onRemoved?: (payload: ClusterRemovedPayload) => void;
  onStatusChange?: (connected: boolean) => void;
  onError?: (err: Event) => void;
}

/**
 * Resolves `NEXT_PUBLIC_NEWS_API_BASE_URL` without a trailing slash.
 * Returns `null` gracefully when unset so the app can fall back to legacy data.
 */
export function getNewsApiBaseUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_NEWS_API_BASE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, '');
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

    /**
     * Subscribes to Product A's SSE push stream (`/api/v1/events/stream`).
     * Returns a cleanup function that closes the EventSource.
     */
    connectStream({
      channels = ['news:breaking'],
      onUpserted,
      onNationalUpserted,
      onRemoved,
      onStatusChange,
      onError,
    }: NewsStreamCallbacks): () => void {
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

      const handleClusterUpserted = (evt: MessageEvent<string>) => {
        const parsed = safeParseJson<NewsPinFeature>(evt.data);
        if (parsed && parsed.type === 'Feature') {
          onUpserted?.(parsed);
        }
      };

      const handleNationalUpserted = (evt: MessageEvent<string>) => {
        const parsed = safeParseJson<NewsPinDetail>(evt.data);
        if (parsed && typeof parsed.id === 'string') {
          onNationalUpserted?.(parsed);
        }
      };

      const handleClusterRemoved = (evt: MessageEvent<string>) => {
        const parsed = safeParseJson<ClusterRemovedPayload>(evt.data);
        if (parsed && typeof parsed.id === 'string') {
          onRemoved?.(parsed);
        }
      };

      es.addEventListener('open', handleOpen);
      es.addEventListener('error', handleError);
      es.addEventListener('cluster_upserted', handleClusterUpserted as EventListener);
      es.addEventListener('national_cluster_upserted', handleNationalUpserted as EventListener);
      es.addEventListener('cluster_removed', handleClusterRemoved as EventListener);

      return () => {
        es.removeEventListener('open', handleOpen);
        es.removeEventListener('error', handleError);
        es.removeEventListener('cluster_upserted', handleClusterUpserted as EventListener);
        es.removeEventListener('national_cluster_upserted', handleNationalUpserted as EventListener);
        es.removeEventListener('cluster_removed', handleClusterRemoved as EventListener);
        es.close();
        onStatusChange?.(false);
      };
    },
  };
}

export type NewsService = ReturnType<typeof createNewsService>;
