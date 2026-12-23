import type { Map as MapLibreMap } from 'maplibre-gl';
import { FOOD_CATEGORIES, type FoodCategory } from '@/features/food';
import type { Theme } from '@/types';
import {
  drawDirection3CountPill,
  drawDirection3Pin,
  drawDirection3StreetStack,
  drawDirection3VideoPip,
  type PinSilhouette,
} from './pinCanvasPrimitives';

const FOOD_PIN_RIM: Readonly<Record<Theme, string>> = {
  light: '#ffffff',
  dark: '#f1f5f9',
};

/**
 * Direction 3 solid print-ink Food pin fills (`>= 4.5:1` WCAG AA contrast against `#ffffff`).
 * Dark `restaurant` (`#d2450e`) and `street_food` (`#bd5909`) are minimally adjusted from
 * `#d9480f` (4.30:1) / `#c25e0a` (4.29:1) to clear 4.57:1 against pure white glyphs.
 */
export const FOOD_CATEGORY_PIN_FILL: Readonly<
  Record<Theme, Readonly<Record<FoodCategory, string>>>
> = {
  light: {
    restaurant: '#c2410c',
    street_food: '#b45309',
    cafe: '#6d3b1a',
    tea_stall: '#047857',
    sweets_bakery: '#be185d',
    fast_food: '#b91c1c',
    food_court: '#0e7490',
    dessert: '#7e22ce',
    other: '#475569',
  },
  dark: {
    restaurant: '#d2450e',
    street_food: '#bd5909',
    cafe: '#854d27',
    tea_stall: '#04845f',
    sweets_bakery: '#db2777',
    fast_food: '#dc2626',
    food_court: '#0d7c96',
    dessert: '#9333ea',
    other: '#64748b',
  },
};

/**
 * Canonical 24×24 filled silhouettes copied verbatim from `food_travel_alerts_pins_bloom_mock.html`.
 */
export const FOOD_CATEGORY_SILHOUETTES: Readonly<Record<FoodCategory, PinSilhouette>> = {
  // Fork & knife
  restaurant: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M6.2 3.2v5.6c0 1.4.85 2.55 2.05 2.9V20.2a.9.9 0 0 0 1.8 0v-8.5c1.2-.35 2.05-1.5 2.05-2.9V3.2h-1.35v4.85h-.9V3.2h-1.3v4.85h-.9V3.2H6.2Z' },
      { d: 'M16.9 3.2c-1.85 0-3.05 1.8-3.05 4.35v4.55a1.2 1.2 0 0 0 1.2 1.2h.9v6.9a.9.9 0 0 0 1.8 0V4.1a.9.9 0 0 0-.85-.9Z' },
    ],
  },
  // Steaming bowl + skewer
  street_food: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M8.5 4.2a.75.75 0 0 1 .75.75v.5c0 .9-.8 1.2-.8 2.05a.75.75 0 0 1-1.5 0c0-1.15.8-1.5.8-2.05v-.5a.75.75 0 0 1 .75-.75Zm3.5-.7a.75.75 0 0 1 .75.75v.75c0 .95-.8 1.25-.8 2.25a.75.75 0 0 1-1.5 0c0-1.25.8-1.6.8-2.25v-.75a.75.75 0 0 1 .75-.75Z' },
      { d: 'M19.8 5.2a.85.85 0 0 0-1.2-.1l-5.7 5.2h2.55l4.25-3.9a.85.85 0 0 0 .1-1.2Z' },
      { d: 'M3.5 11.4a.8.8 0 0 1 .8-.8h15.4a.8.8 0 0 1 .8.8v.5a7.7 7.7 0 0 1-5.15 7.25l-.35.85a1 1 0 0 1-.92.6H9.92a1 1 0 0 1-.92-.6l-.35-.85A7.7 7.7 0 0 1 3.5 11.9v-.5Z' },
    ],
  },
  // Coffee cup & saucer
  cafe: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M8.7 3.8a.7.7 0 0 1 .7.7c0 .85-.7 1.15-.7 1.9a.7.7 0 0 1-1.4 0c0-1.05.7-1.35.7-1.9a.7.7 0 0 1 .7-.7Zm3.3 0a.7.7 0 0 1 .7.7c0 .85-.7 1.15-.7 1.9a.7.7 0 0 1-1.4 0c0-1.05.7-1.35.7-1.9a.7.7 0 0 1 .7-.7Z' },
      {
        d: 'M4.5 9.2a.8.8 0 0 1 .8-.8h10.4a.8.8 0 0 1 .8.8v.2h1.25a2.85 2.85 0 0 1 0 5.7h-1.6A5.6 5.6 0 0 1 11 18.2h-.9A5.6 5.6 0 0 1 4.5 12.6V9.2Zm12 4.2h1.25a1.15 1.15 0 0 0 0-2.3H16.5v2.3Z',
        fillRule: 'evenodd',
      },
      { d: 'M4.2 19.3a.85.85 0 0 1 .85-.85h12.2a.85.85 0 0 1 0 1.7H5.05a.85.85 0 0 1-.85-.85Z' },
    ],
  },
  // Cha teapot / kettle
  tea_stall: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 4a1.35 1.35 0 0 1 1.35 1.35v.45a4.6 4.6 0 0 1 2.9 1.7H7.75a4.6 4.6 0 0 1 2.9-1.7v-.45A1.35 1.35 0 0 1 12 4Z' },
      {
        d: 'M6.8 8.7h10.4c.55 0 .95.35 1.15.85h.55a2.7 2.7 0 0 1 0 5.4h-.8a5.4 5.4 0 0 1-3.1 4.45H9a5.4 5.4 0 0 1-3.05-3.95l-2.3-2.65a1.05 1.05 0 0 1 .8-1.75h1.25c.15-1.35.5-2.35 1.1-2.35Zm11.75 4.55h.35a1 1 0 0 0 0-2h-.25l-.1 2Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Frosted cupcake
  sweets_bakery: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.2a1.7 1.7 0 0 1 1.65 2.08c1.12.22 2.02.98 2.42 2.02a3.05 3.05 0 0 1 2.73 3.03c0 .62-.18 1.2-.5 1.67H5.7a3.05 3.05 0 0 1 2.23-4.7c.4-1.04 1.3-1.8 2.42-2.02A1.7 1.7 0 0 1 12 3.2Z' },
      { d: 'M6.3 13.4h11.4l-1.45 6.4a1.15 1.15 0 0 1-1.12.9H8.87a1.15 1.15 0 0 1-1.12-.9L6.3 13.4Z' },
    ],
  },
  // Burger with sesame cutout
  fast_food: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 4.6c-4.55 0-8 2.55-8 5.65 0 .6.48 1.08 1.08 1.08h13.84c.6 0 1.08-.48 1.08-1.08 0-3.1-3.45-5.65-8-5.65ZM9.2 8.1a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Zm2.9-1a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Zm2.7 1.2a.7.7 0 1 1 0-1.4.7.7 0 0 1 0 1.4Z',
        fillRule: 'evenodd',
      },
      { d: 'M3.6 12.9a1.2 1.2 0 0 1 1.2-1.2h14.4a1.2 1.2 0 0 1 0 2.4H4.8a1.2 1.2 0 0 1-1.2-1.2Z' },
      { d: 'M4.4 15.6h15.2v1.3a2.6 2.6 0 0 1-2.6 2.6H7a2.6 2.6 0 0 1-2.6-2.6v-1.3Z' },
    ],
  },
  // Scalloped stall awning storefront
  food_court: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M5.1 4.4h13.8c.55 0 1.05.33 1.26.84l1.15 2.75a2.6 2.6 0 0 1-2.4 3.6c-.78 0-1.48-.34-1.96-.88a2.58 2.58 0 0 1-3.9 0 2.58 2.58 0 0 1-3.9 0 2.6 2.6 0 0 1-4.36-2.72L3.84 5.24A1.36 1.36 0 0 1 5.1 4.4Z' },
      {
        d: 'M5.1 12.8h13.8V18h1a.85.85 0 0 1 0 1.7H4.1a.85.85 0 0 1 0-1.7h1v-5.2Zm3 1.8V18h7.8v-3.4H8.1Z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Ice cream cone
  dessert: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.2a4.6 4.6 0 0 1 4.55 3.92A2.85 2.85 0 0 1 17.7 12.4H6.3a2.85 2.85 0 0 1 1.15-5.28A4.6 4.6 0 0 1 12 3.2Z' },
      { d: 'M7.55 13.7h8.9l-3.7 6.85a.85.85 0 0 1-1.5 0l-3.7-6.85Z' },
    ],
  },
  // Chef hat
  other: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 3.8a3.9 3.9 0 0 1 3.55 2.3 3.45 3.45 0 0 1 4.05 3.4c0 1.65-1.15 3.05-2.7 3.38V15H7.1v-2.12A3.46 3.46 0 0 1 4.4 9.5a3.45 3.45 0 0 1 4.05-3.4A3.9 3.9 0 0 1 12 3.8Z' },
      { d: 'M7.1 16.4h9.8v2.2a1.2 1.2 0 0 1-1.2 1.2H8.3a1.2 1.2 0 0 1-1.2-1.2v-2.2Z' },
    ],
  },
};

