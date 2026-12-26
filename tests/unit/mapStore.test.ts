import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY_LANG,
  STORAGE_KEY_THEME,
  useMapStore,
} from '../../src/store/useMapStore';
import {
  bstDateMinuteToEpoch,
  getTodayBstDate,
  getYesterdayBstDate,
  type AlertDetail,
  type AlertOverlayFeatureCollection,
  type AlertUpsertedPayload,
  type NewsPinDetail,
  type NewsPinFeature,
} from '../../src/features/news';
import type { WeatherOverlayResponse } from '../../src/features/weather';
import { applyParsedV2UrlToStore } from '../../src/lib/mapHistory';
import { parseV2UrlState } from '../../src/lib/mapUrlState';

function resetStore() {
  useMapStore.setState({
    lens: 'map',
    overlays: { alerts: false, weather: false, labels: 'auto' },
    selection: null,
    panel: { open: false, section: 'overview', detent: 'peek' },
    selectedDistrictCode: null,
    selectedDistrictPcode: null,
    hoveredDistrictCode: null,
    theme: 'light',
    homeTheme: 'light',
    language: 'en',
    activeNewsCategory: 'All',
    searchQuery: '',
    selectedFoodPinId: null,
    hoveredFoodPinId: null,
    foodFlyToCoordinates: null,
    foodCategories: [],
    foodHasVideoOnly: false,
    foodSort: 'default',
    foodPins: [],
    isFoodListOpen: false,
    foodColocatedFilterIds: null,
    foodColocatedLabel: null,
    foodDistrictPcode: null,
    isTravelListOpen: false,
    travelColocatedFilterIds: null,
    travelColocatedLabel: null,
    travelDistrictPcode: null,
    travelCategories: [],
    travelSeasons: [],
    travelHasVideoOnly: false,
    travelShowNewsAlerts: true,
    travelSort: 'default',
    selectedTravelPinId: null,
    hoveredTravelPinId: null,
    travelFlyToCoordinates: null,
    closedDistrictPcode: null,
    selectedNewsPinId: null,
    hoveredNewsPinId: null,
    newsFlyToCoordinates: null,
    newsDate: '2026-12-08',
    newsScrubberMinute: null,
    newsCategories: [],
    newsColocatedFilterIds: null,
    newsColocatedTravelOnly: false,
    newsColocatedCategory: 'all',
    newsColocatedLabel: null,
    newsColocatedScopeKind: null,
    newsStatus: { loading: false, sseConnected: false, error: null },
    newsDaySlice: null,
    travelNewsAlertsSlice: null,
    newsNationalClusters: [],
    alertsOverlay: null,
    alertsList: [],
    selectedAlertId: null,
    hoveredAlertPinId: null,
    alertFlyToCoordinates: null,
    alertsStatus: { loading: false, sseConnected: false, unsupported: false, error: null },
    alertCategories: [],
    alertSeverities: [],
    alertHighPriorityOnly: false,
    alertShowNational: true,
    weatherMetric: 'rain',
    weatherHour: null,
    weatherOverlay: null,
    weatherStatus: { loading: false, source: null, error: null },
    activeDevelopingEventId: null,
    activeDevelopingEventDetail: null,
    selectedEventBstDate: null,
    selectedEventStepId: null,
  });
}

describe('useMapStore lens, overlay & selection rules', () => {
  it('starts with calm first-visit defaults (plain light map, alerts & weather off, labels auto)', () => {
    const s = useMapStore.getState();
    assert.equal(s.lens, 'map');
    assert.deepEqual(s.overlays, { alerts: false, weather: false, labels: 'auto' });
    assert.equal(s.theme, 'light');
    assert.equal(s.language, 'en');
  });

  beforeEach(() => {
    resetStore();
  });

  it('keeps exactly one lens and makes setLens(current) a no-op', () => {
    const store = useMapStore;
    store.getState().selectDistrict('dhaka', 'alert');
    const before = store.getState();

    store.getState().setLens(before.lens);
    const after = store.getState();

    assert.equal(after.lens, before.lens);
    assert.equal(after.panel.section, 'alerts');
    assert.deepEqual(after.selection, { kind: 'district', slug: 'dhaka' });
    assert.equal(after.overlays, before.overlays);
  });

  it('setLens clears place/story selections from the previous lens', () => {
    const store = useMapStore;
    store.getState().selectPlace('pin-123', 'map', [90.41, 23.81]);
    assert.equal(store.getState().lens, 'food');
    assert.deepEqual(store.getState().selection, { kind: 'place', id: 'pin-123' });
    assert.equal(store.getState().panel.open, true);

    store.getState().setLens('map');
    assert.equal(store.getState().lens, 'map');
    assert.equal(store.getState().selection, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().selectedFoodPinId, null);

    store.getState().selectStory('story-456', 'news');
    assert.equal(store.getState().lens, 'news');
    assert.deepEqual(store.getState().selection, { kind: 'story', id: 'story-456' });

    store.getState().setLens('food');
    assert.equal(store.getState().lens, 'food');
    assert.equal(store.getState().selection, null);
    assert.equal(store.getState().panel.open, false);
  });

  it('setLens keeps an open district selected and updates panel.section to follow the lens', () => {
    const store = useMapStore;
    store.getState().setLens('map');
    store.getState().selectDistrict('sylhet', 'map');
    assert.deepEqual(store.getState().selection, { kind: 'district', slug: 'sylhet' });
    assert.equal(store.getState().panel.section, 'overview');

    store.getState().setLens('food');
    assert.deepEqual(store.getState().selection, { kind: 'district', slug: 'sylhet' });
    assert.equal(store.getState().panel.open, true);
    assert.equal(store.getState().panel.section, 'food');

    store.getState().setLens('news');
    assert.deepEqual(store.getState().selection, { kind: 'district', slug: 'sylhet' });
    assert.equal(store.getState().panel.section, 'news');

    store.getState().setLens('map');
    assert.deepEqual(store.getState().selection, { kind: 'district', slug: 'sylhet' });
    assert.equal(store.getState().panel.section, 'overview');
  });

  it('selectDistrict routes panel.section by source first, then active lens', () => {
    const store = useMapStore;

    store.getState().setLens('food');
    store.getState().selectDistrict('khulna', 'alert');
    assert.equal(store.getState().panel.section, 'alerts');
    assert.equal(store.getState().panel.source, 'alert');

    store.getState().selectDistrict('khulna', 'news');
    assert.equal(store.getState().panel.section, 'news');

    store.getState().setLens('map');
    store.getState().selectDistrict('dhaka', 'map');
    assert.equal(store.getState().panel.section, 'overview');
    assert.equal(store.getState().selectedDistrictPcode, 'BD3026');

    store.getState().setLens('food');
    store.getState().selectDistrict('dhaka', 'map');
    assert.equal(store.getState().panel.section, 'food');

    store.getState().setLens('news');
    store.getState().selectDistrict('dhaka', 'map');
    assert.equal(store.getState().panel.section, 'news');
  });

  it('keeps place names on auto and enforces mutual exclusion for alerts/weather overlays', () => {
    const store = useMapStore;
    store.getState().setLens('food');
    assert.equal(store.getState().overlays.labels, 'auto');
    assert.equal(store.getState().lens, 'food');

    store.getState().setOverlay('alerts', true);
    assert.equal(store.getState().overlays.alerts, true);
    assert.equal(store.getState().lens, 'map');
  });

  it('persists theme and language in localStorage (ab.theme, ab.lang) and guards SSR', () => {
    // SSR / no-window safety
    useMapStore.getState().setTheme('light');
    useMapStore.getState().setLanguage('bn');
    assert.equal(useMapStore.getState().theme, 'light');
    assert.equal(useMapStore.getState().language, 'bn');

    // Mock browser window.localStorage
    const backing = new Map<string, string>();
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        localStorage: {
          getItem: (k: string) => backing.get(k) ?? null,
          setItem: (k: string, v: string) => {
            backing.set(k, v);
          },
          removeItem: (k: string) => {
            backing.delete(k);
          },
        },
      },
    });

    try {
      useMapStore.getState().setTheme('dark');
      useMapStore.getState().setLanguage('en');
      assert.equal(backing.get(STORAGE_KEY_THEME), 'dark');
      assert.equal(backing.get(STORAGE_KEY_LANG), 'en');

      backing.set(STORAGE_KEY_THEME, 'light');
      backing.set(STORAGE_KEY_LANG, 'bn');
      useMapStore.getState().hydratePreferences();
      assert.equal(useMapStore.getState().theme, 'light');
      assert.equal(useMapStore.getState().language, 'bn');
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: prevWindow,
      });
    }
  });
});

