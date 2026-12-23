import type { Map as MapLibreMap } from 'maplibre-gl';
import { TRAVEL_CATEGORIES, type TravelCategory } from '@/features/travel';
import type { Theme } from '@/types';
import {
  drawDirection3CountPill,
  drawDirection3Pin,
  drawDirection3StreetStack,
  drawDirection3VideoPip,
  type PinSilhouette,
} from './pinCanvasPrimitives';

const TRAVEL_PIN_RIM: Readonly<Record<Theme, string>> = {
  light: '#ffffff',
  dark: '#f1f5f9',
};

/**
 * Direction 3 solid print-ink Travel pin fills (`>= 4.5:1` WCAG AA contrast against `#ffffff`).
 */
export const TRAVEL_CATEGORY_PIN_FILL: Readonly<
  Record<Theme, Readonly<Record<TravelCategory, string>>>
> = {
  light: {
    beach_coast: '#0369a1',
    hill_nature: '#047857',
    heritage_historical: '#9a3412',
    forest_wildlife: '#166534',
    river_haor: '#0e7490',
    island: '#1d4ed8',
    religious_cultural: '#86198f',
    park_resort: '#0f766e',
    museum_landmark: '#6d28d9',
    other: '#475569',
  },
  dark: {
    beach_coast: '#0374b5',
    hill_nature: '#04845f',
    heritage_historical: '#c2410c',
    forest_wildlife: '#15803d',
    river_haor: '#0d7c96',
    island: '#2563eb',
    religious_cultural: '#a21caf',
    park_resort: '#0d7d74',
    museum_landmark: '#7c3aed',
    other: '#64748b',
  },
};

/**
 * Canonical 24×24 filled silhouettes copied verbatim from `food_travel_alerts_pins_bloom_mock.html`.
 */
export const TRAVEL_CATEGORY_SILHOUETTES: Readonly<Record<TravelCategory, PinSilhouette>> = {
  // Beach umbrella & wave
  beach_coast: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 4.1c-4.25 0-7.7 2.8-8 6.45a.7.7 0 0 0 .7.75h14.6a.7.7 0 0 0 .7-.75c-.3-3.65-3.75-6.45-8-6.45Z' },
      { d: 'M11.2 12.1h1.6v4.65h-1.6V12.1Z' },
      { d: 'M3.2 17.6c1.85 0 2.3-1.2 4.15-1.2s2.3 1.2 4.65 1.2 2.8-1.2 4.65-1.2 2.3 1.2 4.15 1.2v2.1c-1.85 0-2.3-1.2-4.15-1.2s-2.3 1.2-4.65 1.2-2.8-1.2-4.65-1.2-2.3 1.2-4.15 1.2v-2.1Z' },
    ],
  },
  // Twin mountain peaks
  hill_nature: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M9.1 5.6 2.8 17.6h12.6L9.1 5.6Z' },
      { d: 'M15.6 9.3l-2.75 4.85 2 3.45h6.35L15.6 9.3Z' },
    ],
  },
  // Historic arched fort gate
  heritage_historical: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M4 5.2h2.2v1.6h1.6V5.2h2v1.6h4.4V5.2h2v1.6h1.6V5.2H20v14.1a.9.9 0 0 1-.9.9h-4.7v-4.2a2.4 2.4 0 0 0-4.8 0v4.2H4.9a.9.9 0 0 1-.9-.9V5.2Zm3 5.2h1.6v2.1H7v-2.1Zm8.4 0H17v2.1h-1.6v-2.1Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Tiger paw print
  forest_wildlife: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M6.3 9.2c-1.15.22-1.85 1.52-1.56 2.86.29 1.34 1.46 2.24 2.61 2.02 1.15-.22 1.85-1.52 1.56-2.86-.29-1.34-1.46-2.24-2.61-2.02Z' },
      { d: 'M9.75 4.35c-1.18.14-1.98 1.34-1.8 2.68.18 1.34 1.28 2.31 2.46 2.17 1.18-.14 1.98-1.34 1.8-2.68-.18-1.34-1.28-2.31-2.46-2.17Z' },
      { d: 'M14.25 4.35c-1.18-.14-2.28.83-2.46 2.17-.18 1.34.62 2.54 1.8 2.68 1.18.14 2.28-.83 2.46-2.17.18-1.34-.62-2.54-1.8-2.68Z' },
      { d: 'M17.7 9.2c-1.15-.22-2.32.68-2.61 2.02-.29 1.34.41 2.64 1.56 2.86 1.15.22 2.32-.68 2.61-2.02.29-1.34-.41-2.64-1.56-2.86Z' },
      { d: 'M12 11.4c-2.65 0-5.15 2.45-5.15 4.95 0 2 1.4 3.25 3.1 3.25.8 0 1.45-.32 2.05-.32s1.25.32 2.05.32c1.7 0 3.1-1.25 3.1-3.25 0-2.5-2.5-4.95-5.15-4.95Z' },
    ],
  },
  // Nouka boat on wave
  river_haor: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M7.5 11.2c0-2.85 2.02-5.1 4.5-5.1s4.5 2.25 4.5 5.1v.3h-9v-.3Z' },
      { d: 'M2.9 12.1a.65.65 0 0 1 .92-.12c1.05.78 2.45 1.12 4.33 1.12h7.7c1.88 0 3.28-.34 4.33-1.12a.65.65 0 0 1 .92.12l.2.28a.75.75 0 0 1-.12 1.02l-2.3 1.9H5.1l-2.3-1.9a.75.75 0 0 1-.12-1.02l.22-.28Z' },
      { d: 'M3.1 17.5c1.85 0 2.35-1.15 4.2-1.15s2.35 1.15 4.7 1.15 2.85-1.15 4.7-1.15 2.35 1.15 4.2 1.15v2c-1.85 0-2.35-1.15-4.2-1.15s-2.35 1.15-4.7 1.15-2.85-1.15-4.7-1.15-2.35 1.15-4.2 1.15v-2Z' },
    ],
  },
  // Palm tree island
  island: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12.2 6.8c-1.2-2.25-3.65-3.05-6.2-1.9 2.2.25 3.65 1.1 4.45 2.5-2.1-.65-4.1-.05-5.35 1.9 1.9-.65 3.55-.65 4.95.15h4.3c1.4-.8 3.05-.8 4.95-.15-1.25-1.95-3.25-2.55-5.35-1.9.8-1.4 2.25-2.25 4.45-2.5-2.55-1.15-5-.35-6.2 1.9Z' },
      { d: 'M11.35 8.7h1.9c.3 2.5.15 5.1-.55 7.4h-1.85c.65-2.3.8-4.9.5-7.4Z' },
      { d: 'M5.5 18.8c0-2.1 2.9-3.6 6.5-3.6s6.5 1.5 6.5 3.6h1.2a.75.75 0 0 1 0 1.5H4.3a.75.75 0 0 1 0-1.5h1.2Z' },
    ],
  },
  // Dome sanctuary
  religious_cultural: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3a.75.75 0 0 1 .75.75v1.35c2.7.55 4.75 2.65 5.05 5.3h-11.6c.3-2.65 2.35-4.75 5.05-5.3V3.75A.75.75 0 0 1 12 3Z' },
      {
        d: 'M4.4 11.4h15.2v7.8h.9a.75.75 0 0 1 0 1.5H3.5a.75.75 0 0 1 0-1.5h.9v-7.8Zm5.4 7.8h4.4v-3.5a2.2 2.2 0 0 0-4.4 0v3.5Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Evergreen park tree
  park_resort: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.3 6.3 10.6h2.85L5.2 15.8h5.7v2.9H8.3a.75.75 0 0 0 0 1.5h7.4a.75.75 0 0 0 0-1.5h-2.6v-2.9h5.7l-3.95-5.2h2.85L12 3.3Z' },
    ],
  },
  // Classical pediment museum
  museum_landmark: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.7 3.6 8.3v1.6h16.8V8.3L12 3.7Z' },
      { d: 'M5.5 11.1h2.1v6H5.5v-6Zm4 0h2.1v6H9.5v-6Zm3.4 0H15v6h-2.1v-6Zm3.5 0h2.1v6h-2.1v-6Z' },
      { d: 'M3.6 18.2h16.8v1.9H3.6v-1.9Z' },
    ],
  },
  // 4-point compass rose star
  other: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 3.2 14.55 9.45 20.8 12l-6.25 2.55L12 20.8l-2.55-6.25L3.2 12l6.25-2.55L12 3.2Zm0 7.1a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z',
        fillRule: 'evenodd',
      },
    ],
  },
};

