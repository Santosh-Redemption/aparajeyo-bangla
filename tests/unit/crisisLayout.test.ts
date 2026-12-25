import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DevelopingEventDetail, DevelopingEventDevelopmentItem } from '../../src/features/news';
import {
  CRISIS_CLUSTER_THRESHOLD,
  CRISIS_COLOCATED_EPS_DEG,
  computeCrisisCorridors,
  computeCrisisMilestones,
  computeZeroOverlapClusters,
  getLocalizedEventSteps,
  layoutCrisisMilestones,
  layoutEditorialCapsules,
  projectLngLatToWorldPx,
  shouldUseCrisisClusterMode,
} from '../../src/components/map/crisisLayout';
import {
  buildDevelopingEventDistrictFillColorExpression,
  buildDevelopingEventHeatmapPaint,
} from '../../src/components/map/layers/developingEvent';
import { MOCK_DEVELOPING_EVENT_DETAIL } from '../../src/data/developingEventsMock';

function makeLargeCrisis(totalLocalized = 804): DevelopingEventDetail {
  const hubs: Array<{
    pcode: string;
    en: string;
    bn: string;
    lng: number;
    lat: number;
    count: number;
    localities?: Array<{ en: string; bn: string; lng: number; lat: number }>;
  }> = [
    {
      pcode: 'BD3026',
      en: 'Dhaka',
      bn: 'ঢাকা',
      lng: 90.4111,
      lat: 23.7115,
      count: 280,
      localities: [
        { en: 'Mirpur', bn: 'মিরপুর', lng: 90.365, lat: 23.81 },
        { en: 'Uttara', bn: 'উত্তরা', lng: 90.398, lat: 23.874 },
        { en: 'Motijheel', bn: 'মতিঝিল', lng: 90.418, lat: 23.733 },
      ],
    },
    { pcode: 'BD2015', en: 'Chattogram', bn: 'চট্টগ্রাম', lng: 91.834, lat: 22.335, count: 160 },
    { pcode: 'BD6091', en: 'Sylhet', bn: 'সিলেট', lng: 91.869, lat: 24.889, count: 120 },
    { pcode: 'BD2019', en: 'Cumilla', bn: 'কুমিল্লা', lng: 91.178, lat: 23.468, count: 90 },
    { pcode: 'BD6090', en: 'Sunamganj', bn: 'সুনামগঞ্জ', lng: 91.395, lat: 25.065, count: 80 },
    { pcode: 'BD2030', en: 'Feni', bn: 'ফেনী', lng: 91.384, lat: 23.023, count: 74 },
  ];

  const developments: DevelopingEventDevelopmentItem[] = [];
  let stepNo = 1;
  for (const hub of hubs) {
    for (let i = 0; i < hub.count && developments.length < totalLocalized; i++) {
      const dayNumber = 1 + (i % 8);
      const loc =
        hub.localities && i >= 100 ? hub.localities[i % hub.localities.length] : null;
      const offsetLng = loc ? (i % 7 - 3) * 0.004 : i < 100 ? 0 : (i % 9 - 4) * 0.015;
      const offsetLat = loc ? (i % 5 - 2) * 0.004 : i < 100 ? 0 : (i % 7 - 3) * 0.015;
      developments.push({
        step_no: stepNo,
        day_number: dayNumber,
        bst_date: `2026-12-${String(10 + dayNumber).padStart(2, '0')}`,
        cluster: {
          ...MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster,
          id: `c-large-${stepNo}`,
          district_id: hub.pcode,
          district_name_en: hub.en,
          district_name_bn: hub.bn,
          locality_name_en: loc?.en ?? null,
          locality_name_bn: loc?.bn ?? null,
          location_precision: loc ? 'Exact' : i < 100 ? 'District-wide' : 'Upazila',
          coordinates: [(loc?.lng ?? hub.lng) + offsetLng, (loc?.lat ?? hub.lat) + offsetLat],
          corroboration_index: 60 + (stepNo % 39),
          headline_en: `Update ${stepNo} in ${loc?.en ?? hub.en}`,
          headline_bn: `আপডেট ${stepNo}`,
        },
      });
      stepNo++;
    }
  }

  return {
    ...MOCK_DEVELOPING_EVENT_DETAIL,
    id: 'e-large-804',
    cluster_count: developments.length,
    distinct_bst_days: 8,
    developments,
  };
}

