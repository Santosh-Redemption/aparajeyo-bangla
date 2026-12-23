import type { LayerSpecification } from 'maplibre-gl';
import {
  NEWS_CATEGORIES,
  isEpochInNewsWindow,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
  type NewsTimeWindow,
} from '@/features/news';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { Theme } from '@/types';
import {
  NEWS_PIN_PALETTE,
  getNewsAlertPipImageId,
  getNewsPinImageId,
  type NewsPinPrecision,
} from '../newsIcons';
import type { MapLayerContext } from './types';

export const NEWS_PIN_LAYER_IDS = [
  'news-clusters',
  'news-cluster-count',
  'news-pins-selected-halo',
  'news-pins-district',
  'news-pins-upazila',
  'news-pins-exact',
  'news-pins-alert-pip',
  'news-pins-label',
] as const;

export function getNewsLayerFilters(
  newsCategories: ContractNewsCategory[],
  timeWindow: NewsTimeWindow | null,
  travelAlertsOnly = false
) {
  const extra: unknown[] = [];
  if (travelAlertsOnly) {
    extra.push(['==', ['get', 'is_travel_alert'], true]);
  } else if (newsCategories.length > 0) {
    extra.push(['in', ['get', 'category'], ['literal', newsCategories]]);
  }
  if (timeWindow !== null) {
    extra.push(['>=', ['get', 'event_time_epoch'], timeWindow.startEpoch]);
    if (timeWindow.endEpoch !== null) {
      extra.push(['<=', ['get', 'event_time_epoch'], timeWindow.endEpoch]);
    }
  }
  const unclusteredPredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ...extra,
  ];
  const allUnclustered = ['all', ...unclusteredPredicates];
  return {
    exact: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'location_precision'], 'Exact'], ...extra],
    upazila: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'location_precision'], 'Upazila'], ...extra],
    district: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'location_precision'], 'District-wide'], ...extra],
    alertPip: travelAlertsOnly
      ? ['all', ...unclusteredPredicates]
      : ['all', ...unclusteredPredicates, ['==', ['get', 'is_travel_alert'], true]],
    allUnclustered,
  };
}

export function getNewsPinOpacity(
  _timeWindow: NewsTimeWindow | null,
  maxOpacity = 0.95
) {
  return maxOpacity;
}

/**
 * Pure MapLibre `match` expression mapping `category` to baked Direction 3 pin image IDs.
 * Unknown or future category slugs fall back cleanly to `'other'` (`Newspaper`).
 */
export function buildNewsPinIconImageExpression(
  precision: NewsPinPrecision,
  theme: Theme
): unknown[] {
  const expr: unknown[] = ['match', ['get', 'category']];
  for (const cat of NEWS_CATEGORIES) {
    expr.push(cat, getNewsPinImageId(precision, cat, theme));
  }
  expr.push(getNewsPinImageId(precision, 'other', theme));
  return expr;
}

function buildPriorityTierScale(high: number, std: number, quiet: number): unknown[] {
  return [
    'case',
    [
      'any',
      ['in', ['get', 'category'], ['literal', ['crime', 'weather_disaster']]],
      ['==', ['get', 'is_travel_alert'], true],
      ['>=', ['coalesce', ['get', 'corroboration_index'], 0], 75],
    ],
    high,
    ['in', ['get', 'category'], ['literal', ['politics', 'civic', 'transport']]],
    std,
    quiet,
  ];
}

/**
 * Pure zoom + feature-property expression for Direction 3 3-tier priority pin sizing.
 * High-signal beats (`crime`, `weather_disaster`, travel alerts, corroboration >= 75)
 * scale largest; standard beats (`politics`, `civic`, `transport`) mid; local beats smallest.
 * Uses only zoom and feature properties so MapLibre `validateStyleMin` accepts it.
 */
