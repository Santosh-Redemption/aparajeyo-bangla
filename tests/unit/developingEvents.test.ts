import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOCK_DEVELOPING_EVENT_DETAIL,
  MOCK_DEVELOPING_EVENTS_LIST,
} from '../../src/data/developingEventsMock';
import {
  createNewsService,
  dispatchNewsStreamEvent,
  getPortalEventUrl,
  type DevelopingEventRetiredPayload,
  type DevelopingEventSummary,
} from '../../src/features/news';
import {
  extractEventIdFromAlert,
  shouldSuppressCriticalAlertForSpotlight,
} from '../../src/lib/alerts';
import { parseV2UrlState, serializeV2UrlSearch } from '../../src/lib/mapUrlState';
import { buildDevelopingEventGeoJson } from '../../src/components/map/layers/developingEvent';
import { useMapStore } from '../../src/store/useMapStore';

const SPOTLIGHT_ID = MOCK_DEVELOPING_EVENT_DETAIL.id;
const SECONDARY_ID = MOCK_DEVELOPING_EVENTS_LIST.other_active_events[0].id;

function resetStore() {
  useMapStore.setState({
    lens: 'map',
    previewLens: null,
    overlays: { alerts: false, labels: 'auto' },
    selection: null,
    panel: { open: false, section: 'overview', detent: 'peek' },
    selectedDistrictCode: null,
    selectedDistrictPcode: null,
    selectedFoodPinId: null,
    selectedNewsPinId: null,
    selectedAlertId: null,
    developingEvents: { spotlight: null, others: [] },
    activeDevelopingEventId: null,
    activeDevelopingEventDetail: null,
    selectedEventBstDate: null,
    selectedEventStepId: null,
  });
}

describe('Contract v2.5 Developing Events URL state', () => {
  it('parses canonical ?lens=news&event=<uuid>&eday=YYYY-MM-DD', () => {
    const parsed = parseV2UrlState(`?lens=news&event=${SPOTLIGHT_ID}&eday=2026-12-11`);
    assert.equal(parsed.lens, 'news');
    assert.equal(parsed.developingEventId, SPOTLIGHT_ID);
    assert.equal(parsed.developingEventDate, '2026-12-11');
    assert.equal(parsed.panelOpen, false);
    assert.equal(parsed.selectedNewsPinId, null);
  });

  it('parses Portal legacy /?overlay=news&event=<uuid> and optional &date=', () => {
    const plain = parseV2UrlState(`/?overlay=news&event=${SPOTLIGHT_ID}`);
    assert.equal(plain.lens, 'news');
    assert.equal(plain.developingEventId, SPOTLIGHT_ID);
    assert.equal(plain.developingEventDate, null);

    const withDate = parseV2UrlState(
      `?overlay=news&event=${SPOTLIGHT_ID}&date=2026-12-10`
    );
    assert.equal(withDate.lens, 'news');
    assert.equal(withDate.developingEventId, SPOTLIGHT_ID);
    assert.equal(withDate.developingEventDate, '2026-12-10');
  });

  it('serializes Event Story Mode cleanly and suppresses competing selection params', () => {
    const qs = serializeV2UrlSearch(
      {
        lens: 'news',
        selection: { kind: 'district', slug: 'dhaka' },
        panel: { open: true, section: 'news' },
        selectedDistrictCode: 'dhaka',
        foodCategories: [],
        foodHasVideoOnly: false,
        foodDistrictPcode: null,
        newsDate: '2026-12-12',
        newsScrubberMinute: 540,
        developingEventId: SPOTLIGHT_ID,
        developingEventDate: '2026-12-11',
      },
      '?utm_source=portal'
    );
    const params = new URLSearchParams(qs);
    assert.equal(params.get('lens'), 'news');
    assert.equal(params.get('event'), SPOTLIGHT_ID);
    assert.equal(params.get('eday'), '2026-12-11');
    assert.equal(params.get('utm_source'), 'portal');
    assert.equal(params.get('d'), null);
    assert.equal(params.get('date'), null);
    assert.equal(params.get('time'), null);
  });
});

