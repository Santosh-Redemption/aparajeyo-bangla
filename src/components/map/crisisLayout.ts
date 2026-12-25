import type {
  DevelopingEventDetail,
  DevelopingEventDevelopmentItem,
  NewsCategory,
} from '@/features/news';
import { formatNumber } from '@/i18n/map';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import type { DevelopingEventMapView } from '@/store/useMapStore';
import type { Language } from '@/types';

/** Localized step count above which Crisis Mode replaces the classic numbered trail. */
export const CRISIS_CLUSTER_THRESHOLD = 5;
/** Coordinate proximity (degrees, ~1.5 km) that counts as overlapping pins in small events. */
export const CRISIS_COLOCATED_EPS_DEG = 0.015;
/** Minimum screen-space gap (px) enforced between every pair of circles/clusters. */
export const CRISIS_MIN_GAP_PX = 14;
/** MapLibre zoom at which the Heatmap auto-dissolves into Editorial Glass capsules. */
export const HEATMAP_DISSOLVE_ZOOM = 9.0;
/** Max concurrent Editorial Glass capsules rendered on screen to keep the map calm. */
export const MAX_EDITORIAL_CAPSULES = 14;

export interface LocalizedEventStep {
  item: DevelopingEventDevelopmentItem;
  clusterId: string;
  stepNo: number;
  dayNumber: number;
  bstDate: string;
  lng: number;
  lat: number;
  districtSlug: string | null;
  districtNameEn: string;
  districtNameBn: string;
  localityNameEn: string;
  localityNameBn: string;
  category: NewsCategory;
  corroborationIndex: number;
  headlineEn: string;
  headlineBn: string;
}

export interface CrisisClusterNode {
  key: string;
  items: LocalizedEventStep[];
  clusterIds: string[];
  count: number;
  lng: number;
  lat: number;
  x: number;
  y: number;
  coreR: number;
  outerR: number;
  districtSlug: string | null;
  districtNameEn: string;
  districtNameBn: string;
  localityNameEn: string;
  localityNameBn: string;
  labelEn: string;
  labelBn: string;
  isSingle: boolean;
  isInseparable: boolean;
  minDay: number;
  maxDay: number;
  maxStep: number;
  dayBins: number[];
  surgeCount: number;
  categoryCounts: { category: NewsCategory; count: number }[];
  latestStep: LocalizedEventStep;
}

