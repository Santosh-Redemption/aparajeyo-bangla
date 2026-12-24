import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import {
  FOOD_CATEGORIES,
  type FoodCategory,
  type FoodPinFeature,
  type FoodPinsFeatureCollection,
} from '../../src/features/food';
import {
  FOOD_LAYER_IDS,
  buildFoodBloomGroups,
  buildFoodLayers,
  buildFoodPinIconImageExpression,
  buildFoodStreetStackIconImageExpression,
  getFoodLayerFilters,
  prepareAdaptiveDensityFoodFeatures,
  prepareFoodPinsAndBlooms,
} from '../../src/components/map/layers/food';
import { OVERLAY_BLOOM_DIM_OPACITY } from '../../src/components/map/layers/pinGrouping';
import {
  getFoodPinImageId,
  getFoodStreetStackImageId,
} from '../../src/components/map/foodIcons';

function makeFoodFeature(
  id: string,
  lng: number,
  lat: number,
  overrides: Partial<FoodPinFeature['properties']> = {}
): FoodPinFeature {
  return {
    type: 'Feature',
    id,
    geometry: {
      type: 'Point',
      coordinates: [lng, lat],
    },
    properties: {
      id,
      pin_type: 'food_poi',
      district_id: 'BD3026',
      upazila_id: null,
      name_en: `Place ${id}`,
      name_bn: `স্থান ${id}`,
      category: 'restaurant',
      has_video: false,
      thumbnail_url: null,
      source: 'osm',
      view_count: 10,
      rating: 4.2,
      ...overrides,
    },
  };
}

function makeFoodCollection(features: FoodPinFeature[]): FoodPinsFeatureCollection {
  return {
    type: 'FeatureCollection',
    metadata: {
      overlay: 'food',
      district_id: null,
      total_count: features.length,
      truncated: false,
      dataset_version: '2026-12-24',
      attribution_text: '© OpenStreetMap contributors',
    },
    features,
  };
}