describe('Contract v2.5 CriticalAlertBanner deduplication', () => {
  it('extracts event UUID from event:<uuid> external_id or /events/<uuid> source_url', () => {
    assert.equal(
      extractEventIdFromAlert({
        external_id: `event:${SPOTLIGHT_ID}`,
        source_url: null,
      }),
      SPOTLIGHT_ID
    );
    assert.equal(
      extractEventIdFromAlert({
        external_id: 'incident-123',
        source_url: `https://news.aparajeyo.com/events/${SPOTLIGHT_ID}`,
      }),
      SPOTLIGHT_ID
    );
    assert.equal(
      extractEventIdFromAlert({
        external_id: 'bmd-cap-001',
        source_url: 'https://bmd.gov.bd/cap/1.xml',
      }),
      null
    );
  });

  it('suppresses matching CriticalAlertBanner on map/news lenses, but keeps it on food lens', () => {
    const alert = {
      external_id: `event:${SPOTLIGHT_ID}`,
      source_url: `https://news.aparajeyo.com/events/${SPOTLIGHT_ID}`,
    };

    assert.equal(
      shouldSuppressCriticalAlertForSpotlight({
        lens: 'map',
        spotlightEventId: SPOTLIGHT_ID,
        activeDevelopingEventId: null,
        leadAlert: alert,
      }),
      true
    );
    assert.equal(
      shouldSuppressCriticalAlertForSpotlight({
        lens: 'news',
        spotlightEventId: SPOTLIGHT_ID,
        activeDevelopingEventId: null,
        leadAlert: alert,
      }),
      true
    );
    assert.equal(
      shouldSuppressCriticalAlertForSpotlight({
        lens: 'food',
        spotlightEventId: SPOTLIGHT_ID,
        activeDevelopingEventId: null,
        leadAlert: alert,
      }),
      false
    );
    assert.equal(
      shouldSuppressCriticalAlertForSpotlight({
        lens: 'map',
        spotlightEventId: SECONDARY_ID,
        activeDevelopingEventId: null,
        leadAlert: alert,
      }),
      false
    );
  });
});

describe('Contract v2.5 GeoJSON builder & National precision boundary', () => {
  it('plots localized steps in step_no order with trajectory and never plots National steps on Dhaka', () => {
    const bundle = buildDevelopingEventGeoJson(MOCK_DEVELOPING_EVENT_DETAIL, null);
    assert.equal(bundle.pins.features.length, 2);
    assert.deepEqual(
      bundle.pins.features.map((f) => f.properties?.step_no),
      [1, 2]
    );
    // Ensure National step (step 3) is NOT plotted at all
    assert.equal(
      bundle.pins.features.some((f) => f.properties?.location_precision === 'National'),
      false
    );
    assert.equal(bundle.trajectory.features.length, 1);
    assert.equal(bundle.trajectory.features[0].geometry.type, 'LineString');

    // Day 3 alone contains only the National step -> zero pins, zero trajectory
    const day3 = buildDevelopingEventGeoJson(MOCK_DEVELOPING_EVENT_DETAIL, '2026-12-12');
    assert.equal(day3.pins.features.length, 0);
    assert.equal(day3.trajectory.features.length, 0);
  });
});

