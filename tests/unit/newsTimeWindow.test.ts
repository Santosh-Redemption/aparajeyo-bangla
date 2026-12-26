import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bstDateMinuteToEpoch,
  getNewsTimeWindow,
  getYesterdayBstDate,
  isEpochInNewsWindow,
  type NewsDaySliceFeatureCollection,
  type NewsPinFeature,
} from '../../src/features/news';
import {
  buildNewsColocatedScopeKey,
  filterDistrictLiveNews,
  filterNewsByNormalizedCategory,
  formatColocatedBannerText,
  normalizeNewsCategoryCounts,
  resolveEffectiveNewsCategory,
} from '../../src/components/drawer/NewsAggregatorTab';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isSelectableNewsDate } from '../../src/components/map/NewsTimeBar';
import { shouldRenderLiveNewsTab } from '../../src/components/drawer/DistrictPanelV2';
import {
  NEWS_BLOOM_DIM_OPACITY,
  NEWS_PIN_LAYER_IDS,
  applyNewsCountsToCentroids,
  applyNewsCountsToDistricts,
  buildColocatedMemberRepMap,
  buildNewsBloomGroups,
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

describe('getYesterdayBstDate', () => {
  it('returns the previous BST calendar date across normal days, rollovers, and midnight UTC+6', () => {
    assert.equal(getYesterdayBstDate(Date.parse('2026-12-26T06:00:00+06:00')), '2026-12-25');
    // Month rollover (non-leap year)
    assert.equal(getYesterdayBstDate(Date.parse('2026-03-01T12:00:00+06:00')), '2026-02-28');
    // Leap year rollover
    assert.equal(getYesterdayBstDate(Date.parse('2024-03-01T12:00:00+06:00')), '2024-02-29');
    // Year rollover
    assert.equal(getYesterdayBstDate(Date.parse('2026-01-01T00:05:00+06:00')), '2025-12-31');
    // UTC+6 midnight boundary: 2026-12-25T18:30:00Z is 2026-12-26 00:30 BST
    assert.equal(getYesterdayBstDate(Date.parse('2026-12-25T18:30:00Z')), '2026-12-25');
  });
});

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

  it('omits legacy density/ring/static-orbit layers and exposes all 15 click-to-bloom layers in canonical z-order', () => {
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
    assert.equal(ids.includes('news-pins-spread-halo'), false);
    assert.equal(ids.includes('news-pins-orbit-ring'), false);
    assert.equal(ids.includes('news-pins-orbit-beat'), false);
    assert.equal(ids.includes('news-pins-orbit-count'), false);
    assert.equal(ids.includes('news-pins-orbit-alert-pip'), false);
    assert.deepEqual(ids, [
      'news-clusters',
      'news-cluster-count',
      'news-pins-selected-halo',
      'news-pins-group-selected-halo',
      'news-pins-district',
      'news-pins-upazila',
      'news-pins-exact',
      'news-pins-alert-pip',
      'news-pins-street-stack',
      'news-pins-street-stack-count',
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
    assert.equal(byId.get('news-pins-selected-halo')?.type, 'circle');
    assert.equal(byId.get('news-pins-group-selected-halo')?.type, 'circle');
    assert.equal(byId.get('news-pins-district')?.type, 'symbol');
    assert.equal(byId.get('news-pins-upazila')?.type, 'symbol');
    assert.equal(byId.get('news-pins-exact')?.type, 'symbol');
    assert.equal(byId.get('news-pins-alert-pip')?.type, 'symbol');
    assert.equal(byId.get('news-pins-street-stack')?.type, 'symbol');
    assert.equal(byId.get('news-pins-street-stack-count')?.type, 'symbol');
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
      'news-pins-street-stack',
      'news-pins-street-stack-count',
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
      'news-pins-selected-halo',
      'news-pins-group-selected-halo',
      'news-pins-exact',
      'news-pins-upazila',
      'news-pins-district',
      'news-pins-alert-pip',
      'news-pins-street-stack',
      'news-pins-street-stack-count',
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

    const stackCountTextOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-street-stack-count' && c[1] === 'text-opacity'
    );
    assert.ok(stackCountTextOpacity && Math.abs(Number(stackCountTextOpacity[2]) - 0.19) < 0.001);

    const dcCountTextOpacity = paintCalls.find(
      (c) => c[0] === 'news-pins-dc-office-count' && c[1] === 'text-opacity'
    );
    assert.ok(dcCountTextOpacity && Math.abs(Number(dcCountTextOpacity[2]) - 0.19) < 0.001);

    const pipIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-alert-pip' && c[1] === 'icon-image'
    );
    assert.equal(pipIconCall?.[2], 'news-alert-pip-dark');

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

    const stackCountBadgeCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-street-stack-count' && c[1] === 'icon-image'
    );
    assert.equal(stackCountBadgeCall?.[2], getNewsOrbitBadgeImageId('dark'));

    const dcCountBadgeCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-dc-office-count' && c[1] === 'icon-image'
    );
    assert.equal(dcCountBadgeCall?.[2], getNewsOrbitBadgeImageId('dark'));

    const stackIconCall = layoutCalls.find(
      (c) => c[0] === 'news-pins-street-stack' && c[1] === 'icon-image'
    );
    assert.ok(
      Array.isArray(stackIconCall?.[2]) &&
        stackIconCall[2][0] === 'match' &&
        stackIconCall[2][stackIconCall[2].length - 1] === 'news-street-stack-other-dark',
      'news-pins-street-stack icon-image must be category match expression with dark other fallback'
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

    // Also verify Soft Dim factor when newsBloomActiveId is active
    paintCalls.length = 0;
    syncMapLayerState(mockMap as never, {
      theme: 'light',
      language: 'en',
      lens: 'news',
      overlays: { alerts: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
      newsBloomActiveId: 'dc-office:BD3026',
    });
    const dimmedStack = paintCalls.find(
      (c) => c[0] === 'news-pins-street-stack' && c[1] === 'icon-opacity'
    );
    assert.ok(
      dimmedStack &&
        Math.abs(Number(dimmedStack[2]) - 0.95 * NEWS_BLOOM_DIM_OPACITY) < 0.001,
      'Soft Dim must multiply icon-opacity by NEWS_BLOOM_DIM_OPACITY'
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
      assert.deepEqual(pipOffset, [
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

  it('aligns teardrop anchor, label offset, alert pip scale, resting DC/stack layers, cluster sizing, and halo scale', () => {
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
    assert.deepEqual(exact.layout?.['icon-offset'], [0, 9.5]);

    const upazila = byId.get('news-pins-upazila') as { layout?: Record<string, unknown> };
    assert.deepEqual(upazila.layout?.['icon-offset'], [0, 0]);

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

    const dcOffice = byId.get('news-pins-dc-office') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(dcOffice.layout?.['icon-image'], getNewsDcOfficeImageId('light'));
    assert.equal(dcOffice.layout?.['icon-allow-overlap'], true);
    assert.deepEqual(dcOffice.layout?.['text-offset'], [0, 2.5]);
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

    const streetStack = byId.get('news-pins-street-stack') as {
      type?: string;
      layout?: Record<string, unknown>;
    };
    assert.equal(streetStack.type, 'symbol');
    assert.equal(streetStack.layout?.['icon-allow-overlap'], true);

    const streetStackCount = byId.get('news-pins-street-stack-count') as {
      layout?: Record<string, unknown>;
    };
    assert.equal(streetStackCount.layout?.['icon-image'], getNewsOrbitBadgeImageId('light'));
    assert.equal(streetStackCount.layout?.['text-allow-overlap'], true);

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
    const travelStreetStack = travelLayers.find((l) => l.id === 'news-pins-street-stack') as {
      filter?: unknown[];
    };
    const travelStackJson = JSON.stringify(travelStreetStack.filter);
    assert.equal(
      travelStackJson.includes('event_time_epoch'),
      false,
      'travel alerts mode must ignore newsTimeWindow'
    );
    const stackExpr = createExpression(travelStreetStack.filter, 'layers[0].filter');
    assert.equal(stackExpr.result, 'success');
    if (stackExpr.result === 'success') {
      assert.equal(
        stackExpr.value.evaluate(
          { zoom: 10 },
          {
            type: 1,
            geometry: [],
            properties: {
              location_precision: 'Upazila',
              news_node_kind: 'street_stack',
              colocated_count: 2,
              is_travel_alert: false,
              has_travel_alert: true,
            },
          }
        ),
        true,
        'street_stack must pass in travel alerts mode when has_travel_alert is true'
      );
      assert.equal(
        stackExpr.value.evaluate(
          { zoom: 10 },
          {
            type: 1,
            geometry: [],
            properties: {
              location_precision: 'District-wide',
              news_node_kind: 'dc_office',
              colocated_count: 5,
              is_travel_alert: false,
              has_travel_alert: true,
            },
          }
        ),
        false,
        'dc_office must not match news-pins-street-stack filter'
      );
    }

    // Verify single-pin filters exclude group nodes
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
              news_node_kind: 'street_stack',
              colocated_count: 3,
            },
          }
        ),
        false,
        'news-pins-exact must exclude street_stack nodes'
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
      const travelPoiIdx = ids.indexOf('travel-pois-pin');
      assert.ok(exactIdx > labelIdx, `news-pins-exact (${exactIdx}) must be above civic-labels (${labelIdx})`);
      assert.ok(exactIdx > travelPoiIdx, `news-pins-exact (${exactIdx}) must be above travel-pois-pin (${travelPoiIdx})`);

      const customIds = [...CUSTOM_MAP_LAYER_IDS];
      assert.ok(customIds.indexOf('news-pins-exact') > customIds.indexOf('civic-labels'));
      assert.ok(customIds.indexOf('news-pins-exact') > customIds.indexOf('travel-pois-pin'));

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
    assert.deepEqual(propOf(out, 'solo').icon_offset, [0, 9.5]);
    assert.deepEqual(propOf(out, 'solo').alert_pip_offset, [10.5, -29.5]);
    assert.equal(propOf(out, 'solo').has_travel_alert, false);
    assert.deepEqual(propOf(out, 'solo').colocated_member_ids, ['solo']);
    assert.equal(out.features.length, 1);
  });

  it('Tier 1 Busy Day: emits 1 resting DC Office crest (colocated_count: 50) + Orbital Bloom group with 7 beats summing to 50', () => {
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
    const groups = buildNewsBloomGroups(fc);

    assert.equal(out.features.length, 1);
    const cp = out.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(cp.news_node_kind, 'dc_office');
    assert.deepEqual(out.features[0].geometry.coordinates, [90.4111, 23.7104]);
    assert.equal(cp.colocated_count, 50);
    assert.equal(cp.orbit_total_count, 50);
    assert.equal(cp.dc_label_en, 'DC OFFICE · DHAKA');
    assert.equal(cp.dc_label_bn, 'জেলা প্রশাসকের কার্যালয় · ঢাকা');
    assert.equal(cp.has_travel_alert, true);
    assert.equal(cp.density_scale, 1);
    assert.equal((cp.colocated_member_ids as string[]).length, 50);

    const dcGroup = groups.get('dc-office:BD3026');
    assert.ok(dcGroup);
    assert.equal(dcGroup.kind, 'dc_orbital');
    assert.equal(dcGroup.beats.length, 7);
    assert.equal(dcGroup.beats.reduce((acc, b) => acc + b.count, 0), 50);
    const transportBeat = dcGroup.beats.find((b) => b.category === 'transport')!;
    assert.equal(transportBeat.hasTravelAlert, true);

    // Supercluster sumCount expression must evaluate to exactly 50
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

    // District & centroid news counts must also be exactly 50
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

  it('Tier 1 Quiet Day: emits 1 resting DC Office crest + 1-beat Orbital Bloom group', () => {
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
    const groups = buildNewsBloomGroups(fc);
    assert.equal(out.features.length, 1);

    const cp = out.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(cp.news_node_kind, 'dc_office');
    assert.equal(cp.colocated_count, 5);
    assert.equal(cp.orbit_total_count, 5);

    const dcGroup = groups.get('dc-office:BD3026');
    assert.ok(dcGroup);
    assert.equal(dcGroup.beats.length, 1);
    assert.equal(dcGroup.beats[0].category, 'economy');
    assert.equal(dcGroup.beats[0].count, 5);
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

  it('Tier 3a Resting Street Stack: collapses 3 Dhanmondi Exact stories into 1 street_stack + Magnetic Fan bloom group', () => {
    const dhanmondiCoord: [number, number] = [90.3742, 23.7461];
    const fc = makeFc([
      { id: 'd-quiet', lng: dhanmondiCoord[0], lat: dhanmondiCoord[1], precision: 'Exact', category: 'education' },
      { id: 'd-high', lng: dhanmondiCoord[0], lat: dhanmondiCoord[1], precision: 'Exact', category: 'crime' },
      { id: 'd-std', lng: dhanmondiCoord[0], lat: dhanmondiCoord[1], precision: 'Exact', category: 'civic' },
    ]);
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    const groups = buildNewsBloomGroups(fc);
    assert.equal(out.features.length, 1);

    const stack = out.features[0];
    assert.deepEqual(stack.geometry.coordinates, dhanmondiCoord);
    const p = stack.properties as unknown as Record<string, unknown>;
    assert.equal(p.news_node_kind, 'street_stack');
    assert.equal(p.id, 'street-stack:d-high');
    assert.equal(p.category, 'crime');
    assert.equal(p.colocated_count, 3);
    assert.deepEqual(p.colocated_member_ids, ['d-high', 'd-quiet', 'd-std']);

    const fanGroup = groups.get('street-stack:d-high');
    assert.ok(fanGroup);
    assert.equal(fanGroup.kind, 'street_fan');
    assert.deepEqual(
      fanGroup.stories.map((s) => s.id),
      ['d-high', 'd-std', 'd-quiet']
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

  it('Tier 3a Resting Street Stack: collapses N === 2 co-located pins into 1 street_stack', () => {
    const coord: [number, number] = [90.3912, 23.7465];
    const fc = makeFc([
      { id: 'pair-a', lng: coord[0], lat: coord[1], precision: 'Exact', category: 'crime' },
      { id: 'pair-b', lng: coord[0], lat: coord[1], precision: 'Exact', category: 'economy' },
    ]);
    const out = prepareAdaptiveDensityNewsFeatures(fc);
    assert.equal(out.features.length, 1);
    assert.deepEqual(out.features[0].geometry.coordinates, coord);
    const p = out.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(p.news_node_kind, 'street_stack');
    assert.equal(p.colocated_count, 2);
  });

  it('Tier 3b Resting Mini-Hub: groups 8 Mohammadpur Upazila stories into 1 mini_orbit_center + 4-beat bloom group', () => {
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
    const groups = buildNewsBloomGroups(fc);
    assert.equal(out.features.length, 1);

    const cp = out.features[0].properties as unknown as Record<string, unknown>;
    assert.equal(cp.news_node_kind, 'mini_orbit_center');
    assert.equal(cp.colocated_count, 8);
    assert.equal(cp.orbit_total_count, 8);
    assert.equal(cp.has_travel_alert, true);
    assert.equal(cp.density_scale, 1);
    assert.equal((cp.colocated_member_ids as string[]).length, 8);

    const hubGroup = Array.from(groups.values()).find((g) => g.kind === 'mini_orbital');
    assert.ok(hubGroup);
    assert.equal(hubGroup.beats.length, 4);
    assert.equal(hubGroup.beats.reduce((acc, b) => acc + b.count, 0), 8);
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
    // a and b collapse into 1 street_stack; c stays a solo pin
    assert.equal(outABC.features.length, 2);
    assert.equal(propOf(outABC, 'street-stack:a').news_node_kind, 'street_stack');
    assert.equal(propOf(outABC, 'street-stack:a').colocated_count, 2);
    assert.equal(propOf(outABC, 'c').news_node_kind, 'pin');
    assert.equal(propOf(outABC, 'c').colocated_count, 1);

    const crossDistrict = prepareAdaptiveDensityNewsFeatures(
      makeFc([
        { id: 'd1', lng: 90.41, lat: 23.81, districtId: 'BD-13' },
        { id: 'd2', lng: 90.4102, lat: 23.81, districtId: 'BD-33' },
      ])
    );
    assert.equal(crossDistrict.features.length, 2);
    assert.equal(propOf(crossDistrict, 'd1').news_node_kind, 'pin');
    assert.equal(propOf(crossDistrict, 'd2').news_node_kind, 'pin');
  });

  it('maps DC Office, street stack, and mini-hub members to their resting node IDs', () => {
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
    assert.equal(repMap.get('dw-a'), 'dc-office:BD3026');
    assert.equal(repMap.get('dw-b'), 'dc-office:BD3026');
    assert.equal(repMap.get('sp-1'), 'street-stack:sp-1');
    assert.equal(repMap.get('sp-2'), 'street-stack:sp-1');
    assert.equal(repMap.get('mo-0'), 'mini-orbit-center:mo-0');
    assert.equal(repMap.get('mo-6'), 'mini-orbit-center:mo-0');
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
    const groups = buildNewsBloomGroups({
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
    const dcGroup = groups.get('dc-office:BD3026');
    const crimeBeat = dcGroup?.beats.find((b) => b.category === 'crime');
    assert.ok(crimeBeat, 'expected crime beat in DC Office bloom group');
    const colocatedIds = crimeBeat.memberIds;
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

  it('includes effectivePcode in buildNewsColocatedScopeKey so district switches reset view state', () => {
    assert.notEqual(
      buildNewsColocatedScopeKey('BD3026', 'all', null),
      buildNewsColocatedScopeKey('BD2015', 'all', null)
    );
    assert.notEqual(
      buildNewsColocatedScopeKey('BD3026', 'crime', ['a']),
      buildNewsColocatedScopeKey('BD3026', 'all', ['a'])
    );
    assert.notEqual(
      buildNewsColocatedScopeKey('BD3026', 'all', ['a']),
      buildNewsColocatedScopeKey('BD3026', 'all', ['a', 'b'])
    );
  });

  it('skips live news loading skeleton when travelNewsAlertsSlice satisfies colocated travel mode', () => {
    const nonNullSlice = { type: 'FeatureCollection', features: [] };
    assert.equal(
      shouldRenderLiveNewsTab({
        hasLiveNewsApi: true,
        newsDaySlice: null,
        newsColocatedTravelOnly: true,
        travelNewsAlertsSlice: nonNullSlice,
      }),
      true
    );
    assert.equal(
      shouldRenderLiveNewsTab({
        hasLiveNewsApi: true,
        newsDaySlice: null,
        newsColocatedTravelOnly: false,
        travelNewsAlertsSlice: nonNullSlice,
      }),
      false
    );
    assert.equal(
      shouldRenderLiveNewsTab({
        hasLiveNewsApi: true,
        newsDaySlice: null,
        newsColocatedTravelOnly: true,
        travelNewsAlertsSlice: null,
      }),
      false
    );
    assert.equal(
      shouldRenderLiveNewsTab({
        hasLiveNewsApi: true,
        newsDaySlice: nonNullSlice,
        newsColocatedTravelOnly: false,
        travelNewsAlertsSlice: null,
      }),
      true
    );
    assert.equal(
      shouldRenderLiveNewsTab({
        hasLiveNewsApi: false,
        newsDaySlice: null,
        newsColocatedTravelOnly: false,
        travelNewsAlertsSlice: null,
      }),
      true
    );
  });

  it('guards future and invalid dates with isSelectableNewsDate', () => {
    assert.equal(isSelectableNewsDate('2026-12-23', '2026-12-24'), true);
    assert.equal(isSelectableNewsDate('2026-12-24', '2026-12-24'), true);
    assert.equal(isSelectableNewsDate('2026-12-25', '2026-12-24'), false);
    assert.equal(isSelectableNewsDate('invalid', '2026-12-24'), false);
  });

  it('formats colocated beat banner text with localized digits and scope label', () => {
    assert.equal(
      formatColocatedBannerText(2, 'en', 'DC Office · Dhaka · Crime'),
      'DC Office · Dhaka · Crime · 2 stories'
    );
    assert.equal(
      formatColocatedBannerText(1, 'en', 'DC Office · Dhaka · Crime'),
      'DC Office · Dhaka · Crime · 1 story'
    );
    assert.equal(
      formatColocatedBannerText(2, 'bn', 'জেলা প্রশাসকের কার্যালয় · ঢাকা · অপরাধ'),
      'জেলা প্রশাসকের কার্যালয় · ঢাকা · অপরাধ · ২টি সংবাদ'
    );
  });

  it('uses controlled colocated category without including newsColocatedCategory in mount key', () => {
    assert.equal(resolveEffectiveNewsCategory(true, 'economy', 'crime'), 'economy');
    assert.equal(resolveEffectiveNewsCategory(false, 'economy', 'crime'), 'crime');
    assert.equal(resolveEffectiveNewsCategory(true, 'all', 'transport'), 'all');

    const source = readFileSync(
      resolve(process.cwd(), 'src/components/drawer/NewsAggregatorTab.tsx'),
      'utf8'
    );
    const keyBlock = source.match(/const colocatedScopeKey = buildNewsColocatedScopeKey\([\s\S]*?\);/);
    assert.ok(keyBlock, 'expected colocatedScopeKey calculation in NewsAggregatorTab.tsx');
    assert.equal(
      keyBlock[0].includes('newsColocatedCategory'),
      false,
      'colocatedScopeKey must omit newsColocatedCategory so dropdown changes do not remount LiveNewsDistrictView'
    );
    assert.equal(
      source.includes('resolveEffectiveNewsCategory('),
      true,
      'LiveNewsDistrictView must use resolveEffectiveNewsCategory for controlled colocated category'
    );
  });
});