describe('useMapStore v2.2 News & Official Alerts mutations and drawer mutual exclusion', () => {
  beforeEach(() => {
    resetStore();
  });

  it('upserts, merges, and removes News features cleanly', () => {
    const store = useMapStore;
    const epochInSlice = bstDateMinuteToEpoch('2026-12-08', 600);
    const feat1: NewsPinFeature = {
      type: 'Feature',
      id: 'news-1',
      geometry: { type: 'Point', coordinates: [90.41, 23.81] },
      properties: {
        id: 'news-1',
        pin_type: 'news',
        district_id: 'BD3026',
        upazila_id: null,
        location_precision: 'District-wide',
        corroboration_index: 80,
        category: 'transport',
        is_travel_alert: true,
        event_time: '2026-12-08T10:00:00+06:00',
        event_time_epoch: epochInSlice,
        headline_en: 'Initial headline',
        headline_bn: 'প্রাথমিক শিরোনাম',
      },
    };

    store.getState().upsertNewsFeature(feat1);
    assert.equal(store.getState().newsDaySlice?.features.length, 1);

    store.getState().upsertNewsFeature({
      ...feat1,
      properties: { ...feat1.properties, headline_en: 'Updated headline' },
    });
    assert.equal(store.getState().newsDaySlice?.features.length, 1);
    assert.equal(
      store.getState().newsDaySlice?.features[0].properties.headline_en,
      'Updated headline'
    );

    store.getState().openNewsPin('news-1', [90.41, 23.81]);
    store.getState().removeNewsFeature({
      id: 'news-1',
      merged_into_id: 'news-2',
      date: '2026-12-08',
    });
    assert.equal(store.getState().newsDaySlice?.features.length, 0);
    assert.equal(store.getState().selectedNewsPinId, 'news-2');
  });

  it('syncs travelNewsAlertsSlice on upsertNewsFeature edits, appends, and travel-flag demotions', () => {
    const store = useMapStore;
    const epochInSlice = bstDateMinuteToEpoch('2026-12-08', 600);
    const travelFeat1: NewsPinFeature = {
      type: 'Feature',
      id: 'travel-news-1',
      geometry: { type: 'Point', coordinates: [90.41, 23.81] },
      properties: {
        id: 'travel-news-1',
        pin_type: 'news',
        district_id: 'BD3026',
        upazila_id: null,
        location_precision: 'District-wide',
        corroboration_index: 82,
        category: 'transport',
        is_travel_alert: true,
        event_time: '2026-12-08T10:00:00+06:00',
        event_time_epoch: epochInSlice,
        headline_en: 'Highway closed',
        headline_bn: 'মহাসড়ক বন্ধ',
      },
    };
    const travelFeat2: NewsPinFeature = {
      ...travelFeat1,
      id: 'travel-news-2',
      properties: {
        ...travelFeat1.properties,
        id: 'travel-news-2',
        headline_en: 'Ferry delayed',
        headline_bn: 'ফেরি বিলম্বিত',
      },
    };

    // Unloaded travelNewsAlertsSlice stays null on upsert
    store.getState().upsertNewsFeature(travelFeat1);
    assert.equal(store.getState().travelNewsAlertsSlice, null);

    // Load travelNewsAlertsSlice with travelFeat1
    store.getState().setTravelNewsAlertsSlice({
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date: '2026-12-08',
        timezone: 'Asia/Dhaka',
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: epochInSlice - 7200,
      },
      features: [travelFeat1],
    });

    // Update existing travel alert
    store.getState().upsertNewsFeature({
      ...travelFeat1,
      properties: { ...travelFeat1.properties, headline_en: 'Highway partially reopened' },
    });
    assert.equal(store.getState().travelNewsAlertsSlice?.features.length, 1);
    assert.equal(
      store.getState().travelNewsAlertsSlice?.features[0].properties.headline_en,
      'Highway partially reopened'
    );

    // Append new travel alert when travelNewsAlertsSlice is loaded
    store.getState().upsertNewsFeature(travelFeat2);
    assert.equal(store.getState().travelNewsAlertsSlice?.features.length, 2);

    // SSE edit flipping is_travel_alert from true -> false removes demoted story from travelNewsAlertsSlice
    store.getState().upsertNewsFeature({
      ...travelFeat1,
      properties: {
        ...travelFeat1.properties,
        is_travel_alert: false,
        headline_en: 'Highway fully cleared',
      },
    });
    assert.deepEqual(
      store.getState().travelNewsAlertsSlice?.features.map((f) => f.id),
      ['travel-news-2']
    );
    assert.equal(
      store.getState().newsDaySlice?.features.find((f) => f.id === 'travel-news-1')?.properties
        .is_travel_alert,
      false
    );
  });

  it('removes matching feature id from both newsDaySlice and travelNewsAlertsSlice', () => {
    const store = useMapStore;
    const epochInSlice = bstDateMinuteToEpoch('2026-12-08', 600);
    const feat: NewsPinFeature = {
      type: 'Feature',
      id: 'shared-news-1',
      geometry: { type: 'Point', coordinates: [90.41, 23.81] },
      properties: {
        id: 'shared-news-1',
        pin_type: 'news',
        district_id: 'BD3026',
        upazila_id: null,
        location_precision: 'District-wide',
        corroboration_index: 90,
        category: 'transport',
        is_travel_alert: true,
        event_time: '2026-12-08T10:00:00+06:00',
        event_time_epoch: epochInSlice,
        headline_en: 'Bridge alert',
        headline_bn: 'সেতু সতর্কতা',
      },
    };
    const slice = {
      type: 'FeatureCollection' as const,
      metadata: {
        overlay: 'news' as const,
        date: '2026-12-08',
        timezone: 'Asia/Dhaka' as const,
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: epochInSlice - 7200,
      },
      features: [feat],
    };

    // Case 1: Only travelNewsAlertsSlice loaded
    store.getState().setTravelNewsAlertsSlice(slice);
    store
      .getState()
      .removeNewsFeature({ id: 'shared-news-1', merged_into_id: null, date: '2026-12-08' });
    assert.equal(store.getState().travelNewsAlertsSlice?.features.length, 0);

    // Case 2: Both newsDaySlice and travelNewsAlertsSlice loaded
    store.getState().setNewsDaySlice(slice);
    store.getState().setTravelNewsAlertsSlice(slice);
    store
      .getState()
      .removeNewsFeature({ id: 'shared-news-1', merged_into_id: null, date: '2026-12-08' });
    assert.equal(store.getState().newsDaySlice?.features.length, 0);
    assert.equal(store.getState().travelNewsAlertsSlice?.features.length, 0);
  });

  it('upserts, transitions National, and expires Official Alerts across list and overlay', () => {
    const store = useMapStore;
    const baseOverlay: AlertOverlayFeatureCollection = {
      type: 'FeatureCollection',
      metadata: {
        overlay: 'alerts',
        timezone: 'Asia/Dhaka',
        high_priority_only: false,
        total_count: 0,
      },
      features: [],
    };
    store.getState().setAlertsOverlay(baseOverlay);

    const existingDetail: AlertDetail = {
      id: 'alert-1',
      pin_type: 'alert',
      source_id: 'bmd-cap',
      external_id: 'bmd-1',
      source_name_en: 'BMD CAP',
      source_name_bn: 'বিএমডি',
      agency_en: 'Bangladesh Meteorological Department',
      agency_bn: 'আবহাওয়া অধিদপ্তর',
      domain: 'bmd.gov.bd',
      priority_tier: 1,
      alert_category: 'weather_cyclone',
      severity: 'severe',
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: true,
      headline_en: 'Signal 3',
      headline_bn: '৩ নম্বর সংকেত',
      summary_en: 'Coastal squall',
      summary_bn: 'ঝোড়ো হাওয়া',
      instruction_en: null,
      instruction_bn: null,
      source_url: 'https://bmd.gov.bd/1',
      primary_district_id: 'BD2022',
      affected_district_ids: ['BD2022'],
      location_precision: 'District-wide',
      coordinates: [91.97, 21.44],
      issued_at: '2026-12-08T10:00:00+06:00',
      issued_at_epoch: 1796702400,
      expires_at: null,
      is_active: true,
      updated_at: '2026-12-08T10:00:00+06:00',
    };
    store.getState().setAlertsList([existingDetail]);

    const localizedUpsert: AlertUpsertedPayload = {
      id: 'alert-1',
      source_id: 'bmd-cap',
      external_id: 'bmd-1',
      alert_category: 'weather_cyclone',
      severity: 'extreme',
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: true,
      headline_en: 'Signal 4 upgraded',
      headline_bn: '৪ নম্বর সংকেত',
      summary_en: 'Upgraded warning',
      summary_bn: 'সতর্কতা বৃদ্ধি',
      instruction_en: 'Move to shelter',
      instruction_bn: 'আশ্রয়কেন্দ্রে যান',
      source_url: 'https://bmd.gov.bd/1',
      district_id: 'BD2022',
      affected_district_ids: ['BD2022', 'BD2015'],
      location_precision: 'District-wide',
      coordinates: [91.97, 21.44],
      issued_at: '2026-12-08T11:00:00+06:00',
      expires_at: null,
      is_active: true,
    };

    store.getState().upsertAlert(localizedUpsert);
    assert.equal(store.getState().alertsList.length, 1);
    assert.equal(store.getState().alertsList[0].severity, 'extreme');
    assert.equal(
      store.getState().alertsList[0].agency_en,
      'Bangladesh Meteorological Department'
    );
    assert.equal(store.getState().alertsOverlay?.features.length, 1);
    assert.equal(store.getState().alertsOverlay?.metadata.total_count, 1);

    // Transitioning alert to National removes its map pin while keeping it in alertsList
    store.getState().upsertAlert({
      ...localizedUpsert,
      location_precision: 'National',
      district_id: null,
      coordinates: null,
    });
    assert.equal(store.getState().alertsList.length, 1);
    assert.equal(store.getState().alertsOverlay?.features.length, 0);
    assert.equal(store.getState().alertsOverlay?.metadata.total_count, 0);

    // Re-localize then expire via SSE alert_expired
    store.getState().upsertAlert(localizedUpsert);
    store.getState().openAlertDetail('alert-1', [91.97, 21.44]);
    assert.equal(store.getState().selectedAlertId, 'alert-1');

    store.getState().expireAlert({
      id: 'alert-1',
      source_id: 'bmd-cap',
      alert_category: 'weather_cyclone',
      severity: 'extreme',
      is_high_priority: true,
      district_id: 'BD2022',
    });
    assert.equal(store.getState().alertsList.length, 0);
    assert.equal(store.getState().alertsOverlay?.features.length, 0);
    assert.equal(store.getState().selectedAlertId, null);
  });

  it('keeps District, Food, News, and Alert drawers mutually exclusive', () => {
    const store = useMapStore;

    store.getState().selectDistrict('dhaka', 'map');
    assert.equal(store.getState().panel.open, true);

    store.getState().openAlertDetail('alert-99', [90.41, 23.81]);
    assert.equal(store.getState().selectedAlertId, 'alert-99');
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().selectedFoodPinId, null);
    assert.equal(store.getState().selectedNewsPinId, null);

    store.getState().openNewsPin('news-99', [90.41, 23.81]);
    assert.equal(store.getState().selectedNewsPinId, 'news-99');
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().selectedFoodPinId, null);

    store.getState().openFoodPin('food-99', [90.41, 23.81]);
    assert.equal(store.getState().selectedFoodPinId, 'food-99');
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().selectedAlertId, null);

    store.getState().selectDistrict('sylhet', 'alert');
    assert.equal(store.getState().panel.open, true);
    assert.equal(store.getState().selectedFoodPinId, null);
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().selectedAlertId, null);

    store.getState().openAlertDetail('alert-100');
    store.getState().closeAlertDetail();
    assert.equal(store.getState().selectedAlertId, null);
  });

  it('toggles Official Alert overlay filters and closes AlertDetailDrawer when overlay turns off', () => {
    const store = useMapStore;

    store.getState().setOverlay('alerts', true);
    store.getState().openAlertDetail('alert-200', [90.41, 23.81]);
    assert.equal(store.getState().selectedAlertId, 'alert-200');

    store.getState().toggleAlertCategory('unrest');
    store.getState().toggleAlertCategory('law_enforcement');
    assert.deepEqual(store.getState().alertCategories, ['unrest', 'law_enforcement']);
    store.getState().toggleAlertCategory('unrest');
    assert.deepEqual(store.getState().alertCategories, ['law_enforcement']);

    store.getState().toggleAlertSeverity('severe');
    store.getState().setAlertHighPriorityOnly(true);
    store.getState().setAlertShowNational(false);
    assert.deepEqual(store.getState().alertSeverities, ['severe']);
    assert.equal(store.getState().alertHighPriorityOnly, true);
    assert.equal(store.getState().alertShowNational, false);

    store.getState().resetAlertFilters();
    assert.deepEqual(store.getState().alertCategories, []);
    assert.deepEqual(store.getState().alertSeverities, []);
    assert.equal(store.getState().alertHighPriorityOnly, false);
    assert.equal(store.getState().alertShowNational, true);

    store.getState().setOverlay('alerts', false);
    assert.equal(store.getState().overlays.alerts, false);
    assert.equal(store.getState().selectedAlertId, null);
  });

  it('manages Phase 3 Weather overlay, metric, BST hour, and DistrictPanel weather tab routing', () => {
    const store = useMapStore;

    // Turning weather ON from food lens resets lens to map and switches open district to weather section
    store.getState().setLens('food');
    store.getState().selectDistrict('dhaka', 'map');
    assert.equal(store.getState().panel.section, 'food');

    store.getState().setOverlay('weather', true);
    assert.equal(store.getState().lens, 'map');
    assert.equal(store.getState().overlays.weather, true);
    assert.equal(store.getState().panel.section, 'weather');

    // Selecting another district while weather overlay is active defaults to weather section
    store.getState().selectDistrict('sylhet', 'map');
    assert.equal(store.getState().panel.section, 'weather');
    assert.equal(store.getState().selectedDistrictPcode, 'BD6091');

    // Metric and BST hour mutations
    store.getState().setWeatherMetric('temp');
    store.getState().setWeatherHour(14);
    assert.equal(store.getState().weatherMetric, 'temp');
    assert.equal(store.getState().weatherHour, 14);

    // Switching to food, travel, or news lens turns weather overlay off cleanly
    store.getState().setLens('news');
    assert.equal(store.getState().overlays.weather, false);
  });

  it('manages Travel v0.1 lens, destination selection, filters, and co-rendered News travel alert clicks', () => {
    const store = useMapStore;

    assert.equal(store.getState().travelShowNewsAlerts, true);

    store.getState().selectTravelPlace('travel-poi-1', 'map', [91.97, 21.43]);
    assert.equal(store.getState().lens, 'travel');
    assert.deepEqual(store.getState().selection, {
      kind: 'travel_place',
      id: 'travel-poi-1',
    });
    assert.equal(store.getState().selectedTravelPinId, 'travel-poi-1');
    assert.equal(store.getState().panel.open, true);
    assert.equal(store.getState().panel.section, 'travel');

    // Clicking a co-rendered News travel alert keeps lens === 'travel' while opening NewsPinDrawer
    store.getState().openCoRenderedTravelAlertPin('news-alert-1', [91.98, 21.44]);
    assert.equal(store.getState().lens, 'travel');
    assert.equal(store.getState().selectedNewsPinId, 'news-alert-1');
    assert.equal(store.getState().selectedTravelPinId, null);

    // Turning off travelShowNewsAlerts clears any open co-rendered News travel alert drawer
    store.getState().setTravelShowNewsAlerts(false);
    assert.equal(store.getState().travelShowNewsAlerts, false);
    assert.equal(store.getState().selectedNewsPinId, null);

    // Turning off travelShowNewsAlerts while colocated travel news panel is open clears district selection
    store.getState().setTravelShowNewsAlerts(true);
    store.getState().openColocatedNews('dhaka', ['n1', 'n2'], true);
    assert.equal(store.getState().selectedDistrictCode, 'dhaka');
    assert.equal(store.getState().selectedDistrictPcode, 'BD3026');
    store.getState().setTravelShowNewsAlerts(false);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);

    // Category and season toggles
    store.getState().toggleTravelCategory('beach_coast');
    store.getState().toggleTravelSeason('winter');
    assert.deepEqual(store.getState().travelCategories, ['beach_coast']);
    assert.deepEqual(store.getState().travelSeasons, ['winter']);
  });

  it('opens colocated news preserving travel lens and resets colocated filters on navigation', () => {
    const store = useMapStore;

    store.getState().setLens('travel');
    store.getState().openColocatedNews('dhaka', ['a', 'b'], true);

    assert.equal(store.getState().lens, 'travel');
    assert.equal(store.getState().panel.open, true);
    assert.equal(store.getState().panel.section, 'news');
    assert.equal(store.getState().selectedDistrictCode, 'dhaka');
    assert.equal(store.getState().selectedDistrictPcode, 'BD3026');
    assert.deepEqual(store.getState().newsColocatedFilterIds, ['a', 'b']);
    assert.equal(store.getState().newsColocatedTravelOnly, true);

    store.getState().clearNewsColocatedFilter();
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], true);
    store.getState().selectDistrict('sylhet', 'map');
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], true);
    store.getState().closePanel();
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], true);
    store.getState().setLens('news');
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], false);
    store.getState().selectPlace('food-1', 'map');
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], false);
    store.getState().selectTravelPlace('travel-1', 'map');
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);

    store.getState().selectDistrict('dhaka', 'map');
    store.getState().openColocatedNews(null, ['c', 'd'], false);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
    assert.deepEqual(store.getState().newsColocatedFilterIds, ['c', 'd']);

    store.getState().selectDistrict('dhaka', 'map');
    store.getState().openColocatedNews('unknown-district-slug', ['e'], false);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
  });

  it('stores and resets newsColocatedCategory and newsColocatedLabel for beat-filtered orbit clicks', () => {
    const store = useMapStore;

    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], false, {
      initialCategory: 'crime',
      scopeLabel: 'DC Office · Dhaka',
    });
    assert.equal(store.getState().newsColocatedCategory, 'crime');
    assert.equal(store.getState().newsColocatedLabel, 'DC Office · Dhaka');
    assert.deepEqual(store.getState().newsColocatedFilterIds, ['a', 'b']);

    // Calling without opts resets category and label to defaults
    store.getState().openColocatedNews('dhaka', ['c'], true);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);

    store.getState().openColocatedNews('dhaka', ['a', 'b'], false, {
      initialCategory: 'crime',
      scopeLabel: 'DC Office · Dhaka',
    });
    store.getState().clearNewsColocatedFilter();
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);

    for (const resetAction of [
      () => store.getState().selectDistrict('sylhet', 'map'),
      () => store.getState().closePanel(),
      () => store.getState().setLens('food'),
      () => store.getState().selectPlace('food-1', 'map'),
      () => store.getState().selectTravelPlace('travel-1', 'map'),
    ]) {
      store.getState().openColocatedNews('dhaka', ['a', 'b'], false, {
        initialCategory: 'crime',
        scopeLabel: 'DC Office · Dhaka',
      });
      resetAction();
      assert.equal(store.getState().newsColocatedCategory, 'all');
      assert.equal(store.getState().newsColocatedLabel, null);
    }
  });
});

