import type { LayerSpecification } from 'maplibre-gl';
import {
  FOOD_CATEGORIES,
  type FoodCategory,
  type FoodPinFeature,
  type FoodPinsFeatureCollection,
} from '@/features/food';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { Theme } from '@/types';
import {
  getFoodCountPillImageId,
  getFoodPinImageId,
  getFoodStreetStackImageId,
  getFoodVideoPipImageId,
  resolveFoodCategory,
} from '../foodIcons';
import {
  MAX_SPREAD_GROUP_SIZE,
  OVERLAY_BLOOM_DIM_OPACITY,
  computeAdaptiveDensityScales,
  groupColocatedPoints,
} from './pinGrouping';
import type { MapLayerContext } from './types';

export const FOOD_LAYER_IDS = [
  'food-clusters',
  'food-cluster-count',
  'food-pois-selected-halo',
  'food-pois-group-selected-halo',
  'food-pois-pin',
  'food-pois-video-badge',
  'food-pois-street-stack',
  'food-pois-street-stack-count',
  'food-pois-mini-orbit-center',
  'food-pois-mini-orbit-center-count',
  'food-pois-label',
] as const;

export interface FoodBloomItem {
  id: string;
  category: FoodCategory;
  nameEn: string | null;
  nameBn: string | null;
  hasVideo: boolean;
  viewCount: number;
  rating: number | null;
  coordinates: [number, number];
}

export interface FoodBloomCategoryGroup {
  category: FoodCategory;
  count: number;
  hasVideo: boolean;
  memberIds: string[];
  items: FoodBloomItem[];
}

export interface FoodBloomGroup {
  id: string;
  kind: 'street_fan' | 'mini_orbital';
  coordinates: [number, number];
  districtId: string | null;
  labelEn: string;
  labelBn: string;
  totalCount: number;
  hasVideo: boolean;
  memberIds: string[];
  items: FoodBloomItem[];
  categories: FoodBloomCategoryGroup[];
}

const FROSTED_CLUSTER_PALETTE: Readonly<
  Record<
    Theme,
    {
      readonly clusterFill: string;
      readonly clusterRing: string;
      readonly clusterText: string;
      readonly videoAccent: string;
      readonly miniCenterFill: string;
      readonly miniCenterRing: string;
      readonly orbitPillText: string;
      readonly labelHalo: string;
    }
  >
> = {
  light: {
    clusterFill: '#f8fafc',
    clusterRing: '#1e293b',
    clusterText: '#0f172a',
    videoAccent: '#dc2626',
    miniCenterFill: '#172026',
    miniCenterRing: '#ffffff',
    orbitPillText: '#f4f1ea',
    labelHalo: '#ffffff',
  },
  dark: {
    clusterFill: '#161e27',
    clusterRing: '#cbd5e1',
    clusterText: '#f8fafc',
    videoAccent: '#f87171',
    miniCenterFill: '#f4f1ea',
    miniCenterRing: '#161e27',
    orbitPillText: '#172026',
    labelHalo: '#020617',
  },
};

export function getFoodLayerFilters(excludedNodeId: string | null = null): {
  allUnclustered: unknown[];
  groupSelectedHalo: unknown[];
  pin: unknown[];
  videoBadge: unknown[];
  streetStack: unknown[];
  miniOrbitCenter: unknown[];
  label: unknown[];
} {
  const excludePredicate: unknown[] = excludedNodeId
    ? [['!=', ['get', 'id'], excludedNodeId]]
    : [];

  const groupBasePredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ...excludePredicate,
  ];
  const singlePinPredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
    ['==', ['coalesce', ['get', 'food_node_kind'], 'pin'], 'pin'],
    ...excludePredicate,
  ];

  return {
    allUnclustered: ['all', ...groupBasePredicates],
    groupSelectedHalo: [
      'all',
      ...groupBasePredicates,
      [
        'any',
        ['!=', ['coalesce', ['get', 'colocated_count'], 1], 1],
        ['!=', ['coalesce', ['get', 'food_node_kind'], 'pin'], 'pin'],
      ],
    ],
    pin: ['all', ...singlePinPredicates],
    videoBadge: ['all', ...singlePinPredicates, ['==', ['get', 'has_video'], true]],
    streetStack: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'food_node_kind'], 'street_stack'],
    ],
    miniOrbitCenter: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'food_node_kind'], 'mini_orbit_center'],
    ],
    label: ['all', ...singlePinPredicates],
  };
}

