import type { LayerSpecification } from 'maplibre-gl';
import {
  TRAVEL_CATEGORIES,
  type TravelCategory,
  type TravelPinFeature,
  type TravelPinsFeatureCollection,
} from '@/features/travel';
import {
  DISTRICT_OFFICE_NAMES_BN,
} from '@/lib/districtOfficeCoords';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { Theme } from '@/types';
import { NEWS_PIN_PALETTE } from '../newsIcons';
import {
  getTravelCountPillImageId,
  getTravelPinImageId,
  getTravelStreetStackImageId,
  getTravelVideoPipImageId,
  resolveTravelCategory,
} from '../travelIcons';
import {
  EXACT_COLLISION_DEG,
  MAX_SPREAD_GROUP_SIZE,
  OVERLAY_BLOOM_DIM_OPACITY,
  computeAdaptiveDensityScales,
  groupColocatedPoints,
} from './pinGrouping';
import type { MapLayerContext } from './types';

export const TRAVEL_LAYER_IDS = [
  'travel-clusters',
  'travel-cluster-count',
  'travel-pois-selected-halo',
  'travel-pois-pin',
  'travel-pois-video-badge',
  'travel-pois-street-stack',
  'travel-pois-street-stack-count',
  'travel-pois-mini-orbit-center',
  'travel-pois-mini-orbit-center-count',
  'travel-pois-label',
] as const;

export interface TravelBloomItem {
  id: string;
  category: TravelCategory;
  nameEn: string | null;
  nameBn: string | null;
  hasVideo: boolean;
  viewCount: number;
  rating: number | null;
  coordinates: [number, number];
}

export interface TravelBloomCategoryGroup {
  category: TravelCategory;
  count: number;
  hasVideo: boolean;
  memberIds: string[];
  items: TravelBloomItem[];
}

export interface TravelBloomGroup {
  id: string;
  kind: 'street_fan' | 'mini_orbital';
  coordinates: [number, number];
  districtId: string | null;
  labelEn: string;
  labelBn: string;
  totalCount: number;
  hasVideo: boolean;
  memberIds: string[];
  items: TravelBloomItem[];
  categories: TravelBloomCategoryGroup[];
}

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function getFeatureId(feature: TravelPinFeature): string {
  return String(feature.properties.id ?? feature.id ?? '');
}

function getSafeRating(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function getSafeViewCount(raw: unknown): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function readColocatedCount(props: Record<string, unknown>): number {
  const raw = props.colocated_count;
  const parsed = raw !== undefined && raw !== null ? Number(raw) : 1;
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 1;
}

function compareTravelItems(a: TravelPinFeature, b: TravelPinFeature): number {
  const videoDiff = Number(Boolean(b.properties.has_video)) - Number(Boolean(a.properties.has_video));
  if (videoDiff !== 0) return videoDiff;

  const ratingA = getSafeRating(a.properties.rating) ?? -Infinity;
  const ratingB = getSafeRating(b.properties.rating) ?? -Infinity;
  if (ratingB !== ratingA) return ratingB - ratingA;

  const viewDiff = getSafeViewCount(b.properties.view_count) - getSafeViewCount(a.properties.view_count);
  if (viewDiff !== 0) return viewDiff;

  return compareLex(getFeatureId(a), getFeatureId(b));
}

function getDistrictDisplayName(districtId: string | null): { en: string; bn: string } {
  const slug = districtPcodeToSlug(districtId);
  if (slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)) {
    return DISTRICT_OFFICE_NAMES_BN[slug];
  }
  return { en: 'Destinations', bn: 'গন্তব্য' };
}

function toBloomItem(feature: TravelPinFeature): TravelBloomItem {
  const [lng, lat] = feature.geometry.coordinates;
  return {
    id: getFeatureId(feature),
    category: resolveTravelCategory(feature.properties.category),
    nameEn: feature.properties.name_en ?? null,
    nameBn: feature.properties.name_bn ?? null,
    hasVideo: Boolean(feature.properties.has_video),
    viewCount: getSafeViewCount(feature.properties.view_count),
    rating: getSafeRating(feature.properties.rating),
    coordinates: [lng, lat],
  };
}

