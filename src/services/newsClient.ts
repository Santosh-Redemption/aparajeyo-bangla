'use client';

import {
  createNewsService,
  getNewsApiBaseUrl,
  getNewsPortalBaseUrl,
  getPortalAlertsUrl,
  getPortalClusterUrl,
  getPortalEventUrl,
  isAlertsUnsupportedError,
  NewsApiError,
  type NewsService,
} from '@/features/news';

export {
  getNewsApiBaseUrl,
  getNewsPortalBaseUrl,
  getPortalAlertsUrl,
  getPortalClusterUrl,
  getPortalEventUrl,
  isAlertsUnsupportedError,
};

type StaleListener = (info: { url: string; error: NewsApiError }) => void;

const staleListeners = new Set<StaleListener>();

export function subscribeNewsStale(listener: StaleListener): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

let singleton: NewsService | null = null;
let singletonBaseUrl: string | null = null;

/**
 * Single browser-tab NewsService instance owning its ETag & stale-if-error cache.
 * Returns `null` gracefully when `NEXT_PUBLIC_NEWS_API_BASE_URL` is unset.
 */
export function getNewsService(): NewsService | null {
  const baseUrl = getNewsApiBaseUrl();
  if (!baseUrl) return null;

  if (!singleton || singletonBaseUrl !== baseUrl) {
    singletonBaseUrl = baseUrl;
    singleton = createNewsService({
      baseUrl,
      onStale: ({ url, error }) => {
        for (const listener of staleListeners) {
          listener({ url, error });
        }
      },
    });
  }
  return singleton;
}

export function isNewsApiError(err: unknown): err is NewsApiError {
  return err instanceof NewsApiError;
}
