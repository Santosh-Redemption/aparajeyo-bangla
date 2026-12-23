import type { LayerSpecification } from 'maplibre-gl';
import {
  ALERT_OVERLAY_SPEC,
  ALERT_SEVERITIES,
  type AlertCategory,
  type AlertLocationPrecision,
  type AlertOverlayFeatureCollection,
  type AlertPinFeature,
  type AlertSeverity,
} from '@/features/news';
import { ALERT_SEVERITY_RANK, NATIONAL_ALERT_ANCHOR } from '@/lib/alerts';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { Theme } from '@/types';
import {
  ALERT_SEVERITY_PIN_FILL,
  getAlertClusterPipImageId,
  getAlertCountPillImageId,
  getAlertSeverityPipImageId,
  resolveAlertCategory,
  resolveAlertPrecision,
  resolveAlertSeverity,
} from '../alertIcons';
import type { Direction3PinShape } from '../pinCanvasPrimitives';
import {
  MAX_SPREAD_GROUP_SIZE,
  OVERLAY_BLOOM_DIM_OPACITY,
  computeAdaptiveDensityScales,
  groupColocatedPoints,
} from './pinGrouping';
import type { MapLayerContext } from './types';

export const ALERT_PIN_LAYER_IDS = [
  'alert-clusters',
  'alert-cluster-count',
  'alert-cluster-pip',
  'alert-pins-selected-halo',
  'alert-pins-national',
  'alert-pins-district',
  'alert-pins-exact',
  'alert-pins-severity-pip',
  'alert-pins-street-stack',
  'alert-pins-street-stack-count',
  'alert-pins-mini-orbit-center',
  'alert-pins-mini-orbit-center-count',
  'alert-pins-label',
] as const;

export const ALERT_PIN_FILTER: unknown[] = [
  '==',
  ['get', 'pin_type'],
  ALERT_OVERLAY_SPEC.pin_type,
];

const FROSTED_CLUSTER_PALETTE: Readonly<
  Record<Theme, { fill: string; ring: string; text: string }>
> = {
  light: {
    fill: '#f8fafc',
    ring: '#1e293b',
    text: '#0f172a',
  },
  dark: {
    fill: '#161e27',
    ring: '#cbd5e1',
    text: '#f8fafc',
  },
};

export interface AlertBloomItem {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  precision: AlertLocationPrecision;
  agencyEn: string;
  agencyBn: string;
  headlineEn: string;
  headlineBn: string;
  coordinates: [number, number];
}

export interface AlertBloomCategoryGroup {
  category: AlertCategory;
  highestSeverity: AlertSeverity;
  count: number;
  memberIds: string[];
  items: AlertBloomItem[];
}

export interface AlertBloomGroup {
  id: string;
  kind: 'street_fan' | 'mini_orbital';
  coordinates: [number, number];
  districtId: string | null;
  labelEn: string;
  labelBn: string;
  totalCount: number;
  highestSeverity: AlertSeverity;
  memberIds: string[];
  items: AlertBloomItem[];
  categories: AlertBloomCategoryGroup[];
}

export function getAlertLayerFilters(excludedNodeId: string | null = null) {
  const excludePredicate: unknown[] = excludedNodeId
    ? [['!=', ['get', 'id'], excludedNodeId]]
    : [];

  const groupBasePredicates: unknown[] = [
    ALERT_PIN_FILTER,
    ['!', ['has', 'point_count']],
    ...excludePredicate,
  ];
  const singlePinPredicates: unknown[] = [
    ...groupBasePredicates,
    ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
    ['==', ['coalesce', ['get', 'alert_node_kind'], 'pin'], 'pin'],
  ];

  return {
    allUnclustered: ['all', ...groupBasePredicates],
    exact: ['all', ...singlePinPredicates, ['==', ['get', 'location_precision'], 'Exact']],
    district: [
      'all',
      ...singlePinPredicates,
      ['!', ['in', ['get', 'location_precision'], ['literal', ['Exact', 'National']]]],
    ],
    national: [
      'all',
      ...singlePinPredicates,
      ['==', ['get', 'location_precision'], 'National'],
    ],
    severityPip: ['all', ...singlePinPredicates],
    streetStack: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'alert_node_kind'], 'street_stack'],
    ],
    miniOrbitCenter: [
      'all',
      ...groupBasePredicates,
      ['==', ['get', 'alert_node_kind'], 'mini_orbit_center'],
    ],
    label: ['all', ...singlePinPredicates],
  };
}