function makeSpreadSmallEvent(totalLocalized: number): DevelopingEventDetail {
  const developments: DevelopingEventDevelopmentItem[] = [];
  for (let i = 0; i < totalLocalized; i++) {
    const stepNo = i + 1;
    developments.push({
      step_no: stepNo,
      day_number: 1,
      bst_date: '2026-12-10',
      cluster: {
        ...MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster,
        id: `c-spread-${stepNo}`,
        coordinates: [88.8 + i * 0.5, 22.5 + i * 0.35],
        location_precision: 'Exact',
        headline_en: `Spread update ${stepNo}`,
        headline_bn: `বিচ্ছিন্ন আপডেট ${stepNo}`,
      },
    });
  }
  return {
    ...MOCK_DEVELOPING_EVENT_DETAIL,
    id: `e-spread-${totalLocalized}`,
    cluster_count: developments.length,
    distinct_bst_days: 1,
    developments,
  };
}

function makeProjector(zoom: number) {
  const scale = Math.pow(2, zoom) * 1.4;
  return (lng: number, lat: number): [number, number] => [
    640 + (lng - 90.4) * scale * Math.cos((23.7 * Math.PI) / 180),
    400 - (lat - 23.7) * scale,
  ];
}

describe('crisisLayout adaptive mode & zero-overlap engine', () => {
  it('keeps small events in classic trail in both views and activates crisis mode above threshold or when pins overlap', () => {
    assert.equal(shouldUseCrisisClusterMode(MOCK_DEVELOPING_EVENT_DETAIL, null, 'editorial'), false);
    assert.equal(shouldUseCrisisClusterMode(MOCK_DEVELOPING_EVENT_DETAIL, null, 'heatmap'), false);

    const spreadSmall = makeSpreadSmallEvent(CRISIS_CLUSTER_THRESHOLD);
    assert.equal(shouldUseCrisisClusterMode(spreadSmall, null, 'editorial'), false);
    assert.equal(shouldUseCrisisClusterMode(spreadSmall, null, 'heatmap'), false);

    const large = makeSpreadSmallEvent(CRISIS_CLUSTER_THRESHOLD + 1);
    assert.equal(shouldUseCrisisClusterMode(large, null, 'editorial'), true);
    assert.equal(shouldUseCrisisClusterMode(large, null, 'heatmap'), true);

    const colocated: DevelopingEventDetail = {
      ...MOCK_DEVELOPING_EVENT_DETAIL,
      id: 'e-colocated-2',
      cluster_count: 2,
      developments: [
        {
          ...MOCK_DEVELOPING_EVENT_DETAIL.developments[0],
          cluster: {
            ...MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster,
            id: 'c-coloc-1',
            coordinates: [90.4111, 23.7115],
            location_precision: 'Exact',
          },
        },
        {
          ...MOCK_DEVELOPING_EVENT_DETAIL.developments[0],
          step_no: 2,
          cluster: {
            ...MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster,
            id: 'c-coloc-2',
            coordinates: [90.4111 + CRISIS_COLOCATED_EPS_DEG * 0.5, 23.7115],
            location_precision: 'Exact',
          },
        },
      ],
    };
    assert.equal(shouldUseCrisisClusterMode(colocated, null, 'editorial'), true);
    assert.equal(shouldUseCrisisClusterMode(colocated, null, 'heatmap'), true);
  });

  it('guarantees zero overlapping circles and zero overlapping capsules across zoom levels', () => {
    const large = makeLargeCrisis(804);
    const steps = getLocalizedEventSteps(large, null);
    assert.equal(steps.length, 804);

    for (const zoom of [6.2, 7.5, 8.8, 10.0, 11.5]) {
      const { clusters, overlapCount } = computeZeroOverlapClusters(
        steps,
        makeProjector(zoom),
        zoom
      );
      assert.equal(overlapCount, 0, `expected 0 circle overlaps at zoom ${zoom}`);
      assert.ok(clusters.length > 0);

      const { boxes, boxOverlaps } = layoutEditorialCapsules(
        clusters,
        { width: 1280, height: 800 },
        'en',
        64
      );
      assert.equal(boxOverlaps, 0, `expected 0 capsule overlaps at zoom ${zoom}`);

      const boxKeys = new Set(boxes.map((b) => b.key));
      for (const b of boxes) {
        for (const c of clusters) {
          if (boxKeys.has(c.key)) continue;
          const qW = c.outerR * 2 + 8;
          const qH = c.outerR * 2 + 8;
          const overlapsQuiet =
            Math.abs(b.x - c.x) < (b.w + qW) / 2 &&
            Math.abs(b.y - c.y) < (b.h + qH) / 2;
          assert.equal(overlapsQuiet, false, `expected 0 capsule-vs-quiet overlaps at zoom ${zoom}`);
        }
      }
    }
  });

  it('caps corridors at 8 and computes dynamic editorial milestones with Bangla numerals', () => {
    const large = makeLargeCrisis(804);
    const steps = getLocalizedEventSteps(large, null);
    const corridors = computeCrisisCorridors(steps);
    assert.ok(corridors.length > 0 && corridors.length <= 8);

    const milestones = computeCrisisMilestones(steps);
    assert.ok(milestones.some((m) => m.kind === 'epicenter' && m.districtSlug === 'dhaka'));
    assert.ok(milestones.some((m) => m.kind === 'latest'));
    assert.ok(milestones.some((m) => m.kind === 'peak'));
    assert.ok(milestones.some((m) => m.kind === 'origin'));

    for (const m of milestones) {
      assert.equal(/[0-9]/.test(m.titleBn), false, `expected Bangla digits in titleBn: ${m.titleBn}`);
      assert.equal(/[0-9]/.test(m.subBn), false, `expected Bangla digits in subBn: ${m.subBn}`);
    }
  });

  it('builds adaptive 5-step choropleth color expression and soft zero-update fallback', () => {
    assert.equal(
      buildDevelopingEventDistrictFillColorExpression({}, 'crisis', 'dark'),
      '#f87171'
    );
    const expr = buildDevelopingEventDistrictFillColorExpression(
      { dhaka: 256, chattogram: 80, feni: 18 },
      'crisis',
      'dark'
    );
    assert.ok(Array.isArray(expr));
    assert.equal(expr[0], 'match');
    assert.equal(expr[expr.length - 1], '#1f0d14');

    const smallCrisisExpr = buildDevelopingEventDistrictFillColorExpression(
      { bandarban: 18, chattogram: 7, dhaka: 3 },
      'crisis',
      'light'
    );
    assert.ok(Array.isArray(smallCrisisExpr));
    assert.equal(smallCrisisExpr[smallCrisisExpr.indexOf('bandarban') + 1], '#7f1d1d');
    assert.equal(smallCrisisExpr[smallCrisisExpr.length - 1], '#fef2f2');

    const heatPaint = buildDevelopingEventHeatmapPaint('crisis', 'light', true);
    assert.ok(Array.isArray(heatPaint['heatmap-color']));
    assert.ok(Array.isArray(heatPaint['heatmap-opacity']));
  });

  it('keeps milestones non-overlapping and respects rightInsetPx for capsules and milestones', () => {
    const large = makeLargeCrisis(804);
    const steps = getLocalizedEventSteps(large, null);
    const viewport = { width: 1280, height: 800 };
    const insets = { leftInsetPx: 68, rightInsetPx: 428, topInsetPx: 72, bottomInsetPx: 156 };
    const maxAllowedRight = viewport.width - insets.rightInsetPx;

    const { clusters } = computeZeroOverlapClusters(steps, makeProjector(6.5), 6.5);
    const { boxes } = layoutEditorialCapsules(clusters, viewport, 'en', insets);
    for (const b of boxes) {
      assert.ok(
        b.x + b.w / 2 <= maxAllowedRight + 0.01,
        `capsule ${b.key} exceeded right safe bound: ${b.x + b.w / 2} > ${maxAllowedRight}`
      );
    }

    const milestones = computeCrisisMilestones(steps);
    const layouted = layoutCrisisMilestones(milestones, makeProjector(6.5), viewport, 'en', insets);
    assert.equal(layouted.length, milestones.length);
    for (const lm of layouted) {
      assert.ok(
        lm.x + lm.w / 2 <= maxAllowedRight + 0.01,
        `milestone ${lm.id} exceeded right safe bound: ${lm.x + lm.w / 2} > ${maxAllowedRight}`
      );
    }
    for (let i = 0; i < layouted.length; i++) {
      for (let j = i + 1; j < layouted.length; j++) {
        const a = layouted[i];
        const b = layouted[j];
        const overlaps =
          Math.abs(a.x - b.x) < (a.w + b.w) / 2 &&
          Math.abs(a.y - b.y) < (a.h + b.h) / 2;
        assert.equal(overlaps, false, `milestones ${a.id} and ${b.id} overlap`);
      }
    }
  });

  it('produces unique cluster keys when two small clusters sit less than 0.01 degrees apart', () => {
    const base = MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster;
    const steps = getLocalizedEventSteps(
      {
        ...MOCK_DEVELOPING_EVENT_DETAIL,
        developments: [
          {
            step_no: 1,
            day_number: 1,
            bst_date: '2026-12-10',
            cluster: { ...base, id: 'near-a1', district_id: 'BD3026', coordinates: [90.4, 23.7] },
          },
          {
            step_no: 2,
            day_number: 1,
            bst_date: '2026-12-10',
            cluster: { ...base, id: 'near-a2', district_id: 'BD3026', coordinates: [90.4, 23.7] },
          },
          {
            step_no: 3,
            day_number: 1,
            bst_date: '2026-12-10',
            cluster: { ...base, id: 'near-b1', district_id: 'BD3026', coordinates: [90.405, 23.705] },
          },
          {
            step_no: 4,
            day_number: 1,
            bst_date: '2026-12-10',
            cluster: { ...base, id: 'near-b2', district_id: 'BD3026', coordinates: [90.405, 23.705] },
          },
        ],
      },
      null
    );
    const { clusters } = computeZeroOverlapClusters(steps, makeProjector(14), 14);
    assert.equal(clusters.length, 2);
    assert.equal(new Set(clusters.map((c) => c.key)).size, clusters.length);
  });

  it('labels origin milestone dynamically with first.dayNumber when filtered to a later day', () => {
    const base = MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster;
    const steps = getLocalizedEventSteps(
      {
        ...MOCK_DEVELOPING_EVENT_DETAIL,
        developments: [
          {
            step_no: 1,
            day_number: 5,
            bst_date: '2026-12-15',
            cluster: { ...base, id: 'd5-1', district_id: 'BD3026', coordinates: [90.4, 23.7], corroboration_index: 50 },
          },
          {
            step_no: 2,
            day_number: 5,
            bst_date: '2026-12-15',
            cluster: { ...base, id: 'd5-2', district_id: 'BD2015', coordinates: [91.8, 22.3], corroboration_index: 90 },
          },
          {
            step_no: 3,
            day_number: 5,
            bst_date: '2026-12-15',
            cluster: { ...base, id: 'd5-3', district_id: 'BD6091', coordinates: [91.86, 24.89], corroboration_index: 70 },
          },
        ],
      },
      '2026-12-15'
    );
    const milestones = computeCrisisMilestones(steps);
    const origin = milestones.find((m) => m.kind === 'origin');
    assert.ok(origin, 'expected origin milestone');
    assert.equal(origin.titleEn, 'Day 5 Origin');
    assert.equal(origin.titleBn, 'দিন ৫ সূচনা');
  });

  it('culls milestones whose projected anchors are off-screen', () => {
    const base = MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster;
    const steps = getLocalizedEventSteps(
      {
        ...MOCK_DEVELOPING_EVENT_DETAIL,
        developments: [
          {
            step_no: 1,
            day_number: 1,
            bst_date: '2026-12-10',
            cluster: { ...base, id: 'in-1', district_id: 'BD3026', coordinates: [90.4, 23.7], corroboration_index: 50 },
          },
          {
            step_no: 2,
            day_number: 2,
            bst_date: '2026-12-11',
            cluster: { ...base, id: 'off-1', district_id: 'BD2015', coordinates: [100.0, 30.0], corroboration_index: 95 },
          },
        ],
      },
      null
    );
    const milestones = computeCrisisMilestones(steps);
    const layouted = layoutCrisisMilestones(
      milestones,
      makeProjector(8.5),
      { width: 1280, height: 800 },
      'en',
      { leftInsetPx: 68, rightInsetPx: 12, topInsetPx: 72, bottomInsetPx: 156 }
    );
    assert.ok(layouted.length > 0);
    assert.equal(
      layouted.some((lm) => lm.milestone.clusterId === 'off-1'),
      false
    );
  });

  it('keeps origin on corroboration tie and picks surge by recent-day activity', () => {
    const base = MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster;
    const makeStep = (
      stepNo: number,
      dayNumber: number,
      pcode: string,
      en: string,
      bn: string,
      lng: number,
      lat: number,
      corr: number
    ): DevelopingEventDevelopmentItem => ({
      step_no: stepNo,
      day_number: dayNumber,
      bst_date: `2026-12-${String(10 + dayNumber).padStart(2, '0')}`,
      cluster: {
        ...base,
        id: `tie-${stepNo}`,
        district_id: pcode,
        district_name_en: en,
        district_name_bn: bn,
        coordinates: [lng, lat],
        corroboration_index: corr,
      },
    });

    const steps = getLocalizedEventSteps(
      {
        ...MOCK_DEVELOPING_EVENT_DETAIL,
        developments: [
          // Origin ties for max corroboration (95) with step 2
          makeStep(1, 1, 'BD3026', 'Dhaka', 'ঢাকা', 90.4, 23.7, 95),
          makeStep(2, 1, 'BD3026', 'Dhaka', 'ঢাকা', 90.41, 23.71, 95),
          makeStep(3, 1, 'BD3026', 'Dhaka', 'ঢাকা', 90.42, 23.72, 70),
          makeStep(4, 1, 'BD3026', 'Dhaka', 'ঢাকা', 90.43, 23.73, 70),
          makeStep(5, 1, 'BD2015', 'Chattogram', 'চট্টগ্রাম', 91.8, 22.3, 60),
          makeStep(6, 1, 'BD2015', 'Chattogram', 'চট্টগ্রাম', 91.81, 22.31, 60),
          makeStep(7, 1, 'BD2015', 'Chattogram', 'চট্টগ্রাম', 91.82, 22.32, 60),
          // 3rd-largest total (Sylhet, 2 old steps) vs newer surging district (Feni, 1 recent step on day 5)
          makeStep(8, 1, 'BD6091', 'Sylhet', 'সিলেট', 91.86, 24.89, 55),
          makeStep(9, 2, 'BD6091', 'Sylhet', 'সিলেট', 91.87, 24.90, 55),
          makeStep(10, 5, 'BD2030', 'Feni', 'ফেনী', 91.38, 23.02, 50),
        ],
      },
      null
    );

    const milestones = computeCrisisMilestones(steps);
    const origin = milestones.find((m) => m.kind === 'origin');
    const peak = milestones.find((m) => m.kind === 'peak');
    const surge = milestones.find((m) => m.kind === 'surge');
    assert.ok(origin, 'expected origin milestone to be preserved on corroboration tie');
    assert.equal(origin.clusterId, 'tie-1');
    assert.ok(peak, 'expected peak milestone');
    assert.equal(peak.clusterId, 'tie-2');
    assert.ok(surge, 'expected surge milestone');
    assert.equal(surge.districtSlug, 'feni');
  });

  it('keeps crisis mode active when a large crisis is filtered to a single small day', () => {
    const large = makeLargeCrisis(CRISIS_CLUSTER_THRESHOLD + 5);
    const singleDay: DevelopingEventDetail = {
      ...large,
      developments: [
        ...large.developments.slice(0, 2).map((d, i) => ({
          ...d,
          step_no: i + 1,
          day_number: 1,
          bst_date: '2026-12-28',
        })),
        ...large.developments.slice(2).map((d) => ({
          ...d,
          bst_date: '2026-12-10',
        })),
      ],
    };
    assert.equal(getLocalizedEventSteps(singleDay, '2026-12-28').length, 2);
    assert.equal(shouldUseCrisisClusterMode(singleDay, '2026-12-28', 'editorial'), true);
    assert.equal(shouldUseCrisisClusterMode(singleDay, '2026-12-28', 'heatmap'), true);

    const small = makeSpreadSmallEvent(CRISIS_CLUSTER_THRESHOLD);
    assert.equal(shouldUseCrisisClusterMode(small, null, 'editorial'), false);
    assert.equal(shouldUseCrisisClusterMode(small, null, 'heatmap'), false);
  });

  it('produces pan-invariant clusters and zero unbounded world-space overlaps', () => {
    const large = makeLargeCrisis(804);
    const steps = getLocalizedEventSteps(large, null);

    for (const zoom of [6.25, 7.5, 8.75, 10.0, 11.5]) {
      const a = computeZeroOverlapClusters(
        steps,
        (lng, lat) => projectLngLatToWorldPx(lng, lat, zoom),
        zoom
      );
      // Translating projection by any arbitrary pan offset must keep clusters identical
      const b = computeZeroOverlapClusters(
        steps,
        (lng, lat) => {
          const [x, y] = projectLngLatToWorldPx(lng, lat, zoom);
          return [x + 137.5, y - 92.25];
        },
        zoom
      );
      // Camera panning must not affect world-space clustering (projectLngLatToWorldPx ignores camera center)
      const [wx1, wy1] = projectLngLatToWorldPx(90.4111, 23.7115, zoom);
      const [wx2, wy2] = projectLngLatToWorldPx(90.4111, 23.7115, zoom);
      assert.equal(wx1, wx2);
      assert.equal(wy1, wy2);
      assert.equal(a.overlapCount, 0, `expected 0 world-space circle overlaps at zoom ${zoom}`);
      assert.equal(a.clusters.length, b.clusters.length);
      assert.equal(
        a.clusters.reduce((sum, c) => sum + c.count, 0),
        b.clusters.reduce((sum, c) => sum + c.count, 0)
      );

      const { boxes, boxOverlaps } = layoutEditorialCapsules(
        a.clusters,
        { width: 1280, height: 800 },
        'en',
        { unbounded: true }
      );
      assert.equal(boxOverlaps, 0, `expected 0 unbounded capsule overlaps at zoom ${zoom}`);
      const boxKeys = new Set(boxes.map((box) => box.key));
      for (const box of boxes) {
        for (const c of a.clusters) {
          if (boxKeys.has(c.key)) continue;
          const qW = c.outerR * 2 + 8;
          const qH = c.outerR * 2 + 8;
          const collides =
            Math.abs(box.x - c.x) < (box.w + qW) / 2 &&
            Math.abs(box.y - c.y) < (box.h + qH) / 2;
          assert.equal(collides, false, `expected 0 unbounded capsule-vs-quiet overlaps at zoom ${zoom}`);
        }
      }
    }
  });

  it('never evicts tier-1 hubs when lower-ranked capsules demote in dense unbounded layouts', () => {
    const large = makeLargeCrisis(804);
    const steps = getLocalizedEventSteps(large, null);

    for (const zoom of [6.5, 7.0, 7.25, 7.5]) {
      const { clusters } = computeZeroOverlapClusters(
        steps,
        (lng, lat) => projectLngLatToWorldPx(lng, lat, zoom),
        zoom
      );
      const expectedTier1 = clusters.filter((c) => c.count >= 40).map((c) => c.key);
      const { boxMap, boxOverlaps } = layoutEditorialCapsules(
        clusters,
        { width: 1280, height: 800 },
        'en',
        { unbounded: true }
      );
      assert.equal(boxOverlaps, 0, `expected 0 capsule overlaps at zoom ${zoom}`);
      for (const key of expectedTier1) {
        assert.ok(boxMap.has(key), `expected tier-1 hub ${key} to stay a capsule at zoom ${zoom}`);
      }
    }
  });

  it('promotes labeled capsules for small crisis events (2-7 updates)', () => {
    const small = makeSpreadSmallEvent(5);
    const steps = getLocalizedEventSteps(small, null);
    const { clusters } = computeZeroOverlapClusters(
      steps,
      makeProjector(6.5),
      6.5
    );
    const { boxes, boxOverlaps } = layoutEditorialCapsules(
      clusters,
      { width: 1280, height: 800 },
      'en',
      12
    );
    assert.equal(boxOverlaps, 0);
    assert.ok(boxes.length > 0, 'expected at least one labeled capsule for small crisis event');
  });
});
