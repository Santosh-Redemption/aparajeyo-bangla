import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bstDateMinuteToEpoch,
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsDaySliceFeatureCollection,
} from '../../src/features/news';
import {
  NEWS_PIN_LAYER_IDS,
  applyNewsCountsToCentroids,
  buildNewsLayers,
  buildNewsPinIconImageExpression,
  buildNewsPinIconSizeExpression,
  getNewsLayerFilters,
  getNewsPinOpacity,
  spreadColocatedNewsFeatures,
} from '../../src/components/map/layers/news';
import { NEWS_CLUSTER_SOURCE_OPTIONS } from '../../src/components/map/layers/types';
import { NEWS_PIN_PALETTE } from '../../src/components/map/newsIcons';
import { syncMapLayerState } from '../../src/components/map/installMapLayers';
import { MAP_TOKENS } from '../../src/styles/mapTokens';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

const DATE = '2026-12-08';
const PREV_DATE = '2026-12-07';

function epochBst(date: string, hour: number, minute: number, second = 0): number {
  return bstDateMinuteToEpoch(date, hour * 60 + minute) + second;
}

function msBst(date: string, hour: number, minute: number): number {
  return epochBst(date, hour, minute) * 1000;
}

describe('getNewsTimeWindow cumulative day-to-time + overnight carryover', () => {
  it('shows all news of the day from 00:00 up to 22:00 (10 PM) cumulatively', () => {
    const win = getNewsTimeWindow(DATE, 22 * 60);
    assert.equal(win.startEpoch, epochBst(DATE, 0, 0));
    assert.equal(win.endEpoch, epochBst(DATE, 22, 0, 59));

    assert.equal(isEpochInNewsWindow(epochBst(DATE, 0, 0), win), true);
    assert.equal(isEpochInNewsWindow(epochBst(DATE, 9, 0), win), true);
    assert.equal(isEpochInNewsWindow(epochBst(DATE, 22, 0, 59), win), true);
    assert.equal(isEpochInNewsWindow(epochBst(DATE, 22, 1), win), false);
    assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 22, 30), win), false);
  });

  it('carries over previous day 22:00..23:59 news when scrubbed between 00:00 and 01:00 AM', () => {
    for (const minute of [0, 30, 60]) {
      const win = getNewsTimeWindow(DATE, minute);
      assert.equal(win.startEpoch, epochBst(PREV_DATE, 22, 0));
      assert.equal(win.endEpoch, bstDateMinuteToEpoch(DATE, minute) + 59);

      assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 21, 59, 59), win), false);
      assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 22, 0), win), true);
      assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 23, 30), win), true);
      assert.equal(isEpochInNewsWindow(epochBst(DATE, 0, 0), win), true);
      assert.equal(isEpochInNewsWindow(epochBst(DATE, 1, 1), win), false);
    }
    assert.equal(
      isEpochInNewsWindow(epochBst(DATE, 1, 0, 59), getNewsTimeWindow(DATE, 60)),
      true
    );
  });

  it('drops previous day news right after 01:00 AM (at 01:05)', () => {
    const win = getNewsTimeWindow(DATE, 65);
    assert.equal(win.startEpoch, epochBst(DATE, 0, 0));
    assert.equal(win.endEpoch, epochBst(DATE, 1, 5, 59));

    assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 22, 30), win), false);
    assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 23, 59, 59), win), false);
    assert.equal(isEpochInNewsWindow(epochBst(DATE, 0, 0), win), true);
    assert.equal(isEpochInNewsWindow(epochBst(DATE, 1, 5, 59), win), true);
  });

  it('handles Live / All Day mode for early morning, later in the day, and past dates', () => {
    const atMidnight30 = getNewsTimeWindow(DATE, null, msBst(DATE, 0, 30));
    assert.equal(atMidnight30.startEpoch, epochBst(PREV_DATE, 22, 0));
    assert.equal(atMidnight30.endEpoch, null);
    assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 22, 15), atMidnight30), true);

    const atOneAm = getNewsTimeWindow(DATE, null, msBst(DATE, 1, 0));
    assert.equal(atOneAm.startEpoch, epochBst(PREV_DATE, 22, 0));
    assert.equal(atOneAm.endEpoch, null);

    const atOneOhOne = getNewsTimeWindow(DATE, null, msBst(DATE, 1, 1));
    assert.equal(atOneOhOne.startEpoch, epochBst(DATE, 0, 0));
    assert.equal(atOneOhOne.endEpoch, null);
    assert.equal(isEpochInNewsWindow(epochBst(PREV_DATE, 22, 15), atOneOhOne), false);

    const atEvening = getNewsTimeWindow(DATE, null, msBst(DATE, 19, 0));
    assert.equal(atEvening.startEpoch, epochBst(DATE, 0, 0));
    assert.equal(atEvening.endEpoch, null);

    const pastDateAtZeroThirty = getNewsTimeWindow(PREV_DATE, null, msBst(DATE, 0, 30));
    assert.equal(pastDateAtZeroThirty.startEpoch, epochBst(PREV_DATE, 0, 0));
    assert.equal(pastDateAtZeroThirty.endEpoch, null);
  });
});