describe('Food Direction 3 layer model & bloom grouping', () => {
  it('exposes exact 11 FOOD_LAYER_IDS with light and dark frosted clusters', () => {
    assert.deepEqual(FOOD_LAYER_IDS, [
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
    ]);

    const lightLayers = buildFoodLayers({
      theme: 'light',
      language: 'en',
      lens: 'food',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const darkLayers = buildFoodLayers({
      theme: 'dark',
      language: 'bn',
      lens: 'food',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });

    assert.deepEqual(lightLayers.map((l) => l.id), [...FOOD_LAYER_IDS]);
    assert.deepEqual(darkLayers.map((l) => l.id), [...FOOD_LAYER_IDS]);

    const lightCluster = lightLayers.find((l) => l.id === 'food-clusters') as {
      paint?: Record<string, unknown>;
    };
    const darkCluster = darkLayers.find((l) => l.id === 'food-clusters') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(lightCluster.paint?.['circle-color'], '#f8fafc');
    assert.equal(lightCluster.paint?.['circle-stroke-color'], '#1e293b');
    assert.equal(darkCluster.paint?.['circle-color'], '#161e27');
    assert.equal(darkCluster.paint?.['circle-stroke-color'], '#cbd5e1');

    const pinLayer = lightLayers.find((l) => l.id === 'food-pois-pin') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(pinLayer.layout?.['icon-anchor'], 'bottom');
  });

  it('builds complete match expressions for all 9 Food categories plus other fallback', () => {
    for (const theme of ['light', 'dark'] as const) {
      const pinExpr = buildFoodPinIconImageExpression(theme);
      assert.equal(pinExpr[0], 'match');
      assert.equal(pinExpr[pinExpr.length - 1], getFoodPinImageId('other', theme));
      for (const cat of FOOD_CATEGORIES) {
        const idx = pinExpr.indexOf(cat);
        assert.ok(idx > 0, `missing ${cat} in pin expression`);
        assert.equal(pinExpr[idx + 1], getFoodPinImageId(cat, theme));
      }

      const stackExpr = buildFoodStreetStackIconImageExpression(theme);
      assert.equal(stackExpr[0], 'match');
      assert.equal(stackExpr[stackExpr.length - 1], getFoodStreetStackImageId('other', theme));
      for (const cat of FOOD_CATEGORIES) {
        const idx = stackExpr.indexOf(cat);
        assert.ok(idx > 0, `missing ${cat} in stack expression`);
        assert.equal(stackExpr[idx + 1], getFoodStreetStackImageId(cat, theme));
      }
    }
  });

  it('groups solo (1), street stacks (2, 4), and mini-orbit hub (8) with zero double-counting and exact ID parity', () => {
    const features: FoodPinFeature[] = [
      // Solo pin (isolated far away)
      makeFoodFeature('solo-1', 90.35, 23.72, { category: 'cafe', has_video: true }),
      // Street stack N=2
      makeFoodFeature('s2-b', 90.40, 23.75, { category: 'tea_stall', has_video: false, rating: 4.9, view_count: 500 }),
      makeFoodFeature('s2-a', 90.4001, 23.7501, { category: 'street_food', has_video: true, rating: 3.5, view_count: 10 }),
      // Street stack N=4 (test full sort key: has_video desc, rating desc, view_count desc, id asc)
      makeFoodFeature('s4-4', 90.45, 23.80, { category: 'other', has_video: false, rating: 4.0, view_count: 20 }),
      makeFoodFeature('s4-3', 90.4501, 23.8001, { category: 'dessert', has_video: false, rating: 4.0, view_count: 200 }),
      makeFoodFeature('s4-2', 90.4501, 23.80, { category: 'bakery' as FoodCategory, has_video: false, rating: 4.8, view_count: 50 }),
      makeFoodFeature('s4-1', 90.45, 23.8001, { category: 'sweets_bakery', has_video: true, rating: 4.0, view_count: 1 }),
      // Mini-orbit hub N=8
      ...Array.from({ length: 8 }, (_, i) =>
        makeFoodFeature(`h8-${i + 1}`, 91.83 + i * 0.00003, 22.34, {
          district_id: 'BD2015',
          category: i % 2 === 0 ? 'restaurant' : 'fast_food',
          has_video: i === 5,
          rating: i === 5 ? 4.5 : 4.0,
          view_count: 100 + i,
        })
      ),
    ];

    const fc = makeFoodCollection(features);
    const prepared = prepareAdaptiveDensityFoodFeatures(fc);
    const groups = buildFoodBloomGroups(fc);

    assert.equal(prepared.features.length, 4);

    const totalColocated = prepared.features.reduce((sum, f) => {
      const props = f.properties as unknown as Record<string, unknown>;
      return sum + Number(props.colocated_count ?? 0);
    }, 0);
    assert.equal(totalColocated, 15);

    const solo = prepared.features.find((f) => f.id === 'solo-1');
    assert.ok(solo);
    const soloProps = solo.properties as unknown as Record<string, unknown>;
    assert.equal(soloProps.food_node_kind, 'pin');
    assert.equal(soloProps.colocated_count, 1);
    assert.equal(soloProps.density_scale, 1);
    assert.deepEqual(soloProps.colocated_member_ids, ['solo-1']);

    // Street stack N=2 lead must be s2-a (has_video: true)
    const stack2 = groups.get('street-stack:s2-a');
    assert.ok(stack2);
    assert.equal(stack2.kind, 'street_fan');
    assert.equal(stack2.totalCount, 2);
    assert.equal(stack2.hasVideo, true);
    assert.deepEqual(stack2.items.map((x) => x.id), ['s2-a', 's2-b']);
    assert.ok(prepared.features.some((f) => f.id === stack2.id));

    // Street stack N=4 sort check + unknown category normalized to 'other'
    const stack4 = groups.get('street-stack:s4-1');
    assert.ok(stack4);
    assert.equal(stack4.kind, 'street_fan');
    assert.equal(stack4.totalCount, 4);
    assert.deepEqual(stack4.items.map((x) => x.id), ['s4-1', 's4-2', 's4-3', 's4-4']);
    assert.equal(stack4.items[1].category, 'other');

    // Mini-orbit hub N=8 lead must be h8-6 (has_video: true)
    const hub8 = groups.get('mini-orbit-center:h8-6');
    assert.ok(hub8);
    assert.equal(hub8.kind, 'mini_orbital');
    assert.equal(hub8.totalCount, 8);
    assert.equal(hub8.districtId, 'BD2015');
    assert.equal(hub8.hasVideo, true);
    assert.equal(hub8.categories.reduce((acc, c) => acc + c.count, 0), 8);
    assert.ok(prepared.features.some((f) => f.id === hub8.id));

    // Exact ID parity between prepared group features and bloom groups
    const preparedGroupIds = prepared.features
      .filter((f) => (f.properties as unknown as Record<string, unknown>).food_node_kind !== 'pin')
      .map((f) => f.id)
      .sort();
    assert.deepEqual(preparedGroupIds, Array.from(groups.keys()).sort());
  });

  it('keeps distinct districts separate even when coordinates collide', () => {
    const fc = makeFoodCollection([
      makeFoodFeature('d1', 90.4, 23.7, { district_id: 'BD3026' }),
      makeFoodFeature('d2', 90.4, 23.7, { district_id: 'BD3033' }),
    ]);
    const prepared = prepareAdaptiveDensityFoodFeatures(fc);
    assert.equal(prepared.features.length, 2);
    assert.equal(buildFoodBloomGroups(fc).size, 0);
  });

  it('is idempotent and handles non-finite coords, null ratings, and unknown categories safely', () => {
    const badCoord = makeFoodFeature('bad-nan', Number.NaN, 23.7);
    const badInf = makeFoodFeature('bad-inf', 90.4, Number.POSITIVE_INFINITY);
    const unknownCat = makeFoodFeature('good-1', 90.41, 23.71, {
      category: 'alien_food' as FoodCategory,
      rating: null,
      district_id: null as unknown as string,
    });
    const peer = makeFoodFeature('good-2', 90.4101, 23.71, {
      category: 'unknown_cat' as FoodCategory,
      rating: null,
      district_id: null as unknown as string,
    });

    const fc = makeFoodCollection([badCoord, badInf, unknownCat, peer]);
    const once = prepareAdaptiveDensityFoodFeatures(fc);
    const twice = prepareAdaptiveDensityFoodFeatures(once);

    assert.deepEqual(twice, once);
    assert.equal(once.features.length, 1);
    const props = once.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(props.food_node_kind, 'street_stack');
    assert.equal(props.category, 'other');
    assert.equal(props.colocated_count, 2);
  });

  it('normalizes solo unprepared Food pins to colocated_count: 1 and consistent id/properties.id, matching prepareFoodPinsAndBlooms', () => {
    const rawSolo = makeFoodFeature('raw-solo', 90.35, 23.72, {
      colocated_count: 3,
      id: undefined as unknown as string,
    } as Partial<FoodPinFeature['properties']>);
    const fc = makeFoodCollection([
      rawSolo,
      makeFoodFeature('s-1', 90.40, 23.75, { category: 'cafe', has_video: true }),
      makeFoodFeature('s-2', 90.4001, 23.7501, { category: 'restaurant' }),
    ]);

    const prepared = prepareAdaptiveDensityFoodFeatures(fc);
    const groups = buildFoodBloomGroups(fc);
    const singlePass = prepareFoodPinsAndBlooms(fc);

    assert.deepEqual(singlePass.collection, prepared);
    assert.deepEqual(singlePass.bloomGroups, groups);

    const solo = singlePass.collection.features.find((f) => f.id === 'raw-solo');
    assert.ok(solo);
    assert.equal(solo.id, 'raw-solo');
    assert.equal(solo.properties.id, 'raw-solo');
    const soloProps = solo.properties as unknown as Record<string, unknown>;
    assert.equal(soloProps.food_node_kind, 'pin');
    assert.equal(soloProps.colocated_count, 1);
    assert.deepEqual(soloProps.colocated_member_ids, ['raw-solo']);
  });

  it('applies Soft Dim and excludes the active bloom node in filters without nested "all"', () => {
    const activeId = 'street-stack:s2-a';
    const filters = getFoodLayerFilters(activeId);

    for (const key of ['allUnclustered', 'pin', 'videoBadge', 'streetStack', 'miniOrbitCenter', 'label'] as const) {
      const f = filters[key];
      assert.equal(f[0], 'all');
      assert.notEqual(f[1], 'all', `${key} must not nest "all"`);
      const serialized = JSON.stringify(f);
      assert.ok(serialized.includes(`["!=","get","id"],"${activeId}"`) || serialized.includes(activeId));
    }

    const layers = buildFoodLayers({
      theme: 'light',
      language: 'en',
      lens: 'food',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
      foodBloomActiveId: activeId,
    });

    const clusterLayer = layers.find((l) => l.id === 'food-clusters') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(
      clusterLayer.paint?.['circle-stroke-opacity'],
      OVERLAY_BLOOM_DIM_OPACITY
    );
    assert.equal(
      clusterLayer.paint?.['circle-opacity'],
      0.92 * OVERLAY_BLOOM_DIM_OPACITY
    );

    const stackLayer = layers.find((l) => l.id === 'food-pois-street-stack') as {
      filter?: unknown[];
      paint?: Record<string, unknown>;
    };
    assert.ok(JSON.stringify(stackLayer.filter).includes(activeId));
    assert.equal(
      stackLayer.paint?.['icon-opacity'],
      0.95 * OVERLAY_BLOOM_DIM_OPACITY
    );
  });

  it('passes MapLibre validateStyleMin with zero errors for light and dark themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const foodBloomActiveId of [null, 'street-stack:s2-a'] as const) {
        const layers = buildFoodLayers({
          theme,
          language: theme === 'light' ? 'en' : 'bn',
          lens: 'food',
          overlays: { alerts: false, labels: 'auto' },
          hoveredDistrictCode: null,
          selectedDistrictCode: null,
          foodBloomActiveId,
        });

        const style = {
          version: 8 as const,
          glyphs: 'https://example.com/{fontstack}/{range}.pbf',
          sources: {
            'food-pois': {
              type: 'geojson' as const,
              data: { type: 'FeatureCollection' as const, features: [] },
            },
          },
          layers,
        };
        const errors = validateStyleMin(style as never);
        assert.deepEqual(
          errors,
          [],
          `validateStyleMin (${theme}, bloom=${foodBloomActiveId}) errors: ${errors
            .map((e) => e.message)
            .join('; ')}`
        );
      }
    }
  });

  it('FOOD-7: solo teardrop halo translates to pin head while group halo stays centered', () => {
    const filters = getFoodLayerFilters(null);
    for (const theme of ['light', 'dark'] as const) {
      const layers = buildFoodLayers({
        theme,
        language: 'en',
        lens: 'food',
        overlays: { alerts: false, labels: 'auto' },
        hoveredDistrictCode: null,
        selectedDistrictCode: null,
      });

      const soloHalo = layers.find((l) => l.id === 'food-pois-selected-halo') as {
        filter?: unknown;
        paint?: Record<string, unknown>;
      };
      const groupHalo = layers.find((l) => l.id === 'food-pois-group-selected-halo') as {
        filter?: unknown;
        paint?: Record<string, unknown>;
      };

      assert.ok(soloHalo, 'missing food-pois-selected-halo');
      assert.ok(groupHalo, 'missing food-pois-group-selected-halo');

      assert.deepEqual(soloHalo.filter, filters.pin);
      assert.deepEqual(soloHalo.paint?.['circle-translate'], [0, -19.5]);
      assert.equal(soloHalo.paint?.['circle-translate-anchor'], 'viewport');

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
            properties: { colocated_count: 1, food_node_kind: 'pin' },
          } as never),
          false,
          'group halo must exclude solo pin'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { colocated_count: 3, food_node_kind: 'street_stack' },
          } as never),
          true,
          'group halo must include street_stack'
        );
        assert.equal(
          compiledGroup.value.evaluate({ zoom: 10 }, {
            type: 1,
            properties: { colocated_count: 8, food_node_kind: 'mini_orbit_center' },
          } as never),
          true,
          'group halo must include mini_orbit_center'
        );
      }

      const style = {
        version: 8 as const,
        glyphs: 'https://example.com/{fontstack}/{range}.pbf',
        sources: {
          'food-pois': {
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