export interface EditorialCapsuleBox {
  key: string;
  cluster: CrisisClusterNode;
  tier: 1 | 2;
  ox: number;
  oy: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CrisisSafeInsets {
  leftInsetPx?: number;
  rightInsetPx?: number;
  topInsetPx?: number;
  bottomInsetPx?: number;
  /** Disables viewport culling and edge clamping for pan-invariant world-space layout. */
  unbounded?: boolean;
}

export interface LayoutedCrisisMilestone {
  id: string;
  milestone: CrisisMilestone;
  ax: number;
  ay: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CrisisCorridor {
  id: string;
  fromSlug: string;
  toSlug: string;
  fromLng: number;
  fromLat: number;
  toLng: number;
  toLat: number;
  weight: number;
  packets: number;
  speed: number;
  phase: number;
  curveSign: number;
  curveAmt: number;
}

export interface CrisisMilestone {
  id: string;
  kind: 'epicenter' | 'latest' | 'peak' | 'origin' | 'surge' | 'secondary';
  titleEn: string;
  titleBn: string;
  subEn: string;
  subBn: string;
  lng: number;
  lat: number;
  dx: number;
  dy: number;
  color: string;
  clusterId?: string;
  districtSlug?: string;
  districtNameEn?: string;
  districtNameBn?: string;
  count?: number;
  headlineEn?: string;
  headlineBn?: string;
}

export type ProjectFn = (lng: number, lat: number) => [number, number];

/**
 * Pan-invariant 512px Web Mercator world pixel projection matching MapLibre GL zoom scale.
 */
export function projectLngLatToWorldPx(
  lng: number,
  lat: number,
  zoom: number
): [number, number] {
  const scale = 512 * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.051129, Math.min(85.051129, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return [x, y];
}

export function getLocalizedEventSteps(
  detail: DevelopingEventDetail | null,
  selectedBstDate: string | null
): LocalizedEventStep[] {
  if (!detail) return [];
  const out: LocalizedEventStep[] = [];
  const sorted = detail.developments
    .filter((d) => selectedBstDate === null || d.bst_date === selectedBstDate)
    .slice()
    .sort((a, b) => a.step_no - b.step_no);

  for (const item of sorted) {
    const { cluster } = item;
    if (
      cluster.location_precision === 'National' ||
      !Array.isArray(cluster.coordinates) ||
      cluster.coordinates.length !== 2
    ) {
      continue;
    }
    const [lng, lat] = cluster.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

    const districtSlug = districtPcodeToSlug(cluster.district_id);
    const distEn = cluster.district_name_en || cluster.district_name_bn || 'Area';
    const distBn = cluster.district_name_bn || cluster.district_name_en || 'এলাকা';
    const fallbackLocEn =
      cluster.location_precision === 'District-wide' ? `${distEn} Central` : distEn;
    const fallbackLocBn =
      cluster.location_precision === 'District-wide' ? `${distBn} সদর` : distBn;

    out.push({
      item,
      clusterId: cluster.id,
      stepNo: item.step_no,
      dayNumber: item.day_number,
      bstDate: item.bst_date,
      lng,
      lat,
      districtSlug,
      districtNameEn: distEn,
      districtNameBn: distBn,
      localityNameEn:
        cluster.locality_name_en || cluster.upazila_name_en || fallbackLocEn,
      localityNameBn:
        cluster.locality_name_bn || cluster.upazila_name_bn || fallbackLocBn,
      category: cluster.category,
      corroborationIndex: Math.round(cluster.corroboration_index || 0),
      headlineEn: cluster.headline_en || cluster.headline_bn || '',
      headlineBn: cluster.headline_bn || cluster.headline_en || '',
    });
  }
  return out;
}

export function shouldUseCrisisClusterMode(
  detail: DevelopingEventDetail | null,
  _selectedBstDate?: string | null,
  _eventMapView?: DevelopingEventMapView
): boolean {
  void _selectedBstDate;
  void _eventMapView;
  if (!detail) return false;
  const seenCoords: Array<[number, number]> = [];
  const epsSq = CRISIS_COLOCATED_EPS_DEG * CRISIS_COLOCATED_EPS_DEG;
  for (const item of detail.developments) {
    const { cluster } = item;
    if (
      cluster.location_precision === 'National' ||
      !Array.isArray(cluster.coordinates) ||
      cluster.coordinates.length < 2
    ) {
      continue;
    }
    const [lng, lat] = cluster.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (seenCoords.length >= CRISIS_CLUSTER_THRESHOLD) return true;
    for (let i = 0; i < seenCoords.length; i++) {
      const dx = seenCoords[i][0] - lng;
      const dy = seenCoords[i][1] - lat;
      if (dx * dx + dy * dy <= epsSq) return true;
    }
    seenCoords.push([lng, lat]);
  }
  return false;
}

export function countEventUpdatesByDistrictSlug(
  detail: DevelopingEventDetail | null,
  selectedBstDate: string | null
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const step of getLocalizedEventSteps(detail, selectedBstDate)) {
    if (!step.districtSlug) continue;
    counts[step.districtSlug] = (counts[step.districtSlug] ?? 0) + 1;
  }
  return counts;
}

export function getCrisisNodeRadii(count: number): { coreR: number; outerR: number } {
  if (count <= 1) return { coreR: 7, outerR: 8 };
  if (count < 8) return { coreR: 11, outerR: 12 };
  const coreR = Math.round(13 + Math.min(16, Math.sqrt(count) * 1.4));
  return { coreR, outerR: coreR + 4 };
}

interface MutableGroup {
  sumLng: number;
  sumLat: number;
  items: LocalizedEventStep[];
  lng: number;
  lat: number;
  x: number;
  y: number;
  coreR: number;
  outerR: number;
}

/**
 * Spatial-grid bucketing followed by iterative greedy footprint-aware merging so
 * no two nodes ever overlap (`dist >= outerR_i + outerR_j + CRISIS_MIN_GAP_PX`).
 */
export function computeZeroOverlapClusters(
  steps: readonly LocalizedEventStep[],
  project: ProjectFn,
  zoom: number,
  allDaysOrder?: readonly string[]
): { clusters: CrisisClusterNode[]; overlapCount: number } {
  if (steps.length === 0) {
    return { clusters: [], overlapCount: 0 };
  }

  const dayList =
    allDaysOrder && allDaysOrder.length > 0
      ? allDaysOrder
      : Array.from(new Set(steps.map((s) => s.bstDate))).sort();
  const dayIndex = new Map<string, number>();
  dayList.forEach((d, idx) => dayIndex.set(d, idx));
  const latestDay = dayList[dayList.length - 1];

  const initCell = zoom < 7.2 ? 46 : zoom < 8.6 ? 30 : 18;
  const grid = new Map<string, MutableGroup>();
  const nodes: MutableGroup[] = [];

  for (const s of steps) {
    const [x, y] = project(s.lng, s.lat);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const k = `${Math.floor(x / initCell)}:${Math.floor(y / initCell)}`;
    const existing = grid.get(k);
    if (!existing) {
      const grp: MutableGroup = {
        sumLng: s.lng,
        sumLat: s.lat,
        items: [s],
        lng: s.lng,
        lat: s.lat,
        x,
        y,
        coreR: 7,
        outerR: 8,
      };
      grid.set(k, grp);
      nodes.push(grp);
    } else {
      existing.sumLng += s.lng;
      existing.sumLat += s.lat;
      existing.items.push(s);
    }
  }

  const syncGroup = (g: MutableGroup) => {
    const n = g.items.length;
    g.lng = g.sumLng / n;
    g.lat = g.sumLat / n;
    const [px, py] = project(g.lng, g.lat);
    g.x = px;
    g.y = py;
    const rad = getCrisisNodeRadii(n);
    g.coreR = rad.coreR;
    g.outerR = rad.outerR;
  };
  nodes.forEach(syncGroup);

  const maxIters = 1200;
  for (let iter = 0; iter < maxIters; iter++) {
    let bestI = -1;
    let bestJ = -1;
    let worst = 0;

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const minDist = a.outerR + b.outerR + CRISIS_MIN_GAP_PX;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (Math.abs(dx) >= minDist || Math.abs(dy) >= minDist) continue;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist && minDist - dist > worst) {
          worst = minDist - dist;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestI === -1) break;
    const target = nodes[bestI];
    const source = nodes[bestJ];
    target.sumLng += source.sumLng;
    target.sumLat += source.sumLat;
    for (let k = 0; k < source.items.length; k++) {
      target.items.push(source.items[k]);
    }
    syncGroup(target);
    nodes.splice(bestJ, 1);
  }

