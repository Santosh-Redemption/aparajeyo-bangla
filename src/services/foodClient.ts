'use client';

import {
  createFoodService,
  getFoodApiBaseUrl,
  FoodApiError,
  type FoodService,
  type FoodClientErrorCode,
} from '@/features/food';

type StaleListener = (info: { url: string; code: FoodClientErrorCode }) => void;

const staleListeners = new Set<StaleListener>();

export function subscribeFoodStale(listener: StaleListener): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

let singleton: FoodService | null = null;

/**
 * Single browser-tab FoodService instance owning its ETag & stale-if-error cache.
 */
export function getFoodService(): FoodService {
  if (!singleton) {
    singleton = createFoodService({
      baseUrl: getFoodApiBaseUrl(),
      onStale: ({ url, error }) => {
        for (const listener of staleListeners) {
          listener({ url, code: error.code });
        }
      },
    });
  }
  return singleton;
}

export function isFoodApiError(err: unknown): err is FoodApiError {
  return err instanceof FoodApiError;
}