function precisionToSlug(precision: Direction3PinShape): 'exact' | 'district' | 'national' {
  if (precision === 'Exact') return 'exact';
  if (precision === 'National') return 'national';
  return 'district';
}

/**
 * Primitive-key `concat` expression matching `getAlertPinImageId(precision, category, severity, theme)`.
 * Avoids 144-branch `match` trees and nested `array` expressions.
 */
export function buildAlertPinIconImageExpression(
  precision: Direction3PinShape,
  theme: Theme
): unknown[] {
  return [
    'concat',
    'alert-pin-',
    precisionToSlug(precision),
    '-',
    ['coalesce', ['get', 'alert_category'], 'multi_hazard'],
    '-',
    ['coalesce', ['get', 'severity'], 'moderate'],
    '-',
    theme,
  ];
}

/**
 * Primitive-key `concat` expression matching `getAlertStreetStackImageId(category, severity, theme)`.
 */
export function buildAlertStreetStackIconImageExpression(theme: Theme): unknown[] {
  return [
    'concat',
    'alert-street-stack-',
    ['coalesce', ['get', 'alert_category'], 'multi_hazard'],
    '-',
    ['coalesce', ['get', 'severity'], 'moderate'],
    '-',
    theme,
  ];
}

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isHighSeverity(severity: AlertSeverity): boolean {
  return severity === 'extreme' || severity === 'severe';
}

function getFeatureId(feature: AlertPinFeature): string {
  return String(feature.properties.id ?? feature.id ?? '');
}

function getFeatureCoords(feature: AlertPinFeature): [number, number] | null {
  if (feature.geometry?.type !== 'Point') return null;
  const coords = feature.geometry.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = coords[0];
  const lat = coords[1];
  if (typeof lng !== 'number' || typeof lat !== 'number') return null;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return [lng, lat];
}

function readColocatedCount(props: Record<string, unknown>): number {
  const raw = props.colocated_count;
  const parsed = raw !== undefined && raw !== null ? Number(raw) : 1;
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 1;
}

function readIssuedEpoch(feature: AlertPinFeature): number {
  const raw = Number(feature.properties.issued_at_epoch);
  return Number.isFinite(raw) ? raw : 0;
}

function sortAlertsCanonically(items: readonly AlertPinFeature[]): AlertPinFeature[] {
  return items.slice().sort((a, b) => {
    const sevA = resolveAlertSeverity(a.properties.severity);
    const sevB = resolveAlertSeverity(b.properties.severity);
    const rankDiff = ALERT_SEVERITY_RANK[sevB] - ALERT_SEVERITY_RANK[sevA];
    if (rankDiff !== 0) return rankDiff;

    const prioDiff =
      Number(Boolean(b.properties.is_high_priority)) -
      Number(Boolean(a.properties.is_high_priority));
    if (prioDiff !== 0) return prioDiff;

    const epochDiff = readIssuedEpoch(b) - readIssuedEpoch(a);
    if (epochDiff !== 0) return epochDiff;

    return compareLex(getFeatureId(a), getFeatureId(b));
  });
}

function getDistrictDisplayName(districtId: string | null): { en: string; bn: string } {
  const slug = districtId ? districtPcodeToSlug(districtId) : null;
  if (slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)) {
    return DISTRICT_OFFICE_NAMES_BN[slug];
  }
  return { en: 'Location', bn: 'স্থান' };
}

function featureToBloomItem(feature: AlertPinFeature): AlertBloomItem {
  const props = feature.properties;
  return {
    id: getFeatureId(feature),
    category: resolveAlertCategory(props.alert_category),
    severity: resolveAlertSeverity(props.severity),
    precision: resolveAlertPrecision(props.location_precision),
    agencyEn: String(props.agency_en ?? ''),
    agencyBn: String(props.agency_bn ?? ''),
    headlineEn: String(props.headline_en ?? ''),
    headlineBn: String(props.headline_bn ?? ''),
    coordinates: [feature.geometry.coordinates[0], feature.geometry.coordinates[1]],
  };
}

