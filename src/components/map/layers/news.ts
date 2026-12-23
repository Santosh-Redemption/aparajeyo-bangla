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
  type NewsPinPrecision,
} from '../newsIcons';
import type { MapLayerContext } from './types';

export const NEWS_PIN_LAYER_IDS = [
  'news-clusters',
  'news-cluster-count',
  'news-pins-spread-halo',
  'news-pins-orbit-ring',
  'news-pins-selected-halo',
  'news-pins-district',
  'news-pins-upazila',
  'news-pins-exact',
  'news-pins-alert-pip',
  'news-pins-orbit-beat',
  'news-pins-orbit-count',
  'news-pins-orbit-alert-pip',
  'news-pins-mini-orbit-center',
  'news-pins-mini-orbit-center-count',
  'news-pins-dc-office',
  'news-pins-dc-office-count',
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
  const orbitExtra: unknown[] = [];
  if (travelAlertsOnly) {
    singleExtra.push(['==', ['get', 'is_travel_alert'], true]);
    orbitExtra.push([
      '==',
      ['coalesce', ['get', 'has_travel_alert'], ['get', 'is_travel_alert'], false],
      true,
    ]);
  } else if (newsCategories.length > 0) {
    const categoryPredicate = ['in', ['get', 'category'], ['literal', newsCategories]];
    singleExtra.push(categoryPredicate);
    orbitExtra.push(categoryPredicate);
  }
  singleExtra.push(...sharedExtra);
  orbitExtra.push(...sharedExtra);

  const orbitBasePredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ...orbitExtra,
  ];
  const singlePinPredicates: unknown[] = [
    ['!', ['has', 'point_count']],
    ['!=', ['get', 'location_precision'], 'National'],
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
    ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
    ...singleExtra,
  ];
  const allUnclustered = ['all', ...orbitBasePredicates];
  return {
    exact: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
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
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ...singleExtra,
    ],
    district: [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'District-wide'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ...singleExtra,
    ],
    spreadHalo: [
      'all',
      ...singlePinPredicates,
      ['>', ['coalesce', ['get', 'spread_halo_radius'], 0], 0],
    ],
    orbitRing: [
      'all',
      ...orbitBasePredicates,
      ['>', ['coalesce', ['get', 'orbit_ring_radius'], 0], 0],
    ],
    orbitBeat: [
      'all',
      ...orbitBasePredicates,
      ['in', ['get', 'news_node_kind'], ['literal', ['dc_orbit_beat', 'mini_orbit_beat']]],
    ],
    orbitAlertPip: [
      'all',
      ...orbitBasePredicates,
      ['in', ['get', 'news_node_kind'], ['literal', ['dc_orbit_beat', 'mini_orbit_beat']]],
      ['==', ['get', 'has_travel_alert'], true],
    ],
    miniOrbitCenter: [
      'all',
      ...orbitBasePredicates,
      ['==', ['get', 'news_node_kind'], 'mini_orbit_center'],
    ],
    dcOffice: [
      'all',
      ...orbitBasePredicates,
      ['==', ['get', 'news_node_kind'], 'dc_office'],
    ],
    alertPip: travelAlertsOnly
      ? ['all', ...singlePinPredicates]
      : ['all', ...singlePinPredicates, ['==', ['get', 'is_travel_alert'], true]],
    label: [
      'all',
      ...singlePinPredicates,
      ['==', ['coalesce', ['get', 'spread_group_size'], 1], 1],
    ],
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

export type NewsNodeKind =
  | 'pin'
  | 'dc_office'
  | 'dc_orbit_beat'
  | 'mini_orbit_center'
  | 'mini_orbit_beat';

const EXACT_COLLISION_DEG = 0.0005; // ~55m exact same-centroid tolerance
const CLOSE_NEIGHBOR_DEG = 0.006; // ~650m close neighbor radius
const NEIGHBOR_RADIUS_DEG = 0.018; // ~2km neighborhood density radius
const DC_ORBIT_RADIUS_PX = 46;
const DC_ORBIT_ICON_SCALE = 0.85;
const DC_ORBIT_TEXT_SCALE = 9.5;
const DC_SINGLE_OFFSET: readonly [number, number] = [40, -6];
const MINI_ORBIT_RADIUS_PX = 34;
const MINI_ORBIT_ICON_SCALE = 0.78;
const MINI_ORBIT_TEXT_SCALE = 9;
const MINI_SINGLE_OFFSET: readonly [number, number] = [28, -4];
const NEWS_CATEGORY_SET = new Set<string>(NEWS_CATEGORIES);
const MAX_ORBIT_BEAT_COUNT = NEWS_CATEGORIES.length;
const MIN_SPREAD_GROUP_SIZE = 2;
const MAX_SPREAD_GROUP_SIZE = 6;

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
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

