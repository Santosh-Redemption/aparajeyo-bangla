'use client';

import {
  createWeatherService,
  resolveWeatherApiBaseUrl,
  WeatherApiError,
  type WeatherClientErrorCode,
  type WeatherFallbackEvent,
  type WeatherService,
} from '@/features/weather';

export { resolveWeatherApiBaseUrl };

type StaleListener = (info: { url: string; code: WeatherClientErrorCode; error: WeatherApiError }) => void;
type FallbackListener = (event: WeatherFallbackEvent) => void;

const staleListeners = new Set<StaleListener>();
const fallbackListeners = new Set<FallbackListener>();

export function subscribeWeatherStale(listener: StaleListener): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

export function subscribeWeatherFallback(listener: FallbackListener): () => void {
  fallbackListeners.add(listener);
  return () => {
    fallbackListeners.delete(listener);
  };
}

let singleton: WeatherService | null = null;
let singletonKey: string | undefined = undefined;

/**
 * Single browser-tab WeatherService instance owning its 64-LRU ETag & stale-if-error cache.
 * Outside production, falls back to the 64-district deterministic mock when
 * `NEXT_PUBLIC_WEATHER_API_BASE_URL` is unset or unreachable. Production never invents a forecast:
 * it serves a cached one if it has it, and otherwise fails.
 */
export function getWeatherService(): WeatherService {
  const baseUrl = resolveWeatherApiBaseUrl();
  const allowMockFallback = process.env.NODE_ENV !== 'production';
  const key = `${allowMockFallback}|${baseUrl ?? ''}`;
  if (!singleton || singletonKey !== key) {
    singletonKey = key;
    singleton = createWeatherService({
      baseUrl,
      allowMockFallback,
      onStale: ({ url, error }) => {
        for (const listener of staleListeners) {
          listener({ url, code: error.code, error });
        }
      },
      onFallback: (event) => {
        for (const listener of fallbackListeners) {
          listener(event);
        }
      },
    });
  }
  return singleton;
}

export function isWeatherApiError(err: unknown): err is WeatherApiError {
  return err instanceof WeatherApiError;
}
