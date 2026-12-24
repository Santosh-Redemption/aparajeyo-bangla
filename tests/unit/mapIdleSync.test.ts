import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { installMapLayers, syncMapLayerState } from '../../src/components/map/installMapLayers';
import type { MapDataSnapshot, MapLayerContext } from '../../src/components/map/layers';

interface FakeLayer {
  id: string;
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
  filter?: unknown;
}

/**
 * A map that remembers what it was given. Like MapLibre's `Map`, every setter call costs a
 * repaint, even with an unchanged value, so each one is recorded.
 */
function createFakeMap() {
  const sources = new Set<string>();
  const layers = new Map<string, FakeLayer>();
  const featureState = new Map<string, Record<string, unknown>>();
  const writes: string[] = [];
  const stateKey = (t: { source: string; id: string }) => `${t.source}/${t.id}`;

  const map = {
    getStyle: () => ({}),
    getSource: (id: string) => (sources.has(id) ? { setData: () => {} } : undefined),
    addSource: (id: string) => void sources.add(id),
    getLayer: (id: string) => layers.get(id),
    addLayer: (layer: FakeLayer) => void layers.set(layer.id, structuredClone(layer)),
    hasImage: () => true,
    addImage: () => {},
    getPaintProperty: (id: string, name: string) => layers.get(id)?.paint?.[name],
    setPaintProperty: (id: string, name: string, value: unknown) => {
      writes.push(`paint ${id} ${name}`);
      const layer = layers.get(id)!;
      layer.paint = { ...layer.paint, [name]: value };
    },
    getLayoutProperty: (id: string, name: string) => layers.get(id)?.layout?.[name],
    setLayoutProperty: (id: string, name: string, value: unknown) => {
      writes.push(`layout ${id} ${name}`);
      const layer = layers.get(id)!;
      layer.layout = { ...layer.layout, [name]: value };
    },
    getFilter: (id: string) => layers.get(id)?.filter,
    setFilter: (id: string, filter: unknown) => {
      writes.push(`filter ${id}`);
      layers.get(id)!.filter = filter;
    },
    getFeatureState: (target: { source: string; id: string }) =>
      featureState.get(stateKey(target)) ?? {},
    setFeatureState: (target: { source: string; id: string }, state: Record<string, unknown>) => {
      writes.push(`state ${stateKey(target)}`);
      featureState.set(stateKey(target), { ...featureState.get(stateKey(target)), ...state });
    },
  };
  return { map: map as never, layers, writes };
}

const baseContext = {
  theme: 'light',
  language: 'en',
  lens: 'map',
  overlays: { alerts: false, weather: false, labels: 'auto' },
  selectedDistrictCode: null,
  hoveredDistrictCode: null,
  selectedFoodPinId: 'food-1',
  hoveredNewsPinId: 'news-1',
} as unknown as MapLayerContext;

const data = {} as MapDataSnapshot;

describe('map layer sync writes only what changed (AUD-001)', () => {
  for (const theme of ['light', 'dark'] as const) {
    it(`writes nothing when re-installed with unchanged state (${theme})`, () => {
      const { map, writes } = createFakeMap();
      const ctx = { ...baseContext, theme };
      installMapLayers(map, ctx, data);
      writes.length = 0;

      installMapLayers(map, ctx, data);
      syncMapLayerState(map, ctx);

      assert.deepEqual(writes, []);
    });
  }

  it('writes just the affected layers when one thing changes', () => {
    const { map, writes, layers } = createFakeMap();
    installMapLayers(map, baseContext, data);
    writes.length = 0;

    syncMapLayerState(map, { ...baseContext, selectedDistrictCode: 'dhaka' });

    assert.deepEqual(writes, ['filter districts-selected-fill', 'filter districts-selected-outline']);
    assert.deepEqual(layers.get('districts-selected-fill')?.filter, [
      '==',
      ['get', 'district_code'],
      'dhaka',
    ]);
  });
});
