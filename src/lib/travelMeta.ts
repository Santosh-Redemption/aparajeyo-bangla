import type { LngLatBounds } from 'maplibre-gl';
import {
  BD_LAT_MAX,
  BD_LAT_MIN,
  BD_LNG_MAX,
  BD_LNG_MIN,
  TRAVEL_CATEGORIES,
  TRAVEL_CATEGORY_LABELS,
  TRAVEL_PIN_SORTS,
  TRAVEL_SEASONS,
  TRAVEL_SEASON_LABELS,
  type TravelCategory,
  type TravelPinFeature,
  type TravelPinSort,
  type TravelSeason,
} from '@/features/travel';

const MAX_BBOX_SPAN_DEG = 2.0;

export interface TravelSortMeta {
  readonly label_en: string;
  readonly label_bn: string;
}

export const TRAVEL_SORT_META: Readonly<Record<TravelPinSort, TravelSortMeta>> = {
  default: { label_en: 'Default', label_bn: 'ডিফল্ট' },
  most_popular: { label_en: 'Most Popular', label_bn: 'জনপ্রিয়' },
  most_viewed: { label_en: 'Most Viewed', label_bn: 'সর্বাধিক দেখা' },
  top_rated: { label_en: 'Top Rated', label_bn: 'শীর্ষ রেটেড' },
};

/** Non-default sort options derived directly from the Travel contract enum. */
export const TRAVEL_SORT_CHIPS: readonly Exclude<TravelPinSort, 'default'>[] =
  TRAVEL_PIN_SORTS.filter(
    (sort): sort is Exclude<TravelPinSort, 'default'> => sort !== 'default'
  );

export function isTravelPinSort(value: string): value is TravelPinSort {
  return (TRAVEL_PIN_SORTS as readonly string[]).includes(value);
}

export function isTravelCategory(value: string): value is TravelCategory {
  return (TRAVEL_CATEGORIES as readonly string[]).includes(value);
}

export function isTravelSeason(value: string): value is TravelSeason {
  return (TRAVEL_SEASONS as readonly string[]).includes(value);
}

/** Category indicator colors for ranked list rows & hover tooltips. */
export const TRAVEL_CATEGORY_COLOR: Readonly<Record<TravelCategory, string>> = {
  beach_coast: '#0284c7',
  hill_nature: '#059669',
  heritage_historical: '#b45309',
  forest_wildlife: '#15803d',
  river_haor: '#0891b2',
  island: '#2563eb',
  religious_cultural: '#7c3aed',
  park_resort: '#0d9488',
  museum_landmark: '#9333ea',
  other: '#64748b',
};

export type TravelGlyphId =
  | 'coast_water'
  | 'nature_hills'
  | 'heritage_landmark'
  | 'cultural_park'
  | 'other';

export function categoryToTravelGlyph(category: TravelCategory): TravelGlyphId {
  switch (category) {
    case 'beach_coast':
    case 'river_haor':
    case 'island':
      return 'coast_water';
    case 'hill_nature':
    case 'forest_wildlife':
      return 'nature_hills';
    case 'heritage_historical':
    case 'museum_landmark':
      return 'heritage_landmark';
    case 'religious_cultural':
    case 'park_resort':
      return 'cultural_park';
    case 'other':
    default:
      return 'other';
  }
}

export function getTravelCategoryLabel(
  category: TravelCategory,
  lang: 'en' | 'bn'
): string {
  const entry = TRAVEL_CATEGORY_LABELS[category] ?? TRAVEL_CATEGORY_LABELS.other;
  return entry[lang];
}

export function getTravelSeasonLabel(
  season: TravelSeason,
  lang: 'en' | 'bn'
): string {
  const entry = TRAVEL_SEASON_LABELS[season];
  return entry ? entry[lang] : season;
}

/**
 * Computes a contract-valid bbox string `"minLng,minLat,maxLng,maxLat"` from
 * MapLibre viewport bounds (`lng: 87.5..93.5`, `lat: 20.0..27.0`, span `<= 2.0` deg),
 * or returns `null` when zoomed out past `2.0°` or outside Bangladesh.
 */
export function computeValidTravelBbox(bounds: LngLatBounds): string | null {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();

  const minLng = Math.max(BD_LNG_MIN, sw.lng);
  const maxLng = Math.min(BD_LNG_MAX, ne.lng);
  const minLat = Math.max(BD_LAT_MIN, sw.lat);
  const maxLat = Math.min(BD_LAT_MAX, ne.lat);

  if (minLng >= maxLng || minLat >= maxLat) {
    return null;
  }

  const lngSpan = maxLng - minLng;
  const latSpan = maxLat - minLat;

  if (lngSpan > MAX_BBOX_SPAN_DEG || latSpan > MAX_BBOX_SPAN_DEG) {
    return null;
  }

  if (lngSpan < 0.002 || latSpan < 0.002) {
    return null;
  }

  return `${minLng.toFixed(5)},${minLat.toFixed(5)},${maxLng.toFixed(5)},${maxLat.toFixed(5)}`;
}

export type TravelStatusSlotKind = 'error' | 'stale' | 'truncated' | 'empty';

export interface TravelPinsStatusLike {
  readonly loading: boolean;
  readonly totalCount: number;
  readonly truncated: boolean;
  readonly staleCode: string | null;
  readonly error: { code: string; message: string } | null;
}

/**
 * Resolves the single travel filter status message in strict priority order:
 * `error -> stale -> truncated -> empty`.
 */
export function resolveTravelStatusSlot(
  status: TravelPinsStatusLike
): TravelStatusSlotKind | null {
  if (status.error) return 'error';
  if (status.staleCode) return 'stale';
  if (status.truncated) return 'truncated';
  if (!status.loading && status.totalCount === 0) return 'empty';
  return null;
}

/** Computes top travel categories ranked by pin count for DistrictPanelV2. */
export function getTopTravelCategories(
  pins: readonly Pick<TravelPinFeature, 'properties'>[],
  limit = 3
): Array<{ category: TravelCategory; count: number }> {
  const counts = new Map<TravelCategory, number>();
  for (const pin of pins) {
    const cat = pin.properties.category;
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
