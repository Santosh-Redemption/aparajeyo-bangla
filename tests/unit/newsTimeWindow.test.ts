import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bstDateMinuteToEpoch,
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsDaySliceFeatureCollection,
} from '../../src/features/news';
import {
  applyNewsCountsToCentroids,
  buildNewsLayers,
  getNewsLayerFilters,
  getNewsPinOpacity,
} from '../../src/components/map/layers/news';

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
});
