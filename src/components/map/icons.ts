import type { Map as MapLibreMap } from 'maplibre-gl';
import type { FoodGroupId } from '@/lib/foodGroups';
import type { TravelGlyphId } from '@/lib/travelMeta';
import type { Theme } from '@/types';

const SDF_ICON_SIZE = 32; // Rendered at pixelRatio: 2 -> 16×16 CSS px
const VIDEO_BADGE_SIZE = 28; // Rendered at pixelRatio: 2 -> 14×14 CSS px

/**
 * Inline 24×24 SVG paths for the five Food group glyphs (SPEC.md §2.5).
 * Drawn synchronously to Canvas 2D as MapLibre SDF icons and reused in MapKeyV2.
 */
export const FOOD_GROUP_SVG_PATHS: Readonly<Record<FoodGroupId, readonly string[]>> = {
  // Fork and knife
  restaurants: [
    'M6 3v7a2 2 0 0 0 2 2v9h2v-9a2 2 0 0 0 2-2V3h-1.5v5.5h-1V3H8v5.5H7V3H6Z',
    'M16.5 3C14.6 3 13 4.8 13 7v4.5a1.5 1.5 0 0 0 1.5 1.5H16v8h2V3h-1.5Z',
  ],
  // Street food / tea cup
  street_tea: [
    'M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8Z',
    'M16 9.5h2a2.5 2.5 0 0 1 0 5h-2v-1.8h2a.7.7 0 0 0 0-1.4h-2V9.5Z',
    'M8 4.5h1.5v2H8v-2Zm3.5 0H13v2h-1.5v-2Z',
  ],
  // Sweet / dessert cupcake
  sweets: [
    'M12 4a2.2 2.2 0 0 1 2.2 2.2c0 .3-.06.58-.17.84A3.8 3.8 0 0 1 17.5 10.8c0 .44-.08.85-.22 1.2H6.72a3.8 3.8 0 0 1-.22-1.2 3.8 3.8 0 0 1 3.47-3.76A2.2 2.2 0 0 1 12 4Z',
    'M7 13.5h10l-1.4 6.5H8.4L7 13.5Z',
  ],
  // Café / fast food coffee cup with lid
  cafe_fast: [
    'M6 6.5h12v2H6v-2Zm1.2 3.5h9.6l-1.1 10H8.3L7.2 10Z',
    'M9 4h6l.8 1.5H8.2L9 4Z',
  ],
  // Other: solid dot
  other: ['M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z'],
};

/**
 * Inline 24×24 SVG paths for the five Travel destination category glyphs.
 * Drawn synchronously to Canvas 2D as MapLibre SDF icons and reused in MapKeyV2.
 */
export const TRAVEL_GLYPH_SVG_PATHS: Readonly<Record<TravelGlyphId, readonly string[]>> = {
  // Waves / coast, rivers & islands
  coast_water: [
    'M3 10.5c2 0 2.5-1.5 4.5-1.5s2.5 1.5 4.5 1.5 2.5-1.5 4.5-1.5 2.5 1.5 4.5 1.5v2.2c-2 0-2.5-1.5-4.5-1.5s-2.5 1.5-4.5 1.5-2.5-1.5-4.5-1.5-2.5 1.5-4.5 1.5v-2.2Z',
    'M3 15.5c2 0 2.5-1.5 4.5-1.5s2.5 1.5 4.5 1.5 2.5-1.5 4.5-1.5 2.5 1.5 4.5 1.5v2.2c-2 0-2.5-1.5-4.5-1.5s-2.5 1.5-4.5 1.5-2.5-1.5-4.5-1.5-2.5 1.5-4.5 1.5v-2.2Z',
  ],
  // Twin mountain peaks / hills & forest
  nature_hills: [
    'M9.5 5 3 18.5h13L9.5 5Zm6 4.5-2.1 3.8 2.9 5.2H21l-5.5-9Z',
  ],
  // Classical monument / heritage & museums
  heritage_landmark: [
    'M12 3.5 4 8v2h16V8l-8-4.5ZM6 11.5h2.5v6H6v-6Zm4.75 0h2.5v6h-2.5v-6Zm4.75 0H18v6h-2.5v-6ZM4 19h16v2H4v-2Z',
  ],
  // Tree / parks, resorts & cultural
  cultural_park: [
    'M12 3.5 6.5 11h3.2L6 16h5v4.5h2V16h5l-3.7-5h3.2L12 3.5Z',
  ],
  // Compass diamond / other destinations
  other: ['M12 4.5 19.5 12 12 19.5 4.5 12 12 4.5Z'],
};

export const TRAVEL_GLYPH_ORDER: readonly TravelGlyphId[] = [
  'coast_water',
  'nature_hills',
  'heritage_landmark',
  'cultural_park',
  'other',
];

