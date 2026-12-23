import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bstDateMinuteToEpoch,
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsDaySliceFeatureCollection,
  type NewsPinFeature,
} from '../../src/features/news';
import {
  filterDistrictLiveNews,
  filterNewsByNormalizedCategory,
  formatColocatedBannerText,
  normalizeNewsCategoryCounts,
} from '../../src/components/drawer/NewsAggregatorTab';
import {
  NEWS_PIN_LAYER_IDS,
  applyNewsCountsToCentroids,
  applyNewsCountsToDistricts,
  buildColocatedMemberRepMap,
  buildNewsLayers,
  buildNewsPinIconImageExpression,
  buildNewsPinIconSizeExpression,
  getNewsLayerFilters,
  getNewsPinOpacity,
  prepareAdaptiveDensityNewsFeatures,
} from '../../src/components/map/layers/news';
import { NEWS_CLUSTER_SOURCE_OPTIONS } from '../../src/components/map/layers/types';
import {
  NEWS_PIN_PALETTE,
  getNewsDcOfficeImageId,
  getNewsOrbitBadgeImageId,
} from '../../src/components/map/newsIcons';
import {
  buildTransformedStyle,
  CUSTOM_MAP_LAYER_IDS,
  syncMapLayerState,
} from '../../src/components/map/installMapLayers';
import { buildAllMapLayers } from '../../src/components/map/layers';
import { MAP_TOKENS } from '../../src/styles/mapTokens';
import {
  createExpression,
  validateStyleMin,
} from '@maplibre/maplibre-gl-style-spec';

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
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
      ['>=', ['get', 'event_time_epoch'], win.startEpoch],
      ['<=', ['get', 'event_time_epoch'], win.endEpoch],
    ]);

    const liveWin = getNewsTimeWindow(DATE, null, msBst(DATE, 19, 0));
    const liveFilters = getNewsLayerFilters([], liveWin);
    assert.deepEqual(liveFilters.exact, [
      'all',
      ['!', ['has', 'point_count']],
      ['==', ['get', 'location_precision'], 'Exact'],
      ['==', ['coalesce', ['get', 'colocated_count'], 1], 1],
      ['==', ['coalesce', ['get', 'news_node_kind'], 'pin'], 'pin'],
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

  it('omits legacy density/ring/colocated layers and exposes all 17 3-tier adaptive layers in canonical z-order', () => {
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
    assert.equal(ids.includes('news-pins-colocated'), false);
    assert.equal(ids.includes('news-pins-colocated-count'), false);
    assert.equal(ids.includes('news-pins-colocated-alert-pip'), false);
    assert.deepEqual(ids, [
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
    ]);
    assert.deepEqual(ids, [...NEWS_PIN_LAYER_IDS]);

    const byId = new Map(newsLayers.map((l) => [l.id, l]));
    assert.equal(byId.get('news-clusters')?.type, 'circle');
    assert.equal(byId.get('news-cluster-count')?.type, 'symbol');
    assert.equal(byId.get('news-pins-spread-halo')?.type, 'circle');
    assert.equal(byId.get('news-pins-orbit-ring')?.type, 'circle');
    assert.equal(byId.get('news-pins-selected-halo')?.type, 'circle');
    assert.equal(byId.get('news-pins-district')?.type, 'symbol');
    assert.equal(byId.get('news-pins-upazila')?.type, 'symbol');
    assert.equal(byId.get('news-pins-exact')?.type, 'symbol');
    assert.equal(byId.get('news-pins-alert-pip')?.type, 'symbol');
    assert.equal(byId.get('news-pins-orbit-beat')?.type, 'symbol');
    assert.equal(byId.get('news-pins-orbit-count')?.type, 'symbol');
    assert.equal(byId.get('news-pins-orbit-alert-pip')?.type, 'symbol');
    assert.equal(byId.get('news-pins-mini-orbit-center')?.type, 'circle');
    assert.equal(byId.get('news-pins-mini-orbit-center-count')?.type, 'symbol');
    assert.equal(byId.get('news-pins-dc-office')?.type, 'symbol');
    assert.equal(byId.get('news-pins-dc-office-count')?.type, 'symbol');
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
    assert.ok(sizeJson.includes('"density_scale"'), 'icon-size must multiply by density_scale');

    const halo = lightLayers.find((l) => l.id === 'news-pins-selected-halo') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(halo.paint?.['circle-stroke-color'], MAP_TOKENS.light.selectionRing);
    assert.equal(JSON.stringify(halo).includes('#fbbf24'), false);
  });

  it('syncMapLayerState updates filters, icons, bilingual DC label, theme paint, and dim opacity on all 17 layers', () => {
    const paintCalls: Array<[string, string, unknown]> = [];
    const layoutCalls: Array<[string, string, unknown]> = [];
    const filterCalls: Array<[string, unknown]> = [];
    const existingLayers = new Set<string>(NEWS_PIN_LAYER_IDS);

    const mockMap = {
      getLayer: (id: string) => (existingLayers.has(id) ? { id } : undefined),
      getSource: () => undefined,
      setLayoutProperty: (id: string, prop: string, val: unknown) => {
        layoutCalls.push([id, prop, val]);
      },
      setFilter: (id: string, val: unknown) => {
        filterCalls.push([id, val]);
      },
      setPaintProperty: (id: string, prop: string, val: unknown) => {
        paintCalls.push([id, prop, val]);
      },
      hasImage: () => true,
      addImage: () => {},
    };

    syncMapLayerState(mockMap as never, {
      theme: 'dark',
      language: 'bn',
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
      'news-pins-orbit-beat',
      'news-pins-orbit-count',
      'news-pins-orbit-alert-pip',
      'news-pins-dc-office',
      'news-pins-dc-office-count',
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

    const filteredLayerIds = [
      'news-pins-spread-halo',
      'news-pins-orbit-ring',
      'news-pins-selected-halo',
      'news-pins-exact',
      'news-pins-upazila',
      'news-pins-district',
      'news-pins-alert-pip',
      'news-pins-orbit-beat',
      'news-pins-orbit-count',
      'news-pins-orbit-alert-pip',
      'news-pins-mini-orbit-center',
      'news-pins-mini-orbit-center-count',
      'news-pins-dc-office',
      'news-pins-dc-office-count',
      'news-pins-label',
    ];
    for (const id of filteredLayerIds) {
      assert.ok(
        filterCalls.some((c) => c[0] === id),
        `${id} must sync filter in syncMapLayerState`
      );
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

    const spreadHaloOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-spread-halo' && c[1] === 'circle-opacity'
    );
    assert.ok(spreadHaloOpacity && Math.abs(Number(spreadHaloOpacity[2]) - 0.2) < 0.001);

    const orbitRingOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-orbit-ring' && c[1] === 'circle-stroke-opacity'
    );
    assert.ok(orbitRingOpacity && Math.abs(Number(orbitRingOpacity[2]) - 0.2) < 0.001);

    const miniCenterRingCall = paintCalls.find(
      (c) => c[0] === 'news-pins-mini-orbit-center' && c[1] === 'circle-stroke-color'
    );
    assert.ok(
      miniCenterRingCall && JSON.stringify(miniCenterRingCall[2]).includes(NEWS_PIN_PALETTE.dark.alertPip),
      'mini orbit center ring must highlight travel alert'
    );

    const miniCenterTextOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-mini-orbit-center-count' && c[1] === 'text-opacity'
    );
    assert.ok(miniCenterTextOpacity && Math.abs(Number(miniCenterTextOpacity[2]) - 0.2) < 0.001);

    const orbitCountTextOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-orbit-count' && c[1] === 'text-opacity'
    );
    assert.ok(orbitCountTextOpacity && Math.abs(Number(orbitCountTextOpacity[2]) - 0.19) < 0.001);

    const dcCountTextOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-dc-office-count' && c[1] === 'text-opacity'
    );
    assert.ok(dcCountTextOpacity && Math.abs(Number(dcCountTextOpacity[2]) - 0.19) < 0.001);

    const pipIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-alert-pip' && c[1] === 'icon-image'
    );
    assert.equal(pipIconCall?.[2], 'news-alert-pip-dark');

    const orbitPipIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-orbit-alert-pip' && c[1] === 'icon-image'
    );
    assert.equal(orbitPipIconCall?.[2], 'news-alert-pip-dark');

    const dcIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-dc-office' && c[1] === 'icon-image'
    );
    assert.equal(dcIconCall?.[2], getNewsDcOfficeImageId('dark'));

    const dcLabelCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-dc-office' && c[1] === 'text-field'
    );
    assert.deepEqual(dcLabelCall?.[2], [
      'coalesce',
      ['get', 'dc_label_bn'],
      ['get', 'dc_label_en'],
      '',
    ]);

    const orbitCountBadgeCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-orbit-count' && c[1] === 'icon-image'
    );
    assert.equal(orbitCountBadgeCall?.[2], getNewsOrbitBadgeImageId('dark'));

    const dcCountBadgeCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-dc-office-count' && c[1] === 'icon-image'
    );
    assert.equal(dcCountBadgeCall?.[2], getNewsOrbitBadgeImageId('dark'));

    const orbitBeatIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-orbit-beat' && c[1] === 'icon-image'
    );
    assert.ok(
      Array.isArray(orbitBeatIconCall?.[2]) &&
        orbitBeatIconCall[2][0] === 'match' &&
        orbitBeatIconCall[2][orbitBeatIconCall[2].length - 1] === 'news-pin-district-other-dark',
      'news-pins-orbit-beat icon-image must be District-wide category match expression'
    );

    const distIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-district' && c[1] === 'icon-image'
    );
    assert.ok(
      Array.isArray(distIconCall?.[2]) &&
        distIconCall[2][0] === 'match' &&
        distIconCall[2][distIconCall[2].length - 1] === 'news-pin-district-other-dark',
      'news-pins-district icon-image must be category match expression with dark other fallback'
    );

    // Also verify EN label switch
    layoutCalls.length = 0;
    syncMapLayerState(mockMap as never, {
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const dcLabelEnCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-dc-office' && c[1] === 'text-field'
    );
    assert.deepEqual(dcLabelEnCall?.[2], [
      'coalesce',
      ['get', 'dc_label_en'],
      ['get', 'dc_label_bn'],
      '',
    ]);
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
      const pipOffset = pipLayer.layout?.['icon-offset'] as unknown[];
      assert.equal(pipOffset[0], 'match');
      assert.deepEqual(pipOffset[1], ['get', 'offset_key']);
      assert.equal(
        JSON.stringify(pipOffset).includes('["array","number",2'),
        false,
        'news-pins-alert-pip icon-offset must not read array properties directly'
      );
      assert.deepEqual(pipOffset[pipOffset.length - 1], [
        'match',
        ['get', 'location_precision'],
        'Exact',
        ['literal', [10.5, -29.5]],
        'District-wide',
        ['literal', [10, -10]],
        ['literal', [12.5, -12.5]],
      ]);
    }
  });

  it('aligns data-driven primitive-key offsets, teardrop anchor, label filter, alert pip scale, orbit layers, cluster sizing, and halo scale', () => {
    const layers = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const byId = new Map(layers.map((l) => [l.id, l]));
    assert.deepEqual(
      layers.map((l) => l.id),
      [...NEWS_PIN_LAYER_IDS]
    );

    const exact = byId.get('news-pins-exact') as { layout?: Record<string, unknown> };
    assert.equal(exact.layout?.['icon-anchor'], 'bottom');
    const exactOffset = exact.layout?.['icon-offset'] as unknown[];
    assert.equal(exactOffset[0], 'match');
    assert.deepEqual(exactOffset[1], ['get', 'offset_key']);
    assert.deepEqual(exactOffset[exactOffset.length - 1], ['literal', [0, 9.5]]);

    const upazila = byId.get('news-pins-upazila') as { layout?: Record<string, unknown> };
    const upazilaOffset = upazila.layout?.['icon-offset'] as unknown[];
    assert.equal(upazilaOffset[0], 'match');
    assert.deepEqual(upazilaOffset[1], ['get', 'offset_key']);
    assert.deepEqual(upazilaOffset[upazilaOffset.length - 1], ['literal', [0, 0]]);

    const label = byId.get('news-pins-label') as {
      filter?: unknown[];
      layout?: Record<string, unknown>;
    };
    assert.deepEqual(label.layout?.['text-offset'], [
      'match',
      ['get', 'location_precision'],
      'Exact',
      ['literal', [0, 0.55]],
      ['literal', [0, 1.85]],
    ]);
    assert.ok(
      JSON.stringify(label.filter).includes('["==",["coalesce",["get","spread_group_size"],1],1]'),
      'news-pins-label must filter to spread_group_size === 1'
    );

    const pip = byId.get('news-pins-alert-pip') as { layout?: Record<string, unknown> };
    assert.deepEqual(pip.layout?.['icon-size'], [
      'interpolate',
      ['linear'],
      ['zoom'],
      6,
      ['*', 0.96, ['coalesce', ['get', 'density_scale'], 1]],
      10,
      ['*', 1.06, ['coalesce', ['get', 'density_scale'], 1]],
      14,
      ['*', 1.24, ['coalesce', ['get', 'density_scale'], 1]],
    ]);
    const pipOffset = pip.layout?.['icon-offset'] as unknown[];
    assert.equal(pipOffset[0], 'match');
    assert.deepEqual(pipOffset[1], ['get', 'offset_key']);
    assert.deepEqual(pipOffset[pipOffset.length - 1], [
      'match',
      ['get', 'location_precision'],
      'Exact',
      ['literal', [10.5, -29.5]],
      'District-wide',
      ['literal', [10, -10]],
      ['literal', [12.5, -12.5]],
    ]);

    const orbitBeat = byId.get('news-pins-orbit-beat') as {
      filter?: unknown[];
      layout?: Record<string, unknown>;
    };
    const orbitBeatOffset = orbitBeat.layout?.['icon-offset'] as unknown[];
    assert.equal(orbitBeatOffset[0], 'match');
    assert.deepEqual(orbitBeatOffset[1], ['get', 'orbit_offset_key']);
    assert.deepEqual(orbitBeatOffset[orbitBeatOffset.length - 1], ['literal', [0, 0]]);
    assert.equal(orbitBeat.layout?.['icon-allow-overlap'], true);
    assert.ok(
      JSON.stringify(orbitBeat.filter).includes('dc_orbit_beat') &&
        JSON.stringify(orbitBeat.filter).includes('mini_orbit_beat')
    );

    const orbitCount = byId.get('news-pins-orbit-count') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(orbitCount.layout?.['icon-image'], getNewsOrbitBadgeImageId('light'));
    assert.equal(orbitCount.layout?.['icon-allow-overlap'], true);
    assert.equal(orbitCount.layout?.['text-allow-overlap'], true);
    const orbitBadgeOffset = orbitCount.layout?.['icon-offset'] as unknown[];
    assert.equal(orbitBadgeOffset[0], 'match');
    assert.deepEqual(orbitBadgeOffset[1], ['get', 'orbit_offset_key']);
    assert.deepEqual(orbitBadgeOffset[orbitBadgeOffset.length - 1], ['literal', [11, -11]]);
    const orbitTextOffset = orbitCount.layout?.['text-offset'] as unknown[];
    assert.equal(orbitTextOffset[0], 'match');
    assert.deepEqual(orbitTextOffset[1], ['get', 'orbit_offset_key']);
    assert.deepEqual(orbitTextOffset[orbitTextOffset.length - 1], ['literal', [1.15, -1.15]]);

    const orbitPip = byId.get('news-pins-orbit-alert-pip') as {
      type?: string;
      filter?: unknown[];
      layout?: Record<string, unknown>;
    };
    assert.equal(orbitPip?.type, 'symbol');
    assert.ok(
      JSON.stringify(orbitPip?.filter).includes('["==",["get","has_travel_alert"],true]'),
      'news-pins-orbit-alert-pip must filter has_travel_alert === true'
    );
    assert.equal(orbitPip?.layout?.['icon-allow-overlap'], true);
    assert.equal(orbitPip?.layout?.['icon-ignore-placement'], true);
    const orbitAlertOffset = orbitPip?.layout?.['icon-offset'] as unknown[];
    assert.equal(orbitAlertOffset[0], 'match');
    assert.deepEqual(orbitAlertOffset[1], ['get', 'orbit_offset_key']);
    assert.deepEqual(orbitAlertOffset[orbitAlertOffset.length - 1], ['literal', [-10, -10]]);

    // Ensure no layer reads array offset properties directly (MapLibre 6.23.1 overzoom string bug)
    for (const [id, expr] of [
      ['news-pins-exact.icon-offset', exactOffset],
      ['news-pins-upazila.icon-offset', upazilaOffset],
      ['news-pins-alert-pip.icon-offset', pipOffset],
      ['news-pins-orbit-beat.icon-offset', orbitBeatOffset],
      ['news-pins-orbit-count.icon-offset', orbitBadgeOffset],
      ['news-pins-orbit-count.text-offset', orbitTextOffset],
      ['news-pins-orbit-alert-pip.icon-offset', orbitAlertOffset],
    ] as const) {
      assert.equal(
        JSON.stringify(expr).includes('["array","number",2'),
        false,
        `${id} must not use ["array","number",2,...]`
      );
      const compiled = createExpression(expr, `layers[0].layout.${id.split('.')[1]}`);
      assert.equal(compiled.result, 'success', `${id} must compile cleanly`);
    }

    // Verify exact evaluation + zero warnings even if legacy array fields are serialized as strings
    const warnCalls: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnCalls.push(args.map(String).join(' '));
    };
    try {
      const evalOffset = (expr: unknown[], rk: string, props: Record<string, unknown>) => {
        const compiled = createExpression(expr, rk);
        assert.equal(compiled.result, 'success');
        if (compiled.result !== 'success') throw new Error('compile failed');
        return compiled.value.evaluate(
          { zoom: 15.5 },
          { type: 1, geometry: [], properties: props }
        );
      };

      assert.deepEqual(
        evalOffset(orbitBeatOffset, 'layers[0].layout.icon-offset', {
          orbit_offset_key: 'dc:1:0',
          orbit_icon_offset: '[47.05,-7.05]',
        }),
        [40 / 0.85, -6 / 0.85]
      );
      assert.deepEqual(
        evalOffset(orbitBeatOffset, 'layers[0].layout.icon-offset', {
          orbit_offset_key: 'dc:4:0',
          orbit_icon_offset: '[0,-54.1]',
        }),
        [0, -46 / 0.85]
      );
      assert.deepEqual(
        evalOffset(orbitBeatOffset, 'layers[0].layout.icon-offset', {
          orbit_offset_key: 'mini:4:2',
          orbit_icon_offset: 'bad-string',
        }),
        [0, 34 / 0.78]
      );
      assert.deepEqual(
        evalOffset(orbitBeatOffset, 'layers[0].layout.icon-offset', {
          orbit_icon_offset: '[0,-54]',
        }),
        [0, 0]
      );
      assert.deepEqual(
        evalOffset(exactOffset, 'layers[0].layout.icon-offset', {
          offset_key: 'exact:3:0',
          icon_offset: '[0,9]',
        }),
        [0, 9]
      );
      assert.deepEqual(
        evalOffset(pipOffset, 'layers[0].layout.icon-offset', {
          offset_key: 'exact:3:0',
          alert_pip_offset: '[10.5,-30]',
          location_precision: 'Exact',
        }),
        [10.5, -30]
      );
    } finally {
      console.warn = origWarn;
    }
    assert.deepEqual(warnCalls, [], `expected zero warnings, got: ${warnCalls.join('; ')}`);

    const dcOffice = byId.get('news-pins-dc-office') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(dcOffice.layout?.['icon-image'], getNewsDcOfficeImageId('light'));
    assert.equal(dcOffice.layout?.['icon-allow-overlap'], true);
    assert.deepEqual(dcOffice.layout?.['text-offset'], [
      'case',
      ['>', ['coalesce', ['get', 'orbit_ring_radius'], 0], 0],
      ['literal', [0, 8.2]],
      ['literal', [0, 2.6]],
    ]);
    const dcTextOffsetCompiled = createExpression(
      dcOffice.layout?.['text-offset'],
      'layers[0].layout.text-offset'
    );
    assert.equal(dcTextOffsetCompiled.result, 'success');
    if (dcTextOffsetCompiled.result === 'success') {
      assert.deepEqual(
        dcTextOffsetCompiled.value.evaluate(
          { zoom: 14 },
          { type: 1, geometry: [], properties: { orbit_ring_radius: 46 } }
        ),
        [0, 8.2]
      );
      assert.deepEqual(
        dcTextOffsetCompiled.value.evaluate(
          { zoom: 14 },
          { type: 1, geometry: [], properties: { orbit_ring_radius: 0 } }
        ),
        [0, 2.6]
      );
      assert.deepEqual(
        dcTextOffsetCompiled.value.evaluate(
          { zoom: 14 },
          { type: 1, geometry: [], properties: {} }
        ),
        [0, 2.6]
      );
    }
    assert.deepEqual(dcOffice.layout?.['text-field'], [
      'coalesce',
      ['get', 'dc_label_en'],
      ['get', 'dc_label_bn'],
      '',
    ]);

    const dcOfficeCount = byId.get('news-pins-dc-office-count') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(dcOfficeCount.layout?.['icon-image'], getNewsOrbitBadgeImageId('light'));
    assert.equal(dcOfficeCount.layout?.['text-allow-overlap'], true);

    const spreadHalo = byId.get('news-pins-spread-halo') as {
      filter?: unknown[];
      paint?: Record<string, unknown>;
    };
    assert.deepEqual(spreadHalo.paint?.['circle-radius'], [
      'coalesce',
      ['get', 'spread_halo_radius'],
      0,
    ]);
    assert.ok(
      JSON.stringify(spreadHalo.filter).includes(
        '[">",["coalesce",["get","spread_halo_radius"],0],0]'
      )
    );

    const orbitRing = byId.get('news-pins-orbit-ring') as {
      filter?: unknown[];
      paint?: Record<string, unknown>;
    };
    assert.deepEqual(orbitRing.paint?.['circle-radius'], [
      'coalesce',
      ['get', 'orbit_ring_radius'],
      0,
    ]);
    assert.ok(
      JSON.stringify(orbitRing.filter).includes(
        '[">",["coalesce",["get","orbit_ring_radius"],0],0]'
      )
    );

    for (const pinId of ['news-pins-district', 'news-pins-upazila', 'news-pins-exact']) {
      const pinLayer = byId.get(pinId) as { layout?: Record<string, unknown> };
      const sortKey = pinLayer.layout?.['symbol-sort-key'];
      assert.ok(Array.isArray(sortKey), `${pinId} must set symbol-sort-key expression`);
      const compiled = createExpression(sortKey, `layers[0].layout.symbol-sort-key`);
      assert.equal(compiled.result, 'success', `${pinId} symbol-sort-key must compile`);
      if (compiled.result === 'success') {
        const evalSort = (props: Record<string, unknown>) =>
          compiled.value.evaluate(
            { zoom: 10 },
            { type: 1, geometry: [], properties: props }
          );
        assert.equal(evalSort({ category: 'crime' }), 3);
        assert.equal(evalSort({ category: 'education', is_travel_alert: true }), 3);
        assert.equal(evalSort({ category: 'education', corroboration_index: 80 }), 3);
        assert.equal(evalSort({ category: 'politics' }), 2);
        assert.equal(evalSort({ category: 'education' }), 1);
      }
    }

    const clusters = byId.get('news-clusters') as { paint?: Record<string, unknown> };
    assert.deepEqual(clusters.paint?.['circle-radius'], [
      'step',
      ['coalesce', ['get', 'sumCount'], ['get', 'point_count']],
      13,
      10,
      17,
      30,
      21,
    ]);

    const clusterCount = byId.get('news-cluster-count') as { layout?: Record<string, unknown> };
    assert.equal(clusterCount.layout?.['text-allow-overlap'], true);
    assert.equal(clusterCount.layout?.['text-ignore-placement'], true);

    const halo = byId.get('news-pins-selected-halo') as { paint?: Record<string, unknown> };
    assert.deepEqual(halo.paint?.['circle-radius'], [
      'interpolate',
      ['linear'],
      ['zoom'],
      6,
      ['*', 20, ['coalesce', ['get', 'density_scale'], 1]],
      10,
      ['*', 23, ['coalesce', ['get', 'density_scale'], 1]],
      14,
      ['*', 26, ['coalesce', ['get', 'density_scale'], 1]],
    ]);
  });

  it('routes unknown localized location_precision to upazila and ignores timeWindow in travel alerts mode', () => {
    const filters = getNewsLayerFilters([], null, false);
    const upazilaExpr = createExpression(filters.upazila, 'layers[0].filter');
    assert.equal(upazilaExpr.result, 'success');
    if (upazilaExpr.result === 'success') {
      const feature = {
        type: 1 as const,
        geometry: [],
        properties: {
          location_precision: 'Division-wide',
          is_travel_alert: true,
          colocated_count: 1,
        },
      };
      assert.equal(upazilaExpr.value.evaluate({ zoom: 10 }, feature), true);
      assert.equal(
        upazilaExpr.value.evaluate(
          { zoom: 10 },
          { ...feature, properties: { ...feature.properties, location_precision: 'Exact' } }
        ),
        false
      );
      assert.equal(
        upazilaExpr.value.evaluate(
          { zoom: 10 },
          { ...feature, properties: { ...feature.properties, location_precision: 'National' } }
        ),
        false
      );
    }

    const travelWin = getNewsTimeWindow(DATE, 60);
    const travelLayers = buildNewsLayers({
      theme: 'light',
      language: 'en',
      lens: 'travel',
      travelShowNewsAlerts: true,
      newsTimeWindow: travelWin,
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    const travelOrbitBeat = travelLayers.find((l) => l.id === 'news-pins-orbit-beat') as {
      filter?: unknown[];
    };
    const travelOrbitBeatJson = JSON.stringify(travelOrbitBeat.filter);
    assert.equal(
      travelOrbitBeatJson.includes('event_time_epoch'),
      false,
      'travel alerts mode must ignore newsTimeWindow'
    );
    const orbitExpr = createExpression(travelOrbitBeat.filter, 'layers[0].filter');
    assert.equal(orbitExpr.result, 'success');
    if (orbitExpr.result === 'success') {
      assert.equal(
        orbitExpr.value.evaluate(
          { zoom: 10 },
          {
            type: 1,
            geometry: [],
            properties: {
              location_precision: 'Upazila',
              news_node_kind: 'mini_orbit_beat',
              colocated_count: 2,
              is_travel_alert: false,
              has_travel_alert: true,
            },
          }
        ),
        true,
        'orbit beat diamond must pass in travel alerts mode when has_travel_alert is true even if is_travel_alert is false'
      );
      assert.equal(
        orbitExpr.value.evaluate(
          { zoom: 10 },
          {
            type: 1,
            geometry: [],
            properties: {
              location_precision: 'District-wide',
              news_node_kind: 'dc_office',
              colocated_count: 0,
              is_travel_alert: false,
              has_travel_alert: true,
            },
          }
        ),
        false,
        'dc_office must not match news-pins-orbit-beat filter'
      );
    }

    // Verify single-pin filters exclude orbit nodes
    const exactExpr = createExpression(filters.exact, 'layers[0].filter');
    assert.equal(exactExpr.result, 'success');
    if (exactExpr.result === 'success') {
      assert.equal(
        exactExpr.value.evaluate(
          { zoom: 12 },
          {
            type: 1,
            geometry: [],
            properties: {
              location_precision: 'Exact',
              news_node_kind: 'mini_orbit_beat',
              colocated_count: 1,
            },
          }
        ),
        false,
        'news-pins-exact must exclude orbit beat nodes'
      );
      assert.equal(
        exactExpr.value.evaluate(
          { zoom: 12 },
          {
            type: 1,
            geometry: [],
            properties: {
              location_precision: 'Exact',
              colocated_count: 1,
            },
          }
        ),
        true,
        'news-pins-exact must still accept raw pin features lacking news_node_kind'
      );
    }
  });

  it('stacks news pins above civic-labels and travel POIs and validates full styles for light & dark', () => {
    for (const theme of ['light', 'dark'] as const) {
      const ctx = {
        theme,
        language: 'en' as const,
        lens: 'travel' as const,
        travelShowNewsAlerts: true,
        overlays: { alerts: false, labels: 'auto' as const },
        hoveredDistrictCode: null,
        selectedDistrictCode: null,
      };
      const allLayers = buildAllMapLayers(ctx);
      const ids = allLayers.map((l) => l.id);
      const exactIdx = ids.indexOf('news-pins-exact');
      const labelIdx = ids.indexOf('civic-labels');
      const travelPoiIdx = ids.indexOf('travel-pois-circle');
      assert.ok(exactIdx > labelIdx, `news-pins-exact (${exactIdx}) must be above civic-labels (${labelIdx})`);
      assert.ok(exactIdx > travelPoiIdx, `news-pins-exact (${exactIdx}) must be above travel-pois-circle (${travelPoiIdx})`);

      const customIds = [...CUSTOM_MAP_LAYER_IDS];
      assert.ok(customIds.indexOf('news-pins-exact') > customIds.indexOf('civic-labels'));
      assert.ok(customIds.indexOf('news-pins-exact') > customIds.indexOf('travel-pois-circle'));

      const fullStyle = buildTransformedStyle(
        {
          version: 8,
          glyphs: 'https://example.com/{fontstack}/{range}.pbf',
          sources: {},
          layers: [],
        } as never,
        ctx,
        {
          districts: null,
          countryBorder: null,
          centroids: null,
          foodPins: null,
          travelPins: null,
          newsPins: null,
          alertPins: null,
        }
      );
      const errors = validateStyleMin(fullStyle as never);
      assert.deepEqual(
        errors,
        [],
        `full validateStyleMin (${theme}) errors: ${errors.map((e) => e.message).join('; ')}`
      );
    }
  });

  it('keeps clusterMaxZoom 10, clusterRadius 42, and sums colocated counts in clusters', () => {
    assert.equal(NEWS_CLUSTER_SOURCE_OPTIONS.clusterMaxZoom, 10);
    assert.equal(NEWS_CLUSTER_SOURCE_OPTIONS.clusterRadius, 42);
    const props = (NEWS_CLUSTER_SOURCE_OPTIONS as { clusterProperties?: Record<string, unknown> })
      .clusterProperties;
    assert.ok(props?.sumCount, 'clusterProperties must define sumCount');
  });
});