/**
 * Pure MapLibre `match` expression mapping `category` to Direction 3 Food pin sprites.
 * Unknown or future category slugs fall back cleanly to `'other'`.
 */
export function buildFoodPinIconImageExpression(theme: Theme): unknown[] {
  const expr: unknown[] = ['match', ['get', 'category']];
  for (const cat of FOOD_CATEGORIES) {
    expr.push(cat, getFoodPinImageId(cat, theme));
  }
  expr.push(getFoodPinImageId('other', theme));
  return expr;
}

/**
 * Pure MapLibre `match` expression mapping `category` to resting Food street stack sprites.
 */
export function buildFoodStreetStackIconImageExpression(theme: Theme): unknown[] {
  const expr: unknown[] = ['match', ['get', 'category']];
  for (const cat of FOOD_CATEGORIES) {
    expr.push(cat, getFoodStreetStackImageId(cat, theme));
  }
  expr.push(getFoodStreetStackImageId('other', theme));
  return expr;
}

function buildFoodPinIconSizeExpression(): unknown[] {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    ['*', 0.96, ['coalesce', ['get', 'density_scale'], 1]],
    10,
    ['*', 1.06, ['coalesce', ['get', 'density_scale'], 1]],
    14,
    ['*', 1.24, ['coalesce', ['get', 'density_scale'], 1]],
  ];
}

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function getFeatureId(feature: FoodPinFeature): string {
  return String(feature.properties.id ?? feature.id ?? '');
}

