import type { GeoJSONSource, Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import {
  ALERT_PIN_LAYER_IDS,
  ALERT_PIN_SOURCE_OPTIONS,
  DEVELOPING_EVENT_DISTRICT_LAYER_IDS,
  DEVELOPING_EVENT_LAYER_IDS,
  DEVELOPING_EVENT_PINS_SOURCE_ID,
  DEVELOPING_EVENT_PINS_SOURCE_OPTIONS,
  DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID,
  EMPTY_GEOJSON,
  FOOD_CLUSTER_SOURCE_OPTIONS,
  NEWS_CLUSTER_SOURCE_OPTIONS,
  NEWS_PIN_LAYER_IDS,
  NEWS_SPIDER_LINES_SOURCE_ID,
  TRAVEL_CLUSTER_SOURCE_OPTIONS,
  TRAVEL_LAYER_IDS,
  WEATHER_LAYER_IDS,
  buildAllMapLayers,
  buildNewsClusterIconImageExpression,
  buildNewsPinIconImageExpression,
  buildNewsStackPillImageExpression,
  buildWeatherFillColorExpression,
  buildWeatherFillOpacityExpression,
  getDevelopingEventAccentColor,
  getNewsLayerFilters,
  getNewsPinOpacity,
  getWeatherOutlineColor,
  prepareHybridNewsFeatures,
  resolveV2AlertOutlineState,
  type MapDataSnapshot,
  type MapLayerContext,
} from './layers';
import { MAP_TOKENS } from '@/styles/mapTokens';
import { getAlertBadgeImageId, registerAlertBadgeIcons } from './alertBadgeIcons';
import {
  getFoodVideoBadgeImageId,
  getTravelVideoBadgeImageId,
  registerFoodMapIcons,
  registerTravelMapIcons,
} from './icons';
import {
  NEWS_PIN_PALETTE,
  getNewsAlertPipImageId,
  registerNewsMapIcons,
} from './newsIcons';

export const FOOD_LAYER_IDS = [
  'food-clusters',
  'food-cluster-count',
  'food-pois-selected-halo',
  'food-pois-circle',
  'food-pois-glyph',
  'food-pois-video-badge',
  'food-pois-label',
] as const;

export const CUSTOM_MAP_LAYER_IDS = [
  'districts-hit',
  'districts-explored-fill',
  ...WEATHER_LAYER_IDS,
  'districts-outline',
  'bangladesh-country-border',
  'districts-hover-outline',
  'districts-selected-fill',
  'districts-selected-outline',
  ...DEVELOPING_EVENT_DISTRICT_LAYER_IDS,
  'districts-alert-outline',
  'districts-alert-badge',
  ...ALERT_PIN_LAYER_IDS,
  ...NEWS_PIN_LAYER_IDS,
  ...DEVELOPING_EVENT_LAYER_IDS,
  'civic-labels',
  ...FOOD_LAYER_IDS,
  ...TRAVEL_LAYER_IDS,
] as const;

function getPreparedNewsPinsData(
  newsPins: MapDataSnapshot['newsPins']
): GeoJSON.FeatureCollection {
  if (!newsPins) return EMPTY_GEOJSON;
  const firstProps = newsPins.features[0]?.properties as unknown as
    | Record<string, unknown>
    | undefined;
  if (firstProps && 'density_scale' in firstProps) {
    return newsPins;
  }
  return prepareHybridNewsFeatures(newsPins).collection;
}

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
        'bangladesh-country-border': {
          type: 'geojson',
          data: data.countryBorder || EMPTY_GEOJSON,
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
        'travel-pois': {
          ...TRAVEL_CLUSTER_SOURCE_OPTIONS,
          data: data.travelPins || EMPTY_GEOJSON,
        },
        'news-pins': {
          ...NEWS_CLUSTER_SOURCE_OPTIONS,
          data: getPreparedNewsPinsData(data.newsPins),
        },
        [NEWS_SPIDER_LINES_SOURCE_ID]: {
          type: 'geojson',
          data: data.newsSpiderLines || EMPTY_GEOJSON,
        },
        'alert-pins': {
          ...ALERT_PIN_SOURCE_OPTIONS,
          data: data.alertPins || EMPTY_GEOJSON,
        },
        [DEVELOPING_EVENT_PINS_SOURCE_ID]: {
          ...DEVELOPING_EVENT_PINS_SOURCE_OPTIONS,
          data: data.developingEventPins || EMPTY_GEOJSON,
        },
        [DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID]: {
          type: 'geojson',
          data: data.developingEventTrajectory || EMPTY_GEOJSON,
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
  const showAlerts = ctx.overlays.alerts;
  const showWeather = Boolean(ctx.overlays.weather);
  const weatherMetric = ctx.weatherMetric ?? 'rain';
  const showNews = ctx.lens === 'news';
  const showTravelNewsAlerts =
    ctx.lens === 'travel' && Boolean(ctx.travelShowNewsAlerts);
  const showNewsPins = showNews || showTravelNewsAlerts;
  const showLabels = ctx.overlays.labels === 'auto';
  const showFood = ctx.lens === 'food';
  const showTravel = ctx.lens === 'travel';
  const exploredSlugs = ctx.exploredDistrictSlugs ?? [];
  const showExplored =
    Boolean(ctx.showExploredLayer) && !showWeather && exploredSlugs.length > 0;

  if (map.getLayer('districts-explored-fill')) {
    map.setLayoutProperty(
      'districts-explored-fill',
      'visibility',
      showExplored ? 'visible' : 'none'
    );
    map.setFilter('districts-explored-fill', [
      'in',
      ['get', 'district_code'],
      ['literal', exploredSlugs],
    ]);
    map.setPaintProperty(
      'districts-explored-fill',
      'fill-color',
      ctx.theme === 'dark' ? '#10b981' : '#005a43'
    );
    map.setPaintProperty(
      'districts-explored-fill',
      'fill-opacity',
      ctx.theme === 'dark' ? 0.18 : 0.14
    );
  }

  if (map.getLayer('weather-districts-fill')) {
    map.setLayoutProperty(
      'weather-districts-fill',
      'visibility',
      showWeather ? 'visible' : 'none'
    );
    map.setPaintProperty(
      'weather-districts-fill',
      'fill-color',
      buildWeatherFillColorExpression(weatherMetric, ctx.theme) as never
    );
    map.setPaintProperty(
      'weather-districts-fill',
      'fill-opacity',
      buildWeatherFillOpacityExpression(weatherMetric, ctx.theme) as never
    );
  }

  if (map.getLayer('weather-districts-outline')) {
    map.setLayoutProperty(
      'weather-districts-outline',
      'visibility',
      showWeather ? 'visible' : 'none'
    );
    map.setPaintProperty(
      'weather-districts-outline',
      'line-color',
      getWeatherOutlineColor(ctx.theme)
    );
  }

  registerAlertBadgeIcons(map, ctx.theme);
  registerFoodMapIcons(map, ctx.theme);
  registerTravelMapIcons(map, ctx.theme);
  registerNewsMapIcons(map, ctx.theme);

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
      !alertsHidden && showAlerts ? 'visible' : 'none'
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

  const alertPinVisibility = ctx.alertsStatus !== 'hidden' && showAlerts ? 'visible' : 'none';
  for (const id of ALERT_PIN_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', alertPinVisibility);
    }
  }
  if (map.getLayer('alert-pins-label')) {
    map.setLayoutProperty(
      'alert-pins-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
        : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], '']
    );
  }

  const newsTimeWindow = ctx.newsTimeWindow ?? null;
  const newsCategories = ctx.newsCategories ?? [];
  const newsPinVisibility = showNewsPins ? 'visible' : 'none';
  const tokens = MAP_TOKENS[ctx.theme];
  const newsPalette = NEWS_PIN_PALETTE[ctx.theme];
  for (const id of NEWS_PIN_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', newsPinVisibility);
    }
  }

  const newsFilters = getNewsLayerFilters(
    newsCategories,
    newsTimeWindow,
    showTravelNewsAlerts
  );
  if (map.getLayer('news-pins-selected-halo')) {
    map.setFilter('news-pins-selected-halo', newsFilters.allUnclustered as never);
    map.setPaintProperty('news-pins-selected-halo', 'circle-color', tokens.selectionHalo);
    map.setPaintProperty('news-pins-selected-halo', 'circle-stroke-color', tokens.selectionRing);
  }
  if (map.getLayer('news-pins-exact')) {
    map.setFilter('news-pins-exact', newsFilters.exact as never);
    map.setLayoutProperty(
      'news-pins-exact',
      'icon-image',
      buildNewsPinIconImageExpression('Exact', ctx.theme) as never
    );
  }
  if (map.getLayer('news-pins-upazila')) {
    map.setFilter('news-pins-upazila', newsFilters.upazila as never);
    map.setLayoutProperty(
      'news-pins-upazila',
      'icon-image',
      buildNewsPinIconImageExpression('Upazila', ctx.theme) as never
    );
  }
  if (map.getLayer('news-pins-district')) {
    map.setFilter('news-pins-district', newsFilters.district as never);
    map.setLayoutProperty(
      'news-pins-district',
      'icon-image',
      buildNewsPinIconImageExpression('District-wide', ctx.theme) as never
    );
  }
  if (map.getLayer('news-pins-stack-badge')) {
    map.setFilter('news-pins-stack-badge', newsFilters.stackBadge as never);
    map.setLayoutProperty(
      'news-pins-stack-badge',
      'icon-image',
      buildNewsStackPillImageExpression(['coalesce', ['get', 'stack_extra'], 0], ctx.theme) as never
    );
  }
  if (map.getLayer('news-cluster-count')) {
    map.setLayoutProperty(
      'news-cluster-count',
      'icon-image',
      buildNewsStackPillImageExpression(
        ['-', ['coalesce', ['get', 'sumStack'], ['get', 'point_count']], 1],
        ctx.theme
      ) as never
    );
  }
  if (map.getLayer('news-clusters')) {
    map.setLayoutProperty(
      'news-clusters',
      'icon-image',
      buildNewsClusterIconImageExpression(ctx.theme) as never
    );
  }
  if (map.getLayer('news-pins-alert-pip')) {
    map.setFilter('news-pins-alert-pip', newsFilters.alertPip as never);
    map.setLayoutProperty(
      'news-pins-alert-pip',
      'icon-image',
      getNewsAlertPipImageId(ctx.theme)
    );
  }
  if (map.getLayer('news-pins-label')) {
    map.setFilter('news-pins-label', newsFilters.allUnclustered as never);
    map.setLayoutProperty(
      'news-pins-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
        : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], '']
    );
    map.setPaintProperty(
      'news-pins-label',
      'text-color',
      ctx.theme === 'dark' ? '#f8fafc' : '#0f172a'
    );
    map.setPaintProperty(
      'news-pins-label',
      'text-halo-color',
      ctx.theme === 'dark' ? '#020617' : '#ffffff'
    );
  }

  const eventDimFactor = ctx.developingEventActive ? 0.2 : 1;
  const newsPinOpacity = getNewsPinOpacity(newsTimeWindow, 0.95) * eventDimFactor;
  if (map.getLayer('news-spider-lines')) {
    map.setPaintProperty(
      'news-spider-lines',
      'line-color',
      ctx.theme === 'dark' ? '#94a3b8' : '#64748b'
    );
    map.setPaintProperty(
      'news-spider-lines',
      'line-opacity',
      (0.85 * eventDimFactor) as never
    );
  }
  if (map.getLayer('news-cluster-count')) {
    map.setPaintProperty('news-cluster-count', 'text-color', newsPalette.pillText);
    map.setPaintProperty('news-cluster-count', 'icon-opacity', newsPinOpacity as never);
    map.setPaintProperty('news-cluster-count', 'text-opacity', eventDimFactor as never);
  }
  if (map.getLayer('news-pins-stack-badge')) {
    map.setPaintProperty('news-pins-stack-badge', 'text-color', newsPalette.pillText);
    map.setPaintProperty('news-pins-stack-badge', 'text-opacity', newsPinOpacity as never);
  }
  for (const id of [
    'news-clusters',
    'news-pins-exact',
    'news-pins-upazila',
    'news-pins-district',
    'news-pins-stack-badge',
    'news-pins-alert-pip',
  ] as const) {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, 'icon-opacity', newsPinOpacity as never);
    }
  }
  if (map.getLayer('news-pins-selected-halo')) {
    map.setPaintProperty(
      'news-pins-selected-halo',
      'circle-opacity',
      [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.9 * eventDimFactor,
        ['boolean', ['feature-state', 'hover'], false],
        0.35 * eventDimFactor,
        0,
      ] as never
    );
    map.setPaintProperty(
      'news-pins-selected-halo',
      'circle-stroke-opacity',
      [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.95 * eventDimFactor,
        ['boolean', ['feature-state', 'hover'], false],
        0.55 * eventDimFactor,
        0,
      ] as never
    );
  }
  if (map.getLayer('news-pins-label')) {
    map.setPaintProperty('news-pins-label', 'text-opacity', newsPinOpacity as never);
  }

  // Event Story Mode (v2.5) layers & affected district highlight
  const eventActive = Boolean(ctx.developingEventActive);
  const eventVis = eventActive ? 'visible' : 'none';
  const eventAccent = getDevelopingEventAccentColor(ctx.developingEventTier, ctx.theme);
  const affectedFilter = [
    'in',
    ['get', 'district_code'],
    ['literal', ctx.developingEventAffectedSlugs ?? []],
  ];

  if (map.getLayer('districts-event-affected-fill')) {
    map.setLayoutProperty('districts-event-affected-fill', 'visibility', eventVis);
    map.setFilter('districts-event-affected-fill', affectedFilter as never);
    map.setPaintProperty('districts-event-affected-fill', 'fill-color', eventAccent);
  }
  if (map.getLayer('districts-event-affected-outline')) {
    map.setLayoutProperty('districts-event-affected-outline', 'visibility', eventVis);
    map.setFilter('districts-event-affected-outline', affectedFilter as never);
    map.setPaintProperty('districts-event-affected-outline', 'line-color', eventAccent);
  }
  for (const id of DEVELOPING_EVENT_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', eventVis);
    }
  }
  if (map.getLayer('developing-event-trajectory-line')) {
    map.setPaintProperty('developing-event-trajectory-line', 'line-color', eventAccent);
  }
  if (map.getLayer('developing-event-pins-halo')) {
    map.setPaintProperty('developing-event-pins-halo', 'circle-color', eventAccent);
  }
  if (map.getLayer('developing-event-pins-circle')) {
    map.setPaintProperty('developing-event-pins-circle', 'circle-color', eventAccent);
  }
  if (map.getLayer('developing-event-pins-label')) {
    map.setLayoutProperty(
      'developing-event-pins-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
        : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], '']
    );
  }

  if (map.getLayer('civic-labels')) {
    map.setLayoutProperty('civic-labels', 'visibility', showLabels ? 'visible' : 'none');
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

  if (map.getLayer('food-pois-video-badge')) {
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

  const travelVisibility = showTravel ? 'visible' : 'none';
  for (const id of TRAVEL_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', travelVisibility);
    }
  }

  if (map.getLayer('travel-pois-video-badge')) {
    map.setLayoutProperty(
      'travel-pois-video-badge',
      'icon-image',
      getTravelVideoBadgeImageId(ctx.theme)
    );
  }

  if (map.getLayer('travel-pois-label')) {
    map.setLayoutProperty(
      'travel-pois-label',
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

  if (ctx.selectedTravelPinId && map.getSource('travel-pois')) {
    try {
      map.setFeatureState(
        { source: 'travel-pois', id: ctx.selectedTravelPinId },
        { selected: true }
      );
    } catch {
      // Ignore if feature is currently inside a cluster
    }
  }

  if (ctx.hoveredTravelPinId && map.getSource('travel-pois')) {
    try {
      map.setFeatureState(
        { source: 'travel-pois', id: ctx.hoveredTravelPinId },
        { hover: true }
      );
    } catch {
      // Ignore if feature is currently inside a cluster
    }
  }

  if (ctx.selectedNewsPinId && map.getSource('news-pins')) {
    try {
      map.setFeatureState(
        { source: 'news-pins', id: ctx.selectedNewsPinId },
        { selected: true }
      );
    } catch {
      // Ignore if feature is currently inside a cluster
    }
  }

  if (ctx.hoveredNewsPinId && map.getSource('news-pins')) {
    try {
      map.setFeatureState(
        { source: 'news-pins', id: ctx.hoveredNewsPinId },
        { hover: true }
      );
    } catch {
      // Ignore if feature is currently inside a cluster
    }
  }

  if (ctx.selectedAlertPinId && map.getSource('alert-pins')) {
    try {
      map.setFeatureState(
        { source: 'alert-pins', id: ctx.selectedAlertPinId },
        { selected: true }
      );
    } catch {
      // Ignore transient source update
    }
  }

  if (ctx.hoveredAlertPinId && map.getSource('alert-pins')) {
    try {
      map.setFeatureState(
        { source: 'alert-pins', id: ctx.hoveredAlertPinId },
        { hover: true }
      );
    } catch {
      // Ignore transient source update
    }
  }

  if (ctx.selectedEventStepId && map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
    try {
      map.setFeatureState(
        { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: ctx.selectedEventStepId },
        { selected: true }
      );
    } catch {
      // Ignore transient source update
    }
  }

  if (ctx.hoveredEventStepId && map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
    try {
      map.setFeatureState(
        { source: DEVELOPING_EVENT_PINS_SOURCE_ID, id: ctx.hoveredEventStepId },
        { hover: true }
      );
    } catch {
      // Ignore transient source update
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
  const borderData = data.countryBorder || EMPTY_GEOJSON;
  const centData = data.centroids || EMPTY_GEOJSON;
  const foodData = data.foodPins || EMPTY_GEOJSON;
  const travelData = data.travelPins || EMPTY_GEOJSON;
  const newsData = getPreparedNewsPinsData(data.newsPins);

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

  if (!map.getSource('bangladesh-country-border')) {
    map.addSource('bangladesh-country-border', {
      type: 'geojson',
      data: borderData,
    });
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

  if (!map.getSource('travel-pois')) {
    map.addSource('travel-pois', {
      ...TRAVEL_CLUSTER_SOURCE_OPTIONS,
      data: travelData,
    });
  }

  if (!map.getSource('news-pins')) {
    map.addSource('news-pins', {
      ...NEWS_CLUSTER_SOURCE_OPTIONS,
      data: newsData,
    });
  }

  if (!map.getSource(NEWS_SPIDER_LINES_SOURCE_ID)) {
    map.addSource(NEWS_SPIDER_LINES_SOURCE_ID, {
      type: 'geojson',
      data: data.newsSpiderLines || EMPTY_GEOJSON,
    });
  }

  if (!map.getSource('alert-pins')) {
    map.addSource('alert-pins', {
      ...ALERT_PIN_SOURCE_OPTIONS,
      data: data.alertPins || EMPTY_GEOJSON,
    });
  }

  if (!map.getSource(DEVELOPING_EVENT_PINS_SOURCE_ID)) {
    map.addSource(DEVELOPING_EVENT_PINS_SOURCE_ID, {
      ...DEVELOPING_EVENT_PINS_SOURCE_OPTIONS,
      data: data.developingEventPins || EMPTY_GEOJSON,
    });
  }

  if (!map.getSource(DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID)) {
    map.addSource(DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID, {
      type: 'geojson',
      data: data.developingEventTrajectory || EMPTY_GEOJSON,
    });
  }

  registerAlertBadgeIcons(map, ctx.theme);
  registerFoodMapIcons(map, ctx.theme);
  registerTravelMapIcons(map, ctx.theme);
  registerNewsMapIcons(map, ctx.theme);

  for (const layer of buildAllMapLayers(ctx)) {
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer);
    }
  }

  syncMapLayerState(map, ctx);
}
