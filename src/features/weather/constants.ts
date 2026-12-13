import type { WeatherMetric } from "./contract/enums";

export const WEATHER_OVERLAY_SPEC = {
  id: "weather",
  defaultDevPort: 8004,
  defaultMetric: "rain" as WeatherMetric,
} as const;

/**
 * Reads `NEXT_PUBLIC_WEATHER_API_BASE_URL` without a trailing slash, or `null` when unset/empty.
 * Returning `null` when unset lets `weatherService` switch cleanly to the 64-district static mock.
 */
export function resolveWeatherApiBaseUrl(
  env?: Readonly<Record<string, string | undefined>>,
): string | null {
  const raw =
    env !== undefined
      ? env.NEXT_PUBLIC_WEATHER_API_BASE_URL
      : typeof process !== "undefined"
        ? process.env.NEXT_PUBLIC_WEATHER_API_BASE_URL
        : undefined;
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length === 0) return null;
  return trimmed.replace(/\/+$/, "");
}

/** Builds a Map deep-link URL (`/?overlay=weather&metric=rain|comfort` with optional `district`). */
export function getWeatherDeepLink(params?: {
  readonly metric?: WeatherMetric;
  readonly districtId?: string | null;
}): string {
  const query = new URLSearchParams({
    overlay: WEATHER_OVERLAY_SPEC.id,
    metric: params?.metric ?? WEATHER_OVERLAY_SPEC.defaultMetric,
  });
  if (params?.districtId) {
    query.set("district", params.districtId);
  }
  return `/?${query.toString()}`;
}