function readViewCount(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function readRating(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function readColocatedCount(props: Record<string, unknown>): number {
  const raw = props.colocated_count;
  const parsed = raw !== undefined && raw !== null ? Number(raw) : 1;
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 1;
}

function compareFoodItems(a: FoodPinFeature, b: FoodPinFeature): number {
  const videoDiff = (b.properties.has_video ? 1 : 0) - (a.properties.has_video ? 1 : 0);
  if (videoDiff !== 0) return videoDiff;

  const ratingA = readRating(a.properties.rating) ?? -Infinity;
  const ratingB = readRating(b.properties.rating) ?? -Infinity;
  if (ratingA !== ratingB) return ratingB - ratingA;

  const viewDiff =
    readViewCount(b.properties.view_count) - readViewCount(a.properties.view_count);
  if (viewDiff !== 0) return viewDiff;

  return compareLex(getFeatureId(a), getFeatureId(b));
}

function getDistrictDisplayName(districtId: string): { en: string; bn: string } {
  const slug = districtId ? districtPcodeToSlug(districtId) : null;
  if (slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)) {
    return DISTRICT_OFFICE_NAMES_BN[slug];
  }
  return { en: 'Location', bn: 'স্থান' };
}

function toBloomItem(feature: FoodPinFeature): FoodBloomItem {
  return {
    id: getFeatureId(feature),
    category: resolveFoodCategory(feature.properties.category),
    nameEn: feature.properties.name_en ?? null,
    nameBn: feature.properties.name_bn ?? null,
    hasVideo: Boolean(feature.properties.has_video),
    viewCount: readViewCount(feature.properties.view_count),
    rating: readRating(feature.properties.rating),
    coordinates: [feature.geometry.coordinates[0], feature.geometry.coordinates[1]],
  };
}

function collectGroupStats(sortedItems: FoodPinFeature[]): {
  items: FoodBloomItem[];
  categories: FoodBloomCategoryGroup[];
  totalCount: number;
  hasVideo: boolean;
  memberIds: string[];
} {
  const bloomItems = sortedItems.map(toBloomItem);
  const categoryMap = new Map<
    FoodCategory,
    {
      items: FoodBloomItem[];
      memberIdSet: Set<string>;
      count: number;
      hasVideo: boolean;
    }
  >();

  let totalCount = 0;
  let anyVideo = false;
  const allMemberIdSet = new Set<string>();

  for (let i = 0; i < sortedItems.length; i++) {
    const feature = sortedItems[i];
    const bloomItem = bloomItems[i];
    const props = feature.properties as unknown as Record<string, unknown>;
    const count = readColocatedCount(props);
    totalCount += count;
    if (bloomItem.hasVideo) anyVideo = true;

    const existingIds = props.colocated_member_ids;
    const itemIds: string[] = [];
    if (Array.isArray(existingIds) && existingIds.length > 0) {
      for (const rawId of existingIds) {
        const id = String(rawId ?? '');
        if (id) itemIds.push(id);
      }
    } else if (bloomItem.id) {
      itemIds.push(bloomItem.id);
    }
    for (const id of itemIds) allMemberIdSet.add(id);

    const cat = bloomItem.category;
    let bucket = categoryMap.get(cat);
    if (!bucket) {
      bucket = {
        items: [],
        memberIdSet: new Set<string>(),
        count: 0,
        hasVideo: false,
      };
      categoryMap.set(cat, bucket);
    }
    bucket.items.push(bloomItem);
    bucket.count += count;
    if (bloomItem.hasVideo) bucket.hasVideo = true;
    for (const id of itemIds) bucket.memberIdSet.add(id);
  }

  const categories: FoodBloomCategoryGroup[] = Array.from(categoryMap.entries())
    .map(([category, bucket]) => ({
      category,
      count: bucket.count,
      hasVideo: bucket.hasVideo,
      memberIds: Array.from(bucket.memberIdSet).sort(compareLex),
      items: bucket.items,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (a.hasVideo !== b.hasVideo) return a.hasVideo ? -1 : 1;
      return compareLex(a.category, b.category);
    });

  return {
    items: bloomItems,
    categories,
    totalCount,
    hasVideo: anyVideo,
    memberIds: Array.from(allMemberIdSet).sort(compareLex),
  };
}

function filterValidFoodPoints(fc: FoodPinsFeatureCollection): FoodPinFeature[] {
  const valid: FoodPinFeature[] = [];
  for (const f of fc.features) {
    if (f.geometry?.type !== 'Point') continue;
    const [lng, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    valid.push(f);
  }
  return valid;
}

function groupFoodFeatures(fc: FoodPinsFeatureCollection): {
  features: FoodPinFeature[];
  bloomGroups: Map<string, FoodBloomGroup>;
} {
  const valid = filterValidFoodPoints(fc);
  valid.sort((a, b) => compareLex(getFeatureId(a), getFeatureId(b)));

  const groups = groupColocatedPoints(
    valid,
    (f) => {
      const [lng, lat] = f.geometry.coordinates;
      return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
    },
    (f) => f.properties.district_id ?? ''
  );

  const anchors: [number, number][] = groups.map((grp) => [grp.lng, grp.lat]);
  const densityScales = computeAdaptiveDensityScales(anchors);

  const output: FoodPinFeature[] = [];
  const bloomGroups = new Map<string, FoodBloomGroup>();

  for (let i = 0; i < groups.length; i++) {
    const grp = groups[i];
    const count = grp.items.length;

    if (count === 1) {
      const f = grp.items[0];
      const id = getFeatureId(f);
      const category = resolveFoodCategory(f.properties.category);
      const hasVideo = Boolean(f.properties.has_video);

      output.push({
        ...f,
        id,
        properties: {
          ...f.properties,
          id,
          category,
          has_video: hasVideo,
          food_node_kind: 'pin',
          colocated_count: 1,
          colocated_member_ids: id ? [id] : [],
          density_scale: densityScales[i],
        } as FoodPinFeature['properties'],
      });
    } else if (count <= MAX_SPREAD_GROUP_SIZE) {
      const sortedItems = [...grp.items].sort(compareFoodItems);
      const lead = sortedItems[0];
      const leadId = getFeatureId(lead);
      const leadCat = resolveFoodCategory(lead.properties.category);
      const stats = collectGroupStats(sortedItems);
      const stackId = `street-stack:${leadId}`;
      const distName = getDistrictDisplayName(grp.bucketKey);

      output.push({
        ...lead,
        id: stackId,
        geometry: {
          type: 'Point',
          coordinates: [grp.lng, grp.lat],
        },
        properties: {
          ...lead.properties,
          id: stackId,
          food_node_kind: 'street_stack',
          category: leadCat,
          has_video: stats.hasVideo,
          colocated_count: stats.totalCount,
          colocated_member_ids: stats.memberIds,
          density_scale: 1,
        } as FoodPinFeature['properties'],
      });

      bloomGroups.set(stackId, {
        id: stackId,
        kind: 'street_fan',
        coordinates: [grp.lng, grp.lat],
        districtId: grp.bucketKey.length > 0 ? grp.bucketKey : null,
        labelEn: distName.en,
        labelBn: distName.bn,
        totalCount: stats.totalCount,
        hasVideo: stats.hasVideo,
        memberIds: stats.memberIds,
        items: stats.items,
        categories: stats.categories,
      });
    } else {
      const sortedItems = [...grp.items].sort(compareFoodItems);
      const rep = sortedItems[0];
      const repId = getFeatureId(rep);
      const repCat = resolveFoodCategory(rep.properties.category);
      const stats = collectGroupStats(sortedItems);
      const centerId = `mini-orbit-center:${repId}`;
      const distName = getDistrictDisplayName(grp.bucketKey);

      output.push({
        ...rep,
        id: centerId,
        geometry: {
          type: 'Point',
          coordinates: [grp.lng, grp.lat],
        },
        properties: {
          ...rep.properties,
          id: centerId,
          food_node_kind: 'mini_orbit_center',
          category: repCat,
          has_video: stats.hasVideo,
          colocated_count: stats.totalCount,
          orbit_total_count: stats.totalCount,
          colocated_member_ids: stats.memberIds,
          density_scale: 1,
        } as FoodPinFeature['properties'],
      });

      bloomGroups.set(centerId, {
        id: centerId,
        kind: 'mini_orbital',
        coordinates: [grp.lng, grp.lat],
        districtId: grp.bucketKey.length > 0 ? grp.bucketKey : null,
        labelEn: distName.en,
        labelBn: distName.bn,
        totalCount: stats.totalCount,
        hasVideo: stats.hasVideo,
        memberIds: stats.memberIds,
        items: stats.items,
        categories: stats.categories,
      });
    }
  }

  return { features: output, bloomGroups };
}

export function prepareFoodPinsAndBlooms(
  fc: FoodPinsFeatureCollection
): {
  collection: FoodPinsFeatureCollection;
  bloomGroups: Map<string, FoodBloomGroup>;
} {
  const valid = filterValidFoodPoints(fc);
  if (
    valid.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'food_node_kind'
      )
    )
  ) {
    return {
      collection: {
        ...fc,
        features: valid,
      },
      bloomGroups: new Map<string, FoodBloomGroup>(),
    };
  }

  const { features, bloomGroups } = groupFoodFeatures(fc);
  return {
    collection: {
      ...fc,
      features,
    },
    bloomGroups,
  };
}

/**
 * Pure & idempotent preprocessor producing resting WebGL Food layer features:
 * - Drops non-Point features and non-finite coordinates.
 * - Normalizes unknown categories to `'other'`.
 * - Returns already-prepared collections untouched (`food_node_kind` guard).
 * - Solo (`N === 1`): `'pin'` with adaptive `density_scale`.
 * - Co-located (`2 <= N <= 6`): `'street_stack'` sorted by `(has_video desc, rating desc, view_count desc, id asc)`.
 * - Co-located (`N > 6`): `'mini_orbit_center'` hub.
 */
export function prepareAdaptiveDensityFoodFeatures(
  fc: FoodPinsFeatureCollection
): FoodPinsFeatureCollection {
  const valid = filterValidFoodPoints(fc);

  if (
    valid.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'food_node_kind'
      )
    )
  ) {
    return {
      ...fc,
      features: valid,
    };
  }

  const { features } = groupFoodFeatures(fc);
  return {
    ...fc,
    features,
  };
}