function collectAlertGroupStats(sortedItems: readonly AlertPinFeature[]): {
  totalCount: number;
  highestSeverity: AlertSeverity;
  hasHighSeverity: boolean;
  hasHighPriority: boolean;
  memberIds: string[];
  maxEpoch: number;
  maxIssuedAt: string;
  bloomItems: AlertBloomItem[];
  categories: AlertBloomCategoryGroup[];
} {
  let totalCount = 0;
  let highestSeverity: AlertSeverity = 'minor';
  let hasHighPriority = false;
  const memberIdSet = new Set<string>();
  let maxEpoch = -Infinity;
  let maxIssuedAt = sortedItems[0].properties.issued_at;

  const bloomItems: AlertBloomItem[] = [];
  const catBuckets = new Map<
    AlertCategory,
    { highestSeverity: AlertSeverity; count: number; memberIds: Set<string>; items: AlertBloomItem[] }
  >();

  for (const feature of sortedItems) {
    const props = feature.properties as unknown as Record<string, unknown>;
    const count = readColocatedCount(props);
    const sev = resolveAlertSeverity(feature.properties.severity);
    const cat = resolveAlertCategory(feature.properties.alert_category);
    const item = featureToBloomItem(feature);
    bloomItems.push(item);

    totalCount += count;
    if (ALERT_SEVERITY_RANK[sev] > ALERT_SEVERITY_RANK[highestSeverity]) {
      highestSeverity = sev;
    }
    if (feature.properties.is_high_priority) {
      hasHighPriority = true;
    }

    const existingIds = props.colocated_member_ids;
    const itemMemberIds: string[] = [];
    if (Array.isArray(existingIds) && existingIds.length > 0) {
      for (const rawId of existingIds) {
        const id = String(rawId ?? '');
        if (id) {
          memberIdSet.add(id);
          itemMemberIds.push(id);
        }
      }
    } else if (item.id) {
      memberIdSet.add(item.id);
      itemMemberIds.push(item.id);
    }

    const epoch = readIssuedEpoch(feature);
    if (epoch > maxEpoch) {
      maxEpoch = epoch;
      maxIssuedAt = feature.properties.issued_at;
    }

    let bucket = catBuckets.get(cat);
    if (!bucket) {
      bucket = {
        highestSeverity: sev,
        count: 0,
        memberIds: new Set<string>(),
        items: [],
      };
      catBuckets.set(cat, bucket);
    }
    bucket.count += count;
    if (ALERT_SEVERITY_RANK[sev] > ALERT_SEVERITY_RANK[bucket.highestSeverity]) {
      bucket.highestSeverity = sev;
    }
    for (const id of itemMemberIds) {
      bucket.memberIds.add(id);
    }
    bucket.items.push(item);
  }

  const categories: AlertBloomCategoryGroup[] = Array.from(catBuckets.entries())
    .map(([category, bucket]) => ({
      category,
      highestSeverity: bucket.highestSeverity,
      count: bucket.count,
      memberIds: Array.from(bucket.memberIds).sort(compareLex),
      items: bucket.items,
    }))
    .sort((a, b) => {
      const rankDiff =
        ALERT_SEVERITY_RANK[b.highestSeverity] - ALERT_SEVERITY_RANK[a.highestSeverity];
      if (rankDiff !== 0) return rankDiff;
      if (b.count !== a.count) return b.count - a.count;
      return compareLex(a.category, b.category);
    });

  return {
    totalCount,
    highestSeverity,
    hasHighSeverity: isHighSeverity(highestSeverity),
    hasHighPriority,
    memberIds: Array.from(memberIdSet).sort(compareLex),
    maxEpoch: Number.isFinite(maxEpoch) ? maxEpoch : readIssuedEpoch(sortedItems[0]),
    maxIssuedAt: maxIssuedAt || sortedItems[0].properties.issued_at,
    bloomItems,
    categories,
  };
}

