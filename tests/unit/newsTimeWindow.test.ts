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
  NEWS_SPIDER_LINES_SOURCE_ID,
  applyNewsCountsToCentroids,
  buildNewsClusterIconImageExpression,
  buildNewsLayers,
  buildNewsPinIconImageExpression,
  buildNewsPinIconSizeExpression,
  getNewsLayerFilters,
  getNewsPinOpacity,
  prepareHybridNewsFeatures,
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

  it('omits legacy density/ring layers and exposes Hybrid layers for News and Travel overlays', () => {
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
    assert.equal(byId.get('news-spider-lines')?.type, 'line');
    assert.equal((byId.get('news-spider-lines') as { source?: string })?.source, NEWS_SPIDER_LINES_SOURCE_ID);
    assert.equal(byId.get('news-clusters')?.type, 'symbol');
    assert.equal(byId.get('news-cluster-count')?.type, 'symbol');
    assert.equal(byId.get('news-pins-selected-halo')?.type, 'circle');
    assert.equal(byId.get('news-pins-district')?.type, 'symbol');
    assert.equal(byId.get('news-pins-upazila')?.type, 'symbol');
    assert.equal(byId.get('news-pins-exact')?.type, 'symbol');
    assert.equal(byId.get('news-pins-stack-badge')?.type, 'symbol');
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
      layout?: Record<string, unknown>;
    };
    const darkCluster = darkLayers.find((l) => l.id === 'news-clusters') as {
      layout?: Record<string, unknown>;
    };
    const darkCount = darkLayers.find((l) => l.id === 'news-cluster-count') as {
      paint?: Record<string, unknown>;
    };
    assert.deepEqual(
      lightCluster.layout?.['icon-image'],
      buildNewsClusterIconImageExpression('light')
    );
    assert.deepEqual(
      darkCluster.layout?.['icon-image'],
      buildNewsClusterIconImageExpression('dark')
    );
    assert.equal(darkCount.paint?.['text-color'], NEWS_PIN_PALETTE.dark.pillText);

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
    assert.ok(sizeJson.includes('"density_scale"'), 'icon-size must multiply by density_scale');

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
      'news-clusters',
      'news-pins-exact',
      'news-pins-upazila',
      'news-pins-district',
      'news-pins-stack-badge',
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

    const spiderOpacityCall = paintCalls.find(
      (c) => c[0] === 'news-spider-lines' && c[1] === 'line-opacity'
    );
    assert.ok(spiderOpacityCall, 'news-spider-lines must set line-opacity');

    const clusterTextCall = paintCalls.find(
      (c) => c[0] === 'news-cluster-count' && c[1] === 'text-color'
    );
    assert.equal(clusterTextCall?.[2], NEWS_PIN_PALETTE.dark.pillText);

    const stackTextOpacityCall = paintCalls.find(
      (c) => c[0] === 'news-pins-stack-badge' && c[1] === 'text-opacity'
    );
    assert.ok(stackTextOpacityCall, 'news-pins-stack-badge must set text-opacity');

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
          [NEWS_SPIDER_LINES_SOURCE_ID]: {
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
      const pipOffsetJson = JSON.stringify(pipOffset);
      assert.ok(
        Array.isArray(pipOffset) &&
          pipOffset[0] === 'case' &&
          pipOffsetJson.includes('"Exact"') &&
          pipOffsetJson.includes('"District-wide"'),
        'news-pins-alert-pip icon-offset must shift per stack_extra and match Exact and District-wide shapes'
      );
    }
  });

  it('configures NEWS_CLUSTER_SOURCE_OPTIONS for Hybrid Lead Icon +N stacks', () => {
    assert.equal(NEWS_CLUSTER_SOURCE_OPTIONS.clusterMaxZoom, 11);
    assert.equal(NEWS_CLUSTER_SOURCE_OPTIONS.clusterRadius, 34);
    const props = (NEWS_CLUSTER_SOURCE_OPTIONS as { clusterProperties?: Record<string, unknown> }).clusterProperties;
    assert.ok(props?.leadRank, 'clusterProperties must define leadRank');
    assert.ok(props?.sumStack, 'clusterProperties must define sumStack');
  });
});

