import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { computeBloomPanDelta } from '@/components/map/bloomEventGuards';
import {
  MAGNETIC_FAN_SHIFT_Y,
  ORBIT_BLOOM_BEAT_SIZE,
  STREET_BLOOM_BADGE_SIZE,
  computeMagneticFanHaloDiameter,
  computeMagneticFanOffsets,
  computeOrbitalBloomHaloDiameter,
  computeOrbitalBloomOffsets,
  computeOrbitalBloomRadius,
} from '@/components/map/newsBloomGeometry';
import {
  NEWS_BLOOM_DIM_OPACITY,
  buildColocatedMemberRepMap,
  buildNewsBloomGroups,
  buildNewsLayers,
  getNewsLayerFilters,
  prepareAdaptiveDensityNewsFeatures,
  prepareNewsPinsAndBlooms,
} from '@/components/map/layers/news';
import type {
  NewsCategory,
  NewsDaySliceFeatureCollection,
  NewsPinFeature,
} from '@/features/news';

function makePin(
  id: string,
  coords: [number, number],
  overrides: Partial<NewsPinFeature['properties']> = {}
): NewsPinFeature {
  return {
    type: 'Feature',
    id,
    geometry: { type: 'Point', coordinates: coords },
    properties: {
      id,
      pin_type: 'news',
      district_id: 'BD3026',
      upazila_id: null,
      location_precision: 'Exact',
      corroboration_index: 50,
      category: 'civic' as NewsCategory,
      is_travel_alert: false,
      event_time: '2026-12-23T10:00:00+06:00',
      event_time_epoch: 1798000000,
      headline_en: `Story ${id}`,
      headline_bn: `সংবাদ ${id}`,
      ...overrides,
    },
  };
}

function makeSlice(features: NewsPinFeature[]): NewsDaySliceFeatureCollection {
  return {
    type: 'FeatureCollection',
    metadata: {
      overlay: 'news',
      date: '2026-12-23',
      timezone: 'Asia/Dhaka',
      window_default_minutes: 60,
      decay_tail_minutes: 60,
      lookback_start_epoch: 1797950000,
    },
    features,
  };
}

describe('newsBloomGeometry', () => {
  it('computes symmetric top-weighted Magnetic Fan offsets and concentric halo diameters', () => {
    assert.equal(STREET_BLOOM_BADGE_SIZE, 32);
    assert.equal(ORBIT_BLOOM_BEAT_SIZE, 34);
    assert.deepEqual(computeMagneticFanOffsets(1), [{ x: 0, y: 0 }]);

    for (const n of [2, 3, 4, 5, 6]) {
      const offsets = computeMagneticFanOffsets(n);
      assert.equal(offsets.length, n);
      // Mirror symmetry around X = 0
      assert.equal(offsets[0].x, -offsets[n - 1].x);
      assert.equal(offsets[0].y, offsets[n - 1].y);
      // Top-weighted fan stays above the label clearance zone
      const avgY = offsets.reduce((sum, p) => sum + p.y, 0) / n;
      assert.ok(avgY < MAGNETIC_FAN_SHIFT_Y, `fan average Y (${avgY}) should sit above center`);
      // Halo diameter cleanly encloses every badge
      const haloR = computeMagneticFanHaloDiameter(n) / 2;
      for (const p of offsets) {
        const dist = Math.hypot(p.x, p.y - MAGNETIC_FAN_SHIFT_Y) + STREET_BLOOM_BADGE_SIZE / 2;
        assert.ok(dist <= haloR, `badge at (${p.x},${p.y}) exceeds haloR=${haloR}`);
      }
    }
  });

  it('computes equal-angle Orbital Bloom offsets starting at 12 oclock', () => {
    assert.deepEqual(computeOrbitalBloomOffsets(0), []);
    assert.deepEqual(computeOrbitalBloomOffsets(1), [{ x: 0, y: -computeOrbitalBloomRadius(1) }]);

    const six = computeOrbitalBloomOffsets(6);
    assert.equal(six.length, 6);
    assert.equal(six[0].x, 0);
    assert.equal(six[0].y, -computeOrbitalBloomRadius(6));
    assert.equal(six[3].x, 0);
    assert.equal(six[3].y, computeOrbitalBloomRadius(6));

    const haloR = computeOrbitalBloomHaloDiameter(6) / 2;
    for (const p of six) {
      const dist = Math.hypot(p.x, p.y) + ORBIT_BLOOM_BEAT_SIZE / 2;
      assert.ok(dist <= haloR);
    }
  });

  it('scales orbital bloom radius for beatCount > 6 while preserving radii for beatCount <= 6', () => {
    assert.equal(computeOrbitalBloomRadius(1), 38);
    assert.equal(computeOrbitalBloomRadius(2), 40);
    assert.equal(computeOrbitalBloomRadius(4), 46);
    assert.equal(computeOrbitalBloomRadius(6), 52);

    const r12 = computeOrbitalBloomRadius(12);
    assert.ok(r12 >= 82, `expected r12 >= 82, got ${r12}`);
    assert.ok(2 * r12 * Math.sin(Math.PI / 12) >= 42);
  });
});