describe('useMapStore district switch moves the lens district filter', () => {
  beforeEach(() => {
    resetStore();
  });

  const state = () => useMapStore.getState();

  for (const lens of ['food', 'travel'] as const) {
    const filter = () =>
      lens === 'food' ? state().foodDistrictPcode : state().travelDistrictPcode;
    const setFilter = (pcode: string | null) =>
      lens === 'food'
        ? state().setFoodDistrictPcode(pcode)
        : state().setTravelDistrictPcode(pcode);
    const openTangailOnTab = () => {
      state().setLens(lens);
      state().selectDistrict('tangail', 'map');
      setFilter('BD3093');
    };

    it(`moves the ${lens} filter to the newly picked district and keeps the tab`, () => {
      openTangailOnTab();
      state().selectDistrict('sirajganj', 'search');

      assert.equal(filter(), 'BD5088');
      assert.equal(state().panel.section, lens);
      assert.equal(state().panel.open, true);
      assert.equal(state().panel.minimized, false);
    });

    it(`moves an active ${lens} filter after the panel was closed`, () => {
      openTangailOnTab();
      state().closePanel();
      state().selectDistrict('sirajganj', 'map');

      assert.equal(filter(), 'BD5088');
    });

    it(`leaves a cleared ${lens} filter cleared until the district changes`, () => {
      openTangailOnTab();
      setFilter(null);
      state().selectDistrict('tangail', 'map');
      assert.equal(filter(), null);

      state().selectDistrict('sirajganj', 'map');
      assert.equal(filter(), 'BD5088');
    });

    it(`keeps a ${lens} filter from the URL when the first district is picked`, () => {
      // The location lookup on page load picks a district the same way a map click does
      const param = lens === 'food' ? 'fd' : 'td';
      applyParsedV2UrlToStore(parseV2UrlState(`?lens=${lens}&${param}=tangail`));
      state().selectDistrict('sirajganj', 'map');

      assert.equal(filter(), 'BD3093');
    });

    it(`never adds a ${lens} filter when the panel was closed with none`, () => {
      state().setLens(lens);
      state().selectDistrict('tangail', 'map');
      state().closePanel();
      state().selectDistrict('sirajganj', 'map');

      assert.equal(filter(), null);
    });
  }

  it('leaves both filters alone on the plain map', () => {
    state().setFoodDistrictPcode('BD3093');
    state().setTravelDistrictPcode('BD3093');
    state().selectDistrict('sirajganj', 'map');

    assert.equal(state().foodDistrictPcode, 'BD3093');
    assert.equal(state().travelDistrictPcode, 'BD3093');
  });

  it('keeps the Alerts tab on a map switch but follows an alert or news source', () => {
    state().selectDistrict('tangail', 'alert');
    state().selectDistrict('sirajganj', 'map');
    assert.equal(state().panel.section, 'alerts');

    state().selectDistrict('tangail', 'news');
    assert.equal(state().panel.section, 'news');
  });

  it('leaves URL state as parsed: hydration and Back/Forward are not a switch', () => {
    state().setLens('food');
    state().selectDistrict('tangail', 'map');
    state().setFoodDistrictPcode('BD3093');

    applyParsedV2UrlToStore(parseV2UrlState('?lens=food&d=sirajganj'));

    assert.equal(state().selectedDistrictPcode, 'BD5088');
    assert.equal(state().foodDistrictPcode, null);
  });
});