export function buildNewsPinIconSizeExpression(): unknown[] {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    buildPriorityTierScale(1.04, 0.9, 0.78),
    10,
    buildPriorityTierScale(1.14, 1.0, 0.86),
    14,
    buildPriorityTierScale(1.28, 1.14, 0.98),
  ];
}

const COLOCATED_BASE_RADIUS_DEG = 0.00085; // ~95m
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));

/**
 * Deterministically fans out non-National news pins that share the same (or <11m)
 * coordinates using a golden-angle micro-spiral so co-located stories remain clickable
 * and distinct once expanded past `clusterMaxZoom`, without mutating the input slice.
 */
export function spreadColocatedNewsFeatures(
  fc: NewsDaySliceFeatureCollection
): NewsDaySliceFeatureCollection {
  const buckets = new Map<string, number[]>();

  for (let i = 0; i < fc.features.length; i++) {
    const f = fc.features[i];
    if ((f.properties.location_precision as string) === 'National') continue;
    if (f.geometry?.type !== 'Point') continue;
    const [lng, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
    const list = buckets.get(key);
    if (list) {
      list.push(i);
    } else {
      buckets.set(key, [i]);
    }
  }

  let hasCollision = false;
  for (const list of buckets.values()) {
    if (list.length >= 2) {
      hasCollision = true;
      break;
    }
  }
  if (!hasCollision) return fc;

  const features = fc.features.slice();
  for (const indices of buckets.values()) {
    if (indices.length < 2) continue;

    // Sort deterministically by id so coordinate assignment is independent of input order.
    const sorted = indices.slice().sort((a, b) => {
      const idA = String(features[a].properties.id ?? features[a].id ?? '');
      const idB = String(features[b].properties.id ?? features[b].id ?? '');
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });

    const n = sorted.length;
    for (let k = 0; k < n; k++) {
      const idx = sorted[k];
      const f = features[idx];
      const [lng, lat] = f.geometry.coordinates;
      const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      const r =
        n === 2
          ? COLOCATED_BASE_RADIUS_DEG
          : COLOCATED_BASE_RADIUS_DEG * Math.sqrt(k + 1);
      const angle = n === 2 ? k * Math.PI : k * GOLDEN_ANGLE_RAD;
      const nextLng = lng + (r * Math.cos(angle)) / cosLat;
      const nextLat = lat + r * Math.sin(angle);
      features[idx] = {
        ...f,
        geometry: {
          ...f.geometry,
          coordinates: [nextLng, nextLat],
        },
      };
    }
  }

  return {
    ...fc,
    features,
  };
}

export function applyNewsCountsToCentroids(
  centroids: GeoJSON.FeatureCollection,
  newsFc: NewsDaySliceFeatureCollection | null,
  timeWindow: NewsTimeWindow | null
): GeoJSON.FeatureCollection {
  const countsBySlug = new Map<string, number>();
  if (newsFc) {
    for (const feature of newsFc.features) {
      if ((feature.properties.location_precision as string) === 'National' || !feature.properties.district_id) {
        continue;
      }
      if (!isEpochInNewsWindow(feature.properties.event_time_epoch, timeWindow)) {
        continue;
      }
      const slug = districtPcodeToSlug(feature.properties.district_id);
      if (!slug) continue;
      countsBySlug.set(slug, (countsBySlug.get(slug) ?? 0) + 1);
    }
  }

  return {
    ...centroids,
    features: centroids.features.map((f) => {
      const slug = String(f.properties?.district_code ?? '');
      return {
        ...f,
        properties: {
          ...f.properties,
          newsCount: countsBySlug.get(slug) ?? 0,
        },
      };
    }),
  };
}

/**
 * Pure MapLibre layer specs for Broadsheet Ink live Contract v2.1 News pins and clusters.
 * Shared identically by the News overlay (`lens === 'news'`) and co-rendered Travel alerts
 * (`lens === 'travel' && travelShowNewsAlerts`).
 */
export function buildNewsLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const tokens = MAP_TOKENS[ctx.theme];
  const palette = NEWS_PIN_PALETTE[ctx.theme];
  const showNews = ctx.lens === 'news';
  const showTravelNewsAlerts =
    ctx.lens === 'travel' && Boolean(ctx.travelShowNewsAlerts);
  const showNewsPins = showNews || showTravelNewsAlerts;
  const newsTimeWindow = ctx.newsTimeWindow ?? null;
  const newsCategories = ctx.newsCategories ?? [];
  const visibility = showNewsPins ? 'visible' : 'none';

  const filters = getNewsLayerFilters(
    newsCategories,
    newsTimeWindow,
    showTravelNewsAlerts
  );
  const pinOpacity = getNewsPinOpacity(newsTimeWindow, 0.95);

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];

  // Pure zoom + feature-property interpolation: MapLibre rejects feature-state in layout icon-size.
  // Hover and selected states are expressed by the paint-driven `news-pins-selected-halo` layer.
  const pinIconSize = buildNewsPinIconSizeExpression();

  return [
    {
      id: 'news-clusters',
      type: 'circle',
      source: 'news-pins',
      filter: ['has', 'point_count'],
      layout: { visibility },
      paint: {
        'circle-color': palette.clusterFill,
        'circle-radius': ['step', ['get', 'point_count'], 13, 10, 17, 30, 21],
        'circle-stroke-width': 2.4,
        'circle-stroke-color': palette.clusterRing,
        'circle-opacity': 0.92,
      },
    } as LayerSpecification,
    {
      id: 'news-cluster-count',
      type: 'symbol',
      source: 'news-pins',
      filter: ['has', 'point_count'],
      layout: {
        visibility,
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Open Sans Bold'],
        'text-size': 11.5,
      },
      paint: {
        'text-color': palette.clusterText,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-selected-halo',
      type: 'circle',
      source: 'news-pins',
      filter: filters.allUnclustered as never,
      layout: { visibility },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6,
          20,
          10,
          23,
          14,
          26,
        ] as never,
        'circle-color': tokens.selectionHalo,
        'circle-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.9,
          ['boolean', ['feature-state', 'hover'], false],
          0.35,
          0,
        ],
        'circle-stroke-color': tokens.selectionRing,
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.5,
          ['boolean', ['feature-state', 'hover'], false],
          1.5,
          0,
        ],
        'circle-stroke-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.95,
          ['boolean', ['feature-state', 'hover'], false],
          0.55,
          0,
        ],
      },
    } as LayerSpecification,
    {
      id: 'news-pins-district',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.district as never,
      layout: {
        visibility,
        'icon-image': buildNewsPinIconImageExpression('District-wide', ctx.theme) as never,
        'icon-size': pinIconSize as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-upazila',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.upazila as never,
      layout: {
        visibility,
        'icon-image': buildNewsPinIconImageExpression('Upazila', ctx.theme) as never,
        'icon-size': pinIconSize as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-exact',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.exact as never,
      layout: {
        visibility,
        'icon-image': buildNewsPinIconImageExpression('Exact', ctx.theme) as never,
        'icon-size': pinIconSize as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-alert-pip',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.alertPip as never,
      layout: {
        visibility,
        'icon-image': getNewsAlertPipImageId(ctx.theme),
        'icon-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6,
          0.86,
          10,
          0.94,
          14,
          1.05,
        ] as never,
        'icon-offset': [
          'match',
          ['get', 'location_precision'],
          'Exact',
          ['literal', [10, -13.5]],
          'District-wide',
          ['literal', [9, -9]],
          ['literal', [11.5, -11.5]],
        ] as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-label',
      type: 'symbol',
      source: 'news-pins',
      minzoom: 11.5,
      filter: filters.allUnclustered as never,
      layout: {
        visibility,
        'text-field': labelField as never,
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.85],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#f8fafc' : '#0f172a',
        'text-halo-color': isDark ? '#020617' : '#ffffff',
        'text-halo-width': 1.5,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
  ];
}