function buildConsolidatedAlertNode(opts: {
  nodeId: string;
  coordinates: [number, number];
  districtId: string | null;
  precisionOverride?: AlertLocationPrecision;
  labelEn: string;
  labelBn: string;
  sortedItems: readonly AlertPinFeature[];
}): { feature: AlertPinFeature; bloomGroup: AlertBloomGroup } {
  const {
    nodeId,
    coordinates,
    districtId,
    precisionOverride,
    labelEn,
    labelBn,
    sortedItems,
  } = opts;
  const lead = sortedItems[0];
  const stats = collectAlertGroupStats(sortedItems);
  const isMiniOrbit = stats.totalCount > MAX_SPREAD_GROUP_SIZE;
  const nodeKind = isMiniOrbit ? 'mini_orbit_center' : 'street_stack';
  const bloomKind = isMiniOrbit ? 'mini_orbital' : 'street_fan';
  const leadCategory = resolveAlertCategory(lead.properties.alert_category);
  const precision = precisionOverride ?? resolveAlertPrecision(lead.properties.location_precision);

  const feature: AlertPinFeature = {
    ...lead,
    id: nodeId,
    geometry: {
      type: 'Point',
      coordinates: [coordinates[0], coordinates[1]],
    },
    properties: {
      ...lead.properties,
      id: nodeId,
      pin_type: 'alert',
      district_id: districtId,
      alert_category: leadCategory,
      severity: stats.highestSeverity,
      location_precision: precision,
      is_high_priority: stats.hasHighPriority,
      issued_at_epoch: stats.maxEpoch,
      issued_at: stats.maxIssuedAt,
      alert_node_kind: nodeKind,
      colocated_count: stats.totalCount,
      orbit_total_count: isMiniOrbit ? stats.totalCount : undefined,
      colocated_member_ids: stats.memberIds,
      has_high_severity: stats.hasHighSeverity,
      density_scale: 1,
    } as AlertPinFeature['properties'],
  };

  const bloomGroup: AlertBloomGroup = {
    id: nodeId,
    kind: bloomKind,
    coordinates: [coordinates[0], coordinates[1]],
    districtId,
    labelEn,
    labelBn,
    totalCount: stats.totalCount,
    highestSeverity: stats.highestSeverity,
    memberIds: stats.memberIds,
    items: stats.bloomItems,
    categories: stats.categories,
  };

  return { feature, bloomGroup };
}