describe('MapLibre news layer filters, opacity, cluster visibility, and district counts', () => {
  const sampleNews: NewsDaySliceFeatureCollection = {
    type: 'FeatureCollection',
    metadata: {
      overlay: 'news',
      date: DATE,
      timezone: 'Asia/Dhaka',
      window_default_minutes: 60,
      decay_tail_minutes: 60,
      lookback_start_epoch: epochBst(PREV_DATE, 22, 0),
    },
    features: [
      {
        type: 'Feature',
        id: 'n-prev-2230',
        geometry: { type: 'Point', coordinates: [90.41, 23.81] },
        properties: {
          id: 'n-prev-2230',
          pin_type: 'news',
          district_id: 'BD3026',
          upazila_id: null,
          location_precision: 'Exact',
          corroboration_index: 90,
          category: 'civic',
          is_travel_alert: false,
          event_time: '2026-12-07T22:30:00+06:00',
          event_time_epoch: epochBst(PREV_DATE, 22, 30),
          headline_en: 'Late night update',
          headline_bn: 'রাতের খবর',
        },
      },
      {
        type: 'Feature',
        id: 'n-today-0900',
        geometry: { type: 'Point', coordinates: [90.41, 23.81] },
        properties: {
          id: 'n-today-0900',
          pin_type: 'news',
          district_id: 'BD3026',
          upazila_id: null,
          location_precision: 'Exact',
          corroboration_index: 88,
          category: 'economy',
          is_travel_alert: false,
          event_time: '2026-12-08T09:00:00+06:00',
          event_time_epoch: epochBst(DATE, 9, 0),
          headline_en: 'Morning report',
          headline_bn: 'সকালের খবর',
        },
      },
      {
        type: 'Feature',
        id: 'n-today-2130',
        geometry: { type: 'Point', coordinates: [90.41, 23.81] },
        properties: {
          id: 'n-today-2130',
          pin_type: 'news',
          district_id: 'BD3026',
          upazila_id: null,
          location_precision: 'District-wide',
          corroboration_index: 85,
          category: 'transport',
          is_travel_alert: true,
          event_time: '2026-12-08T21:30:00+06:00',
          event_time_epoch: epochBst(DATE, 21, 30),
          headline_en: 'Night traffic',
          headline_bn: 'রাতের যানজট',
        },
      },
    ],
  };

  const centroids: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [90.41, 23.81] },
        properties: { district_code: 'dhaka', newsCount: 0 },
      },
    ],
  };

  it('builds cumulative MapLibre range filters and keeps opacity constant', () => {
    const win = getNewsTimeWindow(DATE, 22 * 60);
    const filters = getNewsLayerFilters([], win);
    assert.deepEqual(filters.exact, [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['>=', ['get', 'event_time_epoch'], win.startEpoch],
      ['<=', ['get', 'event_time_epoch'], win.endEpoch],
    ]);

    const liveWin = getNewsTimeWindow(DATE, null, msBst(DATE, 19, 0));
    const liveFilters = getNewsLayerFilters([], liveWin);
    assert.deepEqual(liveFilters.exact, [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['>=', ['get', 'event_time_epoch'], liveWin.startEpoch],
    ]);

    assert.equal(getNewsPinOpacity(win, 0.95), 0.95);
    assert.equal(getNewsPinOpacity(null, 0.95), 0.95);
  });

  it('keeps news clusters visible while scrubbing and updates cumulative district counts', () => {
    const win0100 = getNewsTimeWindow(DATE, 60);
    const win0105 = getNewsTimeWindow(DATE, 65);
    const win2200 = getNewsTimeWindow(DATE, 22 * 60);

    const layers = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
      newsTimeWindow: win2200,
    });
    const clusterLayer = layers.find((l) => l.id === 'news-clusters');
    assert.equal(clusterLayer?.layout?.visibility, 'visible');

    const count0100 = applyNewsCountsToCentroids(centroids, sampleNews, win0100);
    assert.equal(count0100.features[0]?.properties?.newsCount, 1);

    const count0105 = applyNewsCountsToCentroids(centroids, sampleNews, win0105);
    assert.equal(count0105.features[0]?.properties?.newsCount, 0);

    const count2200 = applyNewsCountsToCentroids(centroids, sampleNews, win2200);
    assert.equal(count2200.features[0]?.properties?.newsCount, 2);
  });

  it('omits legacy density/ring layers and exposes 8 Broadsheet Ink layers for News and Travel overlays', () => {
    const newsLayers = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const ids = newsLayers.map((l) => l.id);
    assert.equal(ids.includes('news-density-circles'), false);
    assert.equal(ids.includes('news-pins-upazila-ring'), false);
    assert.deepEqual(ids, [...NEWS_PIN_LAYER_IDS]);

    const byId = new Map(newsLayers.map((l) => [l.id, l]));
    assert.equal(byId.get('news-clusters')?.type, 'circle');
    assert.equal(byId.get('news-cluster-count')?.type, 'symbol');
    assert.equal(byId.get('news-pins-selected-halo')?.type, 'circle');
    assert.equal(byId.get('news-pins-district')?.type, 'symbol');
    assert.equal(byId.get('news-pins-upazila')?.type, 'symbol');
    assert.equal(byId.get('news-pins-exact')?.type, 'symbol');
    assert.equal(byId.get('news-pins-alert-pip')?.type, 'symbol');
    assert.equal(byId.get('news-pins-label')?.type, 'symbol');

    // Travel overlay co-rendering ON
    const travelOn = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'travel',
      travelShowNewsAlerts: true,
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    for (const layer of travelOn) {
      assert.equal(layer.layout?.visibility, 'visible', `${layer.id} visible in travel alerts mode`);
    }
    const pipLayer = travelOn.find((l) => l.id === 'news-pins-alert-pip') as { filter?: unknown[] };
    assert.ok(
      JSON.stringify(pipLayer.filter).includes('["==",["get","is_travel_alert"],true]'),
      'news-pins-alert-pip must filter is_travel_alert === true'
    );

    // Travel overlay co-rendering OFF
    const travelOff = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'travel',
      travelShowNewsAlerts: false,
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    for (const layer of travelOff) {
      assert.equal(layer.layout?.visibility, 'none', `${layer.id} hidden when travel alerts off`);
    }
  });

  it('builds theme-reactive cluster colors, halo tokens, and icon-image fallback to other', () => {
    const exactLight = buildNewsPinIconImageExpression('Exact', 'light');
    assert.equal(exactLight[exactLight.length - 1], 'news-pin-exact-other-light');
    const upazilaDark = buildNewsPinIconImageExpression('Upazila', 'dark');
    assert.equal(upazilaDark[upazilaDark.length - 1], 'news-pin-upazila-other-dark');
    const districtLight = buildNewsPinIconImageExpression('District-wide', 'light');
    assert.equal(districtLight[districtLight.length - 1], 'news-pin-district-other-light');
    const crimeIdx = districtLight.indexOf('crime');
    assert.ok(crimeIdx >= 0, 'District-wide expression must map crime');
    assert.equal(districtLight[crimeIdx + 1], 'news-pin-district-crime-light');

    const lightLayers = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const darkLayers = buildNewsLayers({
      theme: 'dark',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const lightCluster = lightLayers.find((l) => l.id === 'news-clusters') as {
      paint?: Record<string, unknown>;
    };
    const darkCluster = darkLayers.find((l) => l.id === 'news-clusters') as {
      paint?: Record<string, unknown>;
    };
    const darkCount = darkLayers.find((l) => l.id === 'news-cluster-count') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(lightCluster.paint?.['circle-color'], NEWS_PIN_PALETTE.light.clusterFill);
    assert.equal(lightCluster.paint?.['circle-stroke-color'], NEWS_PIN_PALETTE.light.clusterRing);
    assert.equal(darkCluster.paint?.['circle-color'], NEWS_PIN_PALETTE.dark.clusterFill);
    assert.equal(darkCluster.paint?.['circle-stroke-color'], NEWS_PIN_PALETTE.dark.clusterRing);
    assert.equal(darkCount.paint?.['text-color'], NEWS_PIN_PALETTE.dark.clusterText);

    const iconSizeExpr = buildNewsPinIconSizeExpression();
    assert.equal(iconSizeExpr[0], 'interpolate');
    assert.deepEqual(iconSizeExpr[1], ['linear']);
    assert.deepEqual(iconSizeExpr[2], ['zoom']);
    const sizeJson = JSON.stringify(iconSizeExpr);
    assert.ok(sizeJson.includes('"case"'), 'icon-size must use case expressions for priority tiers');
    assert.ok(sizeJson.includes('"crime"'), 'icon-size must check crime');
    assert.ok(sizeJson.includes('"weather_disaster"'), 'icon-size must check weather_disaster');
    assert.ok(sizeJson.includes('"is_travel_alert"'), 'icon-size must check is_travel_alert');
    assert.ok(sizeJson.includes('"corroboration_index"'), 'icon-size must check corroboration_index');

    const halo = lightLayers.find((l) => l.id === 'news-pins-selected-halo') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(halo.paint?.['circle-stroke-color'], MAP_TOKENS.light.selectionRing);
    assert.equal(JSON.stringify(halo).includes('#fbbf24'), false);
  });

  it('syncMapLayerState dims symbol layers with icon-opacity and updates theme-reactive news properties', () => {
    const paintCalls: Array<[string, string, unknown]> = [];
    const layoutCalls: Array<[string, string, unknown]> = [];
    const existingLayers = new Set<string>(NEWS_PIN_LAYER_IDS);

    const mockMap = {
      getLayer: (id: string) => (existingLayers.has(id) ? { id } : undefined),
      getSource: () => undefined,
      setLayoutProperty: (id: string, prop: string, val: unknown) => {
        layoutCalls.push([id, prop, val]);
      },
      setFilter: () => {},
      setPaintProperty: (id: string, prop: string, val: unknown) => {
        paintCalls.push([id, prop, val]);
      },
      hasImage: () => true,
      addImage: () => {},
    };

    syncMapLayerState(mockMap as never, {
      theme: 'dark',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
      developingEventActive: true,
    });

    const symbolIds = [
      'news-pins-exact',
      'news-pins-upazila',
      'news-pins-district',
      'news-pins-alert-pip',
    ];
    for (const id of symbolIds) {
      const opacityCall = paintCalls.find((c) => c[0] === id && c[1] === 'icon-opacity');
      assert.ok(opacityCall, `${id} must set icon-opacity`);
      assert.ok(Math.abs(Number(opacityCall[2]) - 0.19) < 0.001, `${id} icon-opacity ~0.19`);
      const circleOpacityCall = paintCalls.find(
        (c) => c[0] === id && (c[1] === 'circle-opacity' || c[1] === 'circle-stroke-opacity')
      );
      assert.equal(circleOpacityCall, undefined, `${id} must not set circle-opacity`);
    }

    const clusterColorCall = paintCalls.find(
      (c) => c[0] === 'news-clusters' && c[1] === 'circle-color'
    );
    assert.equal(clusterColorCall?.[2], NEWS_PIN_PALETTE.dark.clusterFill);

    const clusterRingCall = paintCalls.find(
      (c) => c[0] === 'news-clusters' && c[1] === 'circle-stroke-color'
    );
    assert.equal(clusterRingCall?.[2], NEWS_PIN_PALETTE.dark.clusterRing);

    const clusterTextCall = paintCalls.find(
      (c) => c[0] === 'news-cluster-count' && c[1] === 'text-color'
    );
    assert.equal(clusterTextCall?.[2], NEWS_PIN_PALETTE.dark.clusterText);

    const pipIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-alert-pip' && c[1] === 'icon-image'
    );
    assert.equal(pipIconCall?.[2], 'news-alert-pip-dark');

    const distIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-district' && c[1] === 'icon-image'
    );
    assert.ok(
      Array.isArray(distIconCall?.[2]) &&
        distIconCall[2][0] === 'match' &&
        distIconCall[2][distIconCall[2].length - 1] === 'news-pin-district-other-dark',
      'news-pins-district icon-image must be category match expression with dark other fallback'
    );
  });

  it('passes MapLibre validateStyleMin with zero errors and flat alertPip filter', () => {
    const filters = getNewsLayerFilters([], null, false);
    assert.equal(filters.alertPip[0], 'all');
    assert.notEqual(filters.alertPip[1], 'all', 'alertPip filter must not nest "all"');

    const travelFilters = getNewsLayerFilters([], null, true);
    assert.equal(travelFilters.alertPip[0], 'all');
    assert.notEqual(travelFilters.alertPip[1], 'all', 'travel alertPip filter must not nest "all"');

    for (const theme of ['light', 'dark'] as const) {
      const layers = buildNewsLayers({
        theme,
        language: 'en',
        lens: 'news',
        overlays: { alerts: false, labels: 'auto' },
        hoveredDistrictCode: null,
        selectedDistrictCode: null,
      });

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
      const errors = validateStyleMin(style as never);
      assert.deepEqual(
        errors,
        [],
        `validateStyleMin (${theme}) errors: ${errors.map((e) => e.message).join('; ')}`
      );

      const pipLayer = layers.find((l) => l.id === 'news-pins-alert-pip') as {
        layout?: Record<string, unknown>;
      };
      const pipOffset = pipLayer.layout?.['icon-offset'];
      assert.ok(
        Array.isArray(pipOffset) &&
          pipOffset[0] === 'match' &&
          pipOffset.includes('Exact') &&
          pipOffset.includes('District-wide'),
        'news-pins-alert-pip icon-offset must match Exact and District-wide pin shapes explicitly'
      );
    }
  });

  it('extends NEWS_CLUSTER_SOURCE_OPTIONS through city zooms (z15, radius 48)', () => {
    assert.equal(NEWS_CLUSTER_SOURCE_OPTIONS.clusterMaxZoom, 15);
    assert.equal(NEWS_CLUSTER_SOURCE_OPTIONS.clusterRadius, 48);
  });
});

