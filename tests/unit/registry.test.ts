import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_REGISTRY,
  buildLayersFromRegistry,
  getActiveKeyEntries,
  getVisibleLenses,
  getVisibleOverlays,
  getVisiblePanelSections,
  type MapRegistryEntry,
} from '../../src/features/map/registry';
import { subscribeAnalytics, track } from '../../src/lib/analytics';
import { useMapStore } from '../../src/store/useMapStore';

describe('Declarative Map Registry (Chunk 17)', () => {
  it('exposes live travel lens and weather overlay while excluding hidden entries (alerts)', () => {
    const travel = MAP_REGISTRY.find((e) => e.id === 'travel');
    const weather = MAP_REGISTRY.find((e) => e.id === 'weather');
    const alerts = MAP_REGISTRY.find((e) => e.id === 'alerts');
    assert.equal(travel?.status, 'live');
    assert.equal(travel?.hueToken, '--lens-travel');
    assert.equal(travel?.icon, 'compass');
    assert.equal(weather?.status, 'live');
    assert.equal(alerts?.status, 'hidden');

    const visibleLenses = getVisibleLenses();
    assert.deepEqual(
      visibleLenses.map((e) => e.id),
      ['map', 'food', 'news', 'travel']
    );

    const hiddenTravelLenses = getVisibleLenses(MAP_REGISTRY, { travel: 'hidden' });
    assert.deepEqual(
      hiddenTravelLenses.map((e) => e.id),
      ['map', 'food', 'news']
    );

    const visibleOverlays = getVisibleOverlays();
    assert.deepEqual(
      visibleOverlays.map((e) => e.id),
      ['labels', 'weather']
    );

    const visibleSections = getVisiblePanelSections();
    assert.deepEqual(
      visibleSections.map((e) => e.panelSection),
      ['overview', 'weather', 'news', 'food', 'travel']
    );

    const hiddenActiveKey = getActiveKeyEntries(
      {
        lens: 'travel',
        overlays: { alerts: false, weather: false, labels: 'auto' },
        alertsStatus: 'hidden',
      },
      MAP_REGISTRY,
      { travel: 'hidden' }
    );
    assert.deepEqual(hiddenActiveKey, []);

    const travelActiveKey = getActiveKeyEntries({
      lens: 'travel',
      overlays: { alerts: false, weather: false, labels: 'auto' },
      alertsStatus: 'hidden',
    });
    assert.deepEqual(
      travelActiveKey.map((k) => k.kind),
      ['travel']
    );

    const weatherActiveKey = getActiveKeyEntries({
      lens: 'map',
      overlays: { alerts: false, weather: true, labels: 'auto' },
      alertsStatus: 'hidden',
    });
    assert.deepEqual(
      weatherActiveKey.map((k) => k.kind),
      ['weather']
    );

    const layers = buildLayersFromRegistry({
      theme: 'light',
      language: 'en',
      lens: 'map',
      overlays: { alerts: false, weather: true, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    assert.ok(layers.some((l) => l.id === 'districts-hit'));
    assert.ok(layers.some((l) => l.id === 'weather-districts-fill'));
    assert.ok(layers.some((l) => l.id === 'weather-districts-outline'));
    assert.ok(layers.some((l) => l.id === 'food-pois-circle'));
    assert.ok(layers.some((l) => l.id === 'travel-pois-circle'));
  });

  it('derives a new visible dock entry from a single declarative registry addition', () => {
    const customEntry: MapRegistryEntry = {
      id: 'travel',
      kind: 'lens',
      labelKey: 'lens.travel',
      icon: 'compass',
      hueToken: '--map-brand',
      status: 'live',
      layerSpecs: () => [],
      keyEntries: [],
    };
    const nextRegistry: MapRegistryEntry[] = [
      ...MAP_REGISTRY.filter((e) => e.id !== 'travel'),
      customEntry,
    ];
    const lenses = getVisibleLenses(nextRegistry);
    assert.deepEqual(
      lenses.map((e) => e.id),
      ['map', 'food', 'news', 'travel']
    );
  });
});

describe('Privacy-safe Map Analytics helper (Chunk 17)', () => {
  it('emits all 9 required events and strips PII / free-text fields', () => {
    const recorded: Array<{ event: string; props: Record<string, unknown> }> = [];
    const unsub = subscribeAnalytics((event, props) => {
      recorded.push({ event, props: props as Record<string, unknown> });
    });

    try {
      track('ui_version', { version: 'v2' });
      track('lens_changed', { from: 'map', to: 'food' });
      track('overlay_toggled', { id: 'alerts', on: true });
      track('district_opened', { source: 'map' });
      track('place_opened', { source: 'search' });
      track('search_selected', {
        type: 'districts',
        // Simulate accidental extra PII/query keys being passed at runtime
        ...({ query: 'Dhaka biryani', email: 'user@example.com' } as object),
      });
      track('sheet_detent_changed', { to: 'half' });
      track('alert_banner_shown', { severity: 'Critical' });
      track('alert_banner_clicked', { severity: 'Critical' });

      assert.equal(recorded.length, 9);
      assert.deepEqual(
        recorded.map((r) => r.event),
        [
          'ui_version',
          'lens_changed',
          'overlay_toggled',
          'district_opened',
          'place_opened',
          'search_selected',
          'sheet_detent_changed',
          'alert_banner_shown',
          'alert_banner_clicked',
        ]
      );

      const searchEvt = recorded.find((r) => r.event === 'search_selected');
      assert.deepEqual(searchEvt?.props, { type: 'districts' });
    } finally {
      unsub();
    }
  });

  it('tracks store transitions for lens, overlay, district, place, and detent', () => {
    const events: Array<{ event: string; props: Record<string, unknown> }> = [];
    const unsub = subscribeAnalytics((event, props) => {
      events.push({ event, props: props as Record<string, unknown> });
    });

    useMapStore.setState({
      lens: 'map',
      overlays: { alerts: false, labels: 'auto' },
      selection: null,
      panel: { open: false, section: 'overview', detent: 'peek' },
    });

    try {
      useMapStore.getState().setLens('food');
      useMapStore.getState().setOverlay('alerts', true);
      useMapStore.getState().selectDistrict('dhaka', 'map');
      useMapStore.getState().setPanelDetent('half');
      useMapStore.getState().selectPlace('pin-1', 'search', [90.4, 23.8]);

      assert.deepEqual(events, [
        { event: 'lens_changed', props: { from: 'map', to: 'food' } },
        { event: 'overlay_toggled', props: { id: 'alerts', on: true } },
        { event: 'district_opened', props: { source: 'map' } },
        { event: 'sheet_detent_changed', props: { to: 'half' } },
        { event: 'place_opened', props: { source: 'search' } },
      ]);
    } finally {
      unsub();
    }
  });
});