function groupAlertFeatures(fc: AlertOverlayFeatureCollection): {
  features: AlertPinFeature[];
  bloomGroups: Map<string, AlertBloomGroup>;
} {
  const valid: AlertPinFeature[] = [];
  for (const feature of fc.features) {
    if (!getFeatureCoords(feature)) continue;
    valid.push(feature);
  }

  const nationalRaw: AlertPinFeature[] = [];
  const localizedRaw: AlertPinFeature[] = [];
  for (const feature of valid) {
    const precision = resolveAlertPrecision(feature.properties.location_precision);
    if (precision === 'National') {
      nationalRaw.push(feature);
    } else {
      localizedRaw.push(feature);
    }
  }

  const output: AlertPinFeature[] = [];
  const bloomGroups = new Map<string, AlertBloomGroup>();

  // Tier 1: National alerts — solo stays diamond pin, >=2 consolidate at NATIONAL_ALERT_ANCHOR
  if (nationalRaw.length === 1) {
    const solo = nationalRaw[0];
    const id = getFeatureId(solo);
    const category = resolveAlertCategory(solo.properties.alert_category);
    const severity = resolveAlertSeverity(solo.properties.severity);
    const coords = getFeatureCoords(solo)!;
    output.push({
      ...solo,
      id,
      geometry: { type: 'Point', coordinates: coords },
      properties: {
        ...solo.properties,
        id,
        pin_type: 'alert',
        district_id: null,
        alert_category: category,
        severity,
        location_precision: 'National',
        alert_node_kind: 'pin',
        colocated_count: 1,
        colocated_member_ids: id ? [id] : [],
        has_high_severity: isHighSeverity(severity),
        density_scale: 1,
      } as AlertPinFeature['properties'],
    });
  } else if (nationalRaw.length >= 2) {
    const sortedNational = sortAlertsCanonically(nationalRaw);
    const totalNational = sortedNational.reduce(
      (sum, f) => sum + readColocatedCount(f.properties as unknown as Record<string, unknown>),
      0
    );
    const nodeId =
      totalNational > MAX_SPREAD_GROUP_SIZE
        ? 'alert-national:mini-orbit'
        : 'alert-national:street-stack';
    const { feature, bloomGroup } = buildConsolidatedAlertNode({
      nodeId,
      coordinates: [NATIONAL_ALERT_ANCHOR[0], NATIONAL_ALERT_ANCHOR[1]],
      districtId: null,
      precisionOverride: 'National',
      labelEn: 'Bangladesh · National',
      labelBn: 'বাংলাদেশ · জাতীয়',
      sortedItems: sortedNational,
    });
    output.push(feature);
    bloomGroups.set(bloomGroup.id, bloomGroup);
  }

  // Tier 2: Localized alerts grouped by (district_id ?? '', collision <= 0.0005 deg)
  const sortedLocalized = sortAlertsCanonically(localizedRaw);
  const groups = groupColocatedPoints(
    sortedLocalized,
    getFeatureCoords,
    (f) => String(f.properties.district_id ?? '')
  );
  const anchors = groups.map((g): readonly [number, number] => [g.lng, g.lat]);
  const densityScales = computeAdaptiveDensityScales(anchors);

  for (let i = 0; i < groups.length; i++) {
    const grp = groups[i];
    const sortedItems = sortAlertsCanonically(grp.items);
    const totalCount = sortedItems.reduce(
      (sum, f) => sum + readColocatedCount(f.properties as unknown as Record<string, unknown>),
      0
    );
    const districtId = grp.bucketKey.length > 0 ? grp.bucketKey : null;

    if (totalCount === 1) {
      const solo = sortedItems[0];
      const id = getFeatureId(solo);
      const category = resolveAlertCategory(solo.properties.alert_category);
      const severity = resolveAlertSeverity(solo.properties.severity);
      const precision = resolveAlertPrecision(solo.properties.location_precision);
      const coords = getFeatureCoords(solo)!;
      output.push({
        ...solo,
        id,
        geometry: { type: 'Point', coordinates: coords },
        properties: {
          ...solo.properties,
          id,
          pin_type: 'alert',
          alert_category: category,
          severity,
          location_precision: precision,
          alert_node_kind: 'pin',
          colocated_count: 1,
          colocated_member_ids: id ? [id] : [],
          has_high_severity: isHighSeverity(severity),
          density_scale: densityScales[i],
        } as AlertPinFeature['properties'],
      });
    } else {
      const lead = sortedItems[0];
      const leadId = getFeatureId(lead);
      const nodeId =
        totalCount > MAX_SPREAD_GROUP_SIZE
          ? `alert-mini-orbit:${leadId}`
          : `alert-street-stack:${leadId}`;
      const names = getDistrictDisplayName(districtId);
      const { feature, bloomGroup } = buildConsolidatedAlertNode({
        nodeId,
        coordinates: [grp.lng, grp.lat],
        districtId,
        labelEn: names.en,
        labelBn: names.bn,
        sortedItems,
      });
      output.push(feature);
      bloomGroups.set(bloomGroup.id, bloomGroup);
    }
  }

  return { features: output, bloomGroups };
}

export function prepareAlertPinsAndBlooms(
  fc: AlertOverlayFeatureCollection
): {
  collection: AlertOverlayFeatureCollection;
  bloomGroups: Map<string, AlertBloomGroup>;
} {
  const valid: AlertPinFeature[] = [];
  for (const feature of fc.features) {
    if (!getFeatureCoords(feature)) continue;
    valid.push(feature);
  }

  if (
    valid.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'alert_node_kind'
      )
    )
  ) {
    return {
      collection: {
        ...fc,
        features: valid,
      },
      bloomGroups: new Map<string, AlertBloomGroup>(),
    };
  }

  const { features, bloomGroups } = groupAlertFeatures(fc);
  return {
    collection: {
      ...fc,
      features,
    },
    bloomGroups,
  };
}

