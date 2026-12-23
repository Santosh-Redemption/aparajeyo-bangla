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
  'news-pins-colocated',
  'news-pins-colocated-count',
  'news-pins-colocated-alert-pip',
  'news-pins-label',
] as const;

export function getNewsLayerFilters(
  newsCategories: ContractNewsCategory[],
  timeWindow: NewsTimeWindow | null,
  travelAlertsOnly = false
) {
  const sharedExtra: unknown[] = [];
  if (timeWindow !== null) {
    sharedExtra.push(['>=', ['get', 'event_time_epoch'], timeWindow.startEpoch]);
    if (timeWindow.endEpoch !== null) {
      sharedExtra.push(['<=', ['get', 'event_time_epoch'], timeWindow.endEpoch]);
    }
  }
  const singleExtra: unknown[] = [];
  const colocatedExtra: unknown[] = [];
  if (travelAlertsOnly) {
    singleExtra.push(['==', ['get', 'is_travel_alert'], true]);
    colocatedExtra.push([
      '==',
      ['coalesce', ['get', 'has_travel_alert'], ['get', 'is_travel_alert'], false],
      true,
    ]);
  } else if (newsCategories.length > 0) {
    const categoryPredicate = ['in', ['get', 'category'], ['literal', newsCategories]];
    singleExtra.push(categoryPredicate);
    colocatedExtra.push(categoryPredicate);
  }
  singleExtra.push(...sharedExtra);
  colocatedExtra.push(...sharedExtra);

  const colocatedBasePredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ...colocatedExtra,
  ];
  const singlePinPredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
    ...singleExtra,
  ];
  const allUnclustered = ['all', ...colocatedBasePredicates];
  return {
    exact: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ...singleExtra,
    ],
    upazila: [
      'all',
      ['!', ['has', 'point_count']],
      [
        '!',
        ['in', ['get', 'location_precision'], ['literal', ['Exact', 'District-wide', 'National']]],
      ],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ...singleExtra,
    ],
    district: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'District-wide'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ...singleExtra,
    ],
    colocated: [
      'all',
      ...colocatedBasePredicates,
      ['>=', ['coalesce', ['get', 'colocated_count'], 1], 2],
    ],
    colocatedAlertPip: [
      'all',
      ...colocatedBasePredicates,
      ['>=', ['coalesce', ['get', 'colocated_count'], 1], 2],
      ['==', ['get', 'has_travel_alert'], true],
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

function buildHighPriorityPredicate(): unknown[] {
  return [
    'any',
    ['in', ['get', 'category'], ['literal', ['crime', 'weather_disaster']]],
    ['==', ['get', 'is_travel_alert'], true],
    ['>=', ['coalesce', ['get', 'corroboration_index'], 0], 75],
  ];
}

function buildPrioritySortKeyExpression(): unknown[] {
  return [
    'case',
    buildHighPriorityPredicate(),
    3,
    ['in', ['get', 'category'], ['literal', ['politics', 'civic', 'transport']]],
    2,
    1,
  ];
}

function buildPriorityTierScale(high: number, std: number, quiet: number): unknown[] {
  return [
    '*',
    [
      'case',
      buildHighPriorityPredicate(),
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
 * - Strips `'National'` and non-Point features (and non-finite coordinates).
 * - Deterministically sorts localized features by `id` before grouping.
 * - Collapses exact same-centroid stories (`<= 0.0005°` / ~55m) sharing the same
 *   `district_id` (case-insensitive) into ONE frosted count pill feature
 *   (`colocated_count`, `has_travel_alert`, `colocated_member_ids`, `density_scale: 1`).
 * - Idempotent across repeated passes (preserves/sums existing `colocated_count`,
 *   ORs `has_travel_alert`, and unions deduplicated sorted `colocated_member_ids`).
 * - Leaves distinct nearby landmarks separate and computes `density_scale` from neighbors:
 *   - `closeNeighbors >= 1` (`<= 0.006°`) OR `neighbors >= 4` (`<= 0.018°`) -> `0.58`
 *   - `neighbors >= 2` -> `0.72`
 *   - `neighbors === 1` -> `0.86`
 *   - Isolated (`0` neighbors) -> `1`
 */
function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function prepareAdaptiveDensityNewsFeatures(
  fc: NewsDaySliceFeatureCollection
): NewsDaySliceFeatureCollection {
  const localized: NewsDaySliceFeatureCollection['features'] = [];
  for (const f of fc.features) {
    if ((f.properties.location_precision as string) === 'National') continue;
    if (f.geometry?.type !== 'Point') continue;
    const [lng, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    localized.push(f);
  }

  localized.sort((a, b) =>
    compareLex(
      String(a.properties.id ?? a.id ?? ''),
      String(b.properties.id ?? b.id ?? '')
    )
  );

  const localizedGroups: Array<{
    lng: number;
    lat: number;
    districtId: string;
    items: NewsDaySliceFeatureCollection['features'];
  }> = [];

  for (const f of localized) {
    const [lng, lat] = f.geometry.coordinates;
    const districtId = (f.properties.district_id ?? '').toUpperCase();

    let matched = false;
    for (const grp of localizedGroups) {
      if (
        districtId === grp.districtId &&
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
      localizedGroups.push({ lng, lat, districtId, items: [f] });
    }
  }

  const collapsed: NewsDaySliceFeatureCollection['features'] = localizedGroups.map((grp) => {
    let totalCount = 0;
    let hasTravelAlert = false;
    const memberIdSet = new Set<string>();
    let sumLng = 0;
    let sumLat = 0;

    for (const item of grp.items) {
      const props = item.properties as unknown as Record<string, unknown>;
      const rawCount = Number(props.colocated_count ?? 1);
      totalCount += Number.isFinite(rawCount) ? Math.max(1, rawCount) : 1;
      if (props.has_travel_alert || item.properties.is_travel_alert) {
        hasTravelAlert = true;
      }
      const existingIds = props.colocated_member_ids;
      if (Array.isArray(existingIds) && existingIds.length > 0) {
        for (const rawId of existingIds) {
          const id = String(rawId ?? '');
          if (id) memberIdSet.add(id);
        }
      } else {
        const id = String(item.properties.id ?? item.id ?? '');
        if (id) memberIdSet.add(id);
      }
      sumLng += item.geometry.coordinates[0];
      sumLat += item.geometry.coordinates[1];
    }

    const rep = grp.items[0];
    const memberIds = Array.from(memberIdSet).sort(compareLex);
    return {
      ...rep,
      geometry:
        grp.items.length === 1
          ? rep.geometry
          : {
              ...rep.geometry,
              coordinates: [sumLng / grp.items.length, sumLat / grp.items.length],
            },
      properties: {
        ...rep.properties,
        colocated_count: totalCount,
        has_travel_alert: hasTravelAlert,
        colocated_member_ids: memberIds,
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
    features: finalLocalized,
  };
}

/**
 * Safely parses `colocated_member_ids` from MapLibre rendered feature properties,
 * handling both `string[]` and JSON-stringified arrays without throwing.
 */
export function parseColocatedMemberIds(raw: unknown, fallbackId?: unknown): string[] {
  const normalizeList = (items: unknown[]): string[] =>
    items.map((item) => String(item ?? '').trim()).filter((id) => id.length > 0);

  if (Array.isArray(raw)) {
    const ids = normalizeList(raw);
    if (ids.length > 0) return ids;
  } else if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const ids = normalizeList(parsed);
        if (ids.length > 0) return ids;
      }
    } catch {
      // Fall through to fallbackId when JSON is invalid
    }
  }

  const fallback =
    fallbackId !== undefined && fallbackId !== null ? String(fallbackId).trim() : '';
  return fallback.length > 0 ? [fallback] : [];
}

/**
 * Maps every member ID in `colocated_member_ids` (or feature `id`) to its
 * displayed representative feature `id`.
 */
export function buildColocatedMemberRepMap(
  fc: NewsDaySliceFeatureCollection | null
): Map<string, string> {
  const repMap = new Map<string, string>();
  if (!fc) return repMap;
  for (const feature of fc.features) {
    const repId = String(feature.properties.id ?? feature.id ?? '');
    if (!repId) continue;
    repMap.set(repId, repId);
    const props = feature.properties as unknown as Record<string, unknown>;
    const memberIds = props.colocated_member_ids;
    if (Array.isArray(memberIds)) {
      for (const rawId of memberIds) {
        const memberId = String(rawId ?? '');
        if (memberId) repMap.set(memberId, repId);
      }
    }
  }
  return repMap;
}

function computeNewsCountsByDistrictSlug(
  newsFc: NewsDaySliceFeatureCollection | null,
  timeWindow: NewsTimeWindow | null
): Map<string, number> {
  const countsBySlug = new Map<string, number>();
  if (!newsFc) return countsBySlug;
  for (const feature of newsFc.features) {
    if (
      (feature.properties.location_precision as string) === 'National' ||
      !feature.properties.district_id
    ) {
      continue;
    }
    if (!isEpochInNewsWindow(feature.properties.event_time_epoch, timeWindow)) {
      continue;
    }
    const slug = districtPcodeToSlug(feature.properties.district_id);
    if (!slug) continue;
    const props = feature.properties as unknown as Record<string, unknown>;
    const rawCount = Number(props.colocated_count ?? 1);
    const increment = Number.isFinite(rawCount) ? Math.max(1, rawCount) : 1;
    countsBySlug.set(slug, (countsBySlug.get(slug) ?? 0) + increment);
  }
  return countsBySlug;
}

function stampNewsCounts(
  fc: GeoJSON.FeatureCollection,
  countsBySlug: Map<string, number>
): GeoJSON.FeatureCollection {
  return {
    ...fc,
    features: fc.features.map((f) => {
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

export function applyNewsCountsToCentroids(
  centroids: GeoJSON.FeatureCollection,
  newsFc: NewsDaySliceFeatureCollection | null,
  timeWindow: NewsTimeWindow | null
): GeoJSON.FeatureCollection {
  return stampNewsCounts(centroids, computeNewsCountsByDistrictSlug(newsFc, timeWindow));
}

export function applyNewsCountsToDistricts(
  districts: GeoJSON.FeatureCollection,
  newsFc: NewsDaySliceFeatureCollection | null,
  timeWindow: NewsTimeWindow | null
): GeoJSON.FeatureCollection {
  return stampNewsCounts(districts, computeNewsCountsByDistrictSlug(newsFc, timeWindow));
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
  const newsTimeWindow = showTravelNewsAlerts ? null : (ctx.newsTimeWindow ?? null);
  const newsCategories = ctx.newsCategories ?? [];
  const visibility = showNewsPins ? 'visible' : 'none';

  const filters = getNewsLayerFilters(
    newsCategories,
    newsTimeWindow,
    showTravelNewsAlerts
  );
  const pinOpacity = getNewsPinOpacity(newsTimeWindow, 0.95);
  const prioritySortKey = buildPrioritySortKeyExpression();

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
        'circle-radius': [
          'step',
          ['coalesce', ['get', 'sumCount'], ['get', 'point_count']],
          13,
          10,
          17,
          30,
          21,
        ],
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
        'text-allow-overlap': true,
        'text-ignore-placement': true,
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
          ['*', 20, ['coalesce', ['get', 'density_scale'], 1]],
          10,
          ['*', 23, ['coalesce', ['get', 'density_scale'], 1]],
          14,
          ['*', 26, ['coalesce', ['get', 'density_scale'], 1]],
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
        'symbol-sort-key': prioritySortKey as never,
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
        'symbol-sort-key': prioritySortKey as never,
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
        'icon-anchor': 'bottom',
        'icon-offset': [0, 9.5],
        'symbol-sort-key': prioritySortKey as never,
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
          ['*', 0.96, ['coalesce', ['get', 'density_scale'], 1]],
          10,
          ['*', 1.06, ['coalesce', ['get', 'density_scale'], 1]],
          14,
          ['*', 1.24, ['coalesce', ['get', 'density_scale'], 1]],
        ] as never,
        'icon-offset': [
          'match',
          ['get', 'location_precision'],
          'Exact',
          ['literal', [10.5, -29.5]],
          'District-wide',
          ['literal', [10, -10]],
          ['literal', [12.5, -12.5]],
        ] as never,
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
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'has_travel_alert'], true],
          palette.alertPip,
          palette.clusterRing,
        ] as never,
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
      id: 'news-pins-colocated-alert-pip',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.colocatedAlertPip as never,
      layout: {
        visibility,
        'icon-image': getNewsAlertPipImageId(ctx.theme),
        'icon-size': 1,
        'icon-offset': [
          'step',
          ['coalesce', ['get', 'colocated_count'], 2],
          ['literal', [10, -10]],
          10,
          ['literal', [12, -12]],
          30,
          ['literal', [15, -15]],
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
        'text-offset': [
          'match',
          ['get', 'location_precision'],
          'Exact',
          ['literal', [0, 0.55]],
          ['literal', [0, 1.85]],
        ] as never,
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
