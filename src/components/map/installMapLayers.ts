import type { GeoJSONSource, Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import {
  EMPTY_GEOJSON,
  FOOD_CLUSTER_SOURCE_OPTIONS,
  buildAllMapLayers,
  resolveV2AlertOutlineState,
  type MapDataSnapshot,
  type MapLayerContext,
} from './layers';
import { getAlertBadgeImageId, registerAlertBadgeIcons } from './alertBadgeIcons';
import { getFoodVideoBadgeImageId, registerFoodMapIcons } from './icons';

export const FOOD_LAYER_IDS = [
  'food-clusters',
  'food-cluster-count',
  'food-pois-video-ring',
  'food-pois-selected-halo',
  'food-pois-circle',
  'food-pois-glyph',
  'food-pois-video-badge',
  'food-pois-label',
] as const;

export const CUSTOM_MAP_LAYER_IDS = [
  'districts-hit',
  'districts-fill',
  'districts-outline',
  'districts-hover-outline',
  'districts-selected-outline',
  'news-density-circles',
  'priority-beacons-halo',
  'priority-beacons-circle',
  'priority-beacons-count',
  'civic-labels',
  ...FOOD_LAYER_IDS,
] as const;

/**
 * Merges custom sources and layers into an incoming MapLibre basemap style
 * (used with `transformStyle` during initial load and `map.setStyle`).
 */
export function buildTransformedStyle(
  nextStyle: StyleSpecification,
  ctx: MapLayerContext,
  data: MapDataSnapshot
): StyleSpecification {
  try {
    return {
      ...nextStyle,
      sources: {
        ...nextStyle.sources,
        'bangladesh-districts': {
          type: 'geojson',
          data: data.districts || EMPTY_GEOJSON,
          promoteId: 'district_code',
        },
        'district-centroids': {
          type: 'geojson',
          data: data.centroids || EMPTY_GEOJSON,
          promoteId: 'district_code',
        },
        'food-pois': {
          ...FOOD_CLUSTER_SOURCE_OPTIONS,
          data: data.foodPins || EMPTY_GEOJSON,
        },
      },
      layers: [...nextStyle.layers, ...buildAllMapLayers(ctx)],
    } as StyleSpecification;
  } catch (err) {
    console.error('[Aparajeyo transformStyle error]', err);
    return nextStyle;
  }
}

/**
 * Re-applies active layer visibility, language text-fields, district filters,
 * and food pin feature-states onto an already-installed map style.
 */
export function syncMapLayerState(map: MapLibreMap, ctx: MapLayerContext): void {
  const showPriority = ctx.activeLayers.has('priority');
  const showNews = ctx.activeLayers.has('news');
  const showCivic = ctx.activeLayers.has('civic');
  const showFood = ctx.activeLayers.has('food');

  const priorityVisibility = showPriority ? 'visible' : 'none';
  for (const id of [
    'districts-fill',
    'priority-beacons-halo',
    'priority-beacons-circle',
    'priority-beacons-count',
  ]) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', priorityVisibility);
    }
  }

  // v2 alert outline, glyph badge & food icon syncing
  if (ctx.uiVersion === 'v2') {
    registerAlertBadgeIcons(map, ctx.theme);
    registerFoodMapIcons(map, ctx.theme);

    if (map.getLayer('districts-alert-outline')) {
      const outlineState = resolveV2AlertOutlineState(ctx);
      map.setLayoutProperty('districts-alert-outline', 'visibility', outlineState.visibility);
      map.setFilter('districts-alert-outline', outlineState.filter);
    }

    if (map.getLayer('districts-alert-badge')) {
      const alertsHidden = ctx.alertsStatus === 'hidden';
      map.setLayoutProperty(
        'districts-alert-badge',
        'visibility',
        !alertsHidden && showPriority ? 'visible' : 'none'
      );
      map.setLayoutProperty('districts-alert-badge', 'text-field', [
        'get',
        ctx.language === 'bn' ? 'alertCountBn' : 'alertCountEn',
      ]);
      map.setLayoutProperty('districts-alert-badge', 'icon-image', [
        'match',
        ['get', 'highestSeverity'],
        'Critical',
        getAlertBadgeImageId('Critical', ctx.theme),
        'High',
        getAlertBadgeImageId('High', ctx.theme),
        'Advisory',
        getAlertBadgeImageId('Advisory', ctx.theme),
        getAlertBadgeImageId('Advisory', ctx.theme),
      ]);
    }
  }

  if (map.getLayer('news-density-circles')) {
    map.setLayoutProperty('news-density-circles', 'visibility', showNews ? 'visible' : 'none');
  }

  if (map.getLayer('civic-labels')) {
    map.setLayoutProperty('civic-labels', 'visibility', showCivic ? 'visible' : 'none');
    map.setLayoutProperty('civic-labels', 'text-field', [
      'get',
      ctx.language === 'bn' ? 'district_name_bn' : 'district_name',
    ]);
  }

  const foodVisibility = showFood ? 'visible' : 'none';
  for (const id of FOOD_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', foodVisibility);
    }
  }

  if (ctx.uiVersion === 'v2' && map.getLayer('food-pois-video-badge')) {
    map.setLayoutProperty(
      'food-pois-video-badge',
      'icon-image',
      getFoodVideoBadgeImageId(ctx.theme)
    );
  }

  if (map.getLayer('food-pois-label')) {
    map.setLayoutProperty(
      'food-pois-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
        : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], '']
    );
  }

  if (map.getLayer('districts-selected-fill')) {
    map.setFilter('districts-selected-fill', [
      '==',
      ['get', 'district_code'],
      ctx.selectedDistrictCode || '',
    ]);
  }

  if (map.getLayer('districts-selected-outline')) {
    map.setFilter('districts-selected-outline', [
      '==',
      ['get', 'district_code'],
      ctx.selectedDistrictCode || '',
    ]);
  }

  if (map.getLayer('districts-hover-outline')) {
    map.setFilter('districts-hover-outline', [
      '==',
      ['get', 'district_code'],
      ctx.hoveredDistrictCode || '',
    ]);
  }

  if (ctx.selectedFoodPinId && map.getSource('food-pois')) {
    try {
      map.setFeatureState(
        { source: 'food-pois', id: ctx.selectedFoodPinId },
        { selected: true }
      );
    } catch {
      // Ignore if feature is currently inside a cluster
    }
  }

  if (ctx.hoveredFoodPinId && map.getSource('food-pois')) {
    try {
      map.setFeatureState(
        { source: 'food-pois', id: ctx.hoveredFoodPinId },
        { hover: true }
      );
    } catch {
      // Ignore if feature is currently inside a cluster
    }
  }
}

