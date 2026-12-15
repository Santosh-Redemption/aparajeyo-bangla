'use client';

import {
  createTravelService,
  getTravelApiBaseUrl,
  TravelServiceError,
  type TravelClientErrorCode,
  type TravelService,
} from '@/features/travel';

type TravelStaleListener = (info: { key: string; code: TravelClientErrorCode }) => void;

const staleListeners = new Set<TravelStaleListener>();

export function subscribeTravelStale(listener: TravelStaleListener): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

let singleton: TravelService | null = null;

/**
 * Single browser-tab TravelService instance owning its 64-entry ETag & stale-if-error cache.
 */
export function getTravelService(): TravelService {
  if (!singleton) {
    const envBaseUrl = process.env.NEXT_PUBLIC_TRAVEL_API_BASE_URL?.trim();
    const baseUrl = envBaseUrl
      ? envBaseUrl.replace(/\/+$/, '')
      : process.env.NEXT_PUBLIC_E2E === '1'
        ? 'http://127.0.0.1:8004'
        : getTravelApiBaseUrl();

    singleton = createTravelService({
      baseUrl,
      onStaleFallback: ({ key, error }) => {
        for (const listener of staleListeners) {
          listener({ key, code: error.code });
        }
      },
    });
  }
  return singleton;
}

export function isTravelServiceError(err: unknown): err is TravelServiceError {
  return err instanceof TravelServiceError;
}