describe('useMapStore Task 1 state integrity fixes', () => {
  beforeEach(() => {
    resetStore();
  });

  it('preserves weather metric, hour, and overlay when selecting a district while weather is active', () => {
    const store = useMapStore;
    const weatherOverlay = {
      overlay: 'weather',
      schema_version: 1,
      issued_at: '2026-12-08T10:00:00+06:00',
      window_start: '2026-12-08T10:00:00+06:00',
      window_hours: 24,
      timezone: 'Asia/Dhaka',
      districts: [],
    } as unknown as WeatherOverlayResponse;

    store.getState().setOverlay('weather', true);
    store.getState().setWeatherMetric('temp');
    store.getState().setWeatherHour(14);
    store.getState().setWeatherOverlay(weatherOverlay);
    store.getState().setWeatherStatus({ loading: false, source: 'live', error: null });

    store.getState().selectDistrict('dhaka', 'map');

    assert.equal(store.getState().overlays.weather, true);
    assert.equal(store.getState().weatherMetric, 'temp');
    assert.equal(store.getState().weatherHour, 14);
    assert.notEqual(store.getState().weatherOverlay, null);
    assert.equal(store.getState().weatherStatus.source, 'live');
  });

  it('unminimizes the panel when setPanelDetent is called with the same or a different detent', () => {
    const store = useMapStore;
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    assert.equal(store.getState().panel.minimized, true);
    assert.equal(store.getState().panel.detent, 'full');

    store.getState().setPanelDetent('full');
    assert.equal(store.getState().panel.minimized, false);
    assert.equal(store.getState().panel.detent, 'full');

    store.getState().setPanelMinimized(true);
    store.getState().setPanelDetent('half');
    assert.equal(store.getState().panel.minimized, false);
    assert.equal(store.getState().panel.detent, 'half');
  });

  it('clears stale news pin, colocated state, and developing event in selectStory', () => {
    const store = useMapStore;
    useMapStore.setState({
      selectedNewsPinId: 'old-pin',
      newsFlyToCoordinates: [90.4, 23.8],
      newsColocatedFilterIds: ['a', 'b'],
      newsColocatedTravelOnly: true,
      newsColocatedCategory: 'crime',
      newsColocatedLabel: 'DC Office · Dhaka',
      activeDevelopingEventId: 'ev-1',
    });

    store.getState().selectStory('story-1', 'search', 'dhaka');

    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().newsFlyToCoordinates, null);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
    assert.equal(store.getState().activeDevelopingEventId, null);
    assert.deepEqual(store.getState().selection, { kind: 'story', id: 'story-1' });
    assert.equal(store.getState().selectedDistrictCode, 'dhaka');
    assert.equal(store.getState().selectedDistrictPcode, 'BD3026');
  });

  it('clears colocated news state when setNewsDate changes the date', () => {
    const store = useMapStore;
    store.getState().openColocatedNews('dhaka', ['a', 'b'], true, {
      initialCategory: 'transport',
      scopeLabel: 'Highway Stack',
    });

    store.getState().setNewsDate('2026-12-08');
    assert.deepEqual(store.getState().newsColocatedFilterIds, ['a', 'b']);

    store.getState().setNewsDate('2026-12-09');
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
  });

  it('clears selection in openColocatedNews when district slug is null or invalid', () => {
    const store = useMapStore;
    store.getState().selectDistrict('dhaka', 'map');
    assert.deepEqual(store.getState().selection, { kind: 'district', slug: 'dhaka' });

    store.getState().openColocatedNews(null, ['a'], false);
    assert.equal(store.getState().selection, null);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
  });

  it('enables alerts overlay, disables weather overlay, and clears food/news hover & colocated state in openAlertDetail', () => {
    const store = useMapStore;
    useMapStore.setState({
      overlays: { alerts: false, weather: true, labels: 'auto' },
      isFoodListOpen: true,
      hoveredFoodPinId: 'food-1',
      hoveredNewsPinId: 'news-1',
      newsColocatedFilterIds: ['a'],
      newsColocatedTravelOnly: true,
      newsColocatedCategory: 'crime',
      newsColocatedLabel: 'DC Office · Dhaka',
    });

    store.getState().openAlertDetail('alert-1', [90.4, 23.8]);

    assert.equal(store.getState().overlays.alerts, true);
    assert.equal(store.getState().overlays.weather, false);
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().hoveredFoodPinId, null);
    assert.equal(store.getState().hoveredNewsPinId, null);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
  });

  it('clears colocated news state on openNewsPin, openCoRenderedTravelAlertPin, and setOverlay alerts/weather', () => {
    const store = useMapStore;

    const seedColocated = () =>
      store.getState().openColocatedNews('dhaka', ['a'], true, {
        initialCategory: 'crime',
        scopeLabel: 'Scope',
      });

    seedColocated();
    useMapStore.setState({ isFoodListOpen: true });
    store.getState().openNewsPin('news-1', [90.4, 23.8]);
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);

    seedColocated();
    store.getState().openCoRenderedTravelAlertPin('news-2', [90.4, 23.8]);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);

    seedColocated();
    store.getState().setOverlay('alerts', true);
    assert.equal(store.getState().newsColocatedFilterIds, null);

    seedColocated();
    store.getState().setOverlay('weather', true);
    assert.equal(store.getState().newsColocatedFilterIds, null);
  });

  it('filters newsNationalClusters and updates story selection on removeNewsFeature even when slices are null', () => {
    const store = useMapStore;
    const nat1: NewsPinDetail = {
      id: 'nat-1',
      pin_type: 'news',
      district_id: null,
      district_name_en: null,
      district_name_bn: null,
      upazila_id: null,
      upazila_name_en: null,
      upazila_name_bn: null,
      location_precision: 'National',
      resolved_landmark: null,
      coordinates: null,
      category: 'politics',
      is_travel_alert: false,
      event_time: '2026-12-08T10:00:00+06:00',
      event_time_epoch: bstDateMinuteToEpoch('2026-12-08', 600),
      event_time_confidence: 'high',
      published_time: '2026-12-08T10:05:00+06:00',
      headline_en: 'National 1',
      headline_bn: 'জাতীয় ১',
      summary_en: 'Summary 1',
      summary_bn: 'সারাংশ ১',
      corroboration_index: 80,
      coverage_breakdown: {
        international_count: 0,
        national_count: 2,
        local_count: 0,
        unique_original_count: 2,
        syndicated_duplicate_count: 0,
      },
      fact_attributions: [],
      sources: [],
      portal_url: 'https://example.com/nat-1',
    };
    const nat2: NewsPinDetail = { ...nat1, id: 'nat-2', headline_en: 'National 2' };

    useMapStore.setState({
      newsDaySlice: null,
      travelNewsAlertsSlice: null,
      newsNationalClusters: [nat1, nat2],
      selection: { kind: 'story', id: 'nat-1' },
      selectedNewsPinId: 'nat-1',
    });

    store.getState().removeNewsFeature({
      id: 'nat-1',
      date: '2026-12-08',
      merged_into_id: 'nat-2',
    });

    assert.deepEqual(
      store.getState().newsNationalClusters.map((item) => item.id),
      ['nat-2']
    );
    assert.deepEqual(store.getState().selection, { kind: 'story', id: 'nat-2' });
    assert.equal(store.getState().selectedNewsPinId, 'nat-2');
  });
});

