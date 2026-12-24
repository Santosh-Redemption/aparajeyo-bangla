import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import type { WeatherUiMetric } from '@/lib/weatherUi';
import type { Theme } from '@/types';
import { DARK_CANVAS } from './darkCanvas';
import { LIGHT_CANVAS } from './lightCanvas';
import type { MapLayerContext } from './types';

export const WEATHER_LAYER_IDS = [
  'weather-districts-fill',
  'weather-districts-outline',
] as const;

export interface WeatherScaleStop {
  readonly value: number;
  readonly color: string;
  readonly labelEn: string;
  readonly labelBn: string;
}

export const WEATHER_RAIN_SCALE: Record<Theme, readonly WeatherScaleStop[]> = {
  light: [
    { value: 0, color: '#e2e8f0', labelEn: '0 mm', labelBn: '০ মিমি' },
    { value: 0.2, color: '#bae6fd', labelEn: '0.2 mm', labelBn: '০.২ মিমি' },
    { value: 2.5, color: '#38bdf8', labelEn: '2.5 mm', labelBn: '২.৫ মিমি' },
    { value: 7.5, color: '#0284c7', labelEn: '7.5 mm', labelBn: '৭.৫ মিমি' },
    { value: 15, color: '#1d4ed8', labelEn: '15 mm', labelBn: '১৫ মিমি' },
    { value: 30, color: '#1e3a8a', labelEn: '30+ mm', labelBn: '৩০+ মিমি' },
  ],
  dark: [
    { value: 0, color: '#1e293b', labelEn: '0 mm', labelBn: '০ মিমি' },
    { value: 0.2, color: '#0c4a6e', labelEn: '0.2 mm', labelBn: '০.২ মিমি' },
    { value: 2.5, color: '#0369a1', labelEn: '2.5 mm', labelBn: '২.৫ মিমি' },
    { value: 7.5, color: '#0ea5e9', labelEn: '7.5 mm', labelBn: '৭.৫ মিমি' },
    { value: 15, color: '#7dd3fc', labelEn: '15 mm', labelBn: '১৫ মিমি' },
    { value: 30, color: '#e0f2fe', labelEn: '30+ mm', labelBn: '৩০+ মিমি' },
  ],
};

export const WEATHER_TEMP_SCALE: Record<Theme, readonly WeatherScaleStop[]> = {
  light: [
    { value: 12, color: '#0d9488', labelEn: '≤12°C', labelBn: '≤১২°সে' },
    { value: 18, color: '#2dd4bf', labelEn: '18°C', labelBn: '১৮°সে' },
    { value: 25, color: '#cbd5e1', labelEn: '25°C', labelBn: '২৫°সে' },
    { value: 32, color: '#f59e0b', labelEn: '32°C', labelBn: '৩২°সে' },
    { value: 38, color: '#ea580c', labelEn: '38°C', labelBn: '৩৮°সে' },
    { value: 42, color: '#b91c1c', labelEn: '42°C+', labelBn: '৪২°সে+' },
  ],
  dark: [
    { value: 12, color: '#14b8a6', labelEn: '≤12°C', labelBn: '≤১২°সে' },
    { value: 18, color: '#0d9488', labelEn: '18°C', labelBn: '১৮°সে' },
    { value: 25, color: '#475569', labelEn: '25°C', labelBn: '২৫°সে' },
    { value: 32, color: '#d97706', labelEn: '32°C', labelBn: '৩২°সে' },
    { value: 38, color: '#ea580c', labelEn: '38°C', labelBn: '৩৮°সে' },
    { value: 42, color: '#dc2626', labelEn: '42°C+', labelBn: '৪২°সে+' },
  ],
};

export function buildWeatherFillColorExpression(
  metric: WeatherUiMetric,
  theme: Theme
): ExpressionSpecification {
  if (metric === 'temp') {
    const stops = WEATHER_TEMP_SCALE[theme];
    const stopPairs: Array<number | string> = [];
    for (const stop of stops) {
      stopPairs.push(stop.value, stop.color);
    }
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['feature-state', 'apparentC'], 25],
      ...stopPairs,
    ] as unknown as ExpressionSpecification;
  }

  const stops = WEATHER_RAIN_SCALE[theme];
  const stopPairs: Array<number | string> = [];
  for (const stop of stops) {
    stopPairs.push(stop.value, stop.color);
  }
  return [
    'interpolate',
    ['linear'],
    ['coalesce', ['feature-state', 'precipMm'], 0],
    ...stopPairs,
  ] as unknown as ExpressionSpecification;
}

export function buildWeatherFillOpacityExpression(
  metric: WeatherUiMetric,
  theme: Theme
): ExpressionSpecification {
  const isDark = theme === 'dark';
  if (metric === 'temp') {
    return [
      'case',
      ['boolean', ['feature-state', 'weatherReady'], false],
      isDark ? 0.66 : 0.7,
      0,
    ] as unknown as ExpressionSpecification;
  }

  // Rain ramp: calm paper/slate wash when dry (0 mm) ramping smoothly into opaque sky/cobalt rain fills
  return [
    'case',
    ['boolean', ['feature-state', 'weatherReady'], false],
    [
      'interpolate',
      ['linear'],
      ['coalesce', ['feature-state', 'precipMm'], 0],
      0,
      isDark ? 0.22 : 0.2,
      0.2,
      isDark ? 0.56 : 0.58,
      5,
      isDark ? 0.74 : 0.76,
      20,
      isDark ? 0.84 : 0.86,
    ],
    0,
  ] as unknown as ExpressionSpecification;
}

export function getWeatherOutlineColor(theme: Theme): string {
  return theme === 'dark' ? `${DARK_CANVAS.border}66` : `${LIGHT_CANVAS.border}66`;
}

/**
 * Pure MapLibre GL v6 choropleth layer specs for the 64 Bangladesh districts,
 * driven strictly by `map.setFeatureState()` on `'bangladesh-districts'`.
 */
export function buildWeatherLayers(ctx: MapLayerContext): LayerSpecification[] {
  const showWeather = Boolean(ctx.overlays.weather);
  const metric: WeatherUiMetric = ctx.weatherMetric ?? 'rain';
  const visibility = showWeather ? 'visible' : 'none';

  return [
    {
      id: 'weather-districts-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      layout: {
        visibility,
      },
      paint: {
        'fill-color': buildWeatherFillColorExpression(metric, ctx.theme),
        'fill-opacity': buildWeatherFillOpacityExpression(metric, ctx.theme),
      },
    } as LayerSpecification,
    {
      id: 'weather-districts-outline',
      type: 'line',
      source: 'bangladesh-districts',
      layout: {
        visibility,
      },
      paint: {
        'line-color': getWeatherOutlineColor(ctx.theme),
        'line-width': 1,
      },
    } as LayerSpecification,
  ];
}
