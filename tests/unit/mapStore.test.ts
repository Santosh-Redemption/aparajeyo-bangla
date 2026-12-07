import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY_LANG,
  STORAGE_KEY_THEME,
  deriveActiveLayers,
  useMapStore,
} from '../../src/store/useMapStore';

function resetStore() {
  useMapStore.setState({
    lens: 'news',
    overlays: { alerts: true, labels: 'auto' },
    selection: null,
    panel: { open: false, section: 'news', detent: 'peek' },
    selectedDistrictCode: null,
    selectedDistrictPcode: null,
    hoveredDistrictCode: null,
    activeLayers: deriveActiveLayers('news', { alerts: true, labels: 'auto' }),
    theme: 'dark',
    homeTheme: 'light',
    language: 'en',
    activeNewsCategory: 'All',
    searchQuery: '',
    isDrawerOpen: false,
    drawerActiveTab: 'priority',
    selectedFoodPinId: null,
    hoveredFoodPinId: null,
    foodFlyToCoordinates: null,
    foodCategories: [],
    foodHasVideoOnly: false,
    foodSort: 'default',
    foodPins: [],
    isFoodListOpen: false,
  });
}

describe('useMapStore v2 lens, overlay & selection rules', () => {
  beforeEach(() => {
    resetStore();
  });

  it('reproduces v1 defaults on initial load', () => {
    const s = useMapStore.getState();
    assert.equal(s.lens, 'news');
    assert.deepEqual(s.overlays, { alerts: true, labels: 'auto' });
    assert.equal(s.activeLayers.has('priority'), true);
    assert.equal(s.activeLayers.has('news'), true);
    assert.equal(s.activeLayers.has('civic'), true);
    assert.equal(s.activeLayers.has('food'), false);
    assert.equal(s.theme, 'dark');
    assert.equal(s.language, 'en');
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
    assert.equal(after.activeLayers, before.activeLayers);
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

  it('maps legacy toggleLayer onto lens/overlays with mutually exclusive food and news', () => {
    const store = useMapStore;
    assert.equal(store.getState().activeLayers.has('news'), true);
    assert.equal(store.getState().activeLayers.has('food'), false);

    // Turning food ON switches news OFF
    store.getState().toggleLayer('food');
    assert.equal(store.getState().lens, 'food');
    assert.equal(store.getState().activeLayers.has('food'), true);
    assert.equal(store.getState().activeLayers.has('news'), false);

    // Toggling food again returns to plain map lens
    store.getState().toggleLayer('food');
    assert.equal(store.getState().lens, 'map');
    assert.equal(store.getState().activeLayers.has('food'), false);
    assert.equal(store.getState().activeLayers.has('news'), false);

    // Priority and civic map to overlays.alerts and overlays.labels
    store.getState().toggleLayer('priority');
    assert.equal(store.getState().overlays.alerts, false);
    assert.equal(store.getState().activeLayers.has('priority'), false);

    store.getState().toggleLayer('civic');
    assert.equal(store.getState().overlays.labels, 'off');
    assert.equal(store.getState().activeLayers.has('civic'), false);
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
