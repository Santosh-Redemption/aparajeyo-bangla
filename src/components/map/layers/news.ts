import type { LayerSpecification } from 'maplibre-gl';
import {
  NEWS_CATEGORIES,
  isEpochInNewsWindow,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
  type NewsTimeWindow,
} from '@/features/news';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import {
  DISTRICT_OFFICE_NAMES_BN,
  getDistrictOfficeCoord,
  getDistrictOfficeLabels,
} from '@/lib/districtOfficeCoords';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { Theme } from '@/types';
import {
  NEWS_PIN_PALETTE,
  getNewsAlertPipImageId,
  getNewsDcOfficeImageId,
  getNewsOrbitBadgeImageId,
  getNewsPinImageId,
  getNewsStreetStackImageId,
  type NewsPinPrecision,
} from '../newsIcons';
import type { MapLayerContext } from './types';

export const NEWS_PIN_LAYER_IDS = [
  'news-clusters',
  'news-cluster-count',
  'news-pins-selected-halo',
  'news-pins-group-selected-halo',
  'news-pins-district',
  'news-pins-upazila',
  'news-pins-exact',
  'news-pins-alert-pip',
  'news-pins-street-stack',
  'news-pins-street-stack-count',
  'news-pins-mini-orbit-center',
  'news-pins-mini-orbit-center-count',
  'news-pins-dc-office',
  'news-pins-dc-office-count',
  'news-pins-label',
] as const;

export const NEWS_BLOOM_DIM_OPACITY = 0.26;