describe('prepareAdaptiveDensityNewsFeatures (Unified 3-Tier Orbit & Neighbor Spread)', () => {
  function makeFc(
    items: Array<{
      id: string;
      lng: number;
      lat: number;
      districtId?: string;
      precision?: 'Exact' | 'Upazila' | 'District-wide' | 'National';
      category?: string;
      isTravelAlert?: boolean;
      corroborationIndex?: number;
      geometryType?: 'Point' | 'Polygon';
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
        geometry:
          item.geometryType === 'Polygon'
            ? ({
                type: 'Polygon',
                coordinates: [
                  [
                    [item.lng, item.lat],
                    [item.lng + 0.01, item.lat],
                    [item.lng + 0.01, item.lat + 0.01],
                    [item.lng, item.lat],
                  ],
                ],
              } as unknown as NewsDaySliceFeatureCollection['features'][number]['geometry'])
            : { type: 'Point', coordinates: [item.lng, item.lat] },
        properties: {
          id: item.id,
          pin_type: 'news',
          district_id: item.districtId ?? 'BD3026',
          upazila_id: null,
          location_precision: (item.precision ??
            'Upazila') as NewsDaySliceFeatureCollection['features'][number]['properties']['location_precision'],
          corroboration_index: item.corroborationIndex ?? 60,
          category: (item.category ??
            'civic') as NewsDaySliceFeatureCollection['features'][number]['properties']['category'],
          is_travel_alert: item.isTravelAlert ?? false,
          event_time: '2026-12-08T10:00:00+06:00',
          event_time_epoch: epochBst(DATE, 10, 0),
          headline_en: `Headline ${item.id}`,
          headline_bn: `শিরোনাম ${item.id}`,
        },
      })),
    };
  }

  function propOf(
    fc: NewsDaySliceFeatureCollection,
    id: string
  ): Record<string, unknown> {
    const found = fc.features.find((f) => f.properties.id === id);
    assert.ok(found, `missing feature ${id}`);
    return found.properties as unknown as Record<string, unknown>;
  }

  it('excludes National and non-Point features while keeping isolated points at density_scale 1', () => {
    const fc = makeFc([
      { id: 'solo', lng: 90.41, lat: 23.81, precision: 'Exact' },
      { id: 'nat-1', lng: 90.41, lat: 23.81, precision: 'National' },
      { id: 'nat-2', lng: 90.41, lat: 23.81, precision: 'National' },
      { id: 'poly-1', lng: 90.42, lat: 23.82, precision: 'District-wide', geometryType: 'Polygon' },
    ]);
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    const solo = out.features.find((f) => f.properties.id === 'solo')!;
    assert.deepEqual(solo.geometry.coordinates, [90.41, 23.81]);
    assert.equal(propOf(out, 'solo').news_node_kind, 'pin');
    assert.equal(propOf(out, 'solo').density_scale, 1);
    assert.equal(propOf(out, 'solo').colocated_count, 1);
    assert.equal(propOf(out, 'solo').spread_group_size, 1);
    assert.equal(propOf(out, 'solo').spread_halo_radius, 0);
    assert.deepEqual(propOf(out, 'solo').icon_offset, [0, 9.5]);
    assert.deepEqual(propOf(out, 'solo').alert_pip_offset, [10.5, -29.5]);
    assert.equal(propOf(out, 'solo').has_travel_alert, false);
    assert.deepEqual(propOf(out, 'solo').colocated_member_ids, ['solo']);
    assert.equal(out.features.length, 1);
  });

  it('Tier 1 Busy Day: emits 1 DC Office crest (colocated_count: 0) + 7 beat diamonds summing to 50 with zero double-counting', () => {
    const beatCounts: Array<[string, number]> = [
      ['politics', 24],
      ['crime', 14],
      ['civic', 4],
      ['economy', 3],
      ['transport', 3],
      ['health', 1],
      ['education', 1],
    ];
    const items: Parameters<typeof makeFc>[0] = [];
    let idx = 0;
    for (const [category, count] of beatCounts) {
      for (let i = 0; i < count; i++) {
        items.push({
          id: `dw-${String(idx).padStart(2, '0')}`,
          lng: 90.411145,
          lat: 23.711525,
          districtId: 'BD3026',
          precision: 'District-wide',
          category,
          isTravelAlert: category === 'transport' && i === 0,
        });
        idx += 1;
      }
    }
    const fc = makeFc(items);
    const out = prepareAdaptiveDensityNewsFeatures(fc);

    const centers = out.features.filter(
      (f) => (f.properties as unknown as Record<string, unknown>).news_node_kind === 'dc_office'
    );
    const beats = out.features.filter(
      (f) => (f.properties as unknown as Record<string, unknown>).news_node_kind === 'dc_orbit_beat'
    );
    assert.equal(centers.length, 1);
    assert.equal(beats.length, 7);

    const cp = centers[0].properties as unknown as Record<string, unknown>;
    assert.deepEqual(centers[0].geometry.coordinates, [90.4111, 23.7104]);
    assert.equal(cp.colocated_count, 0);
    assert.equal(cp.orbit_total_count, 50);
    assert.equal(cp.orbit_ring_radius, 46);
    assert.equal(cp.dc_label_en, 'DC OFFICE · DHAKA');
    assert.equal(cp.dc_label_bn, 'জেলা প্রশাসকের কার্যালয় · ঢাকা');
    assert.equal(cp.has_travel_alert, true);
    assert.equal(cp.density_scale, 1);
    assert.equal((cp.colocated_member_ids as string[]).length, 50);

    const beatSum = beats.reduce(
      (acc, b) => acc + Number((b.properties as unknown as Record<string, unknown>).colocated_count),
      0
    );
    assert.equal(beatSum, 50);
    const transportBeat = beats.find((b) => b.properties.category === 'transport')!;
    assert.equal(
      (transportBeat.properties as unknown as Record<string, unknown>).has_travel_alert,
      true
    );
    assert.equal(transportBeat.properties.id, 'dc-orbit:BD3026:transport');

    // Supercluster sumCount expression must evaluate to exactly 50 (no double-counting explicit 0)
    const sumCountExpr = (
      NEWS_CLUSTER_SOURCE_OPTIONS as { clusterProperties?: Record<string, unknown> }
    ).clusterProperties?.sumCount as unknown[];
    const leafExpr = createExpression(sumCountExpr[1], 'sumCount');
    assert.equal(leafExpr.result, 'success');
    if (leafExpr.result === 'success') {
      const total = out.features.reduce(
        (acc, f) =>
          acc +
          Number(
            leafExpr.value.evaluate(
              { zoom: 8 },
              {
                type: 1,
                geometry: [],
                properties: f.properties as unknown as Record<string, unknown>,
              }
            )
          ),
        0
      );
      assert.equal(total, 50);
    }

    // District & centroid news counts must also be exactly 50 (NOT 51)
    const centroids: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [90.41, 23.71] },
          properties: { district_code: 'dhaka', newsCount: 0 },
        },
      ],
    };
    const districts: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [90.3, 23.6],
                [90.5, 23.6],
                [90.5, 23.8],
                [90.3, 23.6],
              ],
            ],
          },
          properties: { district_code: 'dhaka', newsCount: 0 },
        },
      ],
    };
    assert.equal(
      applyNewsCountsToCentroids(centroids, out, null).features[0]?.properties?.newsCount,
      50
    );
    assert.equal(
      applyNewsCountsToDistricts(districts, out, null).features[0]?.properties?.newsCount,
      50
    );
  });

  it('Tier 1 Quiet Day: omits orbit ring and tethers single beat diamond to the right [40/0.85, -6/0.85]', () => {
    const fc = makeFc(
      Array.from({ length: 5 }, (_, i) => ({
        id: `q-${i}`,
        lng: 90.411145,
        lat: 23.711525,
        districtId: 'BD3026',
        precision: 'District-wide' as const,
        category: 'economy',
      }))
    );
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    assert.equal(out.features.length, 2);

    const center = out.features.find(
      (f) => (f.properties as unknown as Record<string, unknown>).news_node_kind === 'dc_office'
    )!;
    const beat = out.features.find(
      (f) => (f.properties as unknown as Record<string, unknown>).news_node_kind === 'dc_orbit_beat'
    )!;
    const cp = center.properties as unknown as Record<string, unknown>;
    const bp = beat.properties as unknown as Record<string, unknown>;

    assert.equal(cp.colocated_count, 0);
    assert.equal(cp.orbit_total_count, 5);
    assert.equal(cp.orbit_ring_radius, 0);
    assert.equal(bp.colocated_count, 5);
    assert.equal(bp.category, 'economy');
    assert.equal(bp.orbit_offset_key, 'dc:1:0');
    assert.deepEqual(bp.orbit_icon_offset, [40 / 0.85, -6 / 0.85]);
    assert.deepEqual(bp.orbit_badge_offset, [51, -17]);
    assert.deepEqual(bp.orbit_text_offset, [51 / 9.5, -17 / 9.5]);
    assert.deepEqual(bp.orbit_alert_offset, [30, -16]);
  });

  it('scales neighbor pins across 0.86 / 0.72 / 0.58 tiers based on proximity and count', () => {
    // 1 neighbor within 0.018 (outside 0.006) -> 0.86
    const pair = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'p1', lng: 90.1, lat: 23.1 },
        { id: 'p2', lng: 90.11, lat: 23.1 },
      ])
    );
    assert.equal(propOf(pair, 'p1').density_scale, 0.86);
    assert.equal(propOf(pair, 'p2').density_scale, 0.86);
    assert.deepEqual(propOf(pair, 'p1').icon_offset, [0, 0]);
    assert.deepEqual(propOf(pair, 'p1').alert_pip_offset, [12.5, -12.5]);

    // 2 neighbors within 0.018 (outside 0.006) -> 0.72 for center pin
    const trio = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 't-center', lng: 90.2, lat: 23.2 },
        { id: 't-left', lng: 90.19, lat: 23.2 },
        { id: 't-right', lng: 90.21, lat: 23.2 },
      ])
    );
    assert.equal(propOf(trio, 't-center').density_scale, 0.72);
    assert.equal(propOf(trio, 't-left').density_scale, 0.86);

    // 4+ neighbors within 0.018 -> 0.58 for center pin
    const crowd = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'c0', lng: 90.3, lat: 23.3 },
        { id: 'c1', lng: 90.31, lat: 23.3 },
        { id: 'c2', lng: 90.29, lat: 23.3 },
        { id: 'c3', lng: 90.3, lat: 23.31 },
        { id: 'c4', lng: 90.3, lat: 23.29 },
      ])
    );
    assert.equal(propOf(crowd, 'c0').density_scale, 0.58);

    // Distinct nearby landmarks 0.003 (~330m) apart stay separate with 0.58
    const closeDistinct = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'l1', lng: 90.4, lat: 23.75 },
        { id: 'l2', lng: 90.403, lat: 23.75 },
      ])
    );
    assert.equal(closeDistinct.features.length, 2);
    assert.equal(propOf(closeDistinct, 'l1').colocated_count, 1);
    assert.equal(propOf(closeDistinct, 'l2').colocated_count, 1);
    assert.equal(propOf(closeDistinct, 'l1').density_scale, 0.58);
    assert.equal(propOf(closeDistinct, 'l2').density_scale, 0.58);
  });

  it('Tier 3a Neighbor Spread: preserves unchanged [lng, lat] for 3 Dhanmondi Exact stories with screen-pixel offsets and single Soft Halo', () => {
    const dhanmondiCoord: [number, number] = [90.3742, 23.7461];
    const fc = makeFc([
      { id: 'd-quiet', lng: dhanmondiCoord[0], lat: dhanmondiCoord[1], precision: 'Exact', category: 'education' },
      { id: 'd-high', lng: dhanmondiCoord[0], lat: dhanmondiCoord[1], precision: 'Exact', category: 'crime' },
      { id: 'd-std', lng: dhanmondiCoord[0], lat: dhanmondiCoord[1], precision: 'Exact', category: 'civic' },
    ]);
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    assert.equal(out.features.length, 3);

    const offsets = new Set<string>();
    const haloRadii: number[] = [];
    for (const f of out.features) {
      assert.deepEqual(f.geometry.coordinates, dhanmondiCoord);
      const p = f.properties as unknown as Record<string, unknown>;
      assert.equal(p.news_node_kind, 'pin');
      assert.equal(p.colocated_count, 1);
      assert.equal(p.spread_group_size, 3);
      assert.equal(p.density_scale, 0.84);
      const offset = p.icon_offset as [number, number];
      assert.equal(Array.isArray(offset) && offset.length === 2, true);
      offsets.add(offset.join(','));
      haloRadii.push(Number(p.spread_halo_radius));
    }
    assert.equal(offsets.size, 3);
    assert.deepEqual(haloRadii, [37, 0, 0]);
    // Highest priority (crime) gets slot 0 (12 o'clock: dx=0, dy=-20 -> Exact icon_offset [0, 9])
    assert.equal(out.features[0].properties.id, 'd-high');
    assert.equal(
      (out.features[0].properties as unknown as Record<string, unknown>).offset_key,
      'exact:3:0'
    );
    assert.deepEqual(
      (out.features[0].properties as unknown as Record<string, unknown>).icon_offset,
      [0, 9]
    );
    assert.deepEqual(
      (out.features[0].properties as unknown as Record<string, unknown>).alert_pip_offset,
      [10.5, -30]
    );

    const districts: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [90.3, 23.7],
                [90.5, 23.7],
                [90.5, 23.9],
                [90.3, 23.7],
              ],
            ],
          },
          properties: { district_code: 'dhaka', newsCount: 0 },
        },
      ],
    };
    assert.equal(
      applyNewsCountsToDistricts(districts, out, null).features[0]?.properties?.newsCount,
      3
    );
  });

  it('Tier 3a Neighbor Spread: keeps N === 2 co-located pins minimal with spread_halo_radius 0 on both pins', () => {
    const coord: [number, number] = [90.3912, 23.7465];
    const fc = makeFc([
      { id: 'pair-a', lng: coord[0], lat: coord[1], precision: 'Exact', category: 'crime' },
      { id: 'pair-b', lng: coord[0], lat: coord[1], precision: 'Exact', category: 'economy' },
    ]);
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    assert.equal(out.features.length, 2);

    const offsets = new Set<string>();
    for (const f of out.features) {
      assert.deepEqual(f.geometry.coordinates, coord);
      const p = f.properties as unknown as Record<string, unknown>;
      assert.equal(p.news_node_kind, 'pin');
      assert.equal(p.colocated_count, 1);
      assert.equal(p.spread_group_size, 2);
      assert.equal(p.spread_halo_radius, 0);
      offsets.add((p.icon_offset as [number, number]).join(','));
    }
    assert.equal(offsets.size, 2);
  });

  it('Tier 3b Mini Beat Orbit: groups 8 Mohammadpur Upazila stories across 4 beats into 1 center (colocated_count: 0) + 4 beat diamonds summing to 8', () => {
    const beats = ['crime', 'crime', 'crime', 'civic', 'civic', 'transport', 'transport', 'economy'];
    const fc = makeFc(
      beats.map((category, i) => ({
        id: `mp-${String(i).padStart(2, '0')}`,
        lng: 90.3587 + (i % 2) * 0.0001,
        lat: 23.7662,
        districtId: 'BD3026',
        precision: 'Upazila' as const,
        category,
        isTravelAlert: i === 5,
      }))
    );
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    const centers = out.features.filter(
      (f) => (f.properties as unknown as Record<string, unknown>).news_node_kind === 'mini_orbit_center'
    );
    const beatNodes = out.features.filter(
      (f) => (f.properties as unknown as Record<string, unknown>).news_node_kind === 'mini_orbit_beat'
    );
    assert.equal(centers.length, 1);
    assert.equal(beatNodes.length, 4);

    const cp = centers[0].properties as unknown as Record<string, unknown>;
    assert.equal(cp.colocated_count, 0);
    assert.equal(cp.orbit_total_count, 8);
    assert.equal(cp.orbit_ring_radius, 34);
    assert.equal(cp.has_travel_alert, true);
    assert.equal(cp.density_scale, 1);
    assert.equal((cp.colocated_member_ids as string[]).length, 8);

    const beatSum = beatNodes.reduce(
      (acc, b) => acc + Number((b.properties as unknown as Record<string, unknown>).colocated_count),
      0
    );
    assert.equal(beatSum, 8);
    assert.equal(
      (beatNodes[0].properties as unknown as Record<string, unknown>).orbit_offset_key,
      'mini:4:0'
    );
    assert.equal(fc.features.length, 8);
  });

  it('is idempotent across double-pass and buildTransformedStyle even with a leading National feature', () => {
    const baseFc = makeFc([
      { id: 'nat-lead', lng: 90.41, lat: 23.81, precision: 'National' },
      { id: 'dw-1', lng: 90.411, lat: 23.711, precision: 'District-wide', category: 'politics' },
      { id: 'dw-2', lng: 90.411, lat: 23.711, precision: 'District-wide', category: 'crime' },
      { id: 'c-1', lng: 90.41, lat: 23.81, precision: 'Exact', isTravelAlert: false },
      { id: 'c-2', lng: 90.4101, lat: 23.81, precision: 'Exact', isTravelAlert: true },
      { id: 'c-3', lng: 90.4101, lat: 23.8101, precision: 'Exact', isTravelAlert: false },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `m-${i}`,
        lng: 90.36,
        lat: 23.76,
        precision: 'Upazila' as const,
        category: i < 4 ? 'civic' : 'health',
      })),
    ]);

    const pass1 = prepareAdaptiveDensityNewsFeatures(baseFc);
    const pass2 = prepareAdaptiveDensityNewsFeatures(pass1);
    assert.deepEqual(pass2.features, pass1.features);

    // Simulate a slice where a National feature sits at index 0 ahead of already-prepared output
    const withLeadingNational: NewsDaySliceFeatureCollection = {
      ...pass1,
      features: [baseFc.features[0], ...pass1.features],
    };
    const style = buildTransformedStyle(
      { version: 8, sources: {}, layers: [] } as never,
      {
        theme: 'light',
        language: 'en',
        lens: 'news',
        overlays: { alerts: false, labels: 'auto' },
        hoveredDistrictCode: null,
        selectedDistrictCode: null,
      },
      {
        districts: null,
        countryBorder: null,
        centroids: null,
        foodPins: null,
        travelPins: null,
        newsPins: withLeadingNational,
        alertPins: null,
      }
    );
    const newsSourceData = (
      style.sources['news-pins'] as unknown as { data: NewsDaySliceFeatureCollection }
    ).data;
    assert.deepEqual(newsSourceData.features, pass1.features);
  });

  it('groups deterministically regardless of input order and does not merge across districts', () => {
    const a = { id: 'a', lng: 90.41, lat: 23.81, districtId: 'BD3026' };
    const b = { id: 'b', lng: 90.4104, lat: 23.81, districtId: 'BD3026' };
    const c = { id: 'c', lng: 90.4108, lat: 23.81, districtId: 'BD3026' };

    const outABC = prepareAdaptiveDensityNewsFeatures(makeFc([a, b, c]));
    const outBAC = prepareAdaptiveDensityNewsFeatures(makeFc([b, a, c]));
    assert.deepEqual(outABC.features, outBAC.features);
    assert.equal(outABC.features.length, 3);
    assert.equal(propOf(outABC, 'a').spread_group_size, 2);
    assert.equal(propOf(outABC, 'b').spread_group_size, 2);
    assert.equal(propOf(outABC, 'c').spread_group_size, 1);

    const crossDistrict = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'd1', lng: 90.41, lat: 23.81, districtId: 'BD-13' },
        { id: 'd2', lng: 90.4102, lat: 23.81, districtId: 'BD-33' },
      ])
    );
    assert.equal(crossDistrict.features.length, 2);
    assert.equal(propOf(crossDistrict, 'd1').spread_group_size, 1);
    assert.equal(propOf(crossDistrict, 'd2').spread_group_size, 1);
  });

  it('maps orbit beat members to their beat node id and neighbor spread pins to themselves', () => {
    const prepared = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'dw-b', lng: 90.41, lat: 23.71, precision: 'District-wide', category: 'crime', isTravelAlert: true },
        { id: 'dw-a', lng: 90.41, lat: 23.71, precision: 'District-wide', category: 'crime', isTravelAlert: false },
        { id: 'sp-1', lng: 90.37, lat: 23.75, precision: 'Exact', category: 'civic' },
        { id: 'sp-2', lng: 90.37, lat: 23.75, precision: 'Exact', category: 'health' },
        ...Array.from({ length: 7 }, (_, i) => ({
          id: `mo-${i}`,
          lng: 90.35,
          lat: 23.76,
          precision: 'Upazila' as const,
          category: i < 5 ? 'transport' : 'economy',
        })),
      ])
    );

    const repMap = buildColocatedMemberRepMap(prepared);
    assert.equal(repMap.get('dw-a'), 'dc-orbit:BD3026:crime');
    assert.equal(repMap.get('dw-b'), 'dc-orbit:BD3026:crime');
    assert.equal(repMap.get('sp-1'), 'sp-1');
    assert.equal(repMap.get('sp-2'), 'sp-2');
    assert.equal(repMap.get('mo-0'), 'mini-orbit:mo-0:transport');
    assert.equal(repMap.get('mo-6'), 'mini-orbit:mo-0:economy');
  });

  it('sums colocated_count cleanly across pins, DC Office orbits, and Mini Beat Orbits in district counts', () => {
    const prepared = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'dw-1', lng: 90.41, lat: 23.71, districtId: 'BD3026', precision: 'District-wide', category: 'politics' },
        { id: 'dw-2', lng: 90.41, lat: 23.71, districtId: 'BD3026', precision: 'District-wide', category: 'crime' },
        { id: 's1', lng: 90.37, lat: 23.75, districtId: 'BD3026', precision: 'Exact' },
        { id: 's2', lng: 90.37, lat: 23.75, districtId: 'BD3026', precision: 'Exact' },
        { id: 's3', lng: 90.37, lat: 23.75, districtId: 'BD3026', precision: 'Exact' },
        ...Array.from({ length: 8 }, (_, i) => ({
          id: `mo-${i}`,
          lng: 90.35,
          lat: 23.76,
          districtId: 'BD3026',
          precision: 'Upazila' as const,
          category: i < 4 ? 'civic' : 'transport',
        })),
      ])
    );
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
    const districts: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [90.3, 23.7],
                [90.5, 23.7],
                [90.5, 23.9],
                [90.3, 23.7],
              ],
            ],
          },
          properties: { district_code: 'dhaka', newsCount: 0 },
        },
      ],
    };

    const countedCentroids = applyNewsCountsToCentroids(centroids, prepared, null);
    assert.equal(countedCentroids.features[0]?.properties?.newsCount, 13);

    const countedDistricts = applyNewsCountsToDistricts(districts, prepared, null);
    assert.equal(countedDistricts.features[0]?.properties?.newsCount, 13);
  });
});

