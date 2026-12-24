import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createExpression, featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { buildTransformedStyle, syncMapLayerState } from '../../src/components/map/installMapLayers';
import type { MapDataSnapshot, MapLayerContext } from '../../src/components/map/layers';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

// The text-field and filters of CARTO's current (Protomaps schema) place layers
const BASE_TEXT = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const CITY_FILTER = ['==', ['get', 'kind'], 'locality'];
const COUNTRY_FILTER = ['==', ['get', 'kind'], 'country'];

const symbol = (id: string, sourceLayer: string, filter?: unknown) => ({
  id,
  type: 'symbol',
  source: 'protomaps',
  'source-layer': sourceLayer,
  ...(filter ? { filter } : {}),
  layout: { 'text-field': BASE_TEXT },
  paint: {},
});

const baseStyle = (): StyleSpecification =>
  ({
    version: 8,
    sources: {},
    layers: [
      { id: 'background', type: 'background' },
      symbol('place_city_r6', 'places', CITY_FILTER),
      symbol('place_country_2', 'places', COUNTRY_FILTER),
      symbol('roadname_major', 'roads'),
      {
        ...symbol('road_shield', 'roads'),
        layout: { 'text-field': ['get', 'shield_text'] },
      },
    ],
  }) as unknown as StyleSpecification;

const context = (theme: 'light' | 'dark', language: 'en' | 'bn') =>
  ({
    theme,
    language,
    lens: 'map',
    overlays: { alerts: false, weather: false, labels: 'auto' },
    selectedDistrictCode: null,
    hoveredDistrictCode: null,
  }) as unknown as MapLayerContext;

const layersOf = (theme: 'light' | 'dark', language: 'en' | 'bn') => {
  const style = buildTransformedStyle(baseStyle(), context(theme, language), {} as MapDataSnapshot);
  return new Map(style.layers.map((l) => [l.id, l as LayerSpecification & { filter?: unknown }]));
};

type Place = { name: string; 'name:en'?: string; 'name:bn'?: string; kind?: string };
const DHAKA: [number, number] = [90.41, 23.81];
const KOLKATA: [number, number] = [88.36, 22.57];
const CHENGDU: [number, number] = [104.07, 30.66];

/** A point as MapLibre hands it to an expression: tile coordinates at the given zoom. */
function at([lon, lat]: [number, number], properties: Place, z = 10) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const canonical = { z, x: Math.floor(x), y: Math.floor(y) };
  const geometry = [[{ x: Math.round((x % 1) * 8192), y: Math.round((y % 1) * 8192) }]];
  const feature = { type: 'Point' as const, properties, geometry };
  return { feature: feature as never, canonical: canonical as never };
}

function textOf(layer: unknown, point: ReturnType<typeof at>): string {
  const field = (layer as { layout: Record<string, unknown> }).layout['text-field'];
  const compiled = createExpression(field, 'text-field');
  assert.equal(compiled.result, 'success', JSON.stringify(compiled.value));
  if (compiled.result !== 'success') return '';
  return String(compiled.value.evaluate({ zoom: 10 }, point.feature, {}, point.canonical));
}

function shows(layer: { filter?: unknown }, point: ReturnType<typeof at>, zoom: number): boolean {
  return featureFilter(layer.filter as never, 'filter').filter(
    { zoom },
    point.feature,
    point.canonical
  );
}

