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
  'news-pins-colocated',
  'news-pins-colocated-count',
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
  const singlePinPredicates: unknown[] = [
    ...unclusteredPredicates,
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
  ];
  const allUnclustered = ['all', ...unclusteredPredicates];
  return {
    exact: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ...extra,
    ],
    upazila: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Upazila'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ...extra,
    ],
    district: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'District-wide'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ...extra,
    ],
    colocated: [
      'all',
      ...unclusteredPredicates,
      ['>=', ['coalesce', ['get', 'colocated_count'], 1], 2],
    ],
    alertPip: travelAlertsOnly
      ? ['all', ...singlePinPredicates]
      : ['all', ...singlePinPredicates, ['==', ['get', 'is_travel_alert'], true]],
    label: ['all', ...singlePinPredicates],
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
    '*',
    [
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
    ],
    ['coalesce', ['get', 'density_scale'], 1],
  ];
}

/**
 * Pure zoom + feature-property expression for Direction 3 priority sizing multiplied by
 * Option 1 `density_scale` (adaptive neighbor shrinking). Uses only zoom and feature
 * properties so MapLibre `validateStyleMin` accepts it.
 */
export function buildNewsPinIconSizeExpression(): unknown[] {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    buildPriorityTierScale(0.96, 0.84, 0.74),
    10,
    buildPriorityTierScale(1.06, 0.94, 0.82),
    14,
    buildPriorityTierScale(1.24, 1.1, 0.96),
  ];
}

const EXACT_COLLISION_DEG = 0.0005; // ~55m exact same-centroid tolerance
const CLOSE_NEIGHBOR_DEG = 0.006; // ~650m close neighbor radius
const NEIGHBOR_RADIUS_DEG = 0.018; // ~2km neighborhood density radius

/**
 * Option 1 (Adaptive Neighbor Sizing) preprocessor (pure & immutable):
 * - Passes `'National'` and non-Point features through untouched.
 * - Collapses exact same-centroid stories (`<= 0.0005°` / ~55m) into ONE frosted count pill
 *   feature (`colocated_count: n`, `density_scale: 1`).
 * - Leaves distinct nearby landmarks separate and computes `density_scale` from neighbors:
 *   - `closeNeighbors >= 1` (`<= 0.006°`) OR `neighbors >= 4` (`<= 0.018°`) -> `0.58`
 *   - `neighbors >= 2` -> `0.72`
 *   - `neighbors === 1` -> `0.86`
 *   - Isolated (`0` neighbors) -> `1`
 */
export function prepareAdaptiveDensityNewsFeatures(
  fc: NewsDaySliceFeatureCollection
): NewsDaySliceFeatureCollection {
  const nationalFeatures: NewsDaySliceFeatureCollection['features'] = [];
  const localizedGroups: Array<{
    lng: number;
    lat: number;
    items: NewsDaySliceFeatureCollection['features'];
  }> = [];

  for (const f of fc.features) {
    if ((f.properties.location_precision as string) === 'National') {
      nationalFeatures.push(f);
      continue;
    }
    if (f.geometry?.type !== 'Point') {
      nationalFeatures.push(f);
      continue;
    }
    const [lng, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

    let matched = false;
    for (const grp of localizedGroups) {
      if (
        Math.abs(lng - grp.lng) <= EXACT_COLLISION_DEG &&
        Math.abs(lat - grp.lat) <= EXACT_COLLISION_DEG &&
        Math.hypot(lng - grp.lng, lat - grp.lat) <= EXACT_COLLISION_DEG
      ) {
        grp.items.push(f);
        matched = true;
        break;
      }
    }
    if (!matched) {
      localizedGroups.push({ lng, lat, items: [f] });
    }
  }

  const collapsed: NewsDaySliceFeatureCollection['features'] = localizedGroups.map((grp) => {
    if (grp.items.length === 1) {
      const only = grp.items[0];
      return {
        ...only,
        properties: {
          ...only.properties,
          colocated_count: 1,
        } as typeof only.properties,
      };
    }

    const sorted = grp.items.slice().sort((a, b) => {
      const idA = String(a.properties.id ?? a.id ?? '');
      const idB = String(b.properties.id ?? b.id ?? '');
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });
    let sumLng = 0;
    let sumLat = 0;
    for (const item of sorted) {
      sumLng += item.geometry.coordinates[0];
      sumLat += item.geometry.coordinates[1];
    }
    const rep = sorted[0];
    return {
      ...rep,
      geometry: {
        ...rep.geometry,
        coordinates: [sumLng / sorted.length, sumLat / sorted.length],
      },
      properties: {
        ...rep.properties,
        colocated_count: sorted.length,
      } as typeof rep.properties,
    };
  });

  const finalLocalized = collapsed.map((f, i) => {
    const props = f.properties as unknown as Record<string, unknown>;
    const colocatedCount = Number(props.colocated_count ?? 1);
    if (colocatedCount >= 2) {
      return {
        ...f,
        properties: {
          ...f.properties,
          density_scale: 1,
        } as typeof f.properties,
      };
    }

    const [lng, lat] = f.geometry.coordinates;
    let closeNeighbors = 0;
    let neighbors = 0;
    for (let j = 0; j < collapsed.length; j++) {
      if (i === j) continue;
      const [olng, olat] = collapsed[j].geometry.coordinates;
      const dLng = Math.abs(lng - olng);
      const dLat = Math.abs(lat - olat);
      if (dLng > NEIGHBOR_RADIUS_DEG || dLat > NEIGHBOR_RADIUS_DEG) continue;
      const d = Math.hypot(dLng, dLat);
      if (d <= NEIGHBOR_RADIUS_DEG) {
        neighbors += 1;
        if (d <= CLOSE_NEIGHBOR_DEG) {
          closeNeighbors += 1;
        }
      }
    }

    const densityScale =
      closeNeighbors >= 1 || neighbors >= 4
        ? 0.58
        : neighbors >= 2
          ? 0.72
          : neighbors === 1
            ? 0.86
            : 1;

    return {
      ...f,
      properties: {
        ...f.properties,
        density_scale: densityScale,
      } as typeof f.properties,
    };
  });

  return {
    ...fc,
    features: [...nationalFeatures, ...finalLocalized],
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
        'text-field': ['to-string', ['coalesce', ['get', 'sumCount'], ['get', 'point_count']]] as never,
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
      id: 'news-pins-colocated',
      type: 'circle',
      source: 'news-pins',
      filter: filters.colocated as never,
      layout: { visibility },
      paint: {
        'circle-color': palette.clusterFill,
        'circle-radius': ['step', ['coalesce', ['get', 'colocated_count'], 2], 13, 10, 16, 30, 20],
        'circle-stroke-width': 2.4,
        'circle-stroke-color': palette.clusterRing,
        'circle-opacity': 0.92,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-colocated-count',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.colocated as never,
      layout: {
        visibility,
        'text-field': ['to-string', ['get', 'colocated_count']] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 11.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': palette.clusterText,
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
          ['*', 0.86, ['coalesce', ['get', 'density_scale'], 1]],
          10,
          ['*', 0.94, ['coalesce', ['get', 'density_scale'], 1]],
          14,
          ['*', 1.05, ['coalesce', ['get', 'density_scale'], 1]],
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
      filter: filters.label as never,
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