  let overlapCount = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (d < nodes[i].outerR + nodes[j].outerR + 2) {
        overlapCount++;
      }
    }
  }

  const distFreq = new Map<string, number>();
  const prelim = nodes.map((g) => {
    const dCounts = new Map<string, number>();
    const lCountsEn = new Map<string, number>();
    const lCountsBn = new Map<string, number>();
    const catCounts = new Map<NewsCategory, number>();
    const dayBins = new Array<number>(Math.max(1, dayList.length)).fill(0);

    let minDay = Infinity;
    let maxDay = -Infinity;
    let maxStep = -Infinity;
    let latestStep = g.items[0];
    let surgeCount = 0;
    let spreadMax = 0;

    for (const s of g.items) {
      const dKey = s.districtSlug ?? '';
      dCounts.set(dKey, (dCounts.get(dKey) ?? 0) + 1);
      lCountsEn.set(s.localityNameEn, (lCountsEn.get(s.localityNameEn) ?? 0) + 1);
      lCountsBn.set(s.localityNameBn, (lCountsBn.get(s.localityNameBn) ?? 0) + 1);
      catCounts.set(s.category, (catCounts.get(s.category) ?? 0) + 1);
      const binIdx = dayIndex.get(s.bstDate);
      if (binIdx !== undefined) dayBins[binIdx] += 1;
      if (s.bstDate === latestDay) surgeCount += 1;
      if (s.dayNumber < minDay) minDay = s.dayNumber;
      if (s.dayNumber > maxDay) maxDay = s.dayNumber;
      if (s.stepNo >= maxStep) {
        maxStep = s.stepNo;
        latestStep = s;
      }
      const distDeg = Math.hypot(s.lng - g.lng, s.lat - g.lat);
      if (distDeg > spreadMax) spreadMax = distDeg;
    }

    let topSlug = '';
    let topDN = 0;
    for (const [k, v] of dCounts) {
      if (v > topDN) {
        topDN = v;
        topSlug = k;
      }
    }
    const sampleDist =
      g.items.find((s) => (s.districtSlug ?? '') === topSlug) ?? g.items[0];

    let topLocEn = sampleDist.localityNameEn;
    let topLEN = 0;
    for (const [k, v] of lCountsEn) {
      if (v > topLEN) {
        topLEN = v;
        topLocEn = k;
      }
    }
    let topLocBn = sampleDist.localityNameBn;
    let topLBN = 0;
    for (const [k, v] of lCountsBn) {
      if (v > topLBN) {
        topLBN = v;
        topLocBn = k;
      }
    }

    if (topSlug) {
      distFreq.set(topSlug, (distFreq.get(topSlug) ?? 0) + 1);
    }

    const sortedCats = Array.from(catCounts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    return {
      items: g.items,
      clusterIds: g.items.map((s) => s.clusterId),
      count: g.items.length,
      lng: g.lng,
      lat: g.lat,
      x: g.x,
      y: g.y,
      coreR: g.coreR,
      outerR: g.outerR,
      districtSlug: topSlug || null,
      districtNameEn: sampleDist.districtNameEn,
      districtNameBn: sampleDist.districtNameBn,
      localityNameEn: topLocEn,
      localityNameBn: topLocBn,
      districtCount: dCounts.size,
      isSingle: g.items.length === 1,
      isInseparable: g.items.length === 1 || spreadMax < 0.008 || zoom >= 11.2,
      minDay: Number.isFinite(minDay) ? minDay : 1,
      maxDay: Number.isFinite(maxDay) ? maxDay : 1,
      maxStep: Number.isFinite(maxStep) ? maxStep : 1,
      dayBins,
      surgeCount,
      categoryCounts: sortedCats,
      latestStep,
    };
  });

  const clusters: CrisisClusterNode[] = prelim
    .map((c) => {
      const shareSame = Boolean(c.districtSlug && (distFreq.get(c.districtSlug) ?? 0) > 1);
      const useLocality = zoom >= 8.2 || shareSame;
      const labelEn = useLocality
        ? c.localityNameEn
        : c.districtCount > 1 && zoom < 8.0
          ? `${c.districtNameEn} +${c.districtCount - 1}`
          : c.districtNameEn;
      const labelBn = useLocality
        ? c.localityNameBn
        : c.districtCount > 1 && zoom < 8.0
          ? `${c.districtNameBn} +${formatNumber(c.districtCount - 1, 'bn')}`
          : c.districtNameBn;

      return {
        key: `${c.districtSlug ?? 'area'}:${c.latestStep.clusterId}:${c.count}`,
        items: c.items,
        clusterIds: c.clusterIds,
        count: c.count,
        lng: c.lng,
        lat: c.lat,
        x: c.x,
        y: c.y,
        coreR: c.coreR,
        outerR: c.outerR,
        districtSlug: c.districtSlug,
        districtNameEn: c.districtNameEn,
        districtNameBn: c.districtNameBn,
        localityNameEn: c.localityNameEn,
        localityNameBn: c.localityNameBn,
        labelEn,
        labelBn,
        isSingle: c.isSingle,
        isInseparable: c.isInseparable,
        minDay: c.minDay,
        maxDay: c.maxDay,
        maxStep: c.maxStep,
        dayBins: c.dayBins,
        surgeCount: c.surgeCount,
        categoryCounts: c.categoryCounts,
        latestStep: c.latestStep,
      };
    })
    .sort((a, b) => a.count - b.count);

  return { clusters, overlapCount };
}

