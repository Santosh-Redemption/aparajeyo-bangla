import { FOOD_OVERLAY_SPEC, type FoodPinsFeatureCollection } from '@/features/food';
import type { TravelPinsFeatureCollection } from '@/features/travel';
import {
  ALERT_OVERLAY_SPEC,
  NEWS_OVERLAY_SPEC,
  type AlertOverlayFeatureCollection,
  type DevelopingEventTier,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
  type NewsTimeWindow,
} from '@/features/news';
import type { DataSourceStatus } from '@/config/dataStatus';
import type { WeatherUiMetric } from '@/lib/weatherUi';
import type { DevelopingEventMapView, MapLens, MapOverlays } from '@/store/useMapStore';
import type { Language, Theme } from '@/types';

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
// Wide enough that the whole country still fits on tall, narrow phones (360x800): there the
// fit zoom is width-limited (~5.2) and the viewport shows ~16 degrees of latitude.
export const MAX_BOUNDS: [[number, number], [number, number]] = [
  [83.5, 15.5],
  [97.5, 31.5],
];

/** Lowest zoom allowed; MAX_BOUNDS clamps it higher on short viewports. */
export const MIN_ZOOM = 5.0;

export const EMPTY_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export const FOOD_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: FOOD_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 11,
  clusterRadius: 40,
  clusterProperties: {
    sumCount: ['+', ['coalesce', ['get', 'colocated_count'], 1]],
  },
};

export const TRAVEL_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: 'id' as const,
  cluster: true,
  clusterMaxZoom: 11,
  clusterRadius: 40,
  clusterProperties: {
    sumCount: ['+', ['coalesce', ['get', 'colocated_count'], 1]],
  },
};

export const NEWS_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: NEWS_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 10,
  clusterRadius: 42,
  clusterProperties: {
    sumCount: ['+', ['coalesce', ['get', 'colocated_count'], 1]],
  },
};

export const ALERT_PIN_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: ALERT_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 9,
  clusterRadius: 38,
  clusterProperties: {
    sumCount: ['+', ['coalesce', ['get', 'colocated_count'], 1]],
    hasSevere: ['any', ['==', ['get', 'has_high_severity'], true]],
  },
};

/**
 * Replaces the contents of a shared member-ID -> representative-ID map in place so every
 * consumer holding the same ref observes the update without reassigning `ref.current`.
 */
export function replaceMemberRepMap(
  ref: { readonly current: Map<string, string> },
  next: ReadonlyMap<string, string>
): void {
  const target = ref.current;
  target.clear();
  for (const [memberId, repId] of next) target.set(memberId, repId);
}

export interface MapLayerContext {
  theme: Theme;
  language: Language;
  lens: MapLens;
  overlays: MapOverlays;
  weatherMetric?: WeatherUiMetric;
  alertsStatus?: DataSourceStatus;
  hoveredDistrictCode: string | null;
  selectedDistrictCode: string | null;
  hoveredFoodPinId?: string | null;
  selectedFoodPinId?: string | null;
  foodBloomActiveId?: string | null;
  hoveredTravelPinId?: string | null;
  selectedTravelPinId?: string | null;
  travelBloomActiveId?: string | null;
  travelShowNewsAlerts?: boolean;
  newsCategories?: ContractNewsCategory[];
  newsTimeWindow?: NewsTimeWindow | null;
  newsBloomActiveId?: string | null;
  hoveredNewsPinId?: string | null;
  selectedNewsPinId?: string | null;
  hoveredAlertPinId?: string | null;
  selectedAlertPinId?: string | null;
  alertBloomActiveId?: string | null;
  developingEventActive?: boolean;
  developingEventTier?: DevelopingEventTier;
  developingEventAffectedSlugs?: string[];
  developingEventMapView?: DevelopingEventMapView;
  developingEventClustered?: boolean;
  developingEventDistrictCounts?: Readonly<Record<string, number>>;
  developingEventShowDistrictHeat?: boolean;
  developingEventAutoDissolveHeatmap?: boolean;
  hoveredEventStepId?: string | null;
  selectedEventStepId?: string | null;
  showExploredLayer?: boolean;
  exploredDistrictSlugs?: string[];
  /**
   * Currently loaded alert pin features. When provided, `syncMapLayerState` lazily
   * registers their sprites for the target theme (prevents `styleimagemissing` on theme swap).
   */
  alertFeatures?: readonly { properties?: Record<string, unknown> | null }[];
}

export interface MapDataSnapshot {
  districts: GeoJSON.FeatureCollection | null;
  countryBorder?: GeoJSON.FeatureCollection | null;
  exteriorVeil?: GeoJSON.FeatureCollection | null;
  centroids: GeoJSON.FeatureCollection | null;
  foodPins: FoodPinsFeatureCollection | null;
  travelPins?: TravelPinsFeatureCollection | null;
  newsPins?: NewsDaySliceFeatureCollection | null;
  alertPins?: AlertOverlayFeatureCollection | null;
  developingEventPins?: GeoJSON.FeatureCollection | null;
  developingEventTrajectory?: GeoJSON.FeatureCollection | null;
}