describe('useMapStore Task 2 state integrity & scoped colocated state', () => {
  beforeEach(() => {
    resetStore();
  });

  it('clears selectedDistrictCode and selectedDistrictPcode when selectPlace or selectTravelPlace opens a pin', () => {
    const store = useMapStore;

    store.getState().selectDistrict('dhaka', 'map');
    assert.equal(store.getState().selectedDistrictCode, 'dhaka');
    assert.equal(store.getState().selectedDistrictPcode, 'BD3026');

    store.getState().selectPlace('food-1', 'map', [90.41, 23.81]);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);

    store.getState().selectDistrict('sylhet', 'map');
    assert.equal(store.getState().selectedDistrictCode, 'sylhet');
    assert.equal(store.getState().selectedDistrictPcode, 'BD6091');

    store.getState().selectTravelPlace('travel-1', 'map', [91.87, 24.89]);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
  });

  it('openColocatedNews keeps panel.open false when slug is null or unknown while still clearing district and storing filterIds', () => {
    const store = useMapStore;

    store.getState().selectDistrict('dhaka', 'map');
    store.getState().openColocatedNews(null, ['n1', 'n2'], false);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
    assert.deepEqual(store.getState().newsColocatedFilterIds, ['n1', 'n2']);

    store.getState().selectDistrict('dhaka', 'map');
    store.getState().openColocatedNews('unknown-slug', ['n3'], true);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
    assert.deepEqual(store.getState().newsColocatedFilterIds, ['n3']);
  });

  it('clears selectedNewsPinId when setNewsDate, setNewsScrubberMinute, or toggleNewsCategory hides the active story', () => {
    const store = useMapStore;
    const crimeEpoch = bstDateMinuteToEpoch('2026-12-08', 600);
    const crimeFeature: NewsPinFeature = {
      type: 'Feature',
      id: 'news-crime-1',
      geometry: { type: 'Point', coordinates: [90.41, 23.81] },
      properties: {
        id: 'news-crime-1',
        pin_type: 'news',
        district_id: 'BD3026',
        upazila_id: null,
        location_precision: 'Exact',
        corroboration_index: 80,
        category: 'crime',
        is_travel_alert: false,
        event_time: '2026-12-08T10:00:00+06:00',
        event_time_epoch: crimeEpoch,
        headline_en: 'Crime story',
        headline_bn: 'অপরাধের খবর',
      },
    };
    const seedSlice = () =>
      store.getState().setNewsDaySlice({
        type: 'FeatureCollection',
        metadata: {
          overlay: 'news',
          date: '2026-12-08',
          timezone: 'Asia/Dhaka',
          window_default_minutes: 60,
          decay_tail_minutes: 60,
          lookback_start_epoch: bstDateMinuteToEpoch('2026-12-08', 0) - 7200,
        },
        features: [crimeFeature],
      });

    // setNewsDate clears selectedNewsPinId, flyTo, and story selection when date changes
    seedSlice();
    store.getState().openNewsPin('news-crime-1', [90.41, 23.81]);
    store.getState().setNewsDate('2026-12-08');
    assert.equal(store.getState().selectedNewsPinId, 'news-crime-1');

    store.getState().setNewsDate('2026-12-09');
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().newsFlyToCoordinates, null);
    assert.equal(store.getState().selection, null);

    // setNewsScrubberMinute clears when story falls outside the window, keeps when inside
    store.getState().setNewsDate('2026-12-08');
    seedSlice();
    store.getState().openNewsPin('news-crime-1', [90.41, 23.81]);
    store.getState().setNewsScrubberMinute(660);
    assert.equal(store.getState().selectedNewsPinId, 'news-crime-1');

    store.getState().setNewsScrubberMinute(540);
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().newsFlyToCoordinates, null);
    assert.equal(store.getState().selection, null);

    // toggleNewsCategory clears when active story category is excluded
    store.getState().setNewsScrubberMinute(null);
    store.getState().openNewsPin('news-crime-1', [90.41, 23.81]);
    store.getState().toggleNewsCategory('transport');
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().newsFlyToCoordinates, null);
    assert.equal(store.getState().selection, null);

    // toggleNewsCategory keeps when active story category is included
    store.getState().clearNewsCategories();
    store.getState().openNewsPin('news-crime-1', [90.41, 23.81]);
    store.getState().toggleNewsCategory('crime');
    assert.equal(store.getState().selectedNewsPinId, 'news-crime-1');

    // clearNewsCategories keeps when time window includes it, clears if time excludes it
    store.getState().clearNewsCategories();
    assert.equal(store.getState().selectedNewsPinId, 'news-crime-1');
  });

  it('keeps newsStatus.sseConnected true when switching from news to travel with travelShowNewsAlerts enabled', () => {
    const store = useMapStore;

    store.getState().setLens('news');
    store.getState().setNewsStatus({ sseConnected: true });
    store.getState().setTravelShowNewsAlerts(true);
    store.getState().setLens('travel');
    assert.equal(store.getState().newsStatus.sseConnected, true);

    store.getState().setLens('news');
    store.getState().setNewsStatus({ sseConnected: true });
    store.getState().setTravelShowNewsAlerts(false);
    store.getState().setLens('travel');
    assert.equal(store.getState().newsStatus.sseConnected, false);

    store.getState().setLens('news');
    store.getState().setNewsStatus({ sseConnected: true });
    store.getState().setTravelShowNewsAlerts(true);
    store.getState().setLens('food');
    assert.equal(store.getState().newsStatus.sseConnected, false);
  });

  it('enterDevelopingEvent clears newsColocatedCategory and newsColocatedLabel', () => {
    const store = useMapStore;

    store.getState().openColocatedNews('dhaka', ['n1', 'n2'], false, {
      initialCategory: 'crime',
      scopeLabel: 'DC Office · Dhaka',
    });
    store.getState().enterDevelopingEvent('ev-123');
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
  });

  it('setTravelShowNewsAlerts(false) clears colocated news filters and travelNewsAlertsSlice', () => {
    const store = useMapStore;

    store.getState().setLens('travel');
    store.getState().setTravelNewsAlertsSlice({
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date: '2026-12-08',
        timezone: 'Asia/Dhaka',
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: 0,
      },
      features: [],
    });
    store.getState().openColocatedNews('dhaka', ['t1'], true, {
      initialCategory: 'transport',
      scopeLabel: 'Route Alerts',
    });
    assert.equal(store.getState().panel.open, true);
    assert.deepEqual(store.getState().selection, { kind: 'district', slug: 'dhaka' });

    store.getState().setTravelShowNewsAlerts(false);
    assert.equal(store.getState().travelShowNewsAlerts, false);
    assert.equal(store.getState().travelNewsAlertsSlice, null);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().selection, null);
  });

  it("setLens('travel') resets stale newsDate and newsScrubberMinute from news lens", () => {
    const store = useMapStore;

    store.getState().setLens('news');
    store.getState().setNewsDate('2026-01-15');
    store.getState().setNewsScrubberMinute(420);
    store.getState().setTravelNewsAlertsSlice({
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date: '2026-01-15',
        timezone: 'Asia/Dhaka',
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: 0,
      },
      features: [],
    });

    store.getState().setLens('travel');
    assert.equal(store.getState().newsDate, getTodayBstDate());
    assert.equal(store.getState().newsScrubberMinute, null);
    assert.equal(store.getState().travelNewsAlertsSlice, null);
  });

  it("defaults newsDate to yesterday BST and restores yesterday when switching from travel to news", () => {
    const initialNewsDate = useMapStore.getInitialState().newsDate;
    assert.equal(initialNewsDate, getYesterdayBstDate());

    const store = useMapStore;
    store.getState().setLens('news');
    store.getState().setNewsDate('2026-01-15');
    store.getState().setNewsScrubberMinute(420);

    store.getState().setLens('travel');
    assert.equal(store.getState().newsDate, getTodayBstDate());
    assert.equal(store.getState().newsScrubberMinute, null);

    store.getState().setLens('news');
    assert.equal(store.getState().newsDate, getYesterdayBstDate());
    assert.equal(store.getState().newsScrubberMinute, null);
  });

  it('alert filter changes clear selectedAlertId when excluded, and openAlertDetail selectively relaxes only conflicting filters', () => {
    const store = useMapStore;
    const baseAlert: AlertDetail = {
      id: 'alert-local',
      pin_type: 'alert',
      source_id: 'bmd-cap',
      external_id: 'ext-1',
      source_name_en: 'BMD',
      source_name_bn: 'বিএমডি',
      agency_en: 'BMD',
      agency_bn: 'বিএমডি',
      domain: 'bmd.gov.bd',
      priority_tier: 1,
      alert_category: 'weather_cyclone',
      severity: 'severe',
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: false,
      headline_en: 'Local storm',
      headline_bn: 'স্থানীয় ঝড়',
      summary_en: 'Summary',
      summary_bn: 'সারাংশ',
      instruction_en: null,
      instruction_bn: null,
      source_url: 'https://bmd.gov.bd/1',
      primary_district_id: 'BD3026',
      affected_district_ids: ['BD3026'],
      location_precision: 'District-wide',
      coordinates: [90.41, 23.81],
      issued_at: '2026-12-08T10:00:00+06:00',
      issued_at_epoch: 1796702400,
      expires_at: null,
      is_active: true,
      updated_at: '2026-12-08T10:00:00+06:00',
    };
    const nationalAlert: AlertDetail = {
      ...baseAlert,
      id: 'alert-nat',
      alert_category: 'unrest',
      severity: 'moderate',
      is_high_priority: true,
      location_precision: 'National',
      primary_district_id: null,
      affected_district_ids: [],
      coordinates: null,
    };
    store.getState().setAlertsList([baseAlert, nationalAlert]);
    store.getState().setOverlay('alerts', true);

    // toggleAlertCategory clears when excluded
    store.getState().openAlertDetail('alert-local', [90.41, 23.81]);
    store.getState().toggleAlertCategory('unrest');
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().alertFlyToCoordinates, null);

    // setAlertCategories clears when excluded
    store.getState().resetAlertFilters();
    store.getState().openAlertDetail('alert-local', [90.41, 23.81]);
    store.getState().setAlertCategories(['law_enforcement']);
    assert.equal(store.getState().selectedAlertId, null);

    // toggleAlertSeverity clears when excluded
    store.getState().resetAlertFilters();
    store.getState().openAlertDetail('alert-local', [90.41, 23.81]);
    store.getState().toggleAlertSeverity('minor');
    assert.equal(store.getState().selectedAlertId, null);

    // setAlertHighPriorityOnly clears when !is_high_priority
    store.getState().resetAlertFilters();
    store.getState().openAlertDetail('alert-local', [90.41, 23.81]);
    store.getState().setAlertHighPriorityOnly(true);
    assert.equal(store.getState().selectedAlertId, null);

    // setAlertShowNational(false) clears national alert
    store.getState().resetAlertFilters();
    store.getState().openAlertDetail('alert-nat');
    store.getState().setAlertShowNational(false);
    assert.equal(store.getState().selectedAlertId, null);

    // openAlertDetail selectively relaxes ONLY conflicting filters
    store.getState().setAlertCategories(['unrest']);
    store.getState().setAlertHighPriorityOnly(true);
    store.getState().toggleAlertSeverity('severe');
    store.getState().setAlertShowNational(false);
    store.getState().openAlertDetail('alert-local', [90.41, 23.81]);
    assert.equal(store.getState().selectedAlertId, 'alert-local');
    assert.deepEqual(store.getState().alertCategories, []);
    assert.equal(store.getState().alertHighPriorityOnly, false);
    assert.deepEqual(store.getState().alertSeverities, ['severe']);
    assert.equal(store.getState().alertShowNational, false);

    // Opening national alert relaxes showNational while keeping matching highPriorityOnly
    store.getState().setAlertHighPriorityOnly(true);
    store.getState().setAlertShowNational(false);
    store.getState().openAlertDetail('alert-nat');
    assert.equal(store.getState().selectedAlertId, 'alert-nat');
    assert.equal(store.getState().alertShowNational, true);
    assert.equal(store.getState().alertHighPriorityOnly, true);
    assert.deepEqual(store.getState().alertSeverities, []);
  });

  it('openColocatedFood / openColocatedTravel store scoped IDs + label and reset on list close, filter change, and lens switch', () => {
    const store = useMapStore;

    // Food open + explicit clear
    store.getState().openColocatedFood(['f1', 'f2'], 'Old Dhaka Cluster');
    assert.equal(store.getState().lens, 'food');
    assert.equal(store.getState().isFoodListOpen, true);
    assert.deepEqual(store.getState().foodColocatedFilterIds, ['f1', 'f2']);
    assert.equal(store.getState().foodColocatedLabel, 'Old Dhaka Cluster');
    assert.equal(store.getState().selectedFoodPinId, null);
    assert.equal(store.getState().foodFlyToCoordinates, null);

    store.getState().clearFoodColocatedFilter();
    assert.equal(store.getState().foodColocatedFilterIds, null);
    assert.equal(store.getState().foodColocatedLabel, null);

    // Food resets on list close, lens switch, and filter/sort changes
    for (const resetAction of [
      () => store.getState().setIsFoodListOpen(false),
      () => store.getState().setLens('map'),
      () => store.getState().closePanel(),
      () => store.getState().setOverlay('alerts', true),
      () => store.getState().setOverlay('weather', true),
      () => store.getState().enterDevelopingEvent('ev-food'),
      () => store.getState().toggleFoodCategory('street_food'),
      () => store.getState().setFoodCategories(['street_food']),
      () => store.getState().clearFoodCategories(),
      () => store.getState().setFoodDistrictPcode('BD3026'),
      () => store.getState().setFoodHasVideoOnly(true),
      () => store.getState().setFoodSort('most_popular'),
    ]) {
      store.getState().openColocatedFood(['f1', 'f2'], 'Old Dhaka');
      resetAction();
      assert.equal(store.getState().foodColocatedFilterIds, null);
      assert.equal(store.getState().foodColocatedLabel, null);
    }

    // Travel open + explicit clear
    store.getState().openColocatedTravel(['t1', 't2'], 'Cox Beach Cluster');
    assert.equal(store.getState().lens, 'travel');
    assert.equal(store.getState().isTravelListOpen, true);
    assert.deepEqual(store.getState().travelColocatedFilterIds, ['t1', 't2']);
    assert.equal(store.getState().travelColocatedLabel, 'Cox Beach Cluster');
    assert.equal(store.getState().selectedTravelPinId, null);
    assert.equal(store.getState().travelFlyToCoordinates, null);

    store.getState().clearTravelColocatedFilter();
    assert.equal(store.getState().travelColocatedFilterIds, null);
    assert.equal(store.getState().travelColocatedLabel, null);

    // Travel resets on list close, lens switch, and filter/sort changes
    for (const resetAction of [
      () => store.getState().setIsTravelListOpen(false),
      () => store.getState().setLens('map'),
      () => store.getState().closePanel(),
      () => store.getState().setOverlay('alerts', true),
      () => store.getState().setOverlay('weather', true),
      () => store.getState().enterDevelopingEvent('ev-travel'),
      () => store.getState().toggleTravelCategory('beach_coast'),
      () => store.getState().setTravelCategories(['beach_coast']),
      () => store.getState().clearTravelCategories(),
      () => store.getState().toggleTravelSeason('winter'),
      () => store.getState().setTravelSeasons(['winter']),
      () => store.getState().clearTravelSeasons(),
      () => store.getState().setTravelDistrictPcode('BD2022'),
      () => store.getState().setTravelHasVideoOnly(true),
      () => store.getState().setTravelSort('most_popular'),
    ]) {
      store.getState().openColocatedTravel(['t1', 't2'], 'Cox Beach');
      resetAction();
      assert.equal(store.getState().travelColocatedFilterIds, null);
      assert.equal(store.getState().travelColocatedLabel, null);
    }
  });

  it('openColocatedNews stores scopeKind and setNewsColocatedCategory updates newsColocatedCategory', () => {
    const store = useMapStore;

    assert.equal(store.getState().newsColocatedScopeKind, null);

    store.getState().openColocatedNews('dhaka', ['n1', 'n2'], false, {
      initialCategory: 'crime',
      scopeLabel: 'DC Office · Dhaka',
      scopeKind: 'dc_office',
    });
    assert.equal(store.getState().newsColocatedScopeKind, 'dc_office');
    assert.equal(store.getState().newsColocatedCategory, 'crime');

    store.getState().setNewsColocatedCategory('transport');
    assert.equal(store.getState().newsColocatedCategory, 'transport');

    store.getState().clearNewsColocatedFilter();
    assert.equal(store.getState().newsColocatedScopeKind, null);
    assert.equal(store.getState().newsColocatedCategory, 'all');

    store.getState().openColocatedNews('dhaka', ['n3'], false, {
      scopeKind: 'street_stack',
    });
    assert.equal(store.getState().newsColocatedScopeKind, 'street_stack');

    store.getState().setLens('food');
    assert.equal(store.getState().newsColocatedScopeKind, null);
  });

  it('clears opposite-lens and both colocated filters in selectPlace, selectTravelPlace, and openAlertDetail', () => {
    const store = useMapStore;

    store.getState().openColocatedTravel(['t1', 't2'], 'Cox Cluster');
    store.getState().selectPlace('f1', 'map', [90.41, 23.81]);
    assert.equal(store.getState().isTravelListOpen, false);
    assert.equal(store.getState().travelColocatedFilterIds, null);
    assert.equal(store.getState().travelColocatedLabel, null);

    store.getState().openColocatedFood(['f1', 'f2'], 'Old Dhaka Cluster');
    store.getState().selectTravelPlace('t1', 'map', [91.97, 21.43]);
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().foodColocatedFilterIds, null);
    assert.equal(store.getState().foodColocatedLabel, null);

    useMapStore.setState({
      isFoodListOpen: true,
      foodColocatedFilterIds: ['f1'],
      foodColocatedLabel: 'Food Stack',
      isTravelListOpen: true,
      travelColocatedFilterIds: ['t1'],
      travelColocatedLabel: 'Travel Stack',
    });
    store.getState().openAlertDetail('alert-1', [90.41, 23.81]);
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().foodColocatedFilterIds, null);
    assert.equal(store.getState().foodColocatedLabel, null);
    assert.equal(store.getState().isTravelListOpen, false);
    assert.equal(store.getState().travelColocatedFilterIds, null);
    assert.equal(store.getState().travelColocatedLabel, null);

    // selectStory clears both food and travel colocated state
    useMapStore.setState({
      isFoodListOpen: true,
      foodColocatedFilterIds: ['f1'],
      foodColocatedLabel: 'Food Stack',
      isTravelListOpen: true,
      travelColocatedFilterIds: ['t1'],
      travelColocatedLabel: 'Travel Stack',
    });
    store.getState().selectStory('story-1', 'map');
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().foodColocatedFilterIds, null);
    assert.equal(store.getState().foodColocatedLabel, null);
    assert.equal(store.getState().isTravelListOpen, false);
    assert.equal(store.getState().travelColocatedFilterIds, null);
    assert.equal(store.getState().travelColocatedLabel, null);

    // openNewsPin clears both food and travel colocated state
    useMapStore.setState({
      isFoodListOpen: true,
      foodColocatedFilterIds: ['f2'],
      foodColocatedLabel: 'Food Stack 2',
      isTravelListOpen: true,
      travelColocatedFilterIds: ['t2'],
      travelColocatedLabel: 'Travel Stack 2',
    });
    store.getState().openNewsPin('news-pin-1', [90.41, 23.81]);
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().foodColocatedFilterIds, null);
    assert.equal(store.getState().foodColocatedLabel, null);
    assert.equal(store.getState().isTravelListOpen, false);
    assert.equal(store.getState().travelColocatedFilterIds, null);
    assert.equal(store.getState().travelColocatedLabel, null);
  });

  it('openColocatedFood and openColocatedTravel perform full cross-lens cleanup', () => {
    const store = useMapStore;

    // Cross-lens into Food from News + Travel + Alert + Developing Event state
    useMapStore.setState({
      lens: 'news',
      previewLens: 'travel',
      overlays: { alerts: true, weather: false, labels: 'auto' },
      selection: { kind: 'district', slug: 'dhaka' },
      panel: { open: true, section: 'news', detent: 'half', minimized: true },
      selectedDistrictCode: 'dhaka',
      selectedDistrictPcode: 'BD3026',
      selectedTravelPinId: 't-old',
      travelFlyToCoordinates: [91.9, 21.4],
      hoveredTravelPinId: 't-hover',
      isTravelListOpen: true,
      travelColocatedFilterIds: ['t1'],
      travelColocatedLabel: 'Travel Scope',
      selectedNewsPinId: 'n-old',
      hoveredNewsPinId: 'n-hover',
      newsFlyToCoordinates: [90.4, 23.8],
      newsColocatedFilterIds: ['n1'],
      newsColocatedTravelOnly: true,
      newsColocatedCategory: 'crime',
      newsColocatedLabel: 'DC Office · Dhaka',
      newsColocatedScopeKind: 'dc_office',
      newsStatus: { loading: false, sseConnected: true, error: null },
      selectedAlertId: 'a-old',
      alertFlyToCoordinates: [90.3, 23.7],
      activeDevelopingEventId: 'ev-1',
      selectedEventBstDate: '2026-12-08',
      selectedEventStepId: 'step-1',
    });

    store.getState().openColocatedFood(['f1', 'f2'], 'Food Scope');
    assert.equal(store.getState().lens, 'food');
    assert.equal(store.getState().previewLens, null);
    assert.equal(store.getState().overlays.alerts, false);
    assert.equal(store.getState().overlays.weather, false);
    assert.equal(store.getState().isFoodListOpen, true);
    assert.deepEqual(store.getState().foodColocatedFilterIds, ['f1', 'f2']);
    assert.equal(store.getState().foodColocatedLabel, 'Food Scope');
    assert.equal(store.getState().selection, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.section, 'food');
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
    assert.equal(store.getState().selectedTravelPinId, null);
    assert.equal(store.getState().travelFlyToCoordinates, null);
    assert.equal(store.getState().hoveredTravelPinId, null);
    assert.equal(store.getState().isTravelListOpen, false);
    assert.equal(store.getState().travelColocatedFilterIds, null);
    assert.equal(store.getState().travelColocatedLabel, null);
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().hoveredNewsPinId, null);
    assert.equal(store.getState().newsFlyToCoordinates, null);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
    assert.equal(store.getState().newsColocatedScopeKind, null);
    assert.equal(store.getState().newsStatus.sseConnected, false);
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().alertFlyToCoordinates, null);
    assert.equal(store.getState().activeDevelopingEventId, null);
    assert.equal(store.getState().selectedEventBstDate, null);
    assert.equal(store.getState().selectedEventStepId, null);

    // Cross-lens into Travel from News with travelShowNewsAlerts enabled keeps SSE connected
    useMapStore.setState({
      lens: 'news',
      overlays: { alerts: false, weather: true, labels: 'auto' },
      selection: { kind: 'place', id: 'f-old' },
      panel: { open: true, section: 'food', detent: 'full', minimized: true },
      selectedDistrictCode: 'dhaka',
      selectedDistrictPcode: 'BD3026',
      selectedFoodPinId: 'f-old',
      foodFlyToCoordinates: [90.4, 23.8],
      hoveredFoodPinId: 'f-hover',
      isFoodListOpen: true,
      foodColocatedFilterIds: ['f1'],
      foodColocatedLabel: 'Food Scope',
      selectedNewsPinId: 'n-old',
      hoveredNewsPinId: 'n-hover',
      newsFlyToCoordinates: [90.4, 23.8],
      newsDate: '2026-01-15',
      newsScrubberMinute: 300,
      travelNewsAlertsSlice: {
        type: 'FeatureCollection',
        metadata: {
          overlay: 'news',
          date: '2026-01-15',
          timezone: 'Asia/Dhaka',
          window_default_minutes: 60,
          decay_tail_minutes: 60,
          lookback_start_epoch: 0,
        },
        features: [],
      },
      newsColocatedFilterIds: ['n1'],
      newsColocatedTravelOnly: true,
      newsColocatedCategory: 'transport',
      newsColocatedLabel: 'Street Stack',
      newsColocatedScopeKind: 'street_stack',
      newsStatus: { loading: false, sseConnected: true, error: null },
      travelShowNewsAlerts: true,
      selectedAlertId: 'a-old',
      alertFlyToCoordinates: [90.3, 23.7],
      activeDevelopingEventId: 'ev-2',
    });

    store.getState().openColocatedTravel(['t1', 't2'], 'Travel Scope');
    assert.equal(store.getState().lens, 'travel');
    assert.equal(store.getState().overlays.weather, false);
    assert.equal(store.getState().isTravelListOpen, true);
    assert.deepEqual(store.getState().travelColocatedFilterIds, ['t1', 't2']);
    assert.equal(store.getState().travelColocatedLabel, 'Travel Scope');
    assert.equal(store.getState().selection, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.section, 'travel');
    assert.equal(store.getState().selectedDistrictCode, null);
    assert.equal(store.getState().selectedDistrictPcode, null);
    assert.equal(store.getState().selectedFoodPinId, null);
    assert.equal(store.getState().foodFlyToCoordinates, null);
    assert.equal(store.getState().hoveredFoodPinId, null);
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().foodColocatedFilterIds, null);
    assert.equal(store.getState().foodColocatedLabel, null);
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().hoveredNewsPinId, null);
    assert.equal(store.getState().newsFlyToCoordinates, null);
    assert.equal(store.getState().newsDate, getTodayBstDate());
    assert.equal(store.getState().newsScrubberMinute, null);
    assert.equal(store.getState().travelNewsAlertsSlice, null);
    assert.equal(store.getState().newsColocatedFilterIds, null);
    assert.equal(store.getState().newsColocatedTravelOnly, false);
    assert.equal(store.getState().newsColocatedCategory, 'all');
    assert.equal(store.getState().newsColocatedLabel, null);
    assert.equal(store.getState().newsColocatedScopeKind, null);
    assert.equal(store.getState().newsStatus.sseConnected, true);
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().alertFlyToCoordinates, null);
    assert.equal(store.getState().activeDevelopingEventId, null);

    // Cross-lens into Travel from News with travelShowNewsAlerts disabled disconnects SSE
    useMapStore.setState({
      lens: 'news',
      travelShowNewsAlerts: false,
      newsStatus: { loading: false, sseConnected: true, error: null },
    });
    store.getState().openColocatedTravel(['t3'], 'Travel Scope 2');
    assert.equal(store.getState().newsStatus.sseConnected, false);
  });
});

