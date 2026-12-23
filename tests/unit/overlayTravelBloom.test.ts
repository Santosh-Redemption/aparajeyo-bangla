import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import {
  TRAVEL_CATEGORIES,
  type TravelCategory,
  type TravelPinFeature,
  type TravelPinsFeatureCollection,
} from '../../src/features/travel';
import {
  TRAVEL_LAYER_IDS,
  buildTravelBloomGroups,
  buildTravelLayers,
  buildTravelPinIconImageExpression,
  buildTravelStreetStackIconImageExpression,
  getTravelLayerFilters,
  prepareAdaptiveDensityTravelFeatures,
} from '../../src/components/map/layers/travel';
import { buildNewsLayers } from '../../src/components/map/layers/news';
import {
  OVERLAY_BLOOM_DIM_OPACITY,
  buildMemberRepMap,
} from '../../src/components/map/layers/pinGrouping';
import {
  getTravelPinImageId,
  getTravelStreetStackImageId,
} from '../../src/components/map/travelIcons';
import { NEWS_PIN_PALETTE } from '../../src/components/map/newsIcons';
import type { MapLayerContext } from '../../src/components/map/layers/types';

function makeTravelPin(
  id: string,
  coords: [number, number],
  overrides: Partial<TravelPinFeature['properties']> = {}
): TravelPinFeature {
  return {
    type: 'Feature',
    id,
    geometry: {
      type: 'Point',
      coordinates: coords,
    },
    properties: {
      id,
      pin_type: 'travel_poi',
      district_id: 'BD2022',
      upazila_id: null,
      name_en: `Place ${id}`,
      name_bn: `স্থান ${id}`,
      category: 'beach_coast',
      has_video: false,
      thumbnail_url: null,
      source: 'osm',
      view_count: 100,
      rating: null,
      ...overrides,
    },
  };
}

function makeFc(features: TravelPinFeature[]): TravelPinsFeatureCollection {
  return {
    type: 'FeatureCollection',
    metadata: {
      overlay: 'travel',
      district_id: null,
      total_count: features.length,
      truncated: false,
      dataset_version: '2026-12-24',
      attribution_text: 'OSM',
    },
    features,
  };
}

function makeCtx(overrides: Partial<MapLayerContext> = {}): MapLayerContext {
  return {
    theme: 'light',
    language: 'en',
    lens: 'travel',
    overlays: { alerts: false, weather: false, labels: 'auto' },
    hoveredDistrictCode: null,
    selectedDistrictCode: null,
    ...overrides,
  };
}

