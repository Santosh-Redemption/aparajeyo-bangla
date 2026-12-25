import type { GeoJSONSource, Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import {
  DARK_WATER_LAYERS,
  buildDarkBasemapLayers,
  darkWaterColor,
} from './layers/darkCanvas';
import {
  LIGHT_RIVER_COURSES_LAYER_ID,
  LIGHT_WATER_LAYERS,
  LIGHT_WATER_NAMES,
  LIGHT_WATER_NAMES_SOURCE_ID,
  LIGHT_WATER_NAME_LAYER_IDS,
  buildLightBasemapLayers,
  lightWaterColor,
} from './layers/lightCanvas';
import { getBasemapLabelVariants } from './layers/basemapLabels';
import {
  ALERT_PIN_LAYER_IDS,
  ALERT_PIN_SOURCE_OPTIONS,
  DEVELOPING_EVENT_DISTRICT_LAYER_IDS,
  DEVELOPING_EVENT_HEATMAP_LAYER_ID,
  DEVELOPING_EVENT_LAYER_IDS,
  DEVELOPING_EVENT_PINS_SOURCE_ID,
  DEVELOPING_EVENT_PINS_SOURCE_OPTIONS,
  DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID,
  EMPTY_GEOJSON,
  EXTERIOR_VEIL_LAYER_ID,
  EXTERIOR_VEIL_SOURCE_ID,
  FOOD_CLUSTER_SOURCE_OPTIONS,
  FOOD_LAYER_IDS,
  NEWS_BLOOM_DIM_OPACITY,
  NEWS_CLUSTER_SOURCE_OPTIONS,
  NEWS_PIN_LAYER_IDS,
  OVERLAY_BLOOM_DIM_OPACITY,
  TRAVEL_CLUSTER_SOURCE_OPTIONS,
  TRAVEL_LAYER_IDS,
  WEATHER_LAYER_IDS,
  buildAlertPinIconImageExpression,
  buildAlertStreetStackIconImageExpression,
  buildAllMapLayers,
  buildDevelopingEventDistrictFillColorExpression,
  buildDevelopingEventDistrictFillOpacityExpression,
  buildDevelopingEventHeatmapPaint,
  buildFoodPinIconImageExpression,
  buildFoodStreetStackIconImageExpression,
  buildNewsPinIconImageExpression,
  buildNewsStreetStackIconImageExpression,
  buildTravelPinIconImageExpression,
  buildTravelStreetStackIconImageExpression,
  buildWeatherFillColorExpression,
  buildWeatherFillOpacityExpression,
  getAlertLayerFilters,
  getDevelopingEventAccentColor,
  getFoodLayerFilters,
  getNewsLayerFilters,
  getNewsPinOpacity,
  getTravelLayerFilters,
  getWeatherOutlineColor,
  prepareAdaptiveDensityAlertFeatures,
  prepareAdaptiveDensityFoodFeatures,
  prepareAdaptiveDensityNewsFeatures,
  prepareAdaptiveDensityTravelFeatures,
  resolveV2AlertOutlineState,
  type MapDataSnapshot,
  type MapLayerContext,
} from './layers';
import { ALERT_SEVERITIES } from '@/features/news';
import { MAP_TOKENS } from '@/styles/mapTokens';
import {
  ALERT_SEVERITY_PIN_FILL,
  ensureAlertPinIconsForFeatures,
  getAlertClusterPipImageId,
  getAlertCountPillImageId,
  getAlertSeverityPipImageId,
  registerAlertBaseIcons,
} from './alertIcons';
import {
  getFoodCountPillImageId,
  getFoodVideoPipImageId,
  registerFoodDirection3Icons,
} from './foodIcons';
import {
  registerFoodMapIcons,
  registerTravelMapIcons,
} from './icons';
import {
  NEWS_PIN_PALETTE,
  getNewsAlertPipImageId,
  getNewsDcOfficeImageId,
  getNewsOrbitBadgeImageId,
  registerNewsMapIcons,
} from './newsIcons';
import {
  getTravelCountPillImageId,
  getTravelVideoPipImageId,
  registerTravelDirection3Icons,
} from './travelIcons';

export { FOOD_LAYER_IDS };

export const CUSTOM_MAP_LAYER_IDS = [
  EXTERIOR_VEIL_LAYER_ID,
  'districts-hit',
  ...WEATHER_LAYER_IDS,
  'districts-explored-fill',
  LIGHT_RIVER_COURSES_LAYER_ID,
  'districts-outline',
  'bangladesh-country-border',
  'districts-hover-outline',
  'districts-selected-fill',
  'districts-selected-outline',
  ...DEVELOPING_EVENT_DISTRICT_LAYER_IDS,
  'districts-alert-outline',
  ...ALERT_PIN_LAYER_IDS,
  ...LIGHT_WATER_NAME_LAYER_IDS,
  'civic-labels',
  ...FOOD_LAYER_IDS,
  ...TRAVEL_LAYER_IDS,
  ...NEWS_PIN_LAYER_IDS,
  ...DEVELOPING_EVENT_LAYER_IDS,
] as const;

function getPreparedFoodPinsData(
  foodPins: MapDataSnapshot['foodPins']
): GeoJSON.FeatureCollection {
  if (!foodPins) return EMPTY_GEOJSON;
  return prepareAdaptiveDensityFoodFeatures(foodPins);
}

function getPreparedTravelPinsData(
  travelPins: MapDataSnapshot['travelPins']
): GeoJSON.FeatureCollection {
  if (!travelPins) return EMPTY_GEOJSON;
  return prepareAdaptiveDensityTravelFeatures(travelPins);
}

function getPreparedAlertPinsData(
  alertPins: MapDataSnapshot['alertPins']
): GeoJSON.FeatureCollection {
  if (!alertPins) return EMPTY_GEOJSON;
  return prepareAdaptiveDensityAlertFeatures(alertPins);
}

function getPreparedNewsPinsData(
  newsPins: MapDataSnapshot['newsPins']
): GeoJSON.FeatureCollection {
  if (!newsPins) return EMPTY_GEOJSON;
  const allPrepared = newsPins.features.every((f) => {
    const props = f.properties as unknown as Record<string, unknown>;
    return (
      (f.properties.location_precision as string) !== 'National' &&
      'news_node_kind' in props
    );
  });
  if (allPrepared) {
    return newsPins;
  }
  return prepareAdaptiveDensityNewsFeatures(newsPins);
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
    const overlays = buildAllMapLayers(ctx);
    // Dark keeps the veil above the basemap labels; light slips it under them
    const layers =
      ctx.theme === 'dark'
        ? [...buildDarkBasemapLayers(nextStyle.layers, ctx), ...overlays]
        : [
            ...buildLightBasemapLayers(nextStyle.layers, ctx, overlays[0]),
            ...overlays.slice(1),
          ];
    return {
      ...nextStyle,
      sources: {
        ...nextStyle.sources,
        ...(ctx.theme === 'light' && {
          [LIGHT_WATER_NAMES_SOURCE_ID]: { type: 'geojson', data: LIGHT_WATER_NAMES },
        }),
        'bangladesh-districts': {
          type: 'geojson',
          data: data.districts || EMPTY_GEOJSON,
          promoteId: 'district_code',
        },
        'bangladesh-country-border': {
          type: 'geojson',
          data: data.countryBorder || EMPTY_GEOJSON,
        },
        [EXTERIOR_VEIL_SOURCE_ID]: {
          type: 'geojson',
          data: data.exteriorVeil || EMPTY_GEOJSON,
        },
        'district-centroids': {
          type: 'geojson',
          data: data.centroids || EMPTY_GEOJSON,
          promoteId: 'district_code',
        },
        'food-pois': {
          ...FOOD_CLUSTER_SOURCE_OPTIONS,
          data: getPreparedFoodPinsData(data.foodPins),
        },
        'travel-pois': {
          ...TRAVEL_CLUSTER_SOURCE_OPTIONS,
          data: getPreparedTravelPinsData(data.travelPins),
        },
        'news-pins': {
          ...NEWS_CLUSTER_SOURCE_OPTIONS,
          data: getPreparedNewsPinsData(data.newsPins),
        },
        'alert-pins': {
          ...ALERT_PIN_SOURCE_OPTIONS,
          data: getPreparedAlertPinsData(data.alertPins),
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
      layers,
    } as StyleSpecification;
  } catch (err) {
    console.error('[Aparajeyo transformStyle error]', err);
    return nextStyle;
  }
}

function isSameValue(current: unknown, next: unknown): boolean {
  return current !== undefined && JSON.stringify(current) === JSON.stringify(next);
}

/**
 * `syncMapLayerState` restates the whole map on every call, and each MapLibre setter requests a
 * repaint even when the value is unchanged. This view of the map drops those no-op writes.
 */
function changedWritesOnly(map: MapLibreMap) {
  return {
    getLayer: (id: string) => map.getLayer(id),
    getSource: (id: string) => map.getSource(id),
    setPaintProperty: ((id: string, name: never, value: never) => {
      if (!isSameValue(map.getPaintProperty?.(id, name), value)) {
        map.setPaintProperty(id, name, value);
      }
    }) as (id: string, name: string, value: unknown) => void,
    setLayoutProperty: ((id: string, name: never, value: never) => {
      if (!isSameValue(map.getLayoutProperty?.(id, name), value)) {
        map.setLayoutProperty(id, name, value);
      }
    }) as (id: string, name: string, value: unknown) => void,
    setFilter: (id: string, filter: Parameters<MapLibreMap['setFilter']>[1]) => {
      const current = map.getFilter?.(id);
      // A layer with no filter that is given none is unchanged too
      if (filter === undefined && current === undefined) return;
      if (!isSameValue(current, filter)) map.setFilter(id, filter);
    },
    setFeatureState: (
      target: Parameters<MapLibreMap['setFeatureState']>[0],
      state: Record<string, unknown>
    ) => {
      const current = map.getFeatureState?.(target) as Record<string, unknown> | undefined;
      if (current && Object.entries(state).every(([key, value]) => current[key] === value)) return;
      map.setFeatureState(target, state);
    },
  };
}

/** Tracks the last applied basemap label (theme, language) per map to avoid stringify-ing large expressions on every tick. */
const appliedBasemapLabels = new WeakMap<
  MapLibreMap,
  { theme: MapLayerContext['theme']; language: MapLayerContext['language'] }
>();

/**
 * Re-applies active layer visibility, language text-fields, district filters,
 * and food pin feature-states onto an already-installed map style.
 */
export function syncMapLayerState(rawMap: MapLibreMap, ctx: MapLayerContext): void {
  const map = changedWritesOnly(rawMap);
  const showAlerts = ctx.overlays.alerts;
  const showWeather = Boolean(ctx.overlays.weather);
  const weatherMetric = ctx.weatherMetric ?? 'rain';
  const showNews = ctx.lens === 'news';
  const showTravelNewsAlerts =
    ctx.lens === 'travel' && Boolean(ctx.travelShowNewsAlerts);
  const showNewsPins = showNews || showTravelNewsAlerts;
  const showFood = ctx.lens === 'food';
  const showTravel = ctx.lens === 'travel';
  const exploredSlugs = ctx.exploredDistrictSlugs ?? [];

  if (ctx.alertFeatures?.length) {
    ensureAlertPinIconsForFeatures(rawMap, ctx.alertFeatures, ctx.theme);
  }
  const showExplored =
    Boolean(ctx.showExploredLayer) && !showWeather && exploredSlugs.length > 0;

  // Follows the Weather layer, which changes without a new style
  const [waterLayers, waterColor] =
    ctx.theme === 'dark'
      ? [DARK_WATER_LAYERS, darkWaterColor(ctx)]
      : [LIGHT_WATER_LAYERS, lightWaterColor(ctx)];
  for (const [id, property] of waterLayers) {
    if (map.getLayer(id)) map.setPaintProperty(id, property, waterColor);
  }
  // Basemap names follow the language; English restores the style's own text and filter
  const prevLabels = appliedBasemapLabels.get(rawMap);
  if (!prevLabels || prevLabels.theme !== ctx.theme || prevLabels.language !== ctx.language) {
    let appliedAny = false;
    for (const [id, variants] of getBasemapLabelVariants(ctx.theme)) {
      if (!map.getLayer(id)) continue;
      appliedAny = true;
      const { textField, filter } = variants[ctx.language];
      map.setLayoutProperty(id, 'text-field', textField);
      if (variants.en.filter !== undefined || variants.bn.filter !== undefined) {
        map.setFilter(id, filter as Parameters<MapLibreMap['setFilter']>[1]);
      }
    }
    for (const id of LIGHT_WATER_NAME_LAYER_IDS) {
      if (map.getLayer(id)) {
        appliedAny = true;
        map.setLayoutProperty(id, 'text-field', ['get', ctx.language === 'bn' ? 'bn' : 'en']);
      }
    }
    if (appliedAny) {
      appliedBasemapLabels.set(rawMap, { theme: ctx.theme, language: ctx.language });
    }
  }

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

  registerFoodMapIcons(rawMap, ctx.theme);
  registerTravelMapIcons(rawMap, ctx.theme);
  registerFoodDirection3Icons(rawMap, ctx.theme);
  registerTravelDirection3Icons(rawMap, ctx.theme);
  registerAlertBaseIcons(rawMap, ctx.theme);
  registerNewsMapIcons(rawMap, ctx.theme);

  if (map.getLayer('districts-alert-outline')) {
    const outlineState = resolveV2AlertOutlineState(ctx);
    map.setLayoutProperty('districts-alert-outline', 'visibility', outlineState.visibility);
    map.setFilter('districts-alert-outline', outlineState.filter);
  }

  const isDark = ctx.theme === 'dark';
  const tokens = MAP_TOKENS[ctx.theme];
  const newsPalette = NEWS_PIN_PALETTE[ctx.theme];
  const orbitPillTextColor = isDark ? '#172026' : '#f4f1ea';
  const miniCenterFill = isDark ? '#f4f1ea' : '#172026';
  const miniCenterRing = isDark ? '#161e27' : '#ffffff';

  const alertPinVisibility = ctx.alertsStatus !== 'hidden' && showAlerts ? 'visible' : 'none';
  const alertBloomActiveId = ctx.alertBloomActiveId ?? null;
  const alertDimFactor = alertBloomActiveId ? OVERLAY_BLOOM_DIM_OPACITY : 1;
  const alertPinOpacity = 0.95 * alertDimFactor;
  const alertFilters = getAlertLayerFilters(alertBloomActiveId);
  const severeRingColor = ALERT_SEVERITY_PIN_FILL[ctx.theme].extreme;
  const alertSeverityPipImage: unknown[] = ['match', ['get', 'severity']];
  for (const sev of ALERT_SEVERITIES) {
    alertSeverityPipImage.push(sev, getAlertSeverityPipImageId(sev, ctx.theme));
  }
  alertSeverityPipImage.push(getAlertSeverityPipImageId('moderate', ctx.theme));

  for (const id of ALERT_PIN_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', alertPinVisibility);
    }
  }
  if (map.getLayer('alert-clusters')) {
    map.setPaintProperty('alert-clusters', 'circle-color', newsPalette.clusterFill);
    map.setPaintProperty('alert-clusters', 'circle-stroke-color', newsPalette.clusterRing);
    map.setPaintProperty('alert-clusters', 'circle-opacity', (0.92 * alertDimFactor) as never);
    map.setPaintProperty('alert-clusters', 'circle-stroke-opacity', alertDimFactor as never);
  }
  if (map.getLayer('alert-cluster-count')) {
    map.setPaintProperty('alert-cluster-count', 'text-color', newsPalette.clusterText);
    map.setPaintProperty('alert-cluster-count', 'text-opacity', alertDimFactor as never);
  }
  if (map.getLayer('alert-cluster-pip')) {
    map.setLayoutProperty(
      'alert-cluster-pip',
      'icon-image',
      getAlertClusterPipImageId(ctx.theme)
    );
    map.setPaintProperty('alert-cluster-pip', 'icon-opacity', alertDimFactor as never);
  }
  if (map.getLayer('alert-pins-selected-halo')) {
    map.setFilter('alert-pins-selected-halo', alertFilters.allUnclustered as never);
    map.setPaintProperty('alert-pins-selected-halo', 'circle-color', tokens.selectionHalo);
    map.setPaintProperty('alert-pins-selected-halo', 'circle-stroke-color', tokens.selectionRing);
    map.setPaintProperty(
      'alert-pins-selected-halo',
      'circle-opacity',
      [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.9 * alertDimFactor,
        ['boolean', ['feature-state', 'hover'], false],
        0.35 * alertDimFactor,
        0,
      ] as never
    );
    map.setPaintProperty(
      'alert-pins-selected-halo',
      'circle-stroke-opacity',
      [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.95 * alertDimFactor,
        ['boolean', ['feature-state', 'hover'], false],
        0.55 * alertDimFactor,
        0,
      ] as never
    );
  }
  if (map.getLayer('alert-pins-national')) {
    map.setFilter('alert-pins-national', alertFilters.national as never);
    map.setLayoutProperty(
      'alert-pins-national',
      'icon-image',
      buildAlertPinIconImageExpression('National', ctx.theme) as never
    );
    map.setPaintProperty('alert-pins-national', 'icon-opacity', alertPinOpacity as never);
  }
  if (map.getLayer('alert-pins-district')) {
    map.setFilter('alert-pins-district', alertFilters.district as never);
    map.setLayoutProperty(
      'alert-pins-district',
      'icon-image',
      buildAlertPinIconImageExpression('District-wide', ctx.theme) as never
    );
    map.setPaintProperty('alert-pins-district', 'icon-opacity', alertPinOpacity as never);
  }
  if (map.getLayer('alert-pins-exact')) {
    map.setFilter('alert-pins-exact', alertFilters.exact as never);
    map.setLayoutProperty(
      'alert-pins-exact',
      'icon-image',
      buildAlertPinIconImageExpression('Exact', ctx.theme) as never
    );
    map.setPaintProperty('alert-pins-exact', 'icon-opacity', alertPinOpacity as never);
  }
  if (map.getLayer('alert-pins-severity-pip')) {
    map.setFilter('alert-pins-severity-pip', alertFilters.severityPip as never);
    map.setLayoutProperty(
      'alert-pins-severity-pip',
      'icon-image',
      alertSeverityPipImage as never
    );
    map.setPaintProperty('alert-pins-severity-pip', 'icon-opacity', alertPinOpacity as never);
  }
  if (map.getLayer('alert-pins-street-stack')) {
    map.setFilter('alert-pins-street-stack', alertFilters.streetStack as never);
    map.setLayoutProperty(
      'alert-pins-street-stack',
      'icon-image',
      buildAlertStreetStackIconImageExpression(ctx.theme) as never
    );
    map.setPaintProperty('alert-pins-street-stack', 'icon-opacity', alertPinOpacity as never);
  }
  if (map.getLayer('alert-pins-street-stack-count')) {
    map.setFilter('alert-pins-street-stack-count', alertFilters.streetStack as never);
    map.setLayoutProperty(
      'alert-pins-street-stack-count',
      'icon-image',
      getAlertCountPillImageId(ctx.theme)
    );
    map.setPaintProperty('alert-pins-street-stack-count', 'icon-opacity', alertPinOpacity as never);
    map.setPaintProperty('alert-pins-street-stack-count', 'text-color', orbitPillTextColor);
    map.setPaintProperty('alert-pins-street-stack-count', 'text-opacity', alertPinOpacity as never);
  }
  if (map.getLayer('alert-pins-mini-orbit-center')) {
    map.setFilter('alert-pins-mini-orbit-center', alertFilters.miniOrbitCenter as never);
    map.setPaintProperty('alert-pins-mini-orbit-center', 'circle-color', miniCenterFill);
    map.setPaintProperty(
      'alert-pins-mini-orbit-center',
      'circle-stroke-color',
      [
        'case',
        ['==', ['get', 'has_high_severity'], true],
        severeRingColor,
        miniCenterRing,
      ] as never
    );
    map.setPaintProperty(
      'alert-pins-mini-orbit-center',
      'circle-opacity',
      (0.96 * alertDimFactor) as never
    );
    map.setPaintProperty(
      'alert-pins-mini-orbit-center',
      'circle-stroke-opacity',
      alertDimFactor as never
    );
  }
  if (map.getLayer('alert-pins-mini-orbit-center-count')) {
    map.setFilter('alert-pins-mini-orbit-center-count', alertFilters.miniOrbitCenter as never);
    map.setPaintProperty('alert-pins-mini-orbit-center-count', 'text-color', orbitPillTextColor);
    map.setPaintProperty(
      'alert-pins-mini-orbit-center-count',
      'text-opacity',
      alertDimFactor as never
    );
  }
  if (map.getLayer('alert-pins-label')) {
    map.setFilter('alert-pins-label', alertFilters.label as never);
    map.setLayoutProperty(
      'alert-pins-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
        : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], '']
    );
    map.setPaintProperty(
      'alert-pins-label',
      'text-color',
      isDark ? '#f8fafc' : '#0f172a'
    );
    map.setPaintProperty(
      'alert-pins-label',
      'text-halo-color',
      isDark ? '#020617' : '#ffffff'
    );
    map.setPaintProperty('alert-pins-label', 'text-opacity', alertPinOpacity as never);
  }

  const newsTimeWindow = showTravelNewsAlerts ? null : (ctx.newsTimeWindow ?? null);
  const newsCategories = ctx.newsCategories ?? [];
  const newsPinVisibility = showNewsPins ? 'visible' : 'none';
  for (const id of NEWS_PIN_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', newsPinVisibility);
    }
  }

  const activeBloomId = ctx.newsBloomActiveId ?? null;
  const newsFilters = getNewsLayerFilters(
    newsCategories,
    newsTimeWindow,
    showTravelNewsAlerts,
    activeBloomId
  );
  const dcLabelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'dc_label_bn'], ['get', 'dc_label_en'], '']
      : ['coalesce', ['get', 'dc_label_en'], ['get', 'dc_label_bn'], ''];

  for (const [haloId, haloFilter] of [
    ['news-pins-selected-halo', newsFilters.exact],
    ['news-pins-group-selected-halo', newsFilters.groupSelectedHalo],
  ] as const) {
    if (map.getLayer(haloId)) {
      map.setFilter(haloId, haloFilter as never);
      map.setPaintProperty(haloId, 'circle-color', tokens.selectionHalo);
      map.setPaintProperty(haloId, 'circle-stroke-color', tokens.selectionRing);
    }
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
  if (map.getLayer('news-pins-street-stack')) {
    map.setFilter('news-pins-street-stack', newsFilters.streetStack as never);
    map.setLayoutProperty(
      'news-pins-street-stack',
      'icon-image',
      buildNewsStreetStackIconImageExpression(ctx.theme) as never
    );
  }
  if (map.getLayer('news-pins-street-stack-count')) {
    map.setFilter('news-pins-street-stack-count', newsFilters.streetStack as never);
    map.setLayoutProperty(
      'news-pins-street-stack-count',
      'icon-image',
      getNewsOrbitBadgeImageId(ctx.theme)
    );
    map.setPaintProperty('news-pins-street-stack-count', 'text-color', orbitPillTextColor);
  }
  if (map.getLayer('news-pins-mini-orbit-center')) {
    map.setFilter('news-pins-mini-orbit-center', newsFilters.miniOrbitCenter as never);
    map.setPaintProperty(
      'news-pins-mini-orbit-center',
      'circle-color',
      isDark ? '#f4f1ea' : '#172026'
    );
    map.setPaintProperty(
      'news-pins-mini-orbit-center',
      'circle-stroke-color',
      [
        'case',
        ['==', ['get', 'has_travel_alert'], true],
        newsPalette.alertPip,
        isDark ? '#161e27' : '#ffffff',
      ] as never
    );
  }
  if (map.getLayer('news-pins-mini-orbit-center-count')) {
    map.setFilter('news-pins-mini-orbit-center-count', newsFilters.miniOrbitCenter as never);
    map.setPaintProperty('news-pins-mini-orbit-center-count', 'text-color', orbitPillTextColor);
  }
  if (map.getLayer('news-pins-dc-office')) {
    map.setFilter('news-pins-dc-office', newsFilters.dcOffice as never);
    map.setLayoutProperty(
      'news-pins-dc-office',
      'icon-image',
      getNewsDcOfficeImageId(ctx.theme)
    );
    map.setLayoutProperty('news-pins-dc-office', 'text-field', dcLabelField as never);
    map.setPaintProperty(
      'news-pins-dc-office',
      'text-color',
      isDark ? '#f4f1ea' : '#172026'
    );
    map.setPaintProperty(
      'news-pins-dc-office',
      'text-halo-color',
      isDark ? '#0b1218' : '#ffffff'
    );
  }
  if (map.getLayer('news-pins-dc-office-count')) {
    map.setFilter('news-pins-dc-office-count', newsFilters.dcOffice as never);
    map.setLayoutProperty(
      'news-pins-dc-office-count',
      'icon-image',
      getNewsOrbitBadgeImageId(ctx.theme)
    );
    map.setPaintProperty('news-pins-dc-office-count', 'text-color', orbitPillTextColor);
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
    map.setFilter('news-pins-label', newsFilters.label as never);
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
      isDark ? '#f8fafc' : '#0f172a'
    );
    map.setPaintProperty(
      'news-pins-label',
      'text-halo-color',
      isDark ? '#020617' : '#ffffff'
    );
  }

  const eventDimFactor =
    (ctx.developingEventActive ? 0.2 : 1) *
    (activeBloomId ? NEWS_BLOOM_DIM_OPACITY : 1);
  const newsPinOpacity = getNewsPinOpacity(newsTimeWindow, 0.95) * eventDimFactor;
  if (map.getLayer('news-clusters')) {
    map.setPaintProperty('news-clusters', 'circle-color', newsPalette.clusterFill);
    map.setPaintProperty('news-clusters', 'circle-stroke-color', newsPalette.clusterRing);
    map.setPaintProperty('news-clusters', 'circle-opacity', (0.92 * eventDimFactor) as never);
    map.setPaintProperty(
      'news-clusters',
      'circle-stroke-opacity',
      eventDimFactor as never
    );
  }
  if (map.getLayer('news-cluster-count')) {
    map.setPaintProperty('news-cluster-count', 'text-color', newsPalette.clusterText);
    map.setPaintProperty('news-cluster-count', 'text-opacity', eventDimFactor as never);
  }
  if (map.getLayer('news-pins-mini-orbit-center')) {
    map.setPaintProperty(
      'news-pins-mini-orbit-center',
      'circle-opacity',
      (0.96 * eventDimFactor) as never
    );
    map.setPaintProperty(
      'news-pins-mini-orbit-center',
      'circle-stroke-opacity',
      eventDimFactor as never
    );
  }
  if (map.getLayer('news-pins-mini-orbit-center-count')) {
    map.setPaintProperty(
      'news-pins-mini-orbit-center-count',
      'text-opacity',
      eventDimFactor as never
    );
  }
  for (const id of [
    'news-pins-exact',
    'news-pins-upazila',
    'news-pins-district',
    'news-pins-alert-pip',
    'news-pins-street-stack',
    'news-pins-street-stack-count',
    'news-pins-dc-office',
    'news-pins-dc-office-count',
  ] as const) {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, 'icon-opacity', newsPinOpacity as never);
    }
  }
  for (const id of [
    'news-pins-street-stack-count',
    'news-pins-dc-office',
    'news-pins-dc-office-count',
    'news-pins-label',
  ] as const) {
    if (map.getLayer(id)) {
      map.setPaintProperty(id, 'text-opacity', newsPinOpacity as never);
    }
  }
  for (const haloId of [
    'news-pins-selected-halo',
    'news-pins-group-selected-halo',
  ] as const) {
    if (map.getLayer(haloId)) {
      map.setPaintProperty(
        haloId,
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
        haloId,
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
  }

  // Event Story Mode (v2.5) + Editorial Glass / Heatmap Crisis Mode
  const eventActive = Boolean(ctx.developingEventActive);
  const eventVis = eventActive ? 'visible' : 'none';
  const useCrisisMode = eventActive && Boolean(ctx.developingEventClustered);
  const isHeatmap = useCrisisMode && ctx.developingEventMapView === 'heatmap';
  const showDistrictHeat =
    useCrisisMode && !isHeatmap && ctx.developingEventShowDistrictHeat !== false;
  const classicEventVis = eventActive && !useCrisisMode ? 'visible' : 'none';
  const heatmapVis = isHeatmap ? 'visible' : 'none';
  const eventAccent = getDevelopingEventAccentColor(ctx.developingEventTier, ctx.theme);
  const eventFillColor = showDistrictHeat
    ? buildDevelopingEventDistrictFillColorExpression(
        ctx.developingEventDistrictCounts,
        ctx.developingEventTier,
        ctx.theme
      )
    : eventAccent;
  const eventFillOpacity = buildDevelopingEventDistrictFillOpacityExpression(
    useCrisisMode ? ctx.developingEventDistrictCounts : undefined,
    useCrisisMode ? showDistrictHeat : true,
    isHeatmap,
    ctx.theme
  );
  const affectedFilter = [
    'in',
    ['get', 'district_code'],
    ['literal', ctx.developingEventAffectedSlugs ?? []],
  ];

  if (map.getLayer('districts-event-affected-fill')) {
    map.setLayoutProperty('districts-event-affected-fill', 'visibility', eventVis);
    map.setFilter('districts-event-affected-fill', affectedFilter as never);
    map.setPaintProperty('districts-event-affected-fill', 'fill-color', eventFillColor as never);
    map.setPaintProperty('districts-event-affected-fill', 'fill-opacity', eventFillOpacity);
  }
  if (map.getLayer('districts-event-affected-outline')) {
    map.setLayoutProperty('districts-event-affected-outline', 'visibility', eventVis);
    map.setFilter('districts-event-affected-outline', affectedFilter as never);
    map.setPaintProperty('districts-event-affected-outline', 'line-color', eventAccent);
    map.setPaintProperty('districts-event-affected-outline', 'line-opacity', isHeatmap ? 0.35 : 0.72);
  }
  if (map.getLayer(DEVELOPING_EVENT_HEATMAP_LAYER_ID)) {
    map.setLayoutProperty(DEVELOPING_EVENT_HEATMAP_LAYER_ID, 'visibility', heatmapVis);
    if (isHeatmap) {
      const heatPaint = buildDevelopingEventHeatmapPaint(
        ctx.developingEventTier,
        ctx.theme,
        ctx.developingEventAutoDissolveHeatmap ?? true
      );
      for (const [prop, val] of Object.entries(heatPaint)) {
        map.setPaintProperty(DEVELOPING_EVENT_HEATMAP_LAYER_ID, prop as never, val as never);
      }
    }
  }
  for (const id of DEVELOPING_EVENT_LAYER_IDS) {
    if (id === DEVELOPING_EVENT_HEATMAP_LAYER_ID) continue;
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', classicEventVis);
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
    map.setLayoutProperty('civic-labels', 'text-field', [
      'get',
      ctx.language === 'bn' ? 'district_name_bn' : 'district_name',
    ]);
  }

  const foodVisibility = showFood ? 'visible' : 'none';
  const foodBloomActiveId = ctx.foodBloomActiveId ?? null;
  const foodDimFactor = foodBloomActiveId ? OVERLAY_BLOOM_DIM_OPACITY : 1;
  const foodPinOpacity = 0.95 * foodDimFactor;
  const foodFilters = getFoodLayerFilters(foodBloomActiveId);

  for (const id of FOOD_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', foodVisibility);
    }
  }
  if (map.getLayer('food-clusters')) {
    map.setPaintProperty('food-clusters', 'circle-color', newsPalette.clusterFill);
    map.setPaintProperty('food-clusters', 'circle-stroke-color', newsPalette.clusterRing);
    map.setPaintProperty('food-clusters', 'circle-opacity', (0.92 * foodDimFactor) as never);
    map.setPaintProperty('food-clusters', 'circle-stroke-opacity', foodDimFactor as never);
  }
  if (map.getLayer('food-cluster-count')) {
    map.setPaintProperty('food-cluster-count', 'text-color', newsPalette.clusterText);
    map.setPaintProperty('food-cluster-count', 'text-opacity', foodDimFactor as never);
  }
  for (const [haloId, haloFilter] of [
    ['food-pois-selected-halo', foodFilters.pin],
    ['food-pois-group-selected-halo', foodFilters.groupSelectedHalo],
  ] as const) {
    if (map.getLayer(haloId)) {
      map.setFilter(haloId, haloFilter as never);
      map.setPaintProperty(haloId, 'circle-color', tokens.selectionHalo);
      map.setPaintProperty(haloId, 'circle-stroke-color', tokens.selectionRing);
      map.setPaintProperty(
        haloId,
        'circle-opacity',
        [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.9 * foodDimFactor,
          ['boolean', ['feature-state', 'hover'], false],
          0.35 * foodDimFactor,
          0,
        ] as never
      );
      map.setPaintProperty(
        haloId,
        'circle-stroke-opacity',
        [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.95 * foodDimFactor,
          ['boolean', ['feature-state', 'hover'], false],
          0.55 * foodDimFactor,
          0,
        ] as never
      );
    }
  }
  if (map.getLayer('food-pois-pin')) {
    map.setFilter('food-pois-pin', foodFilters.pin as never);
    map.setLayoutProperty(
      'food-pois-pin',
      'icon-image',
      buildFoodPinIconImageExpression(ctx.theme) as never
    );
    map.setPaintProperty('food-pois-pin', 'icon-opacity', foodPinOpacity as never);
  }
  if (map.getLayer('food-pois-video-badge')) {
    map.setFilter('food-pois-video-badge', foodFilters.videoBadge as never);
    map.setLayoutProperty(
      'food-pois-video-badge',
      'icon-image',
      getFoodVideoPipImageId(ctx.theme)
    );
    map.setPaintProperty('food-pois-video-badge', 'icon-opacity', foodPinOpacity as never);
  }
  if (map.getLayer('food-pois-street-stack')) {
    map.setFilter('food-pois-street-stack', foodFilters.streetStack as never);
    map.setLayoutProperty(
      'food-pois-street-stack',
      'icon-image',
      buildFoodStreetStackIconImageExpression(ctx.theme) as never
    );
    map.setPaintProperty('food-pois-street-stack', 'icon-opacity', foodPinOpacity as never);
  }
  if (map.getLayer('food-pois-street-stack-count')) {
    map.setFilter('food-pois-street-stack-count', foodFilters.streetStack as never);
    map.setLayoutProperty(
      'food-pois-street-stack-count',
      'icon-image',
      getFoodCountPillImageId(ctx.theme)
    );
    map.setPaintProperty('food-pois-street-stack-count', 'icon-opacity', foodPinOpacity as never);
    map.setPaintProperty('food-pois-street-stack-count', 'text-color', orbitPillTextColor);
    map.setPaintProperty('food-pois-street-stack-count', 'text-opacity', foodPinOpacity as never);
  }
  if (map.getLayer('food-pois-mini-orbit-center')) {
    map.setFilter('food-pois-mini-orbit-center', foodFilters.miniOrbitCenter as never);
    map.setPaintProperty('food-pois-mini-orbit-center', 'circle-color', miniCenterFill);
    map.setPaintProperty(
      'food-pois-mini-orbit-center',
      'circle-stroke-color',
      [
        'case',
        ['==', ['get', 'has_video'], true],
        newsPalette.alertPip,
        miniCenterRing,
      ] as never
    );
    map.setPaintProperty(
      'food-pois-mini-orbit-center',
      'circle-opacity',
      (0.96 * foodDimFactor) as never
    );
    map.setPaintProperty(
      'food-pois-mini-orbit-center',
      'circle-stroke-opacity',
      foodDimFactor as never
    );
  }
  if (map.getLayer('food-pois-mini-orbit-center-count')) {
    map.setFilter('food-pois-mini-orbit-center-count', foodFilters.miniOrbitCenter as never);
    map.setPaintProperty('food-pois-mini-orbit-center-count', 'text-color', orbitPillTextColor);
    map.setPaintProperty(
      'food-pois-mini-orbit-center-count',
      'text-opacity',
      foodDimFactor as never
    );
  }
  if (map.getLayer('food-pois-label')) {
    map.setFilter('food-pois-label', foodFilters.label as never);
    map.setLayoutProperty(
      'food-pois-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
        : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], '']
    );
    map.setPaintProperty('food-pois-label', 'text-color', tokens.hudText);
    map.setPaintProperty(
      'food-pois-label',
      'text-halo-color',
      isDark ? '#020617' : '#ffffff'
    );
    map.setPaintProperty('food-pois-label', 'text-opacity', foodPinOpacity as never);
  }

  const travelVisibility = showTravel ? 'visible' : 'none';
  const travelBloomActiveId = ctx.travelBloomActiveId ?? null;
  const travelDimFactor = travelBloomActiveId ? OVERLAY_BLOOM_DIM_OPACITY : 1;
  const travelPinOpacity = 0.95 * travelDimFactor;
  const travelFilters = getTravelLayerFilters(travelBloomActiveId);

  for (const id of TRAVEL_LAYER_IDS) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', travelVisibility);
    }
  }
  if (map.getLayer('travel-clusters')) {
    map.setPaintProperty('travel-clusters', 'circle-color', newsPalette.clusterFill);
    map.setPaintProperty('travel-clusters', 'circle-stroke-color', newsPalette.clusterRing);
    map.setPaintProperty('travel-clusters', 'circle-opacity', (0.92 * travelDimFactor) as never);
    map.setPaintProperty('travel-clusters', 'circle-stroke-opacity', travelDimFactor as never);
  }
  if (map.getLayer('travel-cluster-count')) {
    map.setPaintProperty('travel-cluster-count', 'text-color', newsPalette.clusterText);
    map.setPaintProperty('travel-cluster-count', 'text-opacity', travelDimFactor as never);
  }
  if (map.getLayer('travel-pois-selected-halo')) {
    map.setFilter('travel-pois-selected-halo', travelFilters.allUnclustered as never);
    map.setPaintProperty('travel-pois-selected-halo', 'circle-color', tokens.selectionHalo);
    map.setPaintProperty('travel-pois-selected-halo', 'circle-stroke-color', tokens.selectionRing);
    map.setPaintProperty(
      'travel-pois-selected-halo',
      'circle-opacity',
      [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.9 * travelDimFactor,
        ['boolean', ['feature-state', 'hover'], false],
        0.35 * travelDimFactor,
        0,
      ] as never
    );
    map.setPaintProperty(
      'travel-pois-selected-halo',
      'circle-stroke-opacity',
      [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.95 * travelDimFactor,
        ['boolean', ['feature-state', 'hover'], false],
        0.55 * travelDimFactor,
        0,
      ] as never
    );
  }
  if (map.getLayer('travel-pois-pin')) {
    map.setFilter('travel-pois-pin', travelFilters.pin as never);
    map.setLayoutProperty(
      'travel-pois-pin',
      'icon-image',
      buildTravelPinIconImageExpression(ctx.theme) as never
    );
    map.setPaintProperty('travel-pois-pin', 'icon-opacity', travelPinOpacity as never);
  }
  if (map.getLayer('travel-pois-video-badge')) {
    map.setFilter('travel-pois-video-badge', travelFilters.videoBadge as never);
    map.setLayoutProperty(
      'travel-pois-video-badge',
      'icon-image',
      getTravelVideoPipImageId(ctx.theme)
    );
    map.setPaintProperty('travel-pois-video-badge', 'icon-opacity', travelPinOpacity as never);
  }
  if (map.getLayer('travel-pois-street-stack')) {
    map.setFilter('travel-pois-street-stack', travelFilters.streetStack as never);
    map.setLayoutProperty(
      'travel-pois-street-stack',
      'icon-image',
      buildTravelStreetStackIconImageExpression(ctx.theme) as never
    );
    map.setPaintProperty('travel-pois-street-stack', 'icon-opacity', travelPinOpacity as never);
  }
  if (map.getLayer('travel-pois-street-stack-count')) {
    map.setFilter('travel-pois-street-stack-count', travelFilters.streetStack as never);
    map.setLayoutProperty(
      'travel-pois-street-stack-count',
      'icon-image',
      getTravelCountPillImageId(ctx.theme)
    );
    map.setPaintProperty('travel-pois-street-stack-count', 'icon-opacity', travelPinOpacity as never);
    map.setPaintProperty('travel-pois-street-stack-count', 'text-color', orbitPillTextColor);
    map.setPaintProperty('travel-pois-street-stack-count', 'text-opacity', travelPinOpacity as never);
  }
  if (map.getLayer('travel-pois-mini-orbit-center')) {
    map.setFilter('travel-pois-mini-orbit-center', travelFilters.miniOrbitCenter as never);
    map.setPaintProperty('travel-pois-mini-orbit-center', 'circle-color', miniCenterFill);
    map.setPaintProperty('travel-pois-mini-orbit-center', 'circle-stroke-color', miniCenterRing);
    map.setPaintProperty(
      'travel-pois-mini-orbit-center',
      'circle-opacity',
      (0.96 * travelDimFactor) as never
    );
    map.setPaintProperty(
      'travel-pois-mini-orbit-center',
      'circle-stroke-opacity',
      travelDimFactor as never
    );
  }
  if (map.getLayer('travel-pois-mini-orbit-center-count')) {
    map.setFilter('travel-pois-mini-orbit-center-count', travelFilters.miniOrbitCenter as never);
    map.setPaintProperty('travel-pois-mini-orbit-center-count', 'text-color', orbitPillTextColor);
    map.setPaintProperty(
      'travel-pois-mini-orbit-center-count',
      'text-opacity',
      travelDimFactor as never
    );
  }
  if (map.getLayer('travel-pois-label')) {
    map.setFilter('travel-pois-label', travelFilters.label as never);
    map.setLayoutProperty(
      'travel-pois-label',
      'text-field',
      ctx.language === 'bn'
        ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
        : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], '']
    );
    map.setPaintProperty('travel-pois-label', 'text-color', tokens.hudText);
    map.setPaintProperty(
      'travel-pois-label',
      'text-halo-color',
      isDark ? '#0f172a' : '#ffffff'
    );
    map.setPaintProperty('travel-pois-label', 'text-opacity', travelPinOpacity as never);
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
 * Safe to invoke on initial load, `style.load`, and after theme switches.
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
  const foodData = getPreparedFoodPinsData(data.foodPins);
  const travelData = getPreparedTravelPinsData(data.travelPins);
  const newsData = getPreparedNewsPinsData(data.newsPins);
  const alertData = getPreparedAlertPinsData(data.alertPins);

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

  if (ctx.theme === 'light' && !map.getSource(LIGHT_WATER_NAMES_SOURCE_ID)) {
    map.addSource(LIGHT_WATER_NAMES_SOURCE_ID, { type: 'geojson', data: LIGHT_WATER_NAMES });
  }

  if (!map.getSource(EXTERIOR_VEIL_SOURCE_ID)) {
    map.addSource(EXTERIOR_VEIL_SOURCE_ID, {
      type: 'geojson',
      data: data.exteriorVeil || EMPTY_GEOJSON,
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

  if (!map.getSource('alert-pins')) {
    map.addSource('alert-pins', {
      ...ALERT_PIN_SOURCE_OPTIONS,
      data: alertData,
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

  registerFoodMapIcons(map, ctx.theme);
  registerTravelMapIcons(map, ctx.theme);
  registerFoodDirection3Icons(map, ctx.theme);
  registerTravelDirection3Icons(map, ctx.theme);
  registerAlertBaseIcons(map, ctx.theme);
  if (alertData.features.length > 0) {
    ensureAlertPinIconsForFeatures(map, alertData.features, ctx.theme);
  }
  registerNewsMapIcons(map, ctx.theme);

  for (const layer of buildAllMapLayers(ctx)) {
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer);
    }
  }

  appliedBasemapLabels.delete(map);
  syncMapLayerState(map, ctx);
}