function collectGroupStats(sortedItems: TravelPinFeature[]): {
  bloomItems: TravelBloomItem[];
  categories: TravelBloomCategoryGroup[];
  totalCount: number;
  hasVideo: boolean;
  memberIds: string[];
} {
  const categoryMap = new Map<TravelCategory, TravelPinFeature[]>();
  const bloomItems: TravelBloomItem[] = [];
  const allIdSet = new Set<string>();
  let totalCount = 0;
  let anyVideo = false;

  for (const item of sortedItems) {
    const props = item.properties as unknown as Record<string, unknown>;
    const cat = resolveTravelCategory(item.properties.category);
    const bucket = categoryMap.get(cat);
    if (bucket) {
      bucket.push(item);
    } else {
      categoryMap.set(cat, [item]);
    }

    bloomItems.push(toBloomItem(item));
    totalCount += readColocatedCount(props);
    if (item.properties.has_video) anyVideo = true;

    const existingIds = props.colocated_member_ids;
    if (Array.isArray(existingIds) && existingIds.length > 0) {
      for (const rawId of existingIds) {
        const id = String(rawId ?? '');
        if (id) allIdSet.add(id);
      }
    } else {
      const id = getFeatureId(item);
      if (id) allIdSet.add(id);
    }
  }

  const categories: TravelBloomCategoryGroup[] = [];
  for (const [category, bucketItems] of categoryMap.entries()) {
    const catMemberIdSet = new Set<string>();
    let catCount = 0;
    let catHasVideo = false;
    const catBloomItems: TravelBloomItem[] = [];

    for (const item of bucketItems) {
      const props = item.properties as unknown as Record<string, unknown>;
      catCount += readColocatedCount(props);
      if (item.properties.has_video) catHasVideo = true;
      catBloomItems.push(toBloomItem(item));

      const existingIds = props.colocated_member_ids;
      if (Array.isArray(existingIds) && existingIds.length > 0) {
        for (const rawId of existingIds) {
          const id = String(rawId ?? '');
          if (id) catMemberIdSet.add(id);
        }
      } else {
        const id = getFeatureId(item);
        if (id) catMemberIdSet.add(id);
      }
    }

    categories.push({
      category,
      count: catCount,
      hasVideo: catHasVideo,
      memberIds: Array.from(catMemberIdSet).sort(compareLex),
      items: catBloomItems,
    });
  }

  categories.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.hasVideo !== b.hasVideo) return a.hasVideo ? -1 : 1;
    return compareLex(a.category, b.category);
  });

  return {
    bloomItems,
    categories,
    totalCount,
    hasVideo: anyVideo,
    memberIds: Array.from(allIdSet).sort(compareLex),
  };
}

function getValidPointFeatures(fc: TravelPinsFeatureCollection): TravelPinFeature[] {
  const valid: TravelPinFeature[] = [];
  for (const f of fc.features) {
    if (f.geometry?.type !== 'Point') continue;
    const coords = f.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) continue;
    valid.push(f);
  }
  return valid;
}

