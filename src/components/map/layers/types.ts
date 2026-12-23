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
import type { MapLens, MapOverlays } from '@/store/useMapStore';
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
  clusterMaxZoom: 12,
  clusterRadius: 38,
};

export const TRAVEL_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: 'id' as const,
  cluster: true,
  clusterMaxZoom: 12,
  clusterRadius: 38,
};

export const NEWS_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: NEWS_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 11,
  clusterRadius: 34,
  clusterProperties: {
    leadRank: [
      'min',
      [
        'match',
        ['get', 'category'],
        'crime',
        1,
        'weather_disaster',
        2,
        'transport',
        3,
        'politics',
        4,
        'civic',
        5,
        'economy',
        6,
        'health',
        7,
        'education',
        8,
        9,
      ],
    ],
    sumStack: ['+', ['coalesce', ['get', 'stack_count'], 1]],
  },
};

export const ALERT_PIN_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: ALERT_OVERLAY_SPEC.promote_id,
};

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
  hoveredTravelPinId?: string | null;
  selectedTravelPinId?: string | null;
  travelShowNewsAlerts?: boolean;
  newsCategories?: ContractNewsCategory[];
  newsTimeWindow?: NewsTimeWindow | null;
  hoveredNewsPinId?: string | null;
  selectedNewsPinId?: string | null;
  hoveredAlertPinId?: string | null;
  selectedAlertPinId?: string | null;
  developingEventActive?: boolean;
  developingEventTier?: DevelopingEventTier;
  developingEventAffectedSlugs?: string[];
  hoveredEventStepId?: string | null;
  selectedEventStepId?: string | null;
  showExploredLayer?: boolean;
  exploredDistrictSlugs?: string[];
}

export interface MapDataSnapshot {
  districts: GeoJSON.FeatureCollection | null;
  countryBorder?: GeoJSON.FeatureCollection | null;
  centroids: GeoJSON.FeatureCollection | null;
  foodPins: FoodPinsFeatureCollection | null;
  travelPins?: TravelPinsFeatureCollection | null;
  newsPins?: NewsDaySliceFeatureCollection | null;
  newsSpiderLines?: GeoJSON.FeatureCollection | null;
  alertPins?: AlertOverlayFeatureCollection | null;
  developingEventPins?: GeoJSON.FeatureCollection | null;
  developingEventTrajectory?: GeoJSON.FeatureCollection | null;
}