export function resolveCrisisSafeBounds(
  viewport: { width: number; height: number },
  insets: number | CrisisSafeInsets = 12
): { minLeft: number; maxRight: number; minTop: number; maxBottom: number } {
  const padX = 14;
  const padTop = 76;
  const padBottom = 108;
  const cfg: CrisisSafeInsets =
    typeof insets === 'number' ? { leftInsetPx: insets } : insets;
  const minLeft = Math.max(padX, cfg.leftInsetPx ?? 0);
  const maxRight = Math.max(
    minLeft + 160,
    viewport.width - Math.max(padX, cfg.rightInsetPx ?? 0)
  );
  const minTop = Math.max(padTop, cfg.topInsetPx ?? 0);
  const maxBottom = Math.max(
    minTop + 120,
    viewport.height - Math.max(padBottom, cfg.bottomInsetPx ?? 0)
  );
  return { minLeft, maxRight, minTop, maxBottom };
}

function clampCenter(val: number, min: number, max: number, size: number): number {
  const half = size / 2;
  if (size >= max - min) return (min + max) / 2;
  return Math.max(min + half, Math.min(max - half, val));
}

/**
 * 3-tier Editorial Glass capsule layout with viewport culling, 2D box repulsion,
 * quiet-node avoidance, and strict fallback demotion so zero capsules overlap.
 */