/**
 * Pure, idempotent preprocessor producing Direction 3 resting WebGL Alert features.
 * - Drops non-Point and non-finite coordinate features.
 * - Normalizes unknown `alert_category`, `severity`, and `location_precision`.
 * - Sets boolean `has_high_severity` on every prepared feature for cluster `hasSevere`.
 * - Consolidates >= 2 National alerts into one resting node at `NATIONAL_ALERT_ANCHOR`.
 * - Groups localized alerts via O(N) `groupColocatedPoints` keyed by `district_id ?? ''`.
 */
export function prepareAdaptiveDensityAlertFeatures(
  fc: AlertOverlayFeatureCollection
): AlertOverlayFeatureCollection {
  const valid: AlertPinFeature[] = [];
  for (const feature of fc.features) {
    if (!getFeatureCoords(feature)) continue;
    valid.push(feature);
  }

  if (
    valid.every((f) =>
      Object.prototype.hasOwnProperty.call(
        f.properties as unknown as Record<string, unknown>,
        'alert_node_kind'
      )
    )
  ) {
    return {
      ...fc,
      features: valid,
    };
  }

  const { features } = groupAlertFeatures(fc);
  return {
    ...fc,
    features,
  };
}

/**
 * Builds the interactive bloom group lookup map (`alert-national:*`, `alert-street-stack:*`,
 * `alert-mini-orbit:*`) sharing exact grouping and IDs with `prepareAdaptiveDensityAlertFeatures`.
 */
export function buildAlertBloomGroups(
  fc: AlertOverlayFeatureCollection
): Map<string, AlertBloomGroup> {
  return groupAlertFeatures(fc).bloomGroups;
}

function buildSeveritySortKeyExpression(): unknown[] {
  return [
    'match',
    ['get', 'severity'],
    'extreme',
    4,
    'severe',
    3,
    'moderate',
    2,
    'minor',
    1,
    2,
  ];
}

function buildSeverityTierScale(high: number, std: number, quiet: number): unknown[] {
  return [
    '*',
    [
      'match',
      ['get', 'severity'],
      'extreme',
      high,
      'severe',
      high,
      'moderate',
      std,
      'minor',
      quiet,
      std,
    ],
    ['coalesce', ['get', 'density_scale'], 1],
  ];
}

function buildAlertPinIconSizeExpression(): unknown[] {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    buildSeverityTierScale(0.96, 0.84, 0.76),
    10,
    buildSeverityTierScale(1.08, 0.94, 0.84),
    14,
    buildSeverityTierScale(1.24, 1.1, 0.98),
  ];
}

/**
 * Pure 13-layer MapLibre spec for Direction 3 Official Public-Safety Alerts (`alert-pins`).
 * Includes frosted clusters with high-severity red pip, precision-coded pins (diamond / squircle /
 * teardrop), severity corner pips, resting street stacks, mini-orbit hubs, and Soft Dim.
 */