export function getNewsLayerFilters(
  newsCategories: ContractNewsCategory[],
  timeWindow: NewsTimeWindow | null,
  travelAlertsOnly = false,
  excludedNodeId: string | null = null
) {
  const sharedExtra: unknown[] = [];
  if (timeWindow !== null) {
    sharedExtra.push(['>=', ['get', 'event_time_epoch'], timeWindow.startEpoch]);
    if (timeWindow.endEpoch !== null) {
      sharedExtra.push(['<=', ['get', 'event_time_epoch'], timeWindow.endEpoch]);
    }
  }
  const singleExtra: unknown[] = [];
  const groupExtra: unknown[] = [];
  if (travelAlertsOnly) {
    singleExtra.push(['==', ['get', 'is_travel_alert'], true]);
    groupExtra.push([
      '==',
      ['coalesce', ['get', 'has_travel_alert'], ['get', 'is_travel_alert'], false],
      true,
    ]);
  } else if (newsCategories.length > 0) {
    const categoryPredicate = ['in', ['get', 'category'], ['literal', newsCategories]];
    singleExtra.push(categoryPredicate);
    groupExtra.push(categoryPredicate);
  }
  singleExtra.push(...sharedExtra);
  groupExtra.push(...sharedExtra);

  const excludePredicate: unknown[] = excludedNodeId
    ? [['!=', ['get', 'id'], excludedNodeId]]
    : [];

  const groupBasePredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ...groupExtra,
    ...excludePredicate,
  ];
  const singlePinPredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
    ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
    ...singleExtra,
    ...excludePredicate,
  ];
  const allUnclustered = ['all', ...groupBasePredicates];

  return {
    exact: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ...singleExtra,
      ...excludePredicate,
    ],
    upazila: [
      'all',
      ['!', ['has', 'point_count']],
      [
        '!',
        ['in', ['get', 'location_precision'], ['literal', ['Exact', 'District-wide', 'National']]],
      ],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ...singleExtra,
      ...excludePredicate,
    ],
    district: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'District-wide'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ...singleExtra,
      ...excludePredicate,
    ],
    streetStack: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'news_node_kind'], 'street_stack'],
    ],
    miniOrbitCenter: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'news_node_kind'], 'mini_orbit_center'],
    ],
    dcOffice: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'news_node_kind'], 'dc_office'],
    ],
    alertPip: travelAlertsOnly
      ? ['all', ...singlePinPredicates]
      : ['all', ...singlePinPredicates, ['==', ['get', 'is_travel_alert'], true]],
    label: ['all', ...singlePinPredicates],
    allUnclustered,
    groupSelectedHalo: [
      'all',
      ...groupBasePredicates,
      [
        'any',
        ['!=', ['get', 'location_precision'], 'Exact'],
        ['!=', ['coalesce', ['get', 'colocated_count'], 1], 1],
        ['!=', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ],
    ],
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
 * Pure MapLibre `match` expression mapping `category` to resting Street Stack icons.
 */
export function buildNewsStreetStackIconImageExpression(theme: Theme): unknown[] {
  const expr: unknown[] = ['match', ['get', 'category']];
  for (const cat of NEWS_CATEGORIES) {
    expr.push(cat, getNewsStreetStackImageId(cat, theme));
  }
  expr.push(getNewsStreetStackImageId('other', theme));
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

export type NewsNodeKind =
  | 'pin'
  | 'street_stack'
  | 'dc_office'
  | 'mini_orbit_center';

export type NewsBloomKind = 'street_fan' | 'dc_orbital' | 'mini_orbital';

export interface NewsBloomStoryItem {
  id: string;
  category: ContractNewsCategory;
  headlineEn: string;
  headlineBn: string;
  isTravelAlert: boolean;
  coordinates: [number, number];
  eventTimeEpoch: number;
}

export interface NewsBloomBeatItem {
  category: ContractNewsCategory;
  count: number;
  hasTravelAlert: boolean;
  memberIds: string[];
  sampleHeadlineEn: string;
  sampleHeadlineBn: string;
}

export interface NewsBloomGroup {
  id: string;
  kind: NewsBloomKind;
  coordinates: [number, number];
  districtId: string;
  districtSlug: string | null;
  labelEn: string;
  labelBn: string;
  totalCount: number;
  hasTravelAlert: boolean;
  memberIds: string[];
  stories: NewsBloomStoryItem[];
  beats: NewsBloomBeatItem[];
}

const EXACT_COLLISION_DEG = 0.0005; // ~55m exact same-centroid tolerance
const CLOSE_NEIGHBOR_DEG = 0.006; // ~650m close neighbor radius
const NEIGHBOR_RADIUS_DEG = 0.018; // ~2km neighborhood density radius
const NEWS_CATEGORY_SET = new Set<string>(NEWS_CATEGORIES);
const MAX_SPREAD_GROUP_SIZE = 6;

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeNewsCategory(raw: unknown): ContractNewsCategory {
  if (typeof raw === 'string' && NEWS_CATEGORY_SET.has(raw)) {
    return raw as ContractNewsCategory;
  }
  return 'other';
}

function getFeatureStoryId(feature: NewsDaySliceFeatureCollection['features'][number]): string {
  return String(feature.properties.id ?? feature.id ?? '');
}

function getPriorityRank(feature: NewsDaySliceFeatureCollection['features'][number]): number {
  const cat = normalizeNewsCategory(feature.properties.category);
  const props = feature.properties as unknown as Record<string, unknown>;
  const corroboration = Number(props.corroboration_index ?? 0);
  if (
    cat === 'crime' ||
    cat === 'weather_disaster' ||
    Boolean(feature.properties.is_travel_alert) ||
    corroboration >= 75
  ) {
    return 3;
  }
  if (cat === 'politics' || cat === 'civic' || cat === 'transport') {
    return 2;
  }
  return 1;
}

function readColocatedCount(props: Record<string, unknown>): number {
  const raw = props.colocated_count;
  const parsed = raw !== undefined && raw !== null ? Number(raw) : 1;
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 1;
}

function getDistrictDisplayName(slug: string | null): { en: string; bn: string } {
  if (slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)) {
    return DISTRICT_OFFICE_NAMES_BN[slug];
  }
  return { en: 'Location', bn: 'স্থান' };
}

interface BeatBucket {
  category: ContractNewsCategory;
  items: NewsDaySliceFeatureCollection['features'];
  count: number;
  hasTravelAlert: boolean;
  memberIds: string[];
  maxEpoch: number;
  maxEventTime: string;
  sampleHeadlineEn: string;
  sampleHeadlineBn: string;
}

function collectBeatStats(items: NewsDaySliceFeatureCollection['features']): {
  beats: BeatBucket[];
  totalCount: number;
  hasTravelAlert: boolean;
  allIds: string[];
  maxEpoch: number;
  maxEventTime: string;
} {
  const bucketMap = new Map<ContractNewsCategory, NewsDaySliceFeatureCollection['features']>();
  for (const item of items) {
    const cat = normalizeNewsCategory(item.properties.category);
    const list = bucketMap.get(cat);
    if (list) {
      list.push(item);
    } else {
      bucketMap.set(cat, [item]);
    }
  }

  let totalCount = 0;
  let overallTravelAlert = false;
  const allIdSet = new Set<string>();
  let overallMaxEpoch = -Infinity;
  let overallMaxEventTime = '';
  const beats: BeatBucket[] = [];

  for (const [category, bucketItems] of bucketMap.entries()) {
    const sortedBucket = [...bucketItems].sort((a, b) => {
      const prioDiff = getPriorityRank(b) - getPriorityRank(a);
      if (prioDiff !== 0) return prioDiff;
      return compareLex(getFeatureStoryId(a), getFeatureStoryId(b));
    });
    let count = 0;
    let hasTravelAlert = false;
    const memberIdSet = new Set<string>();
    let maxEpoch = -Infinity;
    let maxEventTime = sortedBucket[0].properties.event_time;

    for (const item of sortedBucket) {
      const props = item.properties as unknown as Record<string, unknown>;
      count += readColocatedCount(props);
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
        const id = getFeatureStoryId(item);
        if (id) memberIdSet.add(id);
      }
      const epoch = Number(item.properties.event_time_epoch);
      if (Number.isFinite(epoch) && epoch > maxEpoch) {
        maxEpoch = epoch;
        maxEventTime = item.properties.event_time;
      }
    }

    const memberIds = Array.from(memberIdSet).sort(compareLex);
    for (const id of memberIds) allIdSet.add(id);
    totalCount += count;
    if (hasTravelAlert) overallTravelAlert = true;
    if (maxEpoch > overallMaxEpoch) {
      overallMaxEpoch = maxEpoch;
      overallMaxEventTime = maxEventTime;
    }

    const topItem = sortedBucket[0];
    beats.push({
      category,
      items: sortedBucket,
      count,
      hasTravelAlert,
      memberIds,
      maxEpoch: Number.isFinite(maxEpoch) ? maxEpoch : topItem.properties.event_time_epoch,
      maxEventTime,
      sampleHeadlineEn: String(topItem.properties.headline_en ?? ''),
      sampleHeadlineBn: String(topItem.properties.headline_bn ?? ''),
    });
  }

  beats.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.hasTravelAlert !== b.hasTravelAlert) return a.hasTravelAlert ? -1 : 1;
    return compareLex(a.category, b.category);
  });

  const rep = items[0];
  return {
    beats,
    totalCount,
    hasTravelAlert: overallTravelAlert,
    allIds: Array.from(allIdSet).sort(compareLex),
    maxEpoch: Number.isFinite(overallMaxEpoch) ? overallMaxEpoch : rep.properties.event_time_epoch,
    maxEventTime: overallMaxEventTime || rep.properties.event_time,
  };
}