describe('useMapStore sheet detent and minimized reset for News, Alerts & Developing Events', () => {
  beforeEach(() => {
    resetStore();
  });

  it('resets detent to peek and minimized to false across News open/close paths including minimized district transitions', () => {
    const store = useMapStore;
    const crimeEpoch = bstDateMinuteToEpoch('2026-12-08', 600);
    const crimeFeature: NewsPinFeature = {
      type: 'Feature',
      id: 'news-detent-1',
      geometry: { type: 'Point', coordinates: [90.41, 23.81] },
      properties: {
        id: 'news-detent-1',
        pin_type: 'news',
        district_id: 'BD3026',
        upazila_id: null,
        location_precision: 'Exact',
        corroboration_index: 80,
        category: 'crime',
        is_travel_alert: true,
        event_time: '2026-12-08T10:00:00+06:00',
        event_time_epoch: crimeEpoch,
        headline_en: 'Crime story',
        headline_bn: 'অপরাধের খবর',
      },
    };
    store.getState().setNewsDaySlice({
      type: 'FeatureCollection',
      metadata: {
        overlay: 'news',
        date: '2026-12-08',
        timezone: 'Asia/Dhaka',
        window_default_minutes: 60,
        decay_tail_minutes: 60,
        lookback_start_epoch: bstDateMinuteToEpoch('2026-12-08', 0) - 7200,
      },
      features: [crimeFeature],
    });

    // Minimized district -> openNewsPin resets minimized & detent, keeps panel.open false
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().openNewsPin('news-detent-1');
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Drag to full -> closeNewsPin resets detent & minimized
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().closeNewsPin();
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Minimized district -> openCoRenderedTravelAlertPin clears minimized & sets peek
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().openCoRenderedTravelAlertPin('news-detent-2');
    assert.equal(store.getState().lens, 'travel');
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Drag to full -> setTravelShowNewsAlerts(false) resets detent & minimized
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().setTravelShowNewsAlerts(false);
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // clearHiddenSelectedNews (via toggleNewsCategory) resets detent & minimized
    store.getState().openNewsPin('news-detent-1');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().toggleNewsCategory('transport');
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // setNewsDate resets detent & minimized when clearing an open news pin
    store.getState().clearNewsCategories();
    store.getState().openNewsPin('news-detent-1');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().setNewsDate('2026-12-09');
    assert.equal(store.getState().selectedNewsPinId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);
  });

  it('resets detent to peek and minimized to false across Alert open/close paths', () => {
    const store = useMapStore;
    const alertItem: AlertDetail = {
      id: 'alert-detent-1',
      pin_type: 'alert',
      source_id: 'bmd-cap',
      external_id: 'ext-detent-1',
      source_name_en: 'BMD',
      source_name_bn: 'বিএমডি',
      agency_en: 'BMD',
      agency_bn: 'বিএমডি',
      domain: 'bmd.gov.bd',
      priority_tier: 1,
      alert_category: 'weather_cyclone',
      severity: 'severe',
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: false,
      headline_en: 'Cyclone warning',
      headline_bn: 'ঘূর্ণিঝড় সতর্কতা',
      summary_en: 'Summary',
      summary_bn: 'সারাংশ',
      instruction_en: null,
      instruction_bn: null,
      source_url: 'https://bmd.gov.bd/detent-1',
      primary_district_id: 'BD3026',
      affected_district_ids: ['BD3026'],
      location_precision: 'District-wide',
      coordinates: [90.41, 23.81],
      issued_at: '2026-12-08T10:00:00+06:00',
      issued_at_epoch: 1796702400,
      expires_at: null,
      is_active: true,
      updated_at: '2026-12-08T10:00:00+06:00',
    };
    store.getState().setAlertsList([alertItem]);

    // Minimized district -> openAlertDetail clears minimized & sets peek, keeps panel.open false
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().openAlertDetail('alert-detent-1');
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Drag to full -> closeAlertDetail resets detent & minimized
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().closeAlertDetail();
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Closing via setOverlay('alerts', false) resets detent & minimized
    store.getState().openAlertDetail('alert-detent-1');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().setOverlay('alerts', false);
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Closing via clearHiddenSelectedAlert (setAlertHighPriorityOnly) resets detent & minimized
    store.getState().openAlertDetail('alert-detent-1');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().setAlertHighPriorityOnly(true);
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Closing via expireAlert resets detent & minimized
    store.getState().openAlertDetail('alert-detent-1');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().expireAlert('alert-detent-1');
    assert.equal(store.getState().selectedAlertId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Does not unminimize an unrelated district when no alert is selected
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setOverlay('alerts', true);
    store.getState().setPanelDetent('half');
    store.getState().setPanelMinimized(true);
    store.getState().setOverlay('alerts', false);
    assert.equal(store.getState().panel.open, true);
    assert.equal(store.getState().panel.detent, 'half');
    assert.equal(store.getState().panel.minimized, true);
  });

  it('resets detent to peek and minimized to false across Developing Event open/close paths', () => {
    const store = useMapStore;

    // Minimized district -> enterDevelopingEvent clears minimized & sets peek, keeps panel.open false
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().enterDevelopingEvent('ev-detent-1');
    assert.equal(store.getState().activeDevelopingEventId, 'ev-detent-1');
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Drag to full -> exitDevelopingEvent resets detent & minimized
    store.getState().setPanelDetent('full');
    store.getState().setPanelMinimized(true);
    store.getState().exitDevelopingEvent();
    assert.equal(store.getState().activeDevelopingEventId, null);
    assert.equal(store.getState().panel.open, false);
    assert.equal(store.getState().panel.detent, 'peek');
    assert.equal(store.getState().panel.minimized, false);

    // Does not unminimize an unrelated district when no developing event is active
    store.getState().selectDistrict('dhaka', 'map');
    store.getState().setPanelDetent('half');
    store.getState().setPanelMinimized(true);
    store.getState().exitDevelopingEvent();
    assert.equal(store.getState().panel.open, true);
    assert.equal(store.getState().panel.detent, 'half');
    assert.equal(store.getState().panel.minimized, true);
  });

  it('preserves eventLocationFilterFocusNonce on same-event day change and clears food list/hover', () => {
    const store = useMapStore;
    store.setState({
      isFoodListOpen: true,
      hoveredFoodPinId: 'food-1',
      activeDevelopingEventId: 'ev-nonce-1',
      selectedEventBstDate: '2026-12-20',
      eventLocationFilterFocusNonce: 3,
    });

    store.getState().enterDevelopingEvent('ev-nonce-1', '2026-12-21');
    assert.equal(store.getState().isFoodListOpen, false);
    assert.equal(store.getState().hoveredFoodPinId, null);
    assert.equal(store.getState().eventLocationFilterFocusNonce, 3);

    store.getState().enterDevelopingEvent('ev-nonce-2', null);
    assert.equal(store.getState().eventLocationFilterFocusNonce, 0);
  });

  it('updates reportedTotal and clears truncated across upsertAlert and expireAlert', () => {
    const store = useMapStore;
    store.setState({
      alertsList: [
        {
          id: 'al-1',
          pin_type: 'alert',
          source_id: 'bmd',
          external_id: 'ext-1',
          source_name_en: 'BMD',
          source_name_bn: 'বিএমডি',
          agency_en: 'Bangladesh Meteorological Department',
          agency_bn: 'বাংলাদেশ আবহাওয়া অধিদপ্তর',
          domain: 'bmd.gov.bd',
          priority_tier: 1,
          alert_category: 'weather_cyclone',
          severity: 'severe',
          urgency: 'immediate',
          certainty: 'observed',
          is_high_priority: true,
          headline_en: 'Heavy rain',
          headline_bn: 'ভারী বৃষ্টি',
          summary_en: '',
          summary_bn: '',
          instruction_en: null,
          instruction_bn: null,
          source_url: null,
          primary_district_id: 'BD3026',
          affected_district_ids: ['BD3026'],
          location_precision: 'District-wide',
          coordinates: [90.4, 23.8],
          issued_at: '2026-12-25T00:00:00Z',
          issued_at_epoch: 1798156800,
          expires_at: null,
          is_active: true,
          updated_at: '2026-12-25T00:00:00Z',
        },
      ],
      alertsStatus: {
        loading: false,
        unsupported: false,
        sseConnected: true,
        error: null,
        truncated: true,
        reportedTotal: 2,
      },
    });

    store.getState().upsertAlert({
      id: 'al-2',
      source_id: 'bmd',
      external_id: 'ext-2',
      alert_category: 'weather_cyclone',
      severity: 'extreme',
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: true,
      headline_en: 'Storm warning',
      headline_bn: 'ঝড় সতর্কতা',
      summary_en: '',
      summary_bn: '',
      instruction_en: null,
      instruction_bn: null,
      source_url: null,
      district_id: 'BD2015',
      affected_district_ids: ['BD2015'],
      location_precision: 'District-wide',
      coordinates: [91.8, 22.3],
      issued_at: '2026-12-25T01:00:00Z',
      expires_at: null,
      is_active: true,
    });
    assert.equal(store.getState().alertsStatus.reportedTotal, 3);

    store.getState().expireAlert('al-1');
    assert.equal(store.getState().alertsStatus.reportedTotal, 2);

    store.getState().expireAlert('al-2');
    assert.equal(store.getState().alertsStatus.reportedTotal, null);
    assert.equal(store.getState().alertsStatus.truncated, false);
  });
});