describe('NewsAggregatorTab helpers (null-safety, colocated scope, category normalization)', () => {
  function makePin(overrides: {
    id: string;
    district_id: string | null;
    location_precision?: string;
    category?: string;
    is_travel_alert?: boolean;
    event_time_epoch?: number;
  }): NewsPinFeature {
    return {
      type: 'Feature',
      id: overrides.id,
      geometry: { type: 'Point', coordinates: [90.41, 23.81] },
      properties: {
        id: overrides.id,
        pin_type: 'news',
        district_id: overrides.district_id as unknown as string,
        upazila_id: null,
        location_precision: (overrides.location_precision ??
          'Exact') as NewsPinFeature['properties']['location_precision'],
        corroboration_index: 75,
        category: (overrides.category ?? 'civic') as NewsPinFeature['properties']['category'],
        is_travel_alert: overrides.is_travel_alert ?? false,
        event_time: '2026-12-08T09:00:00+06:00',
        event_time_epoch: overrides.event_time_epoch ?? epochBst(DATE, 9, 0),
        headline_en: `Headline ${overrides.id}`,
        headline_bn: `শিরোনাম ${overrides.id}`,
      },
    };
  }

  it('skips National features with null district_id without throwing', () => {
    const features = [
      makePin({ id: 'nat-null', district_id: null, location_precision: 'National' }),
      makePin({ id: 'dhaka-1', district_id: 'BD3026', location_precision: 'Exact' }),
      makePin({ id: 'ctg-1', district_id: 'BD2015', location_precision: 'Upazila' }),
    ];

    const out = filterDistrictLiveNews({
      features,
      targetPcode: 'bd3026',
      timeWindow: null,
      colocatedIds: null,
      travelOnly: false,
    });
    assert.deepEqual(
      out.map((f) => f.id),
      ['dhaka-1']
    );
  });

  it('scopes colocatedIds and filters travelOnly while ignoring timeWindow', () => {
    const oldEpoch = epochBst(PREV_DATE, 8, 0);
    const earlyWin = getNewsTimeWindow(DATE, 60);
    const features = [
      makePin({
        id: 'a',
        district_id: 'BD3026',
        is_travel_alert: true,
        event_time_epoch: oldEpoch,
      }),
      makePin({
        id: 'b',
        district_id: 'BD3026',
        is_travel_alert: false,
        event_time_epoch: epochBst(DATE, 0, 30),
      }),
      makePin({
        id: 'c',
        district_id: 'BD3026',
        is_travel_alert: true,
        event_time_epoch: oldEpoch,
      }),
    ];

    const travelScoped = filterDistrictLiveNews({
      features,
      targetPcode: 'BD3026',
      timeWindow: earlyWin,
      colocatedIds: ['a', 'b'],
      travelOnly: true,
    });
    assert.deepEqual(
      travelScoped.map((f) => f.id),
      ['a']
    );

    const normalScoped = filterDistrictLiveNews({
      features,
      targetPcode: 'BD3026',
      timeWindow: earlyWin,
      colocatedIds: ['a', 'b'],
      travelOnly: false,
    });
    assert.deepEqual(
      normalScoped.map((f) => f.id),
      ['b']
    );
  });

  it('rolls unknown category slugs into other for both counts and filtering', () => {
    const features = [
      makePin({ id: 'u1', district_id: 'BD3026', category: 'sports' }),
      makePin({ id: 'o1', district_id: 'BD3026', category: 'other' }),
      makePin({ id: 'c1', district_id: 'BD3026', category: 'crime' }),
    ];

    const counts = normalizeNewsCategoryCounts(features);
    assert.equal(counts.other, 2);
    assert.equal(counts.crime, 1);

    const otherFiltered = filterNewsByNormalizedCategory(features, 'other');
    assert.deepEqual(
      otherFiltered.map((f) => f.id),
      ['u1', 'o1']
    );
  });

  it('scopes DC Office crime beat colocatedIds + initialCategory crime to only matching crime stories', () => {
    const rawFeatures = [
      makePin({ id: 'dw-crime-1', district_id: 'BD3026', location_precision: 'District-wide', category: 'crime' }),
      makePin({ id: 'dw-crime-2', district_id: 'BD3026', location_precision: 'District-wide', category: 'crime' }),
      makePin({ id: 'dw-econ-1', district_id: 'BD3026', location_precision: 'District-wide', category: 'economy' }),
      makePin({ id: 'dw-pol-1', district_id: 'BD3026', location_precision: 'District-wide', category: 'politics' }),
      makePin({ id: 'exact-crime-1', district_id: 'BD3026', location_precision: 'Exact', category: 'crime' }),
    ];
    const prepared = prepareAdaptiveDensityNewsFeatures({
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date: DATE,
        timezone: 'Asia/Dhaka',
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: epochBst(PREV_DATE, 22, 0),
      },
      features: rawFeatures,
    });
    const crimeBeat = prepared.features.find(
      (f) =>
        (f.properties as unknown as Record<string, unknown>).news_node_kind === 'dc_orbit_beat' &&
        f.properties.category === 'crime'
    );
    assert.ok(crimeBeat, 'expected dc_orbit_beat node for crime');
    const colocatedIds = (
      crimeBeat.properties as unknown as Record<string, unknown>
    ).colocated_member_ids as string[];
    assert.deepEqual([...colocatedIds].sort(), ['dw-crime-1', 'dw-crime-2']);

    const scoped = filterDistrictLiveNews({
      features: rawFeatures,
      targetPcode: 'BD3026',
      timeWindow: null,
      colocatedIds,
      travelOnly: false,
    });
    const beatFiltered = filterNewsByNormalizedCategory(scoped, 'crime');
    assert.deepEqual(
      beatFiltered.map((f) => f.id).sort(),
      ['dw-crime-1', 'dw-crime-2']
    );

    assert.equal(
      formatColocatedBannerText(4, 'en', 'DC Office · Dhaka · Crime'),
      'DC Office · Dhaka · Crime · 4 stories'
    );
    assert.equal(
      formatColocatedBannerText(1, 'en', 'DC Office · Dhaka'),
      'DC Office · Dhaka · 1 story'
    );
    assert.equal(
      formatColocatedBannerText(4, 'bn', 'জেলা প্রশাসকের কার্যালয় · ঢাকা · অপরাধ'),
      'জেলা প্রশাসকের কার্যালয় · ঢাকা · অপরাধ · ৪টি সংবাদ'
    );
    assert.equal(
      formatColocatedBannerText(3, 'en', null),
      'Showing 3 stories at this location'
    );
    assert.equal(
      formatColocatedBannerText(3, 'bn', null),
      'এই স্থানের ৩টি সংবাদ'
    );
  });
});