export function getFoodGlyphImageId(groupId: FoodGroupId): string {
  return `food-glyph-${groupId}`;
}

export function getFoodVideoBadgeImageId(theme: Theme): string {
  return `food-video-play-${theme}`;
}

export function getTravelGlyphImageId(glyphId: TravelGlyphId): string {
  return `travel-glyph-${glyphId}`;
}

export function getTravelVideoBadgeImageId(theme: Theme): string {
  return `travel-video-play-${theme}`;
}

function drawSvgPathsSdf(paths: readonly string[]): ImageData | null {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = SDF_ICON_SIZE;
  canvas.height = SDF_ICON_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, SDF_ICON_SIZE, SDF_ICON_SIZE);
  ctx.save();
  const scale = SDF_ICON_SIZE / 24;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#000000';
  for (const d of paths) {
    ctx.fill(new Path2D(d));
  }
  ctx.restore();

  return ctx.getImageData(0, 0, SDF_ICON_SIZE, SDF_ICON_SIZE);
}

function drawFoodGlyphSdf(groupId: FoodGroupId): ImageData | null {
  return drawSvgPathsSdf(FOOD_GROUP_SVG_PATHS[groupId]);
}

function drawTravelGlyphSdf(glyphId: TravelGlyphId): ImageData | null {
  return drawSvgPathsSdf(TRAVEL_GLYPH_SVG_PATHS[glyphId]);
}

function drawVideoPlayBadge(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = VIDEO_BADGE_SIZE;
  canvas.height = VIDEO_BADGE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = VIDEO_BADGE_SIZE / 2;
  const cy = VIDEO_BADGE_SIZE / 2;
  const bg = theme === 'dark' ? '#f8fafc' : '#0f172a';
  const stroke = theme === 'dark' ? '#0f172a' : '#ffffff';
  const triangle = theme === 'dark' ? '#0f172a' : '#ffffff';

  ctx.clearRect(0, 0, VIDEO_BADGE_SIZE, VIDEO_BADGE_SIZE);
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = stroke;
  ctx.stroke();

  // Crisp play triangle shifted slightly right for optical centering
  ctx.beginPath();
  ctx.moveTo(cx - 3.2, cy - 5);
  ctx.lineTo(cx + 5.5, cy);
  ctx.lineTo(cx - 3.2, cy + 5);
  ctx.closePath();
  ctx.fillStyle = triangle;
  ctx.fill();

  return ctx.getImageData(0, 0, VIDEO_BADGE_SIZE, VIDEO_BADGE_SIZE);
}

/**
 * Idempotently registers Map UI v2 Food SDF group glyphs and video play badge.
 * Invoked inside `installMapLayers` so all icons survive theme swaps.
 */
export function registerFoodMapIcons(map: MapLibreMap, theme: Theme): void {
  const groups: readonly FoodGroupId[] = [
    'restaurants',
    'street_tea',
    'sweets',
    'cafe_fast',
    'other',
  ];

  for (const groupId of groups) {
    const id = getFoodGlyphImageId(groupId);
    if (map.hasImage(id)) continue;
    const data = drawFoodGlyphSdf(groupId);
    if (!data) continue;
    try {
      map.addImage(id, data, { pixelRatio: 2, sdf: true });
    } catch {
      // Ignore concurrent registration
    }
  }

  const playId = getFoodVideoBadgeImageId(theme);
  if (!map.hasImage(playId)) {
    const data = drawVideoPlayBadge(theme);
    if (data) {
      try {
        map.addImage(playId, data, { pixelRatio: 2 });
      } catch {
        // Ignore concurrent registration
      }
    }
  }
}

/**
 * Idempotently registers Travel SDF destination glyphs and video play badge.
 * Invoked inside `installMapLayers` and `syncMapLayerState` so icons survive theme swaps.
 */
export function registerTravelMapIcons(map: MapLibreMap, theme: Theme): void {
  for (const glyphId of TRAVEL_GLYPH_ORDER) {
    const id = getTravelGlyphImageId(glyphId);
    if (map.hasImage(id)) continue;
    const data = drawTravelGlyphSdf(glyphId);
    if (!data) continue;
    try {
      map.addImage(id, data, { pixelRatio: 2, sdf: true });
    } catch {
      // Ignore concurrent registration
    }
  }

  const playId = getTravelVideoBadgeImageId(theme);
  if (!map.hasImage(playId)) {
    const data = drawVideoPlayBadge(theme);
    if (data) {
      try {
        map.addImage(playId, data, { pixelRatio: 2 });
      } catch {
        // Ignore concurrent registration
      }
    }
  }
}