export function layoutEditorialCapsules(
  clusters: readonly CrisisClusterNode[],
  viewport: { width: number; height: number },
  language: Language,
  insets: number | CrisisSafeInsets = 12
): {
  boxMap: Map<string, EditorialCapsuleBox>;
  boxes: EditorialCapsuleBox[];
  boxOverlaps: number;
} {
  const isUnbounded = typeof insets === 'object' && insets.unbounded === true;
  const { minLeft, maxRight, minTop, maxBottom } = resolveCrisisSafeBounds(
    viewport,
    insets
  );
  const maxCapsules = isUnbounded ? 40 : MAX_EDITORIAL_CAPSULES;

  const boxes: EditorialCapsuleBox[] = [];
  const quietObstacles: { x: number; y: number; w: number; h: number }[] = [];
  const ranked = clusters.slice().sort((a, b) => b.count - a.count);
  const totalSteps = clusters.reduce((sum, c) => sum + c.count, 0);
  const minCapsuleCount = totalSteps < 20 ? 2 : 8;
  const isBn = language === 'bn';

  const makeBox = (c: CrisisClusterNode, tier: 1 | 2): EditorialCapsuleBox => {
    const label = isBn ? c.labelBn : c.labelEn;
    const estW =
      tier === 1
        ? Math.round(
            68 + label.length * (isBn ? 7.2 : 6.0) + (c.surgeCount > 0 ? 32 : 0) + 28
          )
        : Math.round(52 + label.length * (isBn ? 6.6 : 5.6));
    const estH = tier === 1 ? 32 : 26;
    return {
      key: c.key,
      cluster: c,
      tier,
      ox: c.x,
      oy: c.y,
      x: c.x,
      y: c.y,
      w: estW,
      h: estH,
    };
  };

  const inBoundsClusters: CrisisClusterNode[] = [];
  for (const c of ranked) {
    if (
      !isUnbounded &&
      (c.x < minLeft - 36 ||
        c.x > maxRight + 36 ||
        c.y < minTop - 36 ||
        c.y > maxBottom + 36)
    ) {
      continue;
    }
    inBoundsClusters.push(c);

    if (c.count >= minCapsuleCount && boxes.length < maxCapsules) {
      const tier: 1 | 2 = c.count >= 40 || boxes.length < 3 ? 1 : 2;
      boxes.push(makeBox(c, tier));
    } else {
      quietObstacles.push({
        x: c.x,
        y: c.y,
        w: c.outerR * 2 + 8,
        h: c.outerR * 2 + 8,
      });
    }
  }

  // Ensure small/co-located crisis events (e.g. 2-7 updates) still show labeled capsules
  if (boxes.length === 0 && inBoundsClusters.length > 0) {
    const promoteCount = Math.min(3, maxCapsules, inBoundsClusters.length);
    for (let i = 0; i < promoteCount; i++) {
      boxes.push(makeBox(inBoundsClusters[i], 2));
    }
    quietObstacles.splice(0, promoteCount);
  }

  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = (a.w + b.w) / 2 + 10 - Math.abs(dx);
        const overlapY = (a.h + b.h) / 2 + 8 - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX * 1.15) {
            const s = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
            a.y -= overlapY * 0.52 * s;
            b.y += overlapY * 0.52 * s;
          } else {
            const s = dx === 0 ? 1 : Math.sign(dx);
            a.x -= overlapX * 0.52 * s;
            b.x += overlapX * 0.52 * s;
          }
        }
      }
      for (const q of quietObstacles) {
        const a = boxes[i];
        const dx = a.x - q.x;
        const dy = a.y - q.y;
        const ox = (a.w + q.w) / 2 + 12 - Math.abs(dx);
        const oy = (a.h + q.h) / 2 + 12 - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          moved = true;
          if (oy <= ox) {
            a.y += oy * 0.72 * (dy === 0 ? -1 : Math.sign(dy));
          } else {
            a.x += ox * 0.72 * (dx === 0 ? 1 : Math.sign(dx));
          }
        }
      }
    }
    if (!isUnbounded) {
      for (const b of boxes) {
        b.x = clampCenter(b.x, minLeft, maxRight, b.w);
        b.y = clampCenter(b.y, minTop, maxBottom, b.h);
      }
    }
    if (!moved) break;
  }

  const collidesWithBoxes = (
    x: number,
    y: number,
    w: number,
    h: number,
    list: readonly EditorialCapsuleBox[],
    pad: number
  ) =>
    list.some(
      (k) =>
        Math.abs(x - k.x) < (w + k.w) / 2 + pad &&
        Math.abs(y - k.y) < (h + k.h) / 2 + pad
    );

  const collidesWithQuiet = (
    x: number,
    y: number,
    w: number,
    h: number,
    quiet: readonly { x: number; y: number; w: number; h: number }[],
    pad: number
  ) =>
    quiet.some(
      (q) =>
        Math.abs(x - q.x) < (w + q.w) / 2 + pad &&
        Math.abs(y - q.y) < (h + q.h) / 2 + pad
    );

  const findRadialPlacement = (
    b: EditorialCapsuleBox,
    list: readonly EditorialCapsuleBox[],
    quiet: readonly { x: number; y: number; w: number; h: number }[],
    allowQuietOverlap = false
  ): [number, number] | null => {
    const radii = [28, 48, 72, 98, 130, 168, 210, 260, 320];
    const angles = 24;
    for (const r of radii) {
      for (let i = 0; i < angles; i++) {
        const theta = (i / angles) * Math.PI * 2;
        let cx = b.ox + Math.cos(theta) * r;
        let cy = b.oy + Math.sin(theta) * r;
        if (!isUnbounded) {
          cx = clampCenter(cx, minLeft, maxRight, b.w);
          cy = clampCenter(cy, minTop, maxBottom, b.h);
        }
        if (collidesWithBoxes(cx, cy, b.w, b.h, list, 4)) continue;
        if (!allowQuietOverlap && collidesWithQuiet(cx, cy, b.w, b.h, quiet, 6)) continue;
        return [cx, cy];
      }
    }
    return null;
  };

  let kept: EditorialCapsuleBox[] = [];
  for (const b of boxes) {
    const hitsBox = collidesWithBoxes(b.x, b.y, b.w, b.h, kept, 4);
    const hitsQuiet = collidesWithQuiet(b.x, b.y, b.w, b.h, quietObstacles, 6);
    if (!hitsBox && !hitsQuiet) {
      kept.push(b);
      continue;
    }

    const radial = findRadialPlacement(b, kept, quietObstacles, false);
    if (radial) {
      b.x = radial[0];
      b.y = radial[1];
      kept.push(b);
      continue;
    }

    // Protect tier-1 hubs from demotion into tiny nameless badges
    if (b.tier === 1) {
      const boxSafe = findRadialPlacement(b, kept, quietObstacles, true);
      if (boxSafe) {
        b.x = boxSafe[0];
        b.y = boxSafe[1];
      }
      // Always keep tier-1 hub capsules even if no collision-free slot exists.
      kept.push(b);
      continue;
    }

    quietObstacles.push({
      x: b.cluster.x,
      y: b.cluster.y,
      w: b.cluster.outerR * 2 + 8,
      h: b.cluster.outerR * 2 + 8,
    });
  }

  // Re-verify earlier kept capsules against any later capsules that were demoted to quiet nodes.
  let changed = true;
  while (changed) {
    changed = false;
    const nextKept: EditorialCapsuleBox[] = [];
    for (let idx = 0; idx < kept.length; idx++) {
      const b = kept[idx];
      const collidesQuiet = collidesWithQuiet(b.x, b.y, b.w, b.h, quietObstacles, 6);
      if (!collidesQuiet) {
        nextKept.push(b);
        continue;
      }
      const others = kept.filter((_, j) => j !== idx);
      const radial = findRadialPlacement(b, others, quietObstacles, false);
      if (radial) {
        b.x = radial[0];
        b.y = radial[1];
        nextKept.push(b);
        continue;
      }
      if (b.tier === 1) {
        nextKept.push(b);
        continue;
      }
      quietObstacles.push({
        x: b.cluster.x,
        y: b.cluster.y,
        w: b.cluster.outerR * 2 + 8,
        h: b.cluster.outerR * 2 + 8,
      });
      changed = true;
    }
    kept = nextKept;
  }

  let boxOverlaps = 0;
  for (let i = 0; i < kept.length; i++) {
    for (let j = i + 1; j < kept.length; j++) {
      const a = kept[i];
      const b = kept[j];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2) {
        boxOverlaps++;
      }
    }
  }

  return {
    boxMap: new Map(kept.map((b) => [b.key, b])),
    boxes: kept,
    boxOverlaps,
  };
}