function groupTravelFeatures(fc: TravelPinsFeatureCollection): {
  features: TravelPinFeature[];
  bloomGroups: Map<string, TravelBloomGroup>;
} {
  const valid = getValidPointFeatures(fc);
  valid.sort((a, b) => compareLex(getFeatureId(a), getFeatureId(b)));

  const groups = groupColocatedPoints(
    valid,
    (f) => [f.geometry.coordinates[0], f.geometry.coordinates[1]],
    (f) => f.properties.district_id ?? '',
    EXACT_COLLISION_DEG
  );

  const anchors: Array<[number, number]> = groups.map((g) => [g.lng, g.lat]);
  const densityScales = computeAdaptiveDensityScales(anchors);

  const output: TravelPinFeature[] = [];
  const bloomGroups = new Map<string, TravelBloomGroup>();

  for (let i = 0; i < groups.length; i++) {
    const grp = groups[i];
    const count = grp.items.length;

    if (count === 1) {
      const f = grp.items[0];
      const itemId = getFeatureId(f);
      const category = resolveTravelCategory(f.properties.category);
      const hasVideo = Boolean(f.properties.has_video);

      output.push({
        ...f,
        id: itemId,
        properties: {
          ...f.properties,
          id: itemId,
          category,
          has_video: hasVideo,
          travel_node_kind: 'pin',
          colocated_count: 1,
          colocated_member_ids: itemId ? [itemId] : [],
          density_scale: densityScales[i],
        } as typeof f.properties,
      });
      continue;
    }

    const sortedItems = [...grp.items].sort(compareTravelItems);
    const lead = sortedItems[0];
    const leadId = getFeatureId(lead);
    const leadCat = resolveTravelCategory(lead.properties.category);
    const stats = collectGroupStats(sortedItems);
    const districtId = grp.bucketKey || null;
    const labels = getDistrictDisplayName(districtId);
    const isStack = count <= MAX_SPREAD_GROUP_SIZE;
    const nodeKind = isStack ? 'street_stack' : 'mini_orbit_center';
    const nodeId = isStack
      ? `travel-street-stack:${leadId}`
      : `travel-mini-orbit-center:${leadId}`;

    output.push({
      ...lead,
      id: nodeId,
      geometry: {
        type: 'Point',
        coordinates: [grp.lng, grp.lat],
      },
      properties: {
        ...lead.properties,
        id: nodeId,
        category: leadCat,
        has_video: stats.hasVideo,
        travel_node_kind: nodeKind,
        colocated_count: stats.totalCount,
        ...(isStack ? {} : { orbit_total_count: stats.totalCount }),
        colocated_member_ids: stats.memberIds,
        density_scale: 1,
      } as typeof lead.properties,
    });

    bloomGroups.set(nodeId, {
      id: nodeId,
      kind: isStack ? 'street_fan' : 'mini_orbital',
      coordinates: [grp.lng, grp.lat],
      districtId,
      labelEn: labels.en,
      labelBn: labels.bn,
      totalCount: stats.totalCount,
      hasVideo: stats.hasVideo,
      memberIds: stats.memberIds,
      items: stats.bloomItems,
      categories: stats.categories,
    });
  }

  return { features: output, bloomGroups };
}

export function prepareTravelPinsAndBlooms(
  fc: TravelPinsFeatureCollection
): {
  collection: TravelPinsFeatureCollection;
  bloomGroups: Map<string, TravelBloomGroup>;
} {
  const valid = getValidPointFeatures(fc);
  if (
    valid.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'travel_node_kind'
      )
    )
  ) {
    return {
      collection: {
        ...fc,
        features: valid,
      },
      bloomGroups: new Map<string, TravelBloomGroup>(),
    };
  }

  const { features, bloomGroups } = groupTravelFeatures(fc);
  return {
    collection: {
      ...fc,
      features,
    },
    bloomGroups,
  };
}

/**
 * Pure & idempotent preprocessor producing resting Direction 3 Travel features:
 * - Drops non-Point and non-finite coordinate features.
 * - Returns already-prepared collections unchanged (checked via `travel_node_kind`).
 * - Normalizes unknown categories to `'other'`.
 * - Groups co-located POIs within `EXACT_COLLISION_DEG` per `district_id ?? ''` bucket.
 * - Solo (`N=1`) -> `'pin'`, `2..6` -> `'street_stack'`, `>6` -> `'mini_orbit_center'`.
 */
export function prepareAdaptiveDensityTravelFeatures(
  fc: TravelPinsFeatureCollection
): TravelPinsFeatureCollection {
  const valid = getValidPointFeatures(fc);
  if (
    valid.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'travel_node_kind'
      )
    )
  ) {
    return {
      ...fc,
      features: valid,
    };
  }

  const { features } = groupTravelFeatures(fc);
  return {
    ...fc,
    features,
  };
}

/**
 * Builds the interactive bloom group lookup map (`travel-street-stack:*`,
 * `travel-mini-orbit-center:*`) from a raw Travel feature collection,
 * sharing identical grouping and IDs with `prepareAdaptiveDensityTravelFeatures`.
 */
