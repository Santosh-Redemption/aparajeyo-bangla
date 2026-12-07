import { FOOD_OVERLAY_SPEC, type FoodPinsFeatureCollection } from '@/features/food';
import {
  NEWS_OVERLAY_SPEC,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
} from '@/features/news';
import type { DataSourceStatus } from '@/config/dataStatus';
import type { MapUiVersion } from '@/hooks/useMapUiVersion';
import type { Language, MapLayerType, Theme } from '@/types';

export const STYLE_URLS = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
} as const;

// Geographic bounds for all 64 districts of Bangladesh
export const BANGLADESH_BOUNDS: [[number, number], [number, number]] = [
  [88.0, 20.55], // Southwest [lng, lat]
  [92.7, 26.65], // Northeast [lng, lat]
];

// Constrain pan extent so user cannot wander endlessly into empty ocean
export const MAX_BOUNDS: [[number, number], [number, number]] = [
  [85.5, 19.5],
  [95.0, 27.5],
];

export const EMPTY_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export const FOOD_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: FOOD_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 12,
  clusterRadius: 38,
};

export const NEWS_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: NEWS_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 10,
  clusterRadius: 42,
};

export interface MapLayerContext {
  theme: Theme;
  language: Language;
  activeLayers: Set<MapLayerType>;
  uiVersion?: MapUiVersion;
  alertsStatus?: DataSourceStatus;
  hoveredDistrictCode: string | null;
  selectedDistrictCode: string | null;
  hoveredFoodPinId?: string | null;
  selectedFoodPinId?: string | null;
  newsCategories?: ContractNewsCategory[];
  newsScrubberEpoch?: number | null;
  hoveredNewsPinId?: string | null;
  selectedNewsPinId?: string | null;
}

export interface MapDataSnapshot {
  districts: GeoJSON.FeatureCollection | null;
  centroids: GeoJSON.FeatureCollection | null;
  foodPins: FoodPinsFeatureCollection | null;
  newsPins?: NewsDaySliceFeatureCollection | null;
}