describe('Contract v2.5 useMapStore Developing Events & mutual exclusion', () => {
  beforeEach(() => {
    resetStore();
  });

  it('orders upserted events by pinned, spotlight_score, and recency; promotes next on retire', () => {
    const store = useMapStore.getState();
    const spotlight = MOCK_DEVELOPING_EVENTS_LIST.spotlight_event!;
    const secondary = MOCK_DEVELOPING_EVENTS_LIST.other_active_events[0];

    store.setDevelopingEvents({ spotlight, others: [secondary] });
    assert.equal(useMapStore.getState().developingEvents.spotlight?.id, spotlight.id);

    const pinnedSecondary: DevelopingEventSummary = {
      ...secondary,
      is_pinned_spotlight: true,
    };
    store.upsertDevelopingEvent(pinnedSecondary);
    assert.equal(useMapStore.getState().developingEvents.spotlight?.id, secondary.id);

    store.enterDevelopingEvent(secondary.id);
    store.retireDevelopingEvent({ id: secondary.id, status: 'resolved' });
    const afterRetire = useMapStore.getState();
    assert.equal(afterRetire.developingEvents.spotlight?.id, spotlight.id);
    assert.equal(afterRetire.activeDevelopingEventDetail?.status, 'resolved');
  });

  it('auto-exits Event Story Mode on lens change away from news or competing selection actions', () => {
    const store = useMapStore.getState();
    store.enterDevelopingEvent(SPOTLIGHT_ID);
    assert.equal(useMapStore.getState().activeDevelopingEventId, SPOTLIGHT_ID);
    assert.equal(useMapStore.getState().lens, 'news');

    // Selecting a step must not touch selectedNewsPinId
    store.selectEventStep('c1a7e8f0-4b2d-4c9a-9f1e-100000000101');
    assert.equal(
      useMapStore.getState().selectedEventStepId,
      'c1a7e8f0-4b2d-4c9a-9f1e-100000000101'
    );
    assert.equal(useMapStore.getState().selectedNewsPinId, null);

    // Filtering to another day clears out-of-day step selection
    store.setEventDayFilter('2026-12-11');
    assert.equal(useMapStore.getState().selectedEventStepId, null);

    // Switching to food exits Event Story Mode
    store.setLens('food');
    assert.equal(useMapStore.getState().activeDevelopingEventId, null);
    assert.equal(useMapStore.getState().activeDevelopingEventDetail, null);

    // District, Place, NewsPin, and Alert selection also exit Event Story Mode
    store.enterDevelopingEvent(SPOTLIGHT_ID);
    store.selectDistrict('dhaka');
    assert.equal(useMapStore.getState().activeDevelopingEventId, null);

    store.enterDevelopingEvent(SPOTLIGHT_ID);
    store.openNewsPin('pin-1');
    assert.equal(useMapStore.getState().activeDevelopingEventId, null);

    store.enterDevelopingEvent(SPOTLIGHT_ID);
    store.openAlertDetail('alert-1');
    assert.equal(useMapStore.getState().activeDevelopingEventId, null);
  });

  it('tracks drawer focus nonce and panel reveal only when focusDrawer is requested', () => {
    const store = useMapStore.getState();
    const stepId = 'c1a7e8f0-4b2d-4c9a-9f1e-100000000101';
    store.enterDevelopingEvent(SPOTLIGHT_ID);
    assert.equal(useMapStore.getState().selectedEventStepFocusNonce, 0);

    // Drawer click does not bump focus nonce
    store.selectEventStep(stepId);
    assert.equal(useMapStore.getState().selectedEventStepId, stepId);
    assert.equal(useMapStore.getState().selectedEventStepFocusNonce, 0);

    // Simulate minimized peek panel, then click from map with focusDrawer: true
    store.setPanelMinimized(true);
    store.setPanelDetent('peek');
    store.selectEventStep(stepId, { focusDrawer: true });
    let state = useMapStore.getState();
    assert.equal(state.selectedEventStepFocusNonce, 1);
    assert.equal(state.panel.minimized, false);
    assert.equal(state.panel.detent, 'half');

    // Re-clicking same step from map increments nonce again
    store.selectEventStep(stepId, { focusDrawer: true });
    state = useMapStore.getState();
    assert.equal(state.selectedEventStepFocusNonce, 2);

    // Clearing selection leaves focus nonce untouched
    store.selectEventStep(null);
    state = useMapStore.getState();
    assert.equal(state.selectedEventStepId, null);
    assert.equal(state.selectedEventStepFocusNonce, 2);
  });

  it('tracks location-filter focus nonce, clears selected step, and reveals panel on focusDrawer', () => {
    const store = useMapStore.getState();
    const stepId = 'c1a7e8f0-4b2d-4c9a-9f1e-100000000101';
    const filter = {
      labelEn: 'Dhaka · 2',
      labelBn: 'ঢাকা · ২',
      clusterIds: [stepId, 'other-step'],
      districtSlug: 'dhaka',
    };
    store.enterDevelopingEvent(SPOTLIGHT_ID);
    store.selectEventStep(stepId);
    assert.equal(useMapStore.getState().eventLocationFilterFocusNonce, 0);

    // Filter without focusDrawer leaves focus nonce at 0
    store.setEventLocationFilter(filter);
    assert.equal(useMapStore.getState().eventLocationFilterFocusNonce, 0);
    assert.equal(useMapStore.getState().selectedEventStepId, stepId);

    // Filter with focusDrawer clears selected step, bumps nonce, and reveals panel
    store.setPanelMinimized(true);
    store.setPanelDetent('peek');
    store.setEventLocationFilter(filter, { focusDrawer: true });
    let state = useMapStore.getState();
    assert.equal(state.eventLocationFilterFocusNonce, 1);
    assert.equal(state.selectedEventStepId, null);
    assert.equal(state.panel.minimized, false);
    assert.equal(state.panel.detent, 'half');

    // Re-applying with focusDrawer increments nonce again
    store.setEventLocationFilter(filter, { focusDrawer: true });
    state = useMapStore.getState();
    assert.equal(state.eventLocationFilterFocusNonce, 2);

    // Clearing filter leaves focus nonce unchanged
    store.setEventLocationFilter(null);
    state = useMapStore.getState();
    assert.equal(state.eventLocationFilter, null);
    assert.equal(state.eventLocationFilterFocusNonce, 2);
  });

  it('resets focus nonces on event switch and stops replay on map-driven step/filter selection', () => {
    const store = useMapStore.getState();
    const stepId = 'c1a7e8f0-4b2d-4c9a-9f1e-100000000101';
    const filter = {
      labelEn: 'Dhaka · 2',
      labelBn: 'ঢাকা · ২',
      clusterIds: [stepId, 'other-step'],
      districtSlug: 'dhaka',
    };

    store.enterDevelopingEvent(SPOTLIGHT_ID);
    store.selectEventStep(stepId, { focusDrawer: true });
    store.setEventLocationFilter(filter, { focusDrawer: true });
    assert.equal(useMapStore.getState().selectedEventStepFocusNonce, 1);
    assert.equal(useMapStore.getState().eventLocationFilterFocusNonce, 1);

    // Switching to another event resets both focus nonces
    store.enterDevelopingEvent(SECONDARY_ID);
    let state = useMapStore.getState();
    assert.equal(state.selectedEventStepFocusNonce, 0);
    assert.equal(state.eventLocationFilterFocusNonce, 0);

    // Map-selected step pauses active replay
    store.setEventReplayPlaying(true);
    store.selectEventStep(stepId, { focusDrawer: true });
    state = useMapStore.getState();
    assert.equal(state.eventReplayPlaying, false);

    // Map-selected location filter pauses active replay
    store.setEventReplayPlaying(true);
    store.setEventLocationFilter(filter, { focusDrawer: true });
    state = useMapStore.getState();
    assert.equal(state.eventReplayPlaying, false);
  });
});