export function resolveFoodCategory(category: string | null | undefined): FoodCategory {
  if (category && Object.prototype.hasOwnProperty.call(FOOD_CATEGORY_SILHOUETTES, category)) {
    return category as FoodCategory;
  }
  return 'other';
}

export function getFoodPinImageId(category: FoodCategory, theme: Theme): string {
  return `food-pin-${category}-${theme}`;
}

export function getFoodStreetStackImageId(category: FoodCategory, theme: Theme): string {
  return `food-street-stack-${category}-${theme}`;
}

export function getFoodVideoPipImageId(theme: Theme): string {
  return `food-video-pip-${theme}`;
}

export function getFoodCountPillImageId(theme: Theme): string {
  return `food-count-pill-${theme}`;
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
 * Idempotently registers all 9 Food Direction 3 teardrop pins, street stacks,
 * video pip, and count pill for the given theme. Safe no-op without DOM/Canvas.
 */
export function registerFoodDirection3Icons(map: MapLibreMap, theme: Theme): void {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;

  const rim = FOOD_PIN_RIM[theme];
  for (const category of FOOD_CATEGORIES) {
    const fill = FOOD_CATEGORY_PIN_FILL[theme][category];
    const silhouette = FOOD_CATEGORY_SILHOUETTES[category];

    const pinId = getFoodPinImageId(category, theme);
    if (!map.hasImage(pinId)) {
      addImageSafe(
        map,
        pinId,
        drawDirection3Pin({ shape: 'Exact', fill, rim, silhouette, theme })
      );
    }

    const stackId = getFoodStreetStackImageId(category, theme);
    if (!map.hasImage(stackId)) {
      addImageSafe(
        map,
        stackId,
        drawDirection3StreetStack({ fill, rim, silhouette, theme })
      );
    }
  }

  const videoPipId = getFoodVideoPipImageId(theme);
  if (!map.hasImage(videoPipId)) {
    addImageSafe(map, videoPipId, drawDirection3VideoPip(theme));
  }

  const countPillId = getFoodCountPillImageId(theme);
  if (!map.hasImage(countPillId)) {
    addImageSafe(map, countPillId, drawDirection3CountPill(theme));
  }
}