export function resolveTravelCategory(category: string | null | undefined): TravelCategory {
  if (category && Object.prototype.hasOwnProperty.call(TRAVEL_CATEGORY_SILHOUETTES, category)) {
    return category as TravelCategory;
  }
  return 'other';
}

export function getTravelPinImageId(category: TravelCategory, theme: Theme): string {
  return `travel-pin-${category}-${theme}`;
}

export function getTravelStreetStackImageId(category: TravelCategory, theme: Theme): string {
  return `travel-street-stack-${category}-${theme}`;
}

export function getTravelVideoPipImageId(theme: Theme): string {
  return `travel-video-pip-${theme}`;
}

export function getTravelCountPillImageId(theme: Theme): string {
  return `travel-count-pill-${theme}`;
}

function addImageSafe(map: MapLibreMap, id: string, data: ImageData | null): void {
  if (!data || map.hasImage(id)) return;
  try {
    map.addImage(id, data, { pixelRatio: 2 });
  } catch {
    // Ignore concurrent registration
  }
}

/**
 * Idempotently registers all 10 Travel Direction 3 teardrop pins, street stacks,
 * video pip, and count pill for the given theme. Safe no-op without DOM/Canvas.
 */
export function registerTravelDirection3Icons(map: MapLibreMap, theme: Theme): void {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;

  const rim = TRAVEL_PIN_RIM[theme];
  for (const category of TRAVEL_CATEGORIES) {
    const fill = TRAVEL_CATEGORY_PIN_FILL[theme][category];
    const silhouette = TRAVEL_CATEGORY_SILHOUETTES[category];

    const pinId = getTravelPinImageId(category, theme);
    if (!map.hasImage(pinId)) {
      addImageSafe(
        map,
        pinId,
        drawDirection3Pin({ shape: 'Exact', fill, rim, silhouette, theme })
      );
    }

    const stackId = getTravelStreetStackImageId(category, theme);
    if (!map.hasImage(stackId)) {
      addImageSafe(
        map,
        stackId,
        drawDirection3StreetStack({ fill, rim, silhouette, theme })
      );
    }
  }

  const videoPipId = getTravelVideoPipImageId(theme);
  if (!map.hasImage(videoPipId)) {
    addImageSafe(map, videoPipId, drawDirection3VideoPip(theme));
  }

  const countPillId = getTravelCountPillImageId(theme);
  if (!map.hasImage(countPillId)) {
    addImageSafe(map, countPillId, drawDirection3CountPill(theme));
  }
}