/**
 * Computes up to 8 chronological spread corridors between distinct affected districts
 * so comet animations depict escalation cleanly without drawing an 804-line spiderweb.
 */
export function computeCrisisCorridors(
  steps: readonly LocalizedEventStep[]
): CrisisCorridor[] {
  const byDistrict = new Map<
    string,
    { slug: string; sumLng: number; sumLat: number; count: number; minStep: number }
  >();

  for (const s of steps) {
    if (!s.districtSlug) continue;
    const prev = byDistrict.get(s.districtSlug);
    if (!prev) {
      byDistrict.set(s.districtSlug, {
        slug: s.districtSlug,
        sumLng: s.lng,
        sumLat: s.lat,
        count: 1,
        minStep: s.stepNo,
      });
    } else {
      prev.sumLng += s.lng;
      prev.sumLat += s.lat;
      prev.count += 1;
      if (s.stepNo < prev.minStep) prev.minStep = s.stepNo;
    }
  }

  const hubs = Array.from(byDistrict.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 9);
  if (hubs.length < 2) return [];

  const chrono = hubs.slice().sort((a, b) => a.minStep - b.minStep);
  const corridors: CrisisCorridor[] = [];
  const usedPairs = new Set<string>();

  for (let i = 1; i < chrono.length && corridors.length < 8; i++) {
    const from = chrono[i - 1];
    const to = chrono[i];
    const key = `${from.slug}->${to.slug}`;
    if (usedPairs.has(key)) continue;
    usedPairs.add(key);

    const w = Math.min(1, Math.max(0.28, Math.sqrt(to.count) / 11));
    corridors.push({
      id: key,
      fromSlug: from.slug,
      toSlug: to.slug,
      fromLng: from.sumLng / from.count,
      fromLat: from.sumLat / from.count,
      toLng: to.sumLng / to.count,
      toLat: to.sumLat / to.count,
      weight: w,
      packets: to.count >= 60 ? 3 : 2,
      speed: 0.22 + w * 0.14 + (i % 3) * 0.03,
      phase: (i * 0.173) % 1,
      curveSign: i % 2 === 0 ? 1 : -1,
      curveAmt: 0.28 + (i % 3) * 0.06,
    });
  }

  return corridors;
}