export function buildTravelBloomGroups(
  fc: TravelPinsFeatureCollection
): Map<string, TravelBloomGroup> {
  return groupTravelFeatures(fc).bloomGroups;
}

export function getTravelLayerFilters(excludedNodeId: string | null = null) {
  const excludePredicate: unknown[] = excludedNodeId
    ? [['!=', ['get', 'id'], excludedNodeId]]
    : [];

  const groupBasePredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ...excludePredicate,
  ];
  const singlePinPredicates: unknown[] = [
    ...groupBasePredicates,
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
    ['==', ['coalesce', ['get', 'travel_node_kind'], 'pin'], 'pin'],
  ];

  return {
    allUnclustered: ['all', ...groupBasePredicates],
    pin: ['all', ...singlePinPredicates],
    videoBadge: ['all', ...singlePinPredicates, ['==', ['get', 'has_video'], true]],
    streetStack: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'travel_node_kind'], 'street_stack'],
    ],
    miniOrbitCenter: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'travel_node_kind'], 'mini_orbit_center'],
    ],
    label: ['all', ...singlePinPredicates],
  };
}

/**
 * Pure MapLibre `match` expression mapping Travel `category` to Direction 3 pin image IDs.
 * Unknown categories fall back cleanly to `'other'`.
 */
export function buildTravelPinIconImageExpression(theme: Theme): unknown[] {
  const expr: unknown[] = ['match', ['get', 'category']];
  for (const cat of TRAVEL_CATEGORIES) {
    expr.push(cat, getTravelPinImageId(cat, theme));
  }
  expr.push(getTravelPinImageId('other', theme));
  return expr;
}

/**
 * Pure MapLibre `match` expression mapping Travel `category` to resting Street Stack icons.
 */
export function buildTravelStreetStackIconImageExpression(theme: Theme): unknown[] {
  const expr: unknown[] = ['match', ['get', 'category']];
  for (const cat of TRAVEL_CATEGORIES) {
    expr.push(cat, getTravelStreetStackImageId(cat, theme));
  }
  expr.push(getTravelStreetStackImageId('other', theme));
  return expr;
}

function buildTravelPinIconSizeExpression(): unknown[] {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    [
      '*',
      ['case', ['==', ['get', 'has_video'], true], 0.96, 0.84],
      ['coalesce', ['get', 'density_scale'], 1],
    ],
    10,
    [
      '*',
      ['case', ['==', ['get', 'has_video'], true], 1.06, 0.94],
      ['coalesce', ['get', 'density_scale'], 1],
    ],
    14,
    [
      '*',
      ['case', ['==', ['get', 'has_video'], true], 1.24, 1.1],
      ['coalesce', ['get', 'density_scale'], 1],
    ],
  ];
}

/**
 * Pure MapLibre layer specs for the 10-layer Direction 3 Travel POI map:
 * frosted clusters, adaptive bottom-anchored teardrop pins, video pips,
 * resting street stacks (`2..6`), mini-orbit hubs (`>6`), and Soft Dim support.
 */