describe('buildNewsBloomGroups & 14-layer resting model', () => {
  const mixedSlice = makeSlice([
    // Tier 1: District-wide Dhaka (3 stories, 2 beats)
    makePin('dw-1', [90.41, 23.71], { location_precision: 'District-wide', category: 'civic' }),
    makePin('dw-2', [90.41, 23.71], { location_precision: 'District-wide', category: 'civic' }),
    makePin('dw-3', [90.41, 23.71], {
      location_precision: 'District-wide',
      category: 'crime',
      is_travel_alert: true,
    }),
    // Tier 2: Single pin (Uttara)
    makePin('solo-1', [90.39, 23.87], { category: 'transport' }),
    // Tier 3a: 3 co-located street pins (Dhanmondi)
    makePin('dh-1', [90.37, 23.75], { category: 'economy' }),
    makePin('dh-2', [90.37, 23.75], { category: 'crime', is_travel_alert: true }),
    makePin('dh-3', [90.37, 23.75], { category: 'civic' }),
    // Tier 3b: 7 co-located hub pins (Mirpur)
    makePin('mp-1', [90.36, 23.81], { category: 'crime', is_travel_alert: true }),
    makePin('mp-2', [90.36, 23.81], { category: 'crime' }),
    makePin('mp-3', [90.36, 23.81], { category: 'transport' }),
    makePin('mp-4', [90.36, 23.81], { category: 'transport' }),
    makePin('mp-5', [90.36, 23.81], { category: 'civic' }),
    makePin('mp-6', [90.36, 23.81], { category: 'economy' }),
    makePin('mp-7', [90.36, 23.81], { category: 'other' }),
  ]);

  it('produces exact matching IDs and counts across resting features and bloom groups', () => {
    const resting = prepareAdaptiveDensityNewsFeatures(mixedSlice);
    const groups = buildNewsBloomGroups(mixedSlice);

    // Total resting features: 1 dc_office + 1 solo pin + 1 street_stack + 1 mini_orbit_center
    assert.equal(resting.features.length, 4);
    assert.equal(groups.size, 3);

    const dc = groups.get('dc-office:BD3026');
    assert.ok(dc);
    assert.equal(dc.kind, 'dc_orbital');
    assert.equal(dc.totalCount, 3);
    assert.equal(dc.hasTravelAlert, true);
    assert.deepEqual(
      dc.beats.map((b) => [b.category, b.count]),
      [
        ['civic', 2],
        ['crime', 1],
      ]
    );

    const street = groups.get('street-stack:dh-2');
    assert.ok(street, 'priority-sorted lead (crime + alert) must name the street stack');
    assert.equal(street.kind, 'street_fan');
    assert.equal(street.totalCount, 3);
    assert.deepEqual(
      street.stories.map((s) => s.id),
      ['dh-2', 'dh-3', 'dh-1']
    );

    const hub = Array.from(groups.values()).find((g) => g.kind === 'mini_orbital');
    assert.ok(hub);
    assert.equal(hub.totalCount, 7);
    assert.equal(hub.beats.reduce((sum, b) => sum + b.count, 0), 7);

    // Zero double-counting across resting features
    const sumColocated = resting.features.reduce(
      (sum, f) =>
        sum + Number((f.properties as unknown as Record<string, unknown>).colocated_count ?? 1),
      0
    );
    assert.equal(sumColocated, 14);

    // Rep map resolves every member ID to its resting node ID
    const repMap = buildColocatedMemberRepMap(resting);
    assert.equal(repMap.get('dw-3'), 'dc-office:BD3026');
    assert.equal(repMap.get('dh-1'), 'street-stack:dh-2');
    assert.equal(repMap.get('mp-7'), hub.id);
    assert.equal(repMap.get('solo-1'), 'solo-1');
  });

  it('excludes active bloom node and applies Soft Dim opacity when newsBloomActiveId is set', () => {
    const activeId = 'street-stack:dh-2';
    const filters = getNewsLayerFilters([], null, false, activeId);
    assert.ok(JSON.stringify(filters.streetStack).includes(`["!=",["get","id"],"${activeId}"]`));
    assert.ok(JSON.stringify(filters.dcOffice).includes(`["!=",["get","id"],"${activeId}"]`));

    const dimmedLayers = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
      newsBloomActiveId: activeId,
    });
    const exactLayer = dimmedLayers.find((l) => l.id === 'news-pins-exact');
    const stackLayer = dimmedLayers.find((l) => l.id === 'news-pins-street-stack');
    const dcLayer = dimmedLayers.find((l) => l.id === 'news-pins-dc-office');
    assert.equal(
      (exactLayer?.paint as Record<string, unknown>)?.['icon-opacity'],
      0.95 * NEWS_BLOOM_DIM_OPACITY
    );
    assert.equal(
      (stackLayer?.paint as Record<string, unknown>)?.['icon-opacity'],
      0.95 * NEWS_BLOOM_DIM_OPACITY
    );
    assert.equal(
      (dcLayer?.paint as Record<string, unknown>)?.['icon-opacity'],
      0.95 * NEWS_BLOOM_DIM_OPACITY
    );
  });

  it('prepareNewsPinsAndBlooms normalizes unknown category to "other" on pin, dc_office, street_stack, and mini_orbit_center', () => {
    const unknownSlice = makeSlice([
      // Solo pin
      makePin('solo-u', [90.2, 23.6], { category: 'sports' as NewsCategory }),
      // DC office
      makePin('dc-u1', [90.41, 23.71], {
        location_precision: 'District-wide',
        category: 'sports' as NewsCategory,
      }),
      // Street stack (2)
      makePin('st-u1', [90.37, 23.75], { category: 'sports' as NewsCategory }),
      makePin('st-u2', [90.37, 23.75], { category: 'sports' as NewsCategory }),
      // Mini-orbit center (7)
      ...Array.from({ length: 7 }, (_, i) =>
        makePin(`mo-u${i + 1}`, [90.36, 23.81], { category: 'sports' as NewsCategory })
      ),
    ]);

    const { collection, bloomGroups } = prepareNewsPinsAndBlooms(unknownSlice);
    assert.equal(collection.features.length, 4);
    assert.equal(bloomGroups.size, 3);

    for (const feature of collection.features) {
      assert.equal(
        feature.properties.category,
        'other',
        `expected ${(feature.properties as unknown as Record<string, unknown>).news_node_kind} category normalized to 'other'`
      );
    }
  });

  it('NEWS-5: exact teardrop halo translates to pin head while non-exact/group halo stays centered', () => {
    const filters = getNewsLayerFilters([], null, false);
    for (const theme of ['light', 'dark'] as const) {
      const layers = buildNewsLayers({
        theme,
        language: 'en',
        lens: 'news',
        overlays: { alerts: false, labels: 'auto' },
        hoveredDistrictCode: null,
        selectedDistrictCode: null,
      });

      const exactHalo = layers.find((l) => l.id === 'news-pins-selected-halo') as {
        filter?: unknown;
        paint?: Record<string, unknown>;
      };
      const groupHalo = layers.find((l) => l.id === 'news-pins-group-selected-halo') as {
        filter?: unknown;
        paint?: Record<string, unknown>;
      };

      assert.ok(exactHalo, 'missing news-pins-selected-halo');
      assert.ok(groupHalo, 'missing news-pins-group-selected-halo');

      assert.deepEqual(exactHalo.filter, filters.exact);
      assert.deepEqual(exactHalo.paint?.['circle-translate'], [0, -19.5]);
      assert.equal(exactHalo.paint?.['circle-translate-anchor'], 'viewport');

      const groupTranslate = groupHalo.paint?.['circle-translate'];
      assert.ok(
        groupTranslate === undefined ||
          (Array.isArray(groupTranslate) && groupTranslate[0] === 0 && groupTranslate[1] === 0),
        `group halo must not translate, got ${JSON.stringify(groupTranslate)}`
      );

      const compiledGroup = createExpression(groupHalo.filter as never, { type: 'boolean' } as never);
      assert.equal(compiledGroup.result, 'success');
      if (compiledGroup.result === 'success') {
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'Exact', colocated_count: 1, news_node_kind: 'pin' },
          } as never),
          false,
          'group halo must exclude solo Exact teardrop pin'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'Upazila', colocated_count: 1, news_node_kind: 'pin' },
          } as never),
          true,
          'group halo must include solo Upazila pin'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'District-wide', colocated_count: 1, news_node_kind: 'pin' },
          } as never),
          true,
          'group halo must include solo District-wide pin'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'Exact', colocated_count: 3, news_node_kind: 'street_stack' },
          } as never),
          true,
          'group halo must include Exact street_stack'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'District-wide', colocated_count: 5, news_node_kind: 'dc_office' },
          } as never),
          true,
          'group halo must include dc_office'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'Exact', colocated_count: 8, news_node_kind: 'mini_orbit_center' },
          } as never),
          true,
          'group halo must include mini_orbit_center'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { location_precision: 'National', colocated_count: 1, news_node_kind: 'pin' },
          } as never),
          false,
          'group halo must exclude National pins like allUnclustered'
        );
      }

      const style = {
        version: 8 as const,
        glyphs: 'https://example.com/{fontstack}/{range}.pbf',
        sources: {
          'news-pins': {
            type: 'geojson' as const,
            data: { type: 'FeatureCollection' as const, features: [] },
          },
        },
        layers,
      };
      assert.deepEqual(validateStyleMin(style as never), []);
    }
  });
});

