import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { StyleSpecification } from 'maplibre-gl';
import { buildTransformedStyle } from '../../src/components/map/installMapLayers';
import {
  buildAllMapLayers,
  buildCountryBorderCollection,
  buildExteriorVeilCollection,
  type MapLayerContext,
} from '../../src/components/map/layers';

const geojson = JSON.parse(
  readFileSync(new URL('../../public/data/bangladesh-districts.geojson', import.meta.url), 'utf8')
) as GeoJSON.FeatureCollection;

const veil = buildExteriorVeilCollection(buildCountryBorderCollection(geojson), geojson);

const ctx = (theme: 'light' | 'dark'): MapLayerContext => ({
  theme,
  language: 'bn',
  lens: 'food',
  overlays: { alerts: true, weather: false, labels: 'auto' },
  hoveredDistrictCode: null,
  selectedDistrictCode: null,
});

function inRing([x, y]: number[], ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function veiled(point: number[]): boolean {
  const geometry = veil.features[0].geometry;
  assert.ok(geometry.type === 'Polygon');
  const [outer, ...holes] = geometry.coordinates;
  return inRing(point, outer) && !holes.some((hole) => inRing(point, hole));
}

describe('exterior veil geometry', () => {
  it('is one closed polygon', () => {
    assert.equal(veil.features.length, 1);
    const geometry = veil.features[0].geometry;
    assert.ok(geometry.type === 'Polygon');
    for (const ring of geometry.coordinates) {
      assert.deepEqual(ring[0], ring[ring.length - 1]);
    }
  });

  it('covers the neighbouring countries', () => {
    for (const [name, lon, lat] of [
      ['Kolkata', 88.36, 22.57],
      ['Siliguri', 88.43, 26.72],
      ['Shillong', 91.89, 25.58],
      ['Agartala', 91.28, 23.84],
      ['Aizawl', 92.72, 23.73],
      ['Chin Hills', 93.5, 22.5],
    ] as const) {
      assert.ok(veiled([lon, lat]), name);
    }
  });

  it('leaves the offshore islands and the Bay of Bengal clear', () => {
    for (const [name, lon, lat] of [
      ['Bhola', 90.75, 22.3],
      ['Hatiya', 91.1, 22.3],
      ['Sandwip', 91.45, 22.5],
      ['Maheshkhali', 91.93, 21.55],
      ['Kutubdia', 91.86, 21.82],
      ["St. Martin's", 92.323, 20.62],
      ['Sundarbans coast', 89.4, 21.75],
      ['open sea', 90.5, 20.8],
    ] as const) {
      assert.ok(!veiled([lon, lat]), name);
    }
  });

  it('never covers ground inside any district, exclaves included', { timeout: 30_000 }, () => {
    const covered: string[] = [];
    for (let lon = 88; lon <= 92.7; lon += 0.04) {
      for (let lat = 20.7; lat <= 26.65; lat += 0.04) {
        const point = [lon, lat];
        const home = geojson.features.find((f) => {
          const g = f.geometry;
          const polys =
            g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
          return polys.some((p) => inRing(point, p[0]));
        });
        if (home && veiled(point)) {
          covered.push(`${home.properties?.district_code} ${lon.toFixed(2)},${lat.toFixed(2)}`);
        }
      }
    }
    assert.deepEqual(covered, []);
  });

  it('is empty until the district data has loaded', () => {
    assert.deepEqual(buildExteriorVeilCollection(null, null).features, []);
  });
});

describe('exterior veil layer', () => {
  it('is the lowest of our layers, under every district fill, border and pin', () => {
    const ids = buildAllMapLayers(ctx('light')).map((l) => l.id);
    assert.equal(ids[0], 'outside-veil');
    assert.equal(ids.filter((id) => id === 'outside-veil').length, 1);
  });

  it('sits above the basemap labels so they soften outside the country', () => {
    const style = buildTransformedStyle(
      {
        version: 8,
        sources: {},
        layers: [
          { id: 'background', type: 'background' },
          { id: 'place_country', type: 'symbol', source: 'carto' },
        ],
      } as StyleSpecification,
      ctx('light'),
      { districts: null, centroids: null, foodPins: null, exteriorVeil: veil }
    );
    assert.deepEqual(
      style.layers.slice(0, 4).map((l) => l.id),
      ['background', 'place_country', 'outside-veil', 'districts-hit']
    );
    assert.ok(style.sources['bangladesh-exterior-veil']);
  });

  it('takes the ground colour of each basemap, so its legs never show on land', () => {
    const [light, dark] = (['light', 'dark'] as const).map((theme) => {
      const layer = buildAllMapLayers(ctx(theme))[0];
      assert.ok(layer.type === 'fill');
      const opacity = layer.paint?.['fill-opacity'];
      assert.ok(typeof opacity === 'number' && opacity > 0 && opacity < 1);
      return layer.paint?.['fill-color'];
    });
    // Positron's `background-color`, and the ground the dark canvas paints over Dark Matter's
    assert.deepEqual([light, dark], ['#fafaf8', '#0f1715']);
  });
});