/**
 * Builds the interactive bloom group lookup map (`street-stack:*`, `mini-orbit-center:*`)
 * sharing identical grouping and IDs with `prepareAdaptiveDensityFoodFeatures`.
 */
export function buildFoodBloomGroups(
  fc: FoodPinsFeatureCollection
): Map<string, FoodBloomGroup> {
  return groupFoodFeatures(fc).bloomGroups;
}

/**
 * Pure MapLibre layer specs for the 11-layer Direction 3 Food overlay:
 * frosted clusters, split solo/group selection halos, category-colored solid teardrop pins,
 * video pip, resting street stacks, mini-orbit hubs, Soft Dim, and active node exclusion.
 */
export function buildFoodLayers(ctx: MapLayerContext): LayerSpecification[] {
  const visibility = ctx.lens === 'food' ? 'visible' : 'none';
  const tokens = MAP_TOKENS[ctx.theme];
  const palette = FROSTED_CLUSTER_PALETTE[ctx.theme];
  const activeBloomId = ctx.foodBloomActiveId ?? null;
  const dimFactor = activeBloomId ? OVERLAY_BLOOM_DIM_OPACITY : 1;
  const pinOpacity = 0.95 * dimFactor;
  const filters = getFoodLayerFilters(activeBloomId);
  const pinIconSize = buildFoodPinIconSizeExpression();

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
      : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], ''];

  const prioritySortKey: unknown[] = [
    'case',
    ['==', ['get', 'has_video'], true],
    2,
    1,
  ];

  return [
    // 1. Frosted cluster circles
    {
      id: 'food-clusters',
      type: 'circle',
      source: 'food-pois',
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

    // 2. Frosted cluster count
    {
      id: 'food-cluster-count',
      type: 'symbol',
      source: 'food-pois',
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

    // 3a. Selected / hover outer halo (solo teardrop pins translated to pin head)
    {
      id: 'food-pois-selected-halo',
      type: 'circle',
      source: 'food-pois',
      filter: filters.pin as never,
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
        'circle-translate': [0, -19.5],
        'circle-translate-anchor': 'viewport',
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

    // 3b. Selected / hover outer halo (centered on stacks and mini-orbit hubs)
    {
      id: 'food-pois-group-selected-halo',
      type: 'circle',
      source: 'food-pois',
      filter: filters.groupSelectedHalo as never,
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

    // 4. Solo Direction 3 teardrop pin
    {
      id: 'food-pois-pin',
      type: 'symbol',
      source: 'food-pois',
      filter: filters.pin as never,
      layout: {
        visibility,
        'icon-image': buildFoodPinIconImageExpression(ctx.theme) as never,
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

    // 5. Video pip badge on solo pins with video
    {
      id: 'food-pois-video-badge',
      type: 'symbol',
      source: 'food-pois',
      filter: filters.videoBadge as never,
      layout: {
        visibility,
        'icon-image': getFoodVideoPipImageId(ctx.theme),
        'icon-size': pinIconSize as never,
        'icon-offset': [10.5, -29.5],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,

    // 6. Co-located resting street stack (2 <= N <= 6)
    {
      id: 'food-pois-street-stack',
      type: 'symbol',
      source: 'food-pois',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': buildFoodStreetStackIconImageExpression(ctx.theme) as never,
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
      id: 'food-pois-street-stack-count',
      type: 'symbol',
      source: 'food-pois',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': getFoodCountPillImageId(ctx.theme),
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
        'text-color': palette.orbitPillText,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,

    // 8. Co-located mini-orbit hub (N > 6)
    {
      id: 'food-pois-mini-orbit-center',
      type: 'circle',
      source: 'food-pois',
      filter: filters.miniOrbitCenter as never,
      layout: { visibility },
      paint: {
        'circle-color': palette.miniCenterFill,
        'circle-radius': 15,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'has_video'], true],
          palette.videoAccent,
          palette.miniCenterRing,
        ] as never,
        'circle-opacity': 0.96 * dimFactor,
        'circle-stroke-opacity': dimFactor,
      },
    } as LayerSpecification,

    // 9. Mini-orbit hub count
    {
      id: 'food-pois-mini-orbit-center-count',
      type: 'symbol',
      source: 'food-pois',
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
        'text-color': palette.orbitPillText,
        'text-opacity': dimFactor,
      },
    } as LayerSpecification,

    // 10. Food POI labels from z12+
    {
      id: 'food-pois-label',
      type: 'symbol',
      source: 'food-pois',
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
        'text-halo-color': palette.labelHalo,
        'text-halo-width': 1.5,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
  ];
}