describe('Travel Direction 3 10-layer WebGL model & bloom grouping', () => {
  it('exposes exact 10 TRAVEL_LAYER_IDS with frosted clusters and bottom-anchored teardrop pin', () => {
    assert.deepEqual(TRAVEL_LAYER_IDS, [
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
    ]);

    for (const theme of ['light', 'dark'] as const) {
      const layers = buildTravelLayers(makeCtx({ theme }));
      assert.deepEqual(
        layers.map((l) => l.id),
        [...TRAVEL_LAYER_IDS]
      );
      assert.ok(layers.every((l) => l.layout?.visibility === 'visible'));

      const palette = NEWS_PIN_PALETTE[theme];
      const clusters = layers.find((l) => l.id === 'travel-clusters') as {
        paint?: Record<string, unknown>;
      };
      const clusterCount = layers.find((l) => l.id === 'travel-cluster-count') as {
        paint?: Record<string, unknown>;
      };
      assert.equal(clusters.paint?.['circle-color'], palette.clusterFill);
      assert.equal(clusters.paint?.['circle-stroke-color'], palette.clusterRing);
      assert.equal(clusterCount.paint?.['text-color'], palette.clusterText);

      const pinLayer = layers.find((l) => l.id === 'travel-pois-pin') as {
        layout?: Record<string, unknown>;
      };
      assert.equal(pinLayer.layout?.['icon-anchor'], 'bottom');
      assert.deepEqual(pinLayer.layout?.['icon-offset'], [0, 9.5]);
      assert.deepEqual(
        pinLayer.layout?.['icon-image'],
        buildTravelPinIconImageExpression(theme)
      );

      const stackLayer = layers.find((l) => l.id === 'travel-pois-street-stack') as {
        layout?: Record<string, unknown>;
      };
      assert.deepEqual(
        stackLayer.layout?.['icon-image'],
        buildTravelStreetStackIconImageExpression(theme)
      );

      // Legacy layers removed
      assert.equal(layers.find((l) => l.id === 'travel-pois-circle'), undefined);
      assert.equal(layers.find((l) => l.id === 'travel-pois-glyph'), undefined);
    }

    const hiddenLayers = buildTravelLayers(makeCtx({ lens: 'news' }));
    assert.ok(hiddenLayers.every((l) => l.layout?.visibility === 'none'));
  });

  it('builds complete icon-image match expressions for all 10 Travel categories with other fallback', () => {
    for (const theme of ['light', 'dark'] as const) {
      const pinExpr = buildTravelPinIconImageExpression(theme);
      assert.equal(pinExpr[0], 'match');
      assert.deepEqual(pinExpr[1], ['get', 'category']);
      for (const cat of TRAVEL_CATEGORIES) {
        const idx = pinExpr.indexOf(cat);
        assert.ok(idx > 1, `Missing category ${cat} in pin expr`);
        assert.equal(pinExpr[idx + 1], getTravelPinImageId(cat, theme));
      }
      assert.equal(pinExpr[pinExpr.length - 1], getTravelPinImageId('other', theme));

      const stackExpr = buildTravelStreetStackIconImageExpression(theme);
      assert.equal(stackExpr[0], 'match');
      assert.deepEqual(stackExpr[1], ['get', 'category']);
      for (const cat of TRAVEL_CATEGORIES) {
        const idx = stackExpr.indexOf(cat);
        assert.ok(idx > 1, `Missing category ${cat} in stack expr`);
        assert.equal(stackExpr[idx + 1], getTravelStreetStackImageId(cat, theme));
      }
      assert.equal(stackExpr[stackExpr.length - 1], getTravelStreetStackImageId('other', theme));
    }
  });

  it('groups solo (1), street_stack (2..6), and mini_orbit_center (>6) with zero double-counting and exact ID parity', () => {
    const raw: TravelPinFeature[] = [
      // Solo pin (isolated)
      makeTravelPin('solo-1', [91.97, 21.43], { category: 'beach_coast' }),
      // Street stack N=2
      makeTravelPin('s2-b', [91.86, 24.89], { district_id: 'BD6091', category: 'hill_nature', has_video: false, view_count: 50 }),
      makeTravelPin('s2-a', [91.8601, 24.8901], { district_id: 'BD6091', category: 'river_haor', has_video: true, view_count: 10 }),
      // Street stack N=4
      makeTravelPin('s4-1', [90.41, 23.71], { district_id: 'BD3026', category: 'heritage_historical', has_video: false, rating: 4.5, view_count: 500 }),
      makeTravelPin('s4-2', [90.4101, 23.71], { district_id: 'BD3026', category: 'museum_landmark', has_video: true, rating: 4.2, view_count: 100 }),
      makeTravelPin('s4-3', [90.41, 23.7101], { district_id: 'BD3026', category: 'museum_landmark', has_video: true, rating: 4.8, view_count: 50 }),
      makeTravelPin('s4-4', [90.4101, 23.7101], { district_id: 'BD3026', category: 'park_resort', has_video: false, rating: null, view_count: 900 }),
      // Mini orbit hub N=8
      ...Array.from({ length: 8 }, (_, idx) =>
        makeTravelPin(`hub-${idx}`, [89.56 + idx * 0.00002, 22.81], {
          district_id: 'BD4047',
          category: idx < 5 ? 'forest_wildlife' : 'river_haor',
          has_video: idx === 7,
          view_count: idx * 10,
        })
      ),
    ];

    const fc = makeFc(raw);
    const prepared = prepareAdaptiveDensityTravelFeatures(fc);
    const rawGroups = buildTravelBloomGroups(fc);

    assert.equal(prepared.features.length, 4);
    assert.equal(rawGroups.size, 3);

    const totalCount = prepared.features.reduce((sum, f) => {
      const props = f.properties as unknown as Record<string, unknown>;
      return sum + Number(props.colocated_count ?? 1);
    }, 0);
    assert.equal(totalCount, 15);

    const byKind = new Map<string, TravelPinFeature[]>();
    for (const f of prepared.features) {
      const kind = String((f.properties as unknown as Record<string, unknown>).travel_node_kind);
      byKind.set(kind, [...(byKind.get(kind) ?? []), f]);
    }

    assert.equal(byKind.get('pin')?.length, 1);
    assert.equal(byKind.get('street_stack')?.length, 2);
    assert.equal(byKind.get('mini_orbit_center')?.length, 1);

    // Every non-pin feature ID matches a bloom group entry identically
    for (const f of prepared.features) {
      const props = f.properties as unknown as Record<string, unknown>;
      const kind = String(props.travel_node_kind);
      if (kind === 'pin') {
        assert.equal(props.density_scale, 1);
        continue;
      }
      const grp = rawGroups.get(f.id);
      assert.ok(grp, `Missing bloom group for feature ${f.id}`);
      assert.equal(grp.totalCount, props.colocated_count);
      assert.deepEqual(grp.memberIds, props.colocated_member_ids);
      assert.equal(grp.kind, kind === 'street_stack' ? 'street_fan' : 'mini_orbital');
    }

    // Check sorting order on N=4 stack: has_video desc, rating desc, view_count desc, id asc
    const s4Stack = byKind.get('street_stack')?.find((f) => {
      const props = f.properties as unknown as Record<string, unknown>;
      return props.colocated_count === 4;
    });
    assert.ok(s4Stack);
    const s4Group = rawGroups.get(s4Stack.id);
    assert.ok(s4Group);
    assert.deepEqual(
      s4Group.items.map((item) => item.id),
      ['s4-3', 's4-2', 's4-1', 's4-4']
    );
    assert.equal(s4Group.hasVideo, true);
    assert.equal(s4Group.labelEn, 'Dhaka');
    assert.equal(s4Group.labelBn, 'ঢাকা');
    assert.equal(s4Group.categories[0].category, 'museum_landmark');
    assert.equal(s4Group.categories[0].count, 2);

    // Check mini orbit hub N=8
    const hubFeature = byKind.get('mini_orbit_center')![0];
    const hubGroup = rawGroups.get(hubFeature.id);
    assert.ok(hubGroup);
    assert.equal(hubGroup.totalCount, 8);
    assert.equal(hubGroup.hasVideo, true);
    assert.equal(hubGroup.items[0].id, 'hub-7');
    assert.equal(hubGroup.labelEn, 'Khulna');
    assert.equal(hubGroup.categories[0].category, 'forest_wildlife');
    assert.equal(hubGroup.categories[0].count, 5);
    assert.equal(hubGroup.categories[1].category, 'river_haor');
    assert.equal(hubGroup.categories[1].count, 3);

    // Member rep map resolves collapsed members back to resting stack/hub ID
    const repMap = buildMemberRepMap(
      prepared.features.map((f) => ({
        id: f.id,
        properties: f.properties as unknown as Record<string, unknown>,
      }))
    );
    assert.equal(repMap.get('s4-4'), s4Stack.id);
    assert.equal(repMap.get('hub-0'), hubFeature.id);
    assert.equal(repMap.get('solo-1'), 'solo-1');
  });

  it('keeps distinct district_id buckets separate even at identical coordinates', () => {
    const fc = makeFc([
      makeTravelPin('d1', [90.41, 23.71], { district_id: 'BD3026' }),
      makeTravelPin('d2', [90.41, 23.71], { district_id: 'BD3033' }),
    ]);
    const prepared = prepareAdaptiveDensityTravelFeatures(fc);
    assert.equal(prepared.features.length, 2);
    for (const f of prepared.features) {
      const props = f.properties as unknown as Record<string, unknown>;
      assert.equal(props.travel_node_kind, 'pin');
      assert.equal(props.colocated_count, 1);
      // Close neighbor shrinks solo density scale
      assert.equal(props.density_scale, 0.58);
    }
  });

  it('is idempotent and handles upstream API anomalies cleanly', () => {
    const fc = makeFc([
      makeTravelPin('good-1', [91.97, 21.43], {
        category: 'nonexistent_cat' as TravelCategory,
        view_count: Number.NaN,
        rating: Number.POSITIVE_INFINITY,
      }),
      makeTravelPin('bad-nan', [Number.NaN, 21.43]),
      makeTravelPin('bad-inf', [91.97, Number.POSITIVE_INFINITY]),
      {
        ...makeTravelPin('bad-geom', [91.97, 21.43]),
        geometry: { type: 'LineString', coordinates: [] } as never,
      },
    ]);

    const once = prepareAdaptiveDensityTravelFeatures(fc);
    assert.equal(once.features.length, 1);
    const props = once.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(props.category, 'other');
    assert.equal(props.travel_node_kind, 'pin');
    assert.equal(props.colocated_count, 1);
    assert.equal(props.has_video, false);
    assert.equal(props.density_scale, 1);

    const twice = prepareAdaptiveDensityTravelFeatures(once);
    assert.deepEqual(twice, once);

    const groups = buildTravelBloomGroups(fc);
    assert.equal(groups.size, 0);
  });

  it('applies Soft Dim and active node exclusion strictly to Travel without dimming News co-render layers', () => {
    const activeId = 'travel-street-stack:s4-3';
    const filters = getTravelLayerFilters(activeId);

    for (const key of [
      'allUnclustered',
      'pin',
      'videoBadge',
      'streetStack',
      'miniOrbitCenter',
      'label',
    ] as const) {
      assert.equal(filters[key][0], 'all');
      assert.ok(
        JSON.stringify(filters[key]).includes(JSON.stringify(['!=', ['get', 'id'], activeId])),
        `Filter ${key} must exclude activeId`
      );
    }

    const baseTravel = buildTravelLayers(makeCtx({ travelBloomActiveId: null }));
    const dimTravel = buildTravelLayers(makeCtx({ travelBloomActiveId: activeId }));

    const basePin = baseTravel.find((l) => l.id === 'travel-pois-pin') as {
      paint?: Record<string, unknown>;
    };
    const dimPin = dimTravel.find((l) => l.id === 'travel-pois-pin') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(
      dimPin.paint?.['icon-opacity'],
      Number(basePin.paint?.['icon-opacity']) * OVERLAY_BLOOM_DIM_OPACITY
    );

    const baseCluster = baseTravel.find((l) => l.id === 'travel-clusters') as {
      paint?: Record<string, unknown>;
    };
    const dimCluster = dimTravel.find((l) => l.id === 'travel-clusters') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(
      dimCluster.paint?.['circle-opacity'],
      Number(baseCluster.paint?.['circle-opacity']) * OVERLAY_BLOOM_DIM_OPACITY
    );
    assert.equal(dimCluster.paint?.['circle-stroke-opacity'], OVERLAY_BLOOM_DIM_OPACITY);

    const dimStack = dimTravel.find((l) => l.id === 'travel-pois-street-stack') as {
      filter?: unknown;
    };
    assert.ok(JSON.stringify(dimStack.filter).includes(activeId));

    // Review Focus #3: buildNewsLayers must NOT be dimmed by travelBloomActiveId
    const baseNews = buildNewsLayers(
      makeCtx({ travelShowNewsAlerts: true, travelBloomActiveId: null })
    );
    const newsWithTravelBloom = buildNewsLayers(
      makeCtx({ travelShowNewsAlerts: true, travelBloomActiveId: activeId })
    );
    assert.deepEqual(newsWithTravelBloom, baseNews);
  });

  it('passes MapLibre validateStyleMin for both light and dark themes with zero errors', () => {
    for (const theme of ['light', 'dark'] as const) {
      const layers = buildTravelLayers(makeCtx({ theme }));
      const style = {
        version: 8 as const,
        glyphs: 'https://example.com/{fontstack}/{range}.pbf',
        sources: {
          'travel-pois': {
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
        `validateStyleMin (${theme}) errors: ${errors.map((e) => e.message).join('; ')}`
      );
    }
  });
});