interface BeatBucket {
  category: ContractNewsCategory;
  items: NewsDaySliceFeatureCollection['features'];
  count: number;
  hasTravelAlert: boolean;
  memberIds: string[];
  maxEpoch: number;
  maxEventTime: string;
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
    let count = 0;
    let hasTravelAlert = false;
    const memberIdSet = new Set<string>();
    let maxEpoch = -Infinity;
    let maxEventTime = bucketItems[0].properties.event_time;

    for (const item of bucketItems) {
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

    beats.push({
      category,
      items: bucketItems,
      count,
      hasTravelAlert,
      memberIds,
      maxEpoch: Number.isFinite(maxEpoch) ? maxEpoch : bucketItems[0].properties.event_time_epoch,
      maxEventTime,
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

function computeOrbitOffset(
  index: number,
  total: number,
  radiusPx: number,
  singleOffset: readonly [number, number]
): [number, number] {
  if (total === 1) {
    return [singleOffset[0], singleOffset[1]];
  }
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return [
    normalizeZero(Math.round(Math.cos(angle) * radiusPx)),
    normalizeZero(Math.round(Math.sin(angle) * radiusPx)),
  ];
}

function computeSpreadOffset(index: number, count: number): [number, number] {
  const radiusPx = count === 2 ? 17 : count === 3 ? 20 : count <= 5 ? 24 : 27;
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return [
    normalizeZero(Math.round(Math.cos(angle) * radiusPx)),
    normalizeZero(Math.round(Math.sin(angle) * radiusPx)),
  ];
}

function computeOrbitOffsetsForKind(
  kind: 'dc' | 'mini',
  index: number,
  total: number
): {
  icon: [number, number];
  badge: [number, number];
  text: [number, number];
  alert: [number, number];
} {
  const isDc = kind === 'dc';
  const [dx, dy] = computeOrbitOffset(
    index,
    total,
    isDc ? DC_ORBIT_RADIUS_PX : MINI_ORBIT_RADIUS_PX,
    isDc ? DC_SINGLE_OFFSET : MINI_SINGLE_OFFSET
  );
  const iconScale = isDc ? DC_ORBIT_ICON_SCALE : MINI_ORBIT_ICON_SCALE;
  const textScale = isDc ? DC_ORBIT_TEXT_SCALE : MINI_ORBIT_TEXT_SCALE;
  const badgeShift = isDc ? 11 : 10;
  const alertShift = isDc ? 10 : 9;
  return {
    icon: [normalizeZero(dx / iconScale), normalizeZero(dy / iconScale)],
    badge: [normalizeZero(dx + badgeShift), normalizeZero(dy - badgeShift)],
    text: [
      normalizeZero((dx + badgeShift) / textScale),
      normalizeZero((dy - badgeShift) / textScale),
    ],
    alert: [normalizeZero(dx - alertShift), normalizeZero(dy - alertShift)],
  };
}

/**
 * Pure primitive-key `match` expressions for offsets.
 * MapLibre GL JS 6.23.1 omits `JSON_PREFIX` when encoding overzoomed GeoJSON
 * tiles (`fromVectorTileJs(overzoomedVectorTile)`), turning array properties
 * into raw JSON strings and triggering `Expected value to be of type
 * array<number, 2>, but found string instead`. Matching on a string key
 * keeps every offset exact at all zoom levels with zero warnings.
 */
function buildOrbitOffsetExpression(
  slot: 'icon' | 'badge' | 'text' | 'alert',
  fallback: readonly [number, number]
): unknown[] {
  const expr: unknown[] = ['match', ['get', 'orbit_offset_key']];
  for (const kind of ['dc', 'mini'] as const) {
    for (let total = 1; total <= MAX_ORBIT_BEAT_COUNT; total++) {
      for (let i = 0; i < total; i++) {
        const offsets = computeOrbitOffsetsForKind(kind, i, total);
        expr.push(`${kind}:${total}:${i}`, ['literal', offsets[slot]]);
      }
    }
  }
  expr.push(['literal', [fallback[0], fallback[1]]]);
  return expr;
}

function buildPinIconOffsetExpression(kind: 'exact' | 'upazila'): unknown[] {
  const fallback: [number, number] = kind === 'exact' ? [0, 9.5] : [0, 0];
  const expr: unknown[] = ['match', ['get', 'offset_key']];
  for (let count = MIN_SPREAD_GROUP_SIZE; count <= MAX_SPREAD_GROUP_SIZE; count++) {
    for (let k = 0; k < count; k++) {
      const [dx, dy] = computeSpreadOffset(k, count);
      expr.push(
        `${kind}:${count}:${k}`,
        ['literal', kind === 'exact' ? [dx, normalizeZero(29 + dy)] : [dx, dy]]
      );
    }
  }
  expr.push(['literal', fallback]);
  return expr;
}

function buildAlertPipOffsetExpression(): unknown[] {
  const expr: unknown[] = ['match', ['get', 'offset_key']];
  for (let count = MIN_SPREAD_GROUP_SIZE; count <= MAX_SPREAD_GROUP_SIZE; count++) {
    for (let k = 0; k < count; k++) {
      const [dx, dy] = computeSpreadOffset(k, count);
      expr.push(
        `exact:${count}:${k}`,
        ['literal', [normalizeZero(10.5 + dx), normalizeZero(-10 + dy)]]
      );
      expr.push(
        `upazila:${count}:${k}`,
        ['literal', [normalizeZero(12.5 + dx), normalizeZero(-12.5 + dy)]]
      );
    }
  }
  expr.push([
    'match',
    ['get', 'location_precision'],
    'Exact',
    ['literal', [10.5, -29.5]],
    'District-wide',
    ['literal', [10, -10]],
    ['literal', [12.5, -12.5]],
  ]);
  return expr;
}

/**
 * Unified 3-tier preprocessor (pure & idempotent):
 * - Strips `'National'` and non-Point features (and non-finite coordinates).
 * - Returns already-prepared collections untouched (every valid localized feature
 *   carries `news_node_kind`).
 * - Tier 1 (`District-wide`): anchors per district to the DC Office coordinate with
 *   a `dc_office` center (`colocated_count: 0`) and `dc_orbit_beat` diamonds whose
 *   counts sum to the exact district-wide story total. Quiet 1-beat days omit the
 *   dashed ring (`orbit_ring_radius: 0`) and tether the beat right at `[40, -6]`.
 * - Tier 2 (`Exact` / `Upazila` / fallback, `N === 1`): keeps original `[lng, lat]`
 *   with adaptive `density_scale` (`0.58 / 0.72 / 0.86 / 1`) against distinct group anchors.
 * - Tier 3a (`2 <= N <= 6` co-located non-District-wide): keeps all `N` individual
 *   clickable `pin` features at their **original unchanged `[lng, lat]`**, spread via
 *   screen-pixel `icon_offset`; stays minimal when `N === 2` (`spread_halo_radius: 0`)
 *   and adds a single Soft Halo (`spread_halo_radius > 0` on slot 0) when `3 <= N <= 6`.
 * - Tier 3b (`N > 6` co-located non-District-wide): groups into a Mini Beat Orbit with
 *   `mini_orbit_center` (`colocated_count: 0`) + `mini_orbit_beat` diamonds summing to `N`.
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

  // Tier 1: District-wide -> DC Office anchor + Beat Constellation Orbit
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
        location_precision: 'District-wide',
        news_node_kind: 'dc_office',
        colocated_count: 0,
        orbit_total_count: stats.totalCount,
        orbit_ring_radius: stats.beats.length > 1 ? DC_ORBIT_RADIUS_PX : 0,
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

    for (let i = 0; i < stats.beats.length; i++) {
      const beat = stats.beats[i];
      const beatRep = beat.items[0];
      const orbitOffsets = computeOrbitOffsetsForKind('dc', i, stats.beats.length);
      const beatId = `dc-orbit:${districtKey}:${beat.category}`;

      output.push({
        ...beatRep,
        id: beatId,
        geometry: {
          type: 'Point',
          coordinates: [dcCoord[0], dcCoord[1]],
        },
        properties: {
          ...beatRep.properties,
          id: beatId,
          location_precision: 'District-wide',
          news_node_kind: 'dc_orbit_beat',
          category: beat.category,
          colocated_count: beat.count,
          orbit_total_count: stats.totalCount,
          dc_label_en: labels.en,
          dc_label_bn: labels.bn,
          colocated_member_ids: beat.memberIds,
          has_travel_alert: beat.hasTravelAlert,
          is_travel_alert: beat.hasTravelAlert,
          orbit_offset_key: `dc:${stats.beats.length}:${i}`,
          orbit_icon_offset: orbitOffsets.icon,
          orbit_badge_offset: orbitOffsets.badge,
          orbit_text_offset: orbitOffsets.text,
          orbit_alert_offset: orbitOffsets.alert,
          density_scale: 1,
          event_time_epoch: beat.maxEpoch,
          event_time: beat.maxEventTime,
        } as typeof beatRep.properties,
      });
    }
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
          news_node_kind: 'pin',
          colocated_count: 1,
          colocated_member_ids: storyId ? [storyId] : [],
          has_travel_alert: Boolean(props.has_travel_alert || f.properties.is_travel_alert),
          spread_group_size: 1,
          spread_halo_radius: 0,
          icon_offset: isExact ? [0, 9.5] : [0, 0],
          alert_pip_offset: isExact ? [10.5, -29.5] : [12.5, -12.5],
          density_scale: densityScale,
        } as typeof f.properties,
      });
    } else if (count <= 6) {
      // Tier 3a: Neighbor Spread (2 <= N <= 6) — unchanged [lng, lat], screen-pixel offsets
      const sortedItems = [...grp.items].sort((a, b) => {
        const prioDiff = getPriorityRank(b) - getPriorityRank(a);
        if (prioDiff !== 0) return prioDiff;
        return compareLex(getFeatureStoryId(a), getFeatureStoryId(b));
      });
      const radiusPx = count === 2 ? 17 : count === 3 ? 20 : count <= 5 ? 24 : 27;
      const densityScale = count <= 3 ? 0.84 : count <= 5 ? 0.78 : 0.74;

      for (let k = 0; k < sortedItems.length; k++) {
        const item = sortedItems[k];
        const props = item.properties as unknown as Record<string, unknown>;
        const isExact = item.properties.location_precision === 'Exact';
        const [dx, dy] = computeSpreadOffset(k, count);
        const storyId = getFeatureStoryId(item);

        output.push({
          ...item,
          geometry: item.geometry,
          properties: {
            ...item.properties,
            news_node_kind: 'pin',
            colocated_count: 1,
            colocated_member_ids: storyId ? [storyId] : [],
            has_travel_alert: Boolean(props.has_travel_alert || item.properties.is_travel_alert),
            spread_group_size: count,
            spread_halo_radius: k === 0 && count > 2 ? radiusPx + 17 : 0,
            offset_key: `${isExact ? 'exact' : 'upazila'}:${count}:${k}`,
            icon_offset: isExact
              ? [dx, normalizeZero(29 + dy)]
              : [dx, dy],
            alert_pip_offset: isExact
              ? [normalizeZero(10.5 + dx), normalizeZero(-10 + dy)]
              : [normalizeZero(12.5 + dx), normalizeZero(-12.5 + dy)],
            density_scale: densityScale,
          } as typeof item.properties,
        });
      }
    } else {
      // Tier 3b: Mini Beat Orbit (N > 6)
      const rep = grp.items[0];
      const repId = getFeatureStoryId(rep);
      const [avgLng, avgLat] = groupAnchors[i];
      const stats = collectBeatStats(grp.items);

      const centerId = `mini-orbit-center:${repId}`;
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
          news_node_kind: 'mini_orbit_center',
          colocated_count: 0,
          orbit_total_count: stats.totalCount,
          orbit_ring_radius: stats.beats.length > 1 ? MINI_ORBIT_RADIUS_PX : 0,
          colocated_member_ids: stats.allIds,
          has_travel_alert: stats.hasTravelAlert,
          is_travel_alert: stats.hasTravelAlert,
          density_scale: 1,
          event_time_epoch: stats.maxEpoch,
          event_time: stats.maxEventTime,
        } as typeof rep.properties,
      });

      for (let b = 0; b < stats.beats.length; b++) {
        const beat = stats.beats[b];
        const beatRep = beat.items[0];
        const orbitOffsets = computeOrbitOffsetsForKind('mini', b, stats.beats.length);
        const beatId = `mini-orbit:${repId}:${beat.category}`;

        output.push({
          ...beatRep,
          id: beatId,
          geometry: {
            type: 'Point',
            coordinates: [avgLng, avgLat],
          },
          properties: {
            ...beatRep.properties,
            id: beatId,
            news_node_kind: 'mini_orbit_beat',
            category: beat.category,
            colocated_count: beat.count,
            orbit_total_count: stats.totalCount,
            colocated_member_ids: beat.memberIds,
            has_travel_alert: beat.hasTravelAlert,
            is_travel_alert: beat.hasTravelAlert,
            orbit_offset_key: `mini:${stats.beats.length}:${b}`,
            orbit_icon_offset: orbitOffsets.icon,
            orbit_badge_offset: orbitOffsets.badge,
            orbit_text_offset: orbitOffsets.text,
            orbit_alert_offset: orbitOffsets.alert,
            density_scale: 1,
            event_time_epoch: beat.maxEpoch,
            event_time: beat.maxEventTime,
          } as typeof beatRep.properties,
        });
      }
    }
  }

  return {
    ...fc,
    features: output,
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
    const nodeKind = props.news_node_kind;
    // Center crests carry all orbit story IDs; keep beat nodes as the canonical
    // representative regardless of feature ordering.
    if (nodeKind === 'dc_office' || nodeKind === 'mini_orbit_center') {
      continue;
    }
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
  const dcLabelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'dc_label_bn'], ['get', 'dc_label_en'], '']
      : ['coalesce', ['get', 'dc_label_en'], ['get', 'dc_label_bn'], ''];
  const orbitPillTextColor = isDark ? '#172026' : '#f4f1ea';
  const miniCenterFill = isDark ? '#f4f1ea' : '#172026';
  const miniCenterRing = isDark ? '#161e27' : '#ffffff';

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
      id: 'news-pins-spread-halo',
      type: 'circle',
      source: 'news-pins',
      filter: filters.spreadHalo as never,
      layout: { visibility },
      paint: {
        'circle-radius': ['coalesce', ['get', 'spread_halo_radius'], 0] as never,
        'circle-color': isDark ? 'rgba(241, 245, 249, 0.14)' : 'rgba(23, 32, 38, 0.08)',
        'circle-stroke-color': isDark ? 'rgba(241, 245, 249, 0.34)' : 'rgba(23, 32, 38, 0.22)',
        'circle-stroke-width': 1.2,
        'circle-opacity': 1,
        'circle-stroke-opacity': 1,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-orbit-ring',
      type: 'circle',
      source: 'news-pins',
      filter: filters.orbitRing as never,
      layout: { visibility },
      paint: {
        'circle-radius': ['coalesce', ['get', 'orbit_ring_radius'], 0] as never,
        'circle-color': isDark ? 'rgba(244, 241, 234, 0.03)' : 'rgba(23, 32, 38, 0.02)',
        'circle-stroke-color': isDark ? 'rgba(244, 241, 234, 0.28)' : 'rgba(23, 32, 38, 0.18)',
        'circle-stroke-width': 1.25,
        'circle-opacity': 1,
        'circle-stroke-opacity': 1,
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
        'icon-offset': buildPinIconOffsetExpression('upazila') as never,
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
        'icon-offset': buildPinIconOffsetExpression('exact') as never,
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
        'icon-offset': buildAlertPipOffsetExpression() as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-orbit-beat',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.orbitBeat as never,
      layout: {
        visibility,
        'icon-image': buildNewsPinIconImageExpression('District-wide', ctx.theme) as never,
        'icon-size': [
          'case',
          ['==', ['get', 'news_node_kind'], 'dc_orbit_beat'],
          DC_ORBIT_ICON_SCALE,
          MINI_ORBIT_ICON_SCALE,
        ] as never,
        'icon-offset': buildOrbitOffsetExpression('icon', [0, 0]) as never,
        'symbol-sort-key': prioritySortKey as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-orbit-count',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.orbitBeat as never,
      layout: {
        visibility,
        'icon-image': getNewsOrbitBadgeImageId(ctx.theme),
        'icon-size': 1,
        'icon-offset': buildOrbitOffsetExpression('badge', [11, -11]) as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['to-string', ['coalesce', ['get', 'colocated_count'], 0]] as never,
        'text-font': ['Open Sans Bold'],
        'text-size': [
          'case',
          ['==', ['get', 'news_node_kind'], 'dc_orbit_beat'],
          DC_ORBIT_TEXT_SCALE,
          MINI_ORBIT_TEXT_SCALE,
        ] as never,
        'text-offset': buildOrbitOffsetExpression('text', [1.15, -1.15]) as never,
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
      id: 'news-pins-orbit-alert-pip',
      type: 'symbol',
      source: 'news-pins',
      filter: filters.orbitAlertPip as never,
      layout: {
        visibility,
        'icon-image': getNewsAlertPipImageId(ctx.theme),
        'icon-size': 1,
        'icon-offset': buildOrbitOffsetExpression('alert', [-10, -10]) as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity as never,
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
        'circle-radius': 14,
        'circle-stroke-width': 2.4,
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'has_travel_alert'], true],
          palette.alertPip,
          miniCenterRing,
        ] as never,
        'circle-opacity': 0.96,
        'circle-stroke-opacity': 1,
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
        'text-opacity': 1,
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
        'text-offset': [
          'case',
          ['>', ['coalesce', ['get', 'orbit_ring_radius'], 0], 0],
          ['literal', [0, 8.2]],
          ['literal', [0, 2.6]],
        ] as never,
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