function groupLocalizedNewsFeatures(fc: NewsDaySliceFeatureCollection): {
  localized: NewsDaySliceFeatureCollection['features'];
  features: NewsDaySliceFeatureCollection['features'];
  bloomGroups: Map<string, NewsBloomGroup>;
} {
  const localized: NewsDaySliceFeatureCollection['features'] = [];
  for (const f of fc.features) {
    if ((f.properties.location_precision as string) === 'National') continue;
    if (f.geometry?.type !== 'Point') continue;
    const [lng, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    localized.push(f);
  }

  const districtWideByDistrict = new Map<string, NewsDaySliceFeatureCollection['features']>();
  const streetOrArea: NewsDaySliceFeatureCollection['features'] = [];

  for (const f of localized) {
    if (f.properties.location_precision === 'District-wide') {
      const districtId = (f.properties.district_id ?? '').toUpperCase();
      const bucket = districtWideByDistrict.get(districtId);
      if (bucket) {
        bucket.push(f);
      } else {
        districtWideByDistrict.set(districtId, [f]);
      }
    } else {
      streetOrArea.push(f);
    }
  }

  const output: NewsDaySliceFeatureCollection['features'] = [];
  const bloomGroups = new Map<string, NewsBloomGroup>();

  // Tier 1: District-wide -> 1 resting DC Office crest + Orbital Bloom group
  const sortedDistrictKeys = Array.from(districtWideByDistrict.keys()).sort(compareLex);
  for (const districtId of sortedDistrictKeys) {
    const items = districtWideByDistrict.get(districtId)!;
    items.sort((a, b) => compareLex(getFeatureStoryId(a), getFeatureStoryId(b)));

    let sumLng = 0;
    let sumLat = 0;
    for (const item of items) {
      sumLng += item.geometry.coordinates[0];
      sumLat += item.geometry.coordinates[1];
    }
    const meanCoord: [number, number] = [sumLng / items.length, sumLat / items.length];
    const dcCoord = getDistrictOfficeCoord(districtId, meanCoord);
    const labels = getDistrictOfficeLabels(districtId);
    const districtKey = districtId || 'UNKNOWN';
    const districtSlug = districtPcodeToSlug(districtId);
    const rep = items[0];
    const stats = collectBeatStats(items);
    const dcId = `dc-office:${districtKey}`;

    output.push({
      ...rep,
      id: dcId,
      geometry: {
        type: 'Point',
        coordinates: [dcCoord[0], dcCoord[1]],
      },
      properties: {
        ...rep.properties,
        id: dcId,
        category: stats.beats[0]?.category ?? 'other',
        location_precision: 'District-wide',
        news_node_kind: 'dc_office',
        colocated_count: stats.totalCount,
        orbit_total_count: stats.totalCount,
        dc_label_en: labels.en,
        dc_label_bn: labels.bn,
        colocated_member_ids: stats.allIds,
        has_travel_alert: stats.hasTravelAlert,
        is_travel_alert: stats.hasTravelAlert,
        density_scale: 1,
        event_time_epoch: stats.maxEpoch,
        event_time: stats.maxEventTime,
      } as typeof rep.properties,
    });

    bloomGroups.set(dcId, {
      id: dcId,
      kind: 'dc_orbital',
      coordinates: [dcCoord[0], dcCoord[1]],
      districtId: districtKey,
      districtSlug,
      labelEn: labels.en,
      labelBn: labels.bn,
      totalCount: stats.totalCount,
      hasTravelAlert: stats.hasTravelAlert,
      memberIds: stats.allIds,
      stories: [],
      beats: stats.beats.map((b) => ({
        category: b.category,
        count: b.count,
        hasTravelAlert: b.hasTravelAlert,
        memberIds: b.memberIds,
        sampleHeadlineEn: b.sampleHeadlineEn,
        sampleHeadlineBn: b.sampleHeadlineBn,
      })),
    });
  }

  // Tier 2 & Tier 3: Exact / Upazila / fallback
  streetOrArea.sort((a, b) => compareLex(getFeatureStoryId(a), getFeatureStoryId(b)));

  const streetGroups: Array<{
    lng: number;
    lat: number;
    districtId: string;
    items: NewsDaySliceFeatureCollection['features'];
  }> = [];

  for (const f of streetOrArea) {
    const [lng, lat] = f.geometry.coordinates;
    const districtId = (f.properties.district_id ?? '').toUpperCase();

    let matched = false;
    for (const grp of streetGroups) {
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
      streetGroups.push({ lng, lat, districtId, items: [f] });
    }
  }

  // Distinct group anchors for Tier 2 adaptive neighbor sizing
  const groupAnchors: Array<[number, number]> = streetGroups.map((grp) => {
    if (grp.items.length === 1) {
      return [grp.items[0].geometry.coordinates[0], grp.items[0].geometry.coordinates[1]];
    }
    let sumLng = 0;
    let sumLat = 0;
    for (const item of grp.items) {
      sumLng += item.geometry.coordinates[0];
      sumLat += item.geometry.coordinates[1];
    }
    return [sumLng / grp.items.length, sumLat / grp.items.length];
  });

  for (let i = 0; i < streetGroups.length; i++) {
    const grp = streetGroups[i];
    const count = grp.items.length;

    if (count === 1) {
      // Tier 2: Unique Exact / Upazila / fallback pin
      const f = grp.items[0];
      const props = f.properties as unknown as Record<string, unknown>;
      const isExact = f.properties.location_precision === 'Exact';
      const [lng, lat] = groupAnchors[i];

      let closeNeighbors = 0;
      let neighbors = 0;
      for (let j = 0; j < groupAnchors.length; j++) {
        if (i === j) continue;
        const [olng, olat] = groupAnchors[j];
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
      const storyId = getFeatureStoryId(f);

      output.push({
        ...f,
        properties: {
          ...f.properties,
          category: normalizeNewsCategory(f.properties.category),
          news_node_kind: 'pin',
          colocated_count: 1,
          colocated_member_ids: storyId ? [storyId] : [],
          has_travel_alert: Boolean(props.has_travel_alert || f.properties.is_travel_alert),
          icon_offset: isExact ? [0, 9.5] : [0, 0],
          alert_pip_offset: isExact ? [10.5, -29.5] : [12.5, -12.5],
          density_scale: densityScale,
        } as typeof f.properties,
      });
    } else if (count <= MAX_SPREAD_GROUP_SIZE) {
      // Tier 3a: Resting Street Stack (2 <= N <= 6) + Magnetic Fan bloom group
      const sortedItems = [...grp.items].sort((a, b) => {
        const prioDiff = getPriorityRank(b) - getPriorityRank(a);
        if (prioDiff !== 0) return prioDiff;
        return compareLex(getFeatureStoryId(a), getFeatureStoryId(b));
      });
      const lead = sortedItems[0];
      const leadId = getFeatureStoryId(lead);
      const leadCat = normalizeNewsCategory(lead.properties.category);
      const [leadLng, leadLat] = lead.geometry.coordinates;
      const stats = collectBeatStats(sortedItems);
      const stackId = `street-stack:${leadId}`;
      const districtSlug = districtPcodeToSlug(grp.districtId);
      const distName = getDistrictDisplayName(districtSlug);

      output.push({
        ...lead,
        id: stackId,
        geometry: {
          type: 'Point',
          coordinates: [leadLng, leadLat],
        },
        properties: {
          ...lead.properties,
          id: stackId,
          news_node_kind: 'street_stack',
          category: leadCat,
          colocated_count: stats.totalCount,
          colocated_member_ids: stats.allIds,
          has_travel_alert: stats.hasTravelAlert,
          is_travel_alert: stats.hasTravelAlert,
          density_scale: 1,
          event_time_epoch: stats.maxEpoch,
          event_time: stats.maxEventTime,
        } as typeof lead.properties,
      });

      bloomGroups.set(stackId, {
        id: stackId,
        kind: 'street_fan',
        coordinates: [leadLng, leadLat],
        districtId: grp.districtId,
        districtSlug,
        labelEn: distName.en,
        labelBn: distName.bn,
        totalCount: stats.totalCount,
        hasTravelAlert: stats.hasTravelAlert,
        memberIds: stats.allIds,
        stories: sortedItems.map((item) => ({
          id: getFeatureStoryId(item),
          category: normalizeNewsCategory(item.properties.category),
          headlineEn: String(item.properties.headline_en ?? ''),
          headlineBn: String(item.properties.headline_bn ?? ''),
          isTravelAlert: Boolean(item.properties.is_travel_alert),
          coordinates: [item.geometry.coordinates[0], item.geometry.coordinates[1]],
          eventTimeEpoch: item.properties.event_time_epoch,
        })),
        beats: [],
      });
    } else {
      // Tier 3b: Resting Mini-Orbit Hub (N > 6) + Orbital Bloom group
      const rep = grp.items[0];
      const repId = getFeatureStoryId(rep);
      const [avgLng, avgLat] = groupAnchors[i];
      const stats = collectBeatStats(grp.items);
      const centerId = `mini-orbit-center:${repId}`;
      const districtSlug = districtPcodeToSlug(grp.districtId);
      const distName = getDistrictDisplayName(districtSlug);

      output.push({
        ...rep,
        id: centerId,
        geometry: {
          type: 'Point',
          coordinates: [avgLng, avgLat],
        },
        properties: {
          ...rep.properties,
          id: centerId,
          category: stats.beats[0]?.category ?? 'other',
          news_node_kind: 'mini_orbit_center',
          colocated_count: stats.totalCount,
          orbit_total_count: stats.totalCount,
          colocated_member_ids: stats.allIds,
          has_travel_alert: stats.hasTravelAlert,
          is_travel_alert: stats.hasTravelAlert,
          density_scale: 1,
          event_time_epoch: stats.maxEpoch,
          event_time: stats.maxEventTime,
        } as typeof rep.properties,
      });

      bloomGroups.set(centerId, {
        id: centerId,
        kind: 'mini_orbital',
        coordinates: [avgLng, avgLat],
        districtId: grp.districtId,
        districtSlug,
        labelEn: distName.en,
        labelBn: distName.bn,
        totalCount: stats.totalCount,
        hasTravelAlert: stats.hasTravelAlert,
        memberIds: stats.allIds,
        stories: [],
        beats: stats.beats.map((b) => ({
          category: b.category,
          count: b.count,
          hasTravelAlert: b.hasTravelAlert,
          memberIds: b.memberIds,
          sampleHeadlineEn: b.sampleHeadlineEn,
          sampleHeadlineBn: b.sampleHeadlineBn,
        })),
      });
    }
  }

  return { localized, features: output, bloomGroups };
}

export function prepareNewsPinsAndBlooms(
  fc: NewsDaySliceFeatureCollection
): {
  collection: NewsDaySliceFeatureCollection;
  bloomGroups: Map<string, NewsBloomGroup>;
} {
  const localized: NewsDaySliceFeatureCollection['features'] = [];
  for (const f of fc.features) {
    if ((f.properties.location_precision as string) === 'National') continue;
    if (f.geometry?.type !== 'Point') continue;
    const [lng, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    localized.push(f);
  }

  if (
    localized.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'news_node_kind'
      )
    )
  ) {
    return {
      collection: {
        ...fc,
        features: localized,
      },
      bloomGroups: new Map<string, NewsBloomGroup>(),
    };
  }

  const { features, bloomGroups } = groupLocalizedNewsFeatures(fc);
  return {
    collection: {
      ...fc,
      features,
    },
    bloomGroups,
  };
}

/**
 * Pure & idempotent preprocessor producing the clean resting WebGL News layer features:
 * - Strips `'National'` and non-Point features (and non-finite coordinates).
 * - Returns already-prepared collections untouched (every valid localized feature
 *   carries `news_node_kind`).
 * - Tier 1 (`District-wide`): 1 resting `dc_office` crest per district (`colocated_count: N`).
 * - Tier 2 (`Exact` / `Upazila` / fallback, `N === 1`): untouched `pin` with adaptive `density_scale`.
 * - Tier 3a (`2 <= N <= 6`): 1 resting `street_stack` marker (`colocated_count: N`), bloomed on click.
 * - Tier 3b (`N > 6`): 1 resting `mini_orbit_center` hub (`colocated_count: N`), bloomed on click.
 */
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

  // Idempotency guard: already-prepared features carry `news_node_kind`.
  if (
    localized.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'news_node_kind'
      )
    )
  ) {
    return {
      ...fc,
      features: localized,
    };
  }

  const { features } = groupLocalizedNewsFeatures(fc);
  return {
    ...fc,
    features,
  };
}