describe('prepareHybridNewsFeatures (Option 4: Lead +N stacks, spiderfy, adaptive density)', () => {
  function makeFc(
    items: Array<{
      id: string;
      lng: number;
      lat: number;
      category?: NewsDaySliceFeatureCollection['features'][number]['properties']['category'];
      isTravelAlert?: boolean;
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
          category: item.category ?? 'civic',
          is_travel_alert: Boolean(item.isTravelAlert),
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

  it('keeps isolated and National features untouched with density_scale 1 and stack_count 1', () => {
    const fc = makeFc([
      { id: 'solo', lng: 90.41, lat: 23.81, precision: 'Exact' },
      { id: 'nat-1', lng: 90.41, lat: 23.81, precision: 'National' },
      { id: 'nat-2', lng: 90.41, lat: 23.81, precision: 'National' },
    ]);
    const { collection, spiderLines } = prepareHybridNewsFeatures(fc);
    assert.equal(spiderLines.features.length, 0);
    const solo = collection.features.find((f) => f.properties.id === 'solo')!;
    const soloProps = solo.properties as unknown as Record<string, unknown>;
    assert.deepEqual(solo.geometry.coordinates, [90.41, 23.81]);
    assert.equal(soloProps.density_scale, 1);
    assert.equal(soloProps.stack_count, 1);
    assert.equal(soloProps.stack_extra, 0);
  });

  it('collapses 4 co-located pins into 1 Lead Stack using highest-priority category without mutating input', () => {
    const fc = makeFc([
      { id: 'p-eco', lng: 90.41, lat: 23.81, category: 'economy' },
      { id: 'p-pol', lng: 90.4101, lat: 23.81, category: 'politics' },
      { id: 'p-crm', lng: 90.41, lat: 23.8101, category: 'crime', isTravelAlert: true },
      { id: 'p-edu', lng: 90.4102, lat: 23.8101, category: 'education' },
    ]);
    const { collection, spiderLines } = prepareHybridNewsFeatures(fc);
    assert.equal(collection.features.length, 1);
    assert.equal(spiderLines.features.length, 0);
    const lead = collection.features[0];
    const props = lead.properties as unknown as Record<string, unknown>;
    assert.equal(lead.properties.category, 'crime');
    assert.equal(lead.properties.is_travel_alert, true);
    assert.equal(props.stack_count, 4);
    assert.equal(props.stack_extra, 3);
    assert.ok(typeof props.stack_key === 'string' && props.stack_key.length > 0);
    // Input untouched
    assert.equal(fc.features.length, 4);
  });

  it('fans out <=6 stack stories radially with spider lines when expandedStackKey matches, and keeps >6 collapsed', () => {
    const smallFc = makeFc([
      { id: 's1', lng: 90.41, lat: 23.81, category: 'crime' },
      { id: 's2', lng: 90.41, lat: 23.81, category: 'politics' },
      { id: 's3', lng: 90.41, lat: 23.81, category: 'transport' },
      { id: 's4', lng: 90.41, lat: 23.81, category: 'economy' },
    ]);
    const collapsed = prepareHybridNewsFeatures(smallFc);
    const stackKey = String((collapsed.collection.features[0].properties as unknown as Record<string, unknown>).stack_key);

    const expanded = prepareHybridNewsFeatures(smallFc, { expandedStackKey: stackKey, zoom: 12 });
    assert.equal(expanded.collection.features.length, 4);
    assert.equal(expanded.spiderLines.features.length, 4);
    const coords = expanded.collection.features.map((f) => f.geometry.coordinates as [number, number]);
    for (let i = 0; i < coords.length; i++) {
      const p = expanded.collection.features[i].properties as unknown as Record<string, unknown>;
      assert.equal(p.is_spiderfied, true);
      for (let j = i + 1; j < coords.length; j++) {
        assert.ok(dist(coords[i], coords[j]) > 0.0005, 'spiderfied pins must separate cleanly');
      }
    }

    const largeFc = makeFc(
      Array.from({ length: 10 }, (_, idx) => ({
        id: `big-${idx}`,
        lng: 90.41,
        lat: 23.81,
        category: 'politics' as const,
      }))
    );
    const largeCollapsed = prepareHybridNewsFeatures(largeFc);
    const largeKey = String((largeCollapsed.collection.features[0].properties as unknown as Record<string, unknown>).stack_key);
    const largeTryExpand = prepareHybridNewsFeatures(largeFc, { expandedStackKey: largeKey, zoom: 12 });
    assert.equal(largeTryExpand.collection.features.length, 1);
    assert.equal(largeTryExpand.spiderLines.features.length, 0);
  });

  it('applies adaptive neighbor density_scale (0.74 for 4 nearby landmarks vs 1.0 for isolated pin)', () => {
    const fc = makeFc([
      { id: 'n1', lng: 90.38, lat: 23.75 },
      { id: 'n2', lng: 90.388, lat: 23.75 },
      { id: 'n3', lng: 90.38, lat: 23.758 },
      { id: 'n4', lng: 90.388, lat: 23.758 },
      { id: 'far', lng: 90.6, lat: 23.9 },
    ]);
    const { collection } = prepareHybridNewsFeatures(fc);
    assert.equal(collection.features.length, 5);
    const byId = new Map(
      collection.features.map((f) => [f.properties.id, f.properties as unknown as Record<string, unknown>])
    );
    assert.equal(byId.get('n1')?.density_scale, 0.74);
    assert.equal(byId.get('n2')?.density_scale, 0.74);
    assert.equal(byId.get('n3')?.density_scale, 0.74);
    assert.equal(byId.get('n4')?.density_scale, 0.74);
    assert.equal(byId.get('far')?.density_scale, 1);
  });
});
