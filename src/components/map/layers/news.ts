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
  getNewsStackPillImageId,
  type NewsPinPrecision,
} from '../newsIcons';
import type { MapLayerContext } from './types';

export const NEWS_SPIDER_LINES_SOURCE_ID = 'news-spider-lines' as const;
export const MAX_SPIDERFY_STACK_SIZE = 6;

export const NEWS_PIN_LAYER_IDS = [
  'news-spider-lines',
  'news-clusters',
  'news-cluster-count',
  'news-pins-selected-halo',
  'news-pins-district',
  'news-pins-upazila',
  'news-pins-exact',
  'news-pins-stack-badge',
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
    stackBadge: ['all', ...unclusteredPredicates, ['>=', ['coalesce', ['get', 'stack_extra'], 0], 1]],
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

/**
 * Pure MapLibre `match` expression mapping cluster `leadRank` (1..8) to the highest-priority
 * category's solid pin image ID. Unknown ranks fall back to `'other'`.
 */
export function buildNewsClusterIconImageExpression(theme: Theme): unknown[] {
  return [
    'match',
    ['get', 'leadRank'],
    1,
    getNewsPinImageId('Upazila', 'crime', theme),
    2,
    getNewsPinImageId('Upazila', 'weather_disaster', theme),
    3,
    getNewsPinImageId('Upazila', 'transport', theme),
    4,
    getNewsPinImageId('Upazila', 'politics', theme),
    5,
    getNewsPinImageId('Upazila', 'civic', theme),
    6,
    getNewsPinImageId('Upazila', 'economy', theme),
    7,
    getNewsPinImageId('Upazila', 'health', theme),
    8,
    getNewsPinImageId('Upazila', 'education', theme),
    getNewsPinImageId('Upazila', 'other', theme),
  ];
}

export function buildNewsStackPillImageExpression(
  extraExpr: unknown[],
  theme: Theme
): unknown[] {
  return [
    'step',
    extraExpr,
    getNewsStackPillImageId('sm', theme),
    10,
    getNewsStackPillImageId('md', theme),
    100,
    getNewsStackPillImageId('lg', theme),
  ];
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
 * Hybrid `density_scale` (adaptive neighbor shrinking). Uses only zoom and feature
 * properties so MapLibre `validateStyleMin` accepts it.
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

const NEWS_CATEGORY_PRIORITY_RANK: Readonly<Record<string, number>> = {
  crime: 1,
  weather_disaster: 2,
  transport: 3,
  politics: 4,
  civic: 5,
  economy: 6,
  health: 7,
  education: 8,
  other: 9,
};

const COLLISION_CELL_DEG = 0.0022; // ~240m grid cell for collapsing overlapping centroids
const NEIGHBOR_RADIUS_DEG = 0.02; // ~2.2km radius for adaptive neighbor shrinking

export interface PrepareHybridNewsOptions {
  expandedStackKey?: string | null;
  zoom?: number;
}

export interface PrepareHybridNewsResult {
  collection: NewsDaySliceFeatureCollection;
  spiderLines: GeoJSON.FeatureCollection;
}

function getFeaturePriorityRank(
  f: NewsDaySliceFeatureCollection['features'][number]
): number {
  return NEWS_CATEGORY_PRIORITY_RANK[f.properties.category] ?? 9;
}

/**
 * Option 4 Hybrid preprocessor (pure & immutable):
 * 1. Collapses non-National pins inside the same ~240m collision cell into one Lead Story
 *    feature (`stack_count`, `stack_extra`, `stack_key`, OR-aggregated `is_travel_alert`).
 * 2. When `expandedStackKey` matches a stack of `<= MAX_SPIDERFY_STACK_SIZE` (6) stories,
 *    fans all stories radially around the centroid and emits dashed `spiderLines`.
 * 3. Computes adaptive `density_scale` from nearby markers (`<= 0.020°`):
 *    - Individual pin: `1.0` (0–1 neighbors), `0.85` (2 neighbors), `0.74` (3+ neighbors).
 *    - Collapsed stack: floor `0.90` (`>= 10` stories `1.0`).
 */
export function prepareHybridNewsFeatures(
  fc: NewsDaySliceFeatureCollection,
  opts: PrepareHybridNewsOptions = {}
): PrepareHybridNewsResult {
  const expandedStackKey = opts.expandedStackKey ?? null;
  const zoom = opts.zoom ?? 12;

  const nationalFeatures: NewsDaySliceFeatureCollection['features'] = [];
  const buckets = new Map<string, NewsDaySliceFeatureCollection['features']>();
  const bucketAnchors: Array<{ key: string; lng: number; lat: number }> = [];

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

    // Proximity-based grouping prevents pins ~20m apart from splitting across hard grid lines.
    let matchedKey: string | null = null;
    for (const anchor of bucketAnchors) {
      if (
        Math.abs(lng - anchor.lng) <= COLLISION_CELL_DEG &&
        Math.abs(lat - anchor.lat) <= COLLISION_CELL_DEG &&
        Math.hypot(lng - anchor.lng, lat - anchor.lat) <= COLLISION_CELL_DEG
      ) {
        matchedKey = anchor.key;
        break;
      }
    }

    if (matchedKey) {
      buckets.get(matchedKey)!.push(f);
    } else {
      const gx = Math.round(lng / COLLISION_CELL_DEG);
      const gy = Math.round(lat / COLLISION_CELL_DEG);
      const key = `stack:${gx}:${gy}:${bucketAnchors.length}`;
      bucketAnchors.push({ key, lng, lat });
      buckets.set(key, [f]);
    }
  }

  const workingFeatures: NewsDaySliceFeatureCollection['features'] = [];
  const spiderLineFeatures: GeoJSON.Feature[] = [];

  for (const [stackKey, group] of buckets.entries()) {
    if (group.length === 1) {
      const only = group[0];
      workingFeatures.push({
        ...only,
        properties: {
          ...only.properties,
          stack_count: 1,
          stack_extra: 0,
          stack_key: stackKey,
          is_spiderfied: false,
        } as typeof only.properties,
      });
      continue;
    }

    // Sort deterministically: highest category priority, travel alert, corroboration, recency, id
    const sorted = group.slice().sort((a, b) => {
      const rankDiff = getFeaturePriorityRank(a) - getFeaturePriorityRank(b);
      if (rankDiff !== 0) return rankDiff;
      const alertDiff = Number(Boolean(b.properties.is_travel_alert)) - Number(Boolean(a.properties.is_travel_alert));
      if (alertDiff !== 0) return alertDiff;
      const corrDiff = (b.properties.corroboration_index ?? 0) - (a.properties.corroboration_index ?? 0);
      if (corrDiff !== 0) return corrDiff;
      const timeDiff = (b.properties.event_time_epoch ?? 0) - (a.properties.event_time_epoch ?? 0);
      if (timeDiff !== 0) return timeDiff;
      const idA = String(a.properties.id ?? a.id ?? '');
      const idB = String(b.properties.id ?? b.id ?? '');
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });

    // Compute centroid
    let sumLng = 0;
    let sumLat = 0;
    let hasTravelAlert = false;
    for (const f of sorted) {
      sumLng += f.geometry.coordinates[0];
      sumLat += f.geometry.coordinates[1];
      if (f.properties.is_travel_alert) hasTravelAlert = true;
    }
    const cLng = sumLng / sorted.length;
    const cLat = sumLat / sorted.length;

    // Fan out radially if expanded and <= MAX_SPIDERFY_STACK_SIZE
    if (expandedStackKey === stackKey && sorted.length <= MAX_SPIDERFY_STACK_SIZE) {
      const cosLat = Math.max(0.2, Math.cos((cLat * Math.PI) / 180));
      // ~44px screen radius at current zoom
      const metersPerPx = (156543.03392 * cosLat) / Math.pow(2, zoom);
      const radiusDeg = Math.max(0.00075, (44 * metersPerPx) / 111320);

      for (let i = 0; i < sorted.length; i++) {
        const f = sorted[i];
        const angle = -Math.PI / 2 + (i * Math.PI * 2) / sorted.length;
        const tx = cLng + (radiusDeg * Math.cos(angle)) / cosLat;
        const ty = cLat + radiusDeg * Math.sin(angle);
        workingFeatures.push({
          ...f,
          geometry: { ...f.geometry, coordinates: [tx, ty] },
          properties: {
            ...f.properties,
            stack_count: 1,
            stack_extra: 0,
            stack_key: stackKey,
            is_spiderfied: true,
          } as typeof f.properties,
        });
        spiderLineFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [cLng, cLat],
              [tx, ty],
            ],
          },
          properties: { stack_key: stackKey },
        });
      }
      continue;
    }

    // Collapsed Lead Story Stack Feature
    const lead = sorted[0];
    workingFeatures.push({
      ...lead,
      geometry: { ...lead.geometry, coordinates: [cLng, cLat] },
      properties: {
        ...lead.properties,
        is_travel_alert: hasTravelAlert,
        stack_count: sorted.length,
        stack_extra: sorted.length - 1,
        stack_key: stackKey,
        is_spiderfied: false,
      } as typeof lead.properties,
    });
  }

  // Stage 2: Adaptive neighbor density scaling across resulting localized markers
  const finalLocalized: NewsDaySliceFeatureCollection['features'] = workingFeatures.map((f, i) => {
    const props = f.properties as unknown as Record<string, unknown>;
    const stackCount = Number(props.stack_count ?? 1);
    const isSpiderfied = Boolean(props.is_spiderfied);

    let densityScale = 1;
    if (!isSpiderfied) {
      const [lng, lat] = f.geometry.coordinates;
      let neighbors = 0;
      for (let j = 0; j < workingFeatures.length; j++) {
        if (i === j) continue;
        const [olng, olat] = workingFeatures[j].geometry.coordinates;
        if (
          Math.abs(lng - olng) <= NEIGHBOR_RADIUS_DEG &&
          Math.abs(lat - olat) <= NEIGHBOR_RADIUS_DEG &&
          Math.hypot(lng - olng, lat - olat) <= NEIGHBOR_RADIUS_DEG
        ) {
          neighbors += 1;
        }
      }
      if (stackCount >= 10) {
        densityScale = 1;
      } else if (stackCount >= 2) {
        densityScale = neighbors >= 2 ? 0.9 : 1;
      } else if (neighbors >= 3) {
        densityScale = 0.74;
      } else if (neighbors === 2) {
        densityScale = 0.85;
      } else {
        densityScale = 1;
      }
    }

    return {
      ...f,
      properties: {
        ...f.properties,
        density_scale: densityScale,
      } as typeof f.properties,
    };
  });

  return {
    collection: {
      ...fc,
      features: [...nationalFeatures, ...finalLocalized],
    },
    spiderLines: {
      type: 'FeatureCollection',
      features: spiderLineFeatures,
    },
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
  const clusterExtraExpr = ['-', ['coalesce', ['get', 'sumStack'], ['get', 'point_count']], 1];
  const stackExtraExpr = ['coalesce', ['get', 'stack_extra'], 0];

  return [
    {
      id: 'news-spider-lines',
      type: 'line',
      source: NEWS_SPIDER_LINES_SOURCE_ID,
      layout: {
        visibility,
        'line-cap': 'round',
      },
      paint: {
        'line-color': isDark ? '#94a3b8' : '#64748b',
        'line-width': 1.5,
        'line-dasharray': [2, 2],
        'line-opacity': 0.85,
      },
    } as LayerSpecification,
    {
      id: 'news-clusters',
      type: 'symbol',
      source: 'news-pins',
      filter: ['has', 'point_count'],
      layout: {
        visibility,
        'icon-image': buildNewsClusterIconImageExpression(ctx.theme) as never,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.94, 10, 1.04, 14, 1.12] as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-cluster-count',
      type: 'symbol',
      source: 'news-pins',
      filter: ['has', 'point_count'],
      layout: {
        visibility,
        'icon-image': buildNewsStackPillImageExpression(clusterExtraExpr, ctx.theme) as never,
        'icon-size': 1,
        'icon-offset': [11, -12],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['concat', '+', ['to-string', clusterExtraExpr]] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 10.5,
        'text-offset': [1.05, -1.14],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
        'text-color': palette.pillText,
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
      id: 'news-pins-stack-badge',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.stackBadge as never,
      layout: {
        visibility,
        'icon-image': buildNewsStackPillImageExpression(stackExtraExpr, ctx.theme) as never,
        'icon-size': 1,
        'icon-offset': [11, -12],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['concat', '+', ['to-string', stackExtraExpr]] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 10.5,
        'text-offset': [1.05, -1.14],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
        'text-color': palette.pillText,
        'text-opacity': pinOpacity as never,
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
          'case',
          ['>=', ['coalesce', ['get', 'stack_extra'], 0], 1],
          [
            'match',
            ['get', 'location_precision'],
            'Exact',
            ['literal', [-9.5, -13]],
            'District-wide',
            ['literal', [-8.5, -8.5]],
            ['literal', [-11, -11]],
          ],
          [
            'match',
            ['get', 'location_precision'],
            'Exact',
            ['literal', [10, -13.5]],
            'District-wide',
            ['literal', [9, -9]],
            ['literal', [11.5, -11.5]],
          ],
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