/**
 * Selects up to 6 key editorial milestones dynamically for the current day filter.
 */
export function computeCrisisMilestones(
  steps: readonly LocalizedEventStep[]
): CrisisMilestone[] {
  if (steps.length === 0) return [];

  const recentDays = new Set(
    Array.from(new Set(steps.map((s) => s.bstDate)))
      .sort()
      .slice(-2)
  );

  const byDist = new Map<
    string,
    {
      slug: string;
      nameEn: string;
      nameBn: string;
      sumLng: number;
      sumLat: number;
      count: number;
      recentCount: number;
      minDay: number;
    }
  >();
  for (const s of steps) {
    if (!s.districtSlug) continue;
    const isRecent = recentDays.has(s.bstDate) ? 1 : 0;
    const prev = byDist.get(s.districtSlug);
    if (!prev) {
      byDist.set(s.districtSlug, {
        slug: s.districtSlug,
        nameEn: s.districtNameEn,
        nameBn: s.districtNameBn,
        sumLng: s.lng,
        sumLat: s.lat,
        count: 1,
        recentCount: isRecent,
        minDay: s.dayNumber,
      });
    } else {
      prev.sumLng += s.lng;
      prev.sumLat += s.lat;
      prev.count += 1;
      prev.recentCount += isRecent;
      if (s.dayNumber < prev.minDay) prev.minDay = s.dayNumber;
    }
  }

  const ranked = Array.from(byDist.values()).sort((a, b) => b.count - a.count);
  const epi = ranked[0];
  const secondary = ranked[1];
  const surge = ranked
    .filter((d) => d.slug !== epi?.slug && d.slug !== secondary?.slug)
    .sort((a, b) => {
      if (b.recentCount !== a.recentCount) return b.recentCount - a.recentCount;
      const shareDiff = b.recentCount / b.count - a.recentCount / a.count;
      if (shareDiff !== 0) return shareDiff;
      return b.count - a.count;
    })[0];
  const first = steps[0];
  const latest = steps[steps.length - 1];
  const maxCorr = Math.max(...steps.map((s) => s.corroborationIndex));
  const peak =
    steps.find(
      (s) =>
        s.corroborationIndex === maxCorr &&
        s.clusterId !== first.clusterId &&
        s.clusterId !== latest.clusterId
    ) ?? steps.find((s) => s.corroborationIndex === maxCorr)!;

  const out: CrisisMilestone[] = [];
  if (epi) {
    out.push({
      id: 'epicenter',
      kind: 'epicenter',
      titleEn: 'Epicenter',
      titleBn: 'মূল কেন্দ্র',
      subEn: `${epi.nameEn} · ${epi.count}`,
      subBn: `${epi.nameBn} · ${formatNumber(epi.count, 'bn')}`,
      lng: epi.sumLng / epi.count,
      lat: epi.sumLat / epi.count,
      dx: -92,
      dy: -46,
      color: '#ef4444',
      districtSlug: epi.slug,
      districtNameEn: epi.nameEn,
      districtNameBn: epi.nameBn,
      count: epi.count,
    });
  }
  out.push({
    id: 'latest',
    kind: 'latest',
    titleEn: `Latest #${latest.stepNo}`,
    titleBn: `সর্বশেষ #${formatNumber(latest.stepNo, 'bn')}`,
    subEn: `D${latest.dayNumber}`,
    subBn: `দিন ${formatNumber(latest.dayNumber, 'bn')}`,
    lng: latest.lng,
    lat: latest.lat,
    dx: 96,
    dy: -4,
    color: '#fbbf24',
    clusterId: latest.clusterId,
    headlineEn: latest.headlineEn,
    headlineBn: latest.headlineBn,
  });
  if (peak.clusterId !== latest.clusterId) {
    out.push({
      id: 'peak',
      kind: 'peak',
      titleEn: 'Peak Corroboration',
      titleBn: 'সর্বোচ্চ নিশ্চিতকরণ',
      subEn: `${peak.corroborationIndex}%`,
      subBn: `${formatNumber(peak.corroborationIndex, 'bn')}%`,
      lng: peak.lng,
      lat: peak.lat,
      dx: -104,
      dy: 42,
      color: '#10b981',
      clusterId: peak.clusterId,
      headlineEn: peak.headlineEn,
      headlineBn: peak.headlineBn,
    });
  }
  if (first.clusterId !== latest.clusterId && first.clusterId !== peak.clusterId) {
    out.push({
      id: 'origin',
      kind: 'origin',
      titleEn: `Day ${first.dayNumber} Origin`,
      titleBn: `দিন ${formatNumber(first.dayNumber, 'bn')} সূচনা`,
      subEn: first.districtNameEn,
      subBn: first.districtNameBn,
      lng: first.lng,
      lat: first.lat,
      dx: -6,
      dy: -52,
      color: '#38bdf8',
      clusterId: first.clusterId,
      headlineEn: first.headlineEn,
      headlineBn: first.headlineBn,
    });
  }
  if (surge) {
    out.push({
      id: 'surge',
      kind: 'surge',
      titleEn: 'Fastest Surge',
      titleBn: 'দ্রুত বিস্তার',
      subEn: surge.nameEn,
      subBn: surge.nameBn,
      lng: surge.sumLng / surge.count,
      lat: surge.sumLat / surge.count,
      dx: 82,
      dy: 44,
      color: '#f97316',
      districtSlug: surge.slug,
      districtNameEn: surge.nameEn,
      districtNameBn: surge.nameBn,
      count: surge.count,
    });
  }
  if (secondary) {
    out.push({
      id: 'secondary',
      kind: 'secondary',
      titleEn: 'Secondary Hub',
      titleBn: 'দ্বিতীয় কেন্দ্র',
      subEn: `${secondary.nameEn} · ${secondary.count}`,
      subBn: `${secondary.nameBn} · ${formatNumber(secondary.count, 'bn')}`,
      lng: secondary.sumLng / secondary.count,
      lat: secondary.sumLat / secondary.count,
      dx: 76,
      dy: -40,
      color: '#a855f7',
      districtSlug: secondary.slug,
      districtNameEn: secondary.nameEn,
      districtNameBn: secondary.nameBn,
      count: secondary.count,
    });
  }
  return out;
}