/**
 * Idempotent installer: adds any missing custom sources and layers in canonical order,
 * pushes current GeoJSON snapshots if sources were missing, and re-applies store state.
 * Safe to invoke on initial load, `style.load`, `idle`, and after theme switches.
 */
export function installMapLayers(
  map: MapLibreMap,
  ctx: MapLayerContext,
  data: MapDataSnapshot
): void {
  if (!map.getStyle()) return;

  const distData = data.districts || EMPTY_GEOJSON;
  const centData = data.centroids || EMPTY_GEOJSON;
  const foodData = data.foodPins || EMPTY_GEOJSON;

  if (!map.getSource('bangladesh-districts')) {
    map.addSource('bangladesh-districts', {
      type: 'geojson',
      data: distData,
      promoteId: 'district_code',
    });
  } else if (data.districts) {
    // Keep existing source data intact unless explicitly pushed by loaders
    void (map.getSource('bangladesh-districts') as GeoJSONSource | undefined);
  }

  if (!map.getSource('district-centroids')) {
    map.addSource('district-centroids', {
      type: 'geojson',
      data: centData,
      promoteId: 'district_code',
    });
  }

  if (!map.getSource('food-pois')) {
    map.addSource('food-pois', {
      ...FOOD_CLUSTER_SOURCE_OPTIONS,
      data: foodData,
    });
  }

  if (ctx.uiVersion === 'v2') {
    registerAlertBadgeIcons(map, ctx.theme);
    registerFoodMapIcons(map, ctx.theme);
  }

  for (const layer of buildAllMapLayers(ctx)) {
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer);
    }
  }

  syncMapLayerState(map, ctx);
}