export function buildTravelLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const visibility = ctx.lens === 'travel' ? 'visible' : 'none';
  const tokens = MAP_TOKENS[ctx.theme];
  const palette = NEWS_PIN_PALETTE[ctx.theme];
  const activeBloomId = ctx.travelBloomActiveId ?? null;

  const filters = getTravelLayerFilters(activeBloomId);
  const dimFactor = activeBloomId ? OVERLAY_BLOOM_DIM_OPACITY : 1;
  const pinOpacity = 0.95 * dimFactor;
  const pinIconSize = buildTravelPinIconSizeExpression();
  const prioritySortKey: unknown[] = ['case', ['==', ['get', 'has_video'], true], 2, 1];

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
      : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], ''];

  const pillTextColor = isDark ? '#172026' : '#f4f1ea';
  const miniCenterFill = isDark ? '#f4f1ea' : '#172026';
  const miniCenterRing = isDark ? '#161e27' : '#ffffff';

  return [
    // 1. Frosted clusters matching News Direction 3
    {
      id: 'travel-clusters',
      type: 'circle',
      source: 'travel-pois',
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
        'circle-opacity': 0.92 * dimFactor,
        'circle-stroke-opacity': dimFactor,
      },
    } as LayerSpecification,

    // 2. Cluster count
    {
      id: 'travel-cluster-count',
      type: 'symbol',
      source: 'travel-pois',
      filter: ['has', 'point_count'],
      layout: {
        visibility,
        'text-field': [
          'to-string',
          ['coalesce', ['get', 'sumCount'], ['get', 'point_count']],
        ] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 11.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': palette.clusterText,
        'text-opacity': dimFactor,
      },
    } as LayerSpecification,

    // 3. Selected/hover outer halo
    {
      id: 'travel-pois-selected-halo',
      type: 'circle',
      source: 'travel-pois',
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
          0.9 * dimFactor,
          ['boolean', ['feature-state', 'hover'], false],
          0.35 * dimFactor,
          0,
        ] as never,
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
          0.95 * dimFactor,
          ['boolean', ['feature-state', 'hover'], false],
          0.55 * dimFactor,
          0,
        ] as never,
      },
    } as LayerSpecification,

    // 4. Direction 3 bottom-anchored teardrop pin
    {
      id: 'travel-pois-pin',
      type: 'symbol',
      source: 'travel-pois',
      filter: filters.pin as never,
      layout: {
        visibility,
        'icon-image': buildTravelPinIconImageExpression(ctx.theme) as never,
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

    // 5. Video play badge pip offset top-right
    {
      id: 'travel-pois-video-badge',
      type: 'symbol',
      source: 'travel-pois',
      filter: filters.videoBadge as never,
      layout: {
        visibility,
        'icon-image': getTravelVideoPipImageId(ctx.theme),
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
        'icon-offset': [10.5, -29.5],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,

    // 6. Co-located resting street stack (2..6 POIs)
    {
      id: 'travel-pois-street-stack',
      type: 'symbol',
      source: 'travel-pois',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': buildTravelStreetStackIconImageExpression(ctx.theme) as never,
        'icon-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6,
          0.88,
          10,
          0.96,
          14,
          1.06,
        ] as never,
        'symbol-sort-key': prioritySortKey as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,

    // 7. Street stack count pill
    {
      id: 'travel-pois-street-stack-count',
      type: 'symbol',
      source: 'travel-pois',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': getTravelCountPillImageId(ctx.theme),
        'icon-size': 1,
        'icon-offset': [13, 12],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['to-string', ['coalesce', ['get', 'colocated_count'], 2]] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 9.5,
        'text-offset': [1.35, 1.25],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
        'text-color': pillTextColor,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,

    // 8. Mini-orbit center hub (>6 POIs)
    {
      id: 'travel-pois-mini-orbit-center',
      type: 'circle',
      source: 'travel-pois',
      filter: filters.miniOrbitCenter as never,
      layout: { visibility },
      paint: {
        'circle-color': miniCenterFill,
        'circle-radius': 15,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': miniCenterRing,
        'circle-opacity': 0.96 * dimFactor,
        'circle-stroke-opacity': dimFactor,
      },
    } as LayerSpecification,

    // 9. Mini-orbit center count
    {
      id: 'travel-pois-mini-orbit-center-count',
      type: 'symbol',
      source: 'travel-pois',
      filter: filters.miniOrbitCenter as never,
      layout: {
        visibility,
        'text-field': [
          'to-string',
          ['coalesce', ['get', 'orbit_total_count'], ['get', 'colocated_count'], 0],
        ] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 11.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': pillTextColor,
        'text-opacity': dimFactor,
      },
    } as LayerSpecification,

    // 10. Travel POI labels from z12+
    {
      id: 'travel-pois-label',
      type: 'symbol',
      source: 'travel-pois',
      minzoom: 12,
      filter: filters.label as never,
      layout: {
        visibility,
        'text-field': labelField as never,
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 0.55],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': tokens.hudText,
        'text-halo-color': isDark ? '#0f172a' : '#ffffff',
        'text-halo-width': 1.5,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
  ];
}