describe('computeBloomPanDelta (NEWS-2)', () => {
  it('returns zero delta when bloom is already inside safeRect', () => {
    assert.deepEqual(
      computeBloomPanDelta(
        { x: 500, y: 400 },
        { left: 90, right: 90, top: 90, bottom: 112 },
        { left: 16, right: 1200, top: 76, bottom: 812 }
      ),
      { dx: 0, dy: 0 }
    );
  });

  it('pans down by exact overflow when bloom clips below safeRect.bottom', () => {
    assert.deepEqual(
      computeBloomPanDelta(
        { x: 500, y: 850 },
        { left: 90, right: 90, top: 90, bottom: 112 },
        { left: 16, right: 1200, top: 76, bottom: 812 }
      ),
      { dx: 0, dy: 150 }
    );
  });

  it('returns negative dx and dy when bloom clips past top-left of safeRect', () => {
    const delta = computeBloomPanDelta(
      { x: 40, y: 100 },
      { left: 80, right: 80, top: 90, bottom: 110 },
      { left: 16, right: 1200, top: 76, bottom: 812 }
    );
    assert.equal(delta.dx, -56);
    assert.equal(delta.dy, -66);
  });

  it('centers oversized bloom with finite integer deltas and no NaN', () => {
    const delta = computeBloomPanDelta(
      { x: 250, y: 400 },
      { left: 160, right: 160, top: 180, bottom: 200 },
      { left: 20, right: 260, top: 80, bottom: 300 }
    );
    assert.equal(Number.isFinite(delta.dx), true);
    assert.equal(Number.isFinite(delta.dy), true);
    assert.equal(Number.isInteger(delta.dx), true);
    assert.equal(Number.isInteger(delta.dy), true);
    assert.deepEqual(delta, { dx: 110, dy: 220 });
  });
});