/**
 * Builds the interactive bloom group lookup map (`dc-office:*`, `street-stack:*`,
 * `mini-orbit-center:*`) from a raw visible news slice, sharing identical grouping
 * and IDs with `prepareAdaptiveDensityNewsFeatures`.
 */
export function buildNewsBloomGroups(
  fc: NewsDaySliceFeatureCollection
): Map<string, NewsBloomGroup> {
  return groupLocalizedNewsFeatures(fc).bloomGroups;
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
 * displayed resting representative feature `id`.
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
    const increment = readColocatedCount(props);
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
 * Pure MapLibre layer specs for the 14-layer resting News map.
 * Co-located street stacks (`2..6`), mini-hubs (`>6`), and DC Office crests
 * bloom smoothly above the canvas via `NewsBloomOverlay` while WebGL layers
 * Soft-Dim to `NEWS_BLOOM_DIM_OPACITY` (`0.26`).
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
  const activeBloomId = ctx.newsBloomActiveId ?? null;

  const filters = getNewsLayerFilters(
    newsCategories,
    newsTimeWindow,
    showTravelNewsAlerts,
    activeBloomId
  );
  const dimFactor =
    (ctx.developingEventActive ? 0.2 : 1) *
    (activeBloomId ? NEWS_BLOOM_DIM_OPACITY : 1);
  const pinOpacity = getNewsPinOpacity(newsTimeWindow, 0.95) * dimFactor;
  const prioritySortKey = buildPrioritySortKeyExpression();

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];
  const dcLabelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'dc_label_bn'], ['get', 'dc_label_en'], '']
      : ['coalesce', ['get', 'dc_label_en'], ['get', 'dc_label_bn'], ''];
  const orbitPillTextColor = isDark ? '#172026' : '#f4f1ea';
  const miniCenterFill = isDark ? '#f4f1ea' : '#172026';
  const miniCenterRing = isDark ? '#161e27' : '#ffffff';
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
        'circle-opacity': 0.92 * dimFactor,
        'circle-stroke-opacity': dimFactor,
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
        'text-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-selected-halo',
      type: 'circle',
      source: 'news-pins',
      filter: filters.exact as never,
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
    {
      id: 'news-pins-group-selected-halo',
      type: 'circle',
      source: 'news-pins',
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
        'icon-offset': [0, 0],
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
      id: 'news-pins-street-stack',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': buildNewsStreetStackIconImageExpression(ctx.theme) as never,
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
    {
      id: 'news-pins-street-stack-count',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': getNewsOrbitBadgeImageId(ctx.theme),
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
        'text-color': orbitPillTextColor,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-mini-orbit-center',
      type: 'circle',
      source: 'news-pins',
      filter: filters.miniOrbitCenter as never,
      layout: { visibility },
      paint: {
        'circle-color': miniCenterFill,
        'circle-radius': 15,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'has_travel_alert'], true],
          palette.alertPip,
          miniCenterRing,
        ] as never,
        'circle-opacity': 0.96 * dimFactor,
        'circle-stroke-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-mini-orbit-center-count',
      type: 'symbol',
      source: 'news-pins',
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
        'text-color': orbitPillTextColor,
        'text-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-dc-office',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.dcOffice as never,
      layout: {
        visibility,
        'icon-image': getNewsDcOfficeImageId(ctx.theme),
        'icon-size': 1,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': dcLabelField as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 9,
        'text-anchor': 'top',
        'text-offset': [0, 2.5],
        'text-letter-spacing': 0.04,
        'text-optional': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
        'text-color': isDark ? '#f4f1ea' : '#172026',
        'text-halo-color': isDark ? '#0b1218' : '#ffffff',
        'text-halo-width': 1.6,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-dc-office-count',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.dcOffice as never,
      layout: {
        visibility,
        'icon-image': getNewsOrbitBadgeImageId(ctx.theme),
        'icon-size': 1,
        'icon-offset': [15, -15],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': [
          'to-string',
          ['coalesce', ['get', 'orbit_total_count'], ['get', 'colocated_count'], 0],
        ] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': 10,
        'text-offset': [1.5, -1.5],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
        'text-color': orbitPillTextColor,
        'text-opacity': pinOpacity as never,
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