describe('spreadColocatedNewsFeatures deterministic micro-spiral spreading', () => {
  function makeFc(
    items: Array<{
      id: string;
      lng: number;
      lat: number;
      precision?: 'Exact' | 'Upazila' | 'District-wide' | 'National';
    }>
  ): NewsDaySliceFeatureCollection {
    return {
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date: DATE,
        timezone: 'Asia/Dhaka',
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: epochBst(PREV_DATE, 22, 0),
      },
      features: items.map((item) => ({
        type: 'Feature',
        id: item.id,
        geometry: { type: 'Point', coordinates: [item.lng, item.lat] },
        properties: {
          id: item.id,
          pin_type: 'news',
          district_id: 'BD3026',
          upazila_id: null,
          location_precision: (item.precision ??
            'Upazila') as NewsDaySliceFeatureCollection['features'][number]['properties']['location_precision'],
          corroboration_index: 60,
          category: 'civic',
          is_travel_alert: false,
          event_time: '2026-12-08T10:00:00+06:00',
          event_time_epoch: epochBst(DATE, 10, 0),
          headline_en: `Headline ${item.id}`,
          headline_bn: `শিরোনাম ${item.id}`,
        },
      })),
    };
  }

  function dist(a: [number, number], b: [number, number]): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  it('keeps unique-coordinate and National features completely untouched', () => {
    const fc = makeFc([
      { id: 'solo', lng: 90.41, lat: 23.81, precision: 'Exact' },
      { id: 'nat-1', lng: 90.41, lat: 23.81, precision: 'National' },
      { id: 'nat-2', lng: 90.41, lat: 23.81, precision: 'National' },
    ]);
    const out = spreadColocatedNewsFeatures(fc);
    for (const f of out.features) {
      assert.deepEqual(f.geometry.coordinates, [90.41, 23.81]);
    }
  });

  it('separates 2 co-located pins symmetrically and deterministically regardless of input order', () => {
    const fcA = makeFc([
      { id: 'b', lng: 90.41, lat: 23.81 },
      { id: 'a', lng: 90.41, lat: 23.81 },
    ]);
    const fcB = makeFc([
      { id: 'a', lng: 90.41, lat: 23.81 },
      { id: 'b', lng: 90.41, lat: 23.81 },
    ]);
    const outA = spreadColocatedNewsFeatures(fcA);
    const outB = spreadColocatedNewsFeatures(fcB);
    const coordsById = (fc: NewsDaySliceFeatureCollection) =>
      new Map(fc.features.map((f) => [f.properties.id, f.geometry.coordinates as [number, number]]));
    const mapA = coordsById(outA);
    const mapB = coordsById(outB);
    assert.deepEqual(mapA.get('a'), mapB.get('a'));
    assert.deepEqual(mapA.get('b'), mapB.get('b'));
    assert.ok(dist(mapA.get('a')!, mapA.get('b')!) >= 0.0015, '2 pins must be >= 0.0015 deg apart');
    // Original input is never mutated
    assert.deepEqual(fcA.features[0].geometry.coordinates, [90.41, 23.81]);
    assert.deepEqual(fcA.features[1].geometry.coordinates, [90.41, 23.81]);
  });

  it('fans out 6 co-located pins with clean pairwise spacing inside the same neighborhood and is idempotent', () => {
    const origin: [number, number] = [90.41, 23.81];
    const fc = makeFc(
      ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => ({ id, lng: origin[0], lat: origin[1] }))
    );
    const once = spreadColocatedNewsFeatures(fc);
    const coords = once.features.map((f) => f.geometry.coordinates as [number, number]);
    for (let i = 0; i < coords.length; i++) {
      const disp = dist(coords[i], origin);
      assert.ok(disp <= 0.0035, `pin ${i} displaced ${disp} > 0.0035`);
      for (let j = i + 1; j < coords.length; j++) {
        const gap = dist(coords[i], coords[j]);
        assert.ok(gap >= 0.001, `pins ${i} and ${j} gap ${gap} < 0.0010`);
      }
    }

    const twice = spreadColocatedNewsFeatures(once);
    assert.deepEqual(
      twice.features.map((f) => f.geometry.coordinates),
      once.features.map((f) => f.geometry.coordinates)
    );
  });
});