describe('Bangla base-map labels (AUD-003)', () => {
  const dhaka = at(DHAKA, { name: 'ঢাকা', 'name:en': 'Dhaka', kind: 'locality' });
  const village = at(DHAKA, { name: 'আটি', 'name:en': 'Ati', kind: 'locality' });
  const kolkata = at(KOLKATA, { name: 'Kolkata', 'name:en': 'Kolkata', kind: 'locality' });
  const chengdu = at(CHENGDU, { name: '成都市', 'name:en': 'Chengdu', kind: 'locality' });

  for (const theme of ['light', 'dark'] as const) {
    it(`writes Bangla names in Bangla mode and never a blank label (${theme})`, () => {
      const layer = layersOf(theme, 'bn').get('place_city_r6');
      assert.equal(textOf(layer, village), 'আটি');
      assert.equal(textOf(layer, kolkata), 'কলকাতা');
      assert.equal(textOf(layer, at(KOLKATA, { name: 'Barasat' })), 'বারাসাত');
      // No Bangla name known: the Latin one, not a third script
      assert.equal(textOf(layer, chengdu), 'Chengdu');
      assert.equal(textOf(layer, at(DHAKA, { name: 'X', 'name:bn': 'বাংলা' })), 'বাংলা');
      assert.equal(textOf(layer, at(DHAKA, { name: 'Ati' })), 'Ati');
    });

    it(`keeps the base style's text in English (${theme})`, () => {
      const layer = layersOf(theme, 'en').get('place_city_r6') as unknown as {
        layout: Record<string, unknown>;
      };
      assert.deepEqual(layer.layout['text-field'], BASE_TEXT);
    });

    it(`drops the city that our district label already names (${theme})`, () => {
      const layer = layersOf(theme, 'bn').get('place_city_r6')!;
      assert.equal(shows(layer, dhaka, 8), false);
      assert.equal(shows(layer, dhaka, 11), false);
      assert.equal(shows(layer, kolkata, 8), true);
    });
  }

  it('hides the country name over the district land in dark Bangla', () => {
    const country = layersOf('dark', 'bn').get('place_country_2')!;
    const bangladesh = at(DHAKA, { name: 'বাংলাদেশ', 'name:en': 'Bangladesh', kind: 'country' });
    const china = at(CHENGDU, { name: '中国', 'name:en': 'China', kind: 'country' });
    assert.equal(shows(country, bangladesh, 6), false);
    assert.equal(shows(country, china, 6), true);
    assert.equal(textOf(country, china), 'চীন');
  });

  it('translates road names and leaves road numbers alone', () => {
    const layers = layersOf('dark', 'bn');
    assert.equal(textOf(layers.get('roadname_major'), at(DHAKA, { name: 'মিরপুর রোড' })), 'মিরপুর রোড');
    const shield = layers.get('road_shield') as unknown as { layout: Record<string, unknown> };
    assert.deepEqual(shield.layout['text-field'], ['get', 'shield_text']);
  });

  for (const theme of ['light', 'dark'] as const) {
    it(`switches language on a loaded style, restores it, and then writes nothing (${theme})`, () => {
      const layers = new Map(
        [...layersOf(theme, 'en')].map(([id, layer]) => [id, structuredClone(layer)])
      ) as Map<string, { layout?: Record<string, unknown>; filter?: unknown; paint?: unknown }>;
      const original = structuredClone(layers.get('place_city_r6'))!;
      const writes: string[] = [];
      const map = {
        getStyle: () => ({}),
        getLayer: (id: string) => (id.startsWith('place_') ? layers.get(id) : undefined),
        getSource: () => undefined,
        hasImage: () => true,
        addImage: () => {},
        getLayoutProperty: (id: string, name: string) => layers.get(id)?.layout?.[name],
        setLayoutProperty: (id: string, name: string, value: unknown) => {
          writes.push(`layout ${id}`);
          const layer = layers.get(id)!;
          layer.layout = { ...layer.layout, [name]: value };
        },
        getFilter: (id: string) => layers.get(id)?.filter,
        setFilter: (id: string, filter: unknown) => {
          writes.push(`filter ${id}`);
          layers.get(id)!.filter = filter;
        },
      } as never;

      syncMapLayerState(map, context(theme, 'bn'));
      assert.notDeepEqual(layers.get('place_city_r6')!.layout!['text-field'], BASE_TEXT);

      writes.length = 0;
      syncMapLayerState(map, context(theme, 'bn'));
      assert.deepEqual(writes, []);

      syncMapLayerState(map, context(theme, 'en'));
      assert.deepEqual(layers.get('place_city_r6')!.layout!['text-field'], BASE_TEXT);
      assert.deepEqual(layers.get('place_city_r6')!.filter, original.filter);

      writes.length = 0;
      syncMapLayerState(map, context(theme, 'en'));
      assert.deepEqual(writes, []);
    });
  }
});