export function buildAlertPinLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const tokens = MAP_TOKENS[ctx.theme];
  const clusterPalette = FROSTED_CLUSTER_PALETTE[ctx.theme];
  const alertsHidden = ctx.alertsStatus === 'hidden';
  const visibility = !alertsHidden && ctx.overlays.alerts ? 'visible' : 'none';
  const activeBloomId = ctx.alertBloomActiveId ?? null;
  const dimFactor = activeBloomId ? OVERLAY_BLOOM_DIM_OPACITY : 1;
  const pinOpacity = 0.95 * dimFactor;

  const filters = getAlertLayerFilters(activeBloomId);
  const sortKey = buildSeveritySortKeyExpression();
  const pinIconSize = buildAlertPinIconSizeExpression();

  const severityPipImage: unknown[] = ['match', ['get', 'severity']];
  for (const sev of ALERT_SEVERITIES) {
    severityPipImage.push(sev, getAlertSeverityPipImageId(sev, ctx.theme));
  }
  severityPipImage.push(getAlertSeverityPipImageId('moderate', ctx.theme));

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];

  const orbitPillTextColor = isDark ? '#172026' : '#f4f1ea';
  const miniCenterFill = isDark ? '#f4f1ea' : '#172026';
  const miniCenterRing = isDark ? '#161e27' : '#ffffff';
  const severeRingColor = ALERT_SEVERITY_PIN_FILL[ctx.theme].extreme;

  return [
    {
      id: 'alert-clusters',
      type: 'circle',
      source: 'alert-pins',
      filter: ['has', 'point_count'],
      layout: { visibility },
      paint: {
        'circle-color': clusterPalette.fill,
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
        'circle-stroke-color': clusterPalette.ring,
        'circle-opacity': 0.92 * dimFactor,
        'circle-stroke-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'alert-cluster-count',
      type: 'symbol',
      source: 'alert-pins',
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
        'text-color': clusterPalette.text,
        'text-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'alert-cluster-pip',
      type: 'symbol',
      source: 'alert-pins',
      filter: ['all', ['has', 'point_count'], ['==', ['get', 'hasSevere'], true]],
      layout: {
        visibility,
        'icon-image': getAlertClusterPipImageId(ctx.theme),
        'icon-size': 1,
        'icon-offset': [
          'step',
          ['coalesce', ['get', 'sumCount'], ['get', 'point_count']],
          ['literal', [10, -10]],
          10,
          ['literal', [12.5, -12.5]],
          30,
          ['literal', [15.5, -15.5]],
        ] as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-selected-halo',
      type: 'circle',
      source: 'alert-pins',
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
    {
      id: 'alert-pins-national',
      type: 'symbol',
      source: 'alert-pins',
      filter: filters.national as never,
      layout: {
        visibility,
        'icon-image': buildAlertPinIconImageExpression('National', ctx.theme) as never,
        'icon-size': pinIconSize as never,
        'symbol-sort-key': sortKey as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-district',
      type: 'symbol',
      source: 'alert-pins',
      filter: filters.district as never,
      layout: {
        visibility,
        'icon-image': buildAlertPinIconImageExpression('District-wide', ctx.theme) as never,
        'icon-size': pinIconSize as never,
        'symbol-sort-key': sortKey as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-exact',
      type: 'symbol',
      source: 'alert-pins',
      filter: filters.exact as never,
      layout: {
        visibility,
        'icon-image': buildAlertPinIconImageExpression('Exact', ctx.theme) as never,
        'icon-size': pinIconSize as never,
        'icon-anchor': 'bottom',
        'icon-offset': [0, 9.5],
        'symbol-sort-key': sortKey as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-severity-pip',
      type: 'symbol',
      source: 'alert-pins',
      filter: filters.severityPip as never,
      layout: {
        visibility,
        'icon-image': severityPipImage as never,
        'icon-size': pinIconSize as never,
        'icon-offset': [
          'match',
          ['get', 'location_precision'],
          'Exact',
          ['literal', [10.5, -29.5]],
          'National',
          ['literal', [12, -12]],
          ['literal', [11, -11]],
        ] as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-street-stack',
      type: 'symbol',
      source: 'alert-pins',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': buildAlertStreetStackIconImageExpression(ctx.theme) as never,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.88, 10, 0.96, 14, 1.06] as never,
        'symbol-sort-key': sortKey as never,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-opacity': pinOpacity,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-street-stack-count',
      type: 'symbol',
      source: 'alert-pins',
      filter: filters.streetStack as never,
      layout: {
        visibility,
        'icon-image': getAlertCountPillImageId(ctx.theme),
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
        'icon-opacity': pinOpacity,
        'text-color': orbitPillTextColor,
        'text-opacity': pinOpacity,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-mini-orbit-center',
      type: 'circle',
      source: 'alert-pins',
      filter: filters.miniOrbitCenter as never,
      layout: { visibility },
      paint: {
        'circle-color': miniCenterFill,
        'circle-radius': 15,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': [
          'case',
          ['==', ['get', 'has_high_severity'], true],
          severeRingColor,
          miniCenterRing,
        ] as never,
        'circle-opacity': 0.96 * dimFactor,
        'circle-stroke-opacity': dimFactor,
      },
    } as LayerSpecification,
    {
      id: 'alert-pins-mini-orbit-center-count',
      type: 'symbol',
      source: 'alert-pins',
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
      id: 'alert-pins-label',
      type: 'symbol',
      source: 'alert-pins',
      minzoom: 9.5,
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
        'text-opacity': pinOpacity,
      },
    } as LayerSpecification,
  ];
}