describe('Contract v2.5 newsService Developing Events endpoints & SSE', () => {
  it('fetches developing events list/detail with ETag caching and dispatches SSE events', async () => {
    const requested: string[] = [];
    const svc = createNewsService({
      baseUrl: 'https://news.example.com',
      fetch: async (req) => {
        requested.push(req.url);
        if (req.url.endsWith(`/api/v1/news/events/${SPOTLIGHT_ID}`)) {
          return new Response(JSON.stringify(MOCK_DEVELOPING_EVENT_DETAIL), {
            status: 200,
            headers: { 'Content-Type': 'application/json', ETag: '"ev-detail-1"' },
          });
        }
        return new Response(JSON.stringify(MOCK_DEVELOPING_EVENTS_LIST), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: '"ev-list-1"' },
        });
      },
    });

    const list = await svc.getDevelopingEvents({ includeRecent: false, limit: 20 });
    assert.equal(list.spotlight_event?.id, SPOTLIGHT_ID);
    const detail = await svc.getDevelopingEventDetail(SPOTLIGHT_ID);
    assert.equal(detail.developments.length, 3);
    assert.ok(requested[0].includes('/api/v1/news/events?include_recent=false&limit=20'));
    assert.equal(
      getPortalEventUrl(SPOTLIGHT_ID),
      `https://news.aparajeyo.com/events/${SPOTLIGHT_ID}`
    );

    let upserted: DevelopingEventSummary | null = null;
    let retired: DevelopingEventRetiredPayload | null = null;
    const okUpsert = dispatchNewsStreamEvent(
      'developing_event_upserted',
      JSON.stringify(MOCK_DEVELOPING_EVENTS_LIST.spotlight_event),
      {
        onDevelopingEventUpserted: (s) => {
          upserted = s;
        },
      }
    );
    const okRetire = dispatchNewsStreamEvent(
      'developing_event_retired',
      JSON.stringify({ id: SPOTLIGHT_ID, status: 'resolved' }),
      {
        onDevelopingEventRetired: (p) => {
          retired = p;
        },
      }
    );
    assert.equal(okUpsert, true);
    assert.equal(okRetire, true);
    assert.equal((upserted as DevelopingEventSummary | null)?.id, SPOTLIGHT_ID);
    assert.equal((retired as DevelopingEventRetiredPayload | null)?.status, 'resolved');
  });
});