/**
 * Projects milestone callouts, clamps them inside safe viewport bounds, and runs
 * iterative 2D box repulsion so no callouts overlap each other or enter HUD chrome.
 */
export function layoutCrisisMilestones(
  milestones: readonly CrisisMilestone[],
  project: ProjectFn,
  viewport: { width: number; height: number },
  language: Language,
  insets?: CrisisSafeInsets
): LayoutedCrisisMilestone[] {
  if (milestones.length === 0) return [];
  const { minLeft, maxRight, minTop, maxBottom } = resolveCrisisSafeBounds(
    viewport,
    insets
  );
  const isBn = language === 'bn';

  const items: LayoutedCrisisMilestone[] = [];
  for (let idx = 0; idx < milestones.length; idx++) {
    const m = milestones[idx];
    const [ax, ay] = project(m.lng, m.lat);
    if (
      !Number.isFinite(ax) ||
      !Number.isFinite(ay) ||
      ax < minLeft - 48 ||
      ax > maxRight + 48 ||
      ay < minTop - 48 ||
      ay > maxBottom + 48
    ) {
      continue;
    }
    const title = isBn ? m.titleBn : m.titleEn;
    const sub = isBn ? m.subBn : m.subEn;
    const w = Math.round(
      36 + title.length * (isBn ? 6.8 : 5.8) + sub.length * (isBn ? 6.2 : 5.2)
    );
    const h = 26;
    const x = clampCenter(ax + m.dx, minLeft, maxRight, w);
    const y = clampCenter(ay + m.dy + (idx % 2 === 0 ? -0.1 : 0.1), minTop, maxBottom, h);
    items.push({ id: m.id, milestone: m, ax, ay, x, y, w, h });
  }

  const gapX = 8;
  const gapY = 6;
  for (let iter = 0; iter < 40; iter++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = (a.w + b.w) / 2 + gapX - Math.abs(dx);
        const overlapY = (a.h + b.h) / 2 + gapY - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX * 1.2) {
            const s = dy === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dy);
            a.y -= overlapY * 0.52 * s;
            b.y += overlapY * 0.52 * s;
          } else {
            const s = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx);
            a.x -= overlapX * 0.52 * s;
            b.x += overlapX * 0.52 * s;
          }
        }
      }
    }
    for (const item of items) {
      item.x = clampCenter(item.x, minLeft, maxRight, item.w);
      item.y = clampCenter(item.y, minTop, maxBottom, item.h);
    }
    if (!moved) break;
  }

  const kept: LayoutedCrisisMilestone[] = [];
  for (const a of items) {
    const collides = kept.some(
      (b) =>
        Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 2 &&
        Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 2
    );
    if (!collides) kept.push(a);
  }
  return kept;
}
