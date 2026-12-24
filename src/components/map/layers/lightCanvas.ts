import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import { BANGLADESH_COARSE } from './bangladeshOutline';
import { insideBangladesh, localizeBasemapLabel } from './basemapLabels';
import type { MapLayerContext } from './types';

export { BANGLADESH_COARSE };

/**
 * Colour profile of the light map canvas, ported from the next-level experiment. It recolours Carto
 * Positron: Bangladesh is the lit land, everything outside it is muted sage, and water is soft blue.
 * No UI token is touched.
 */
export const LIGHT_CANVAS = {
  land: '#eef1ef',
  /** Ground outside Bangladesh. Also the exterior veil, so the veil never shows a seam. */
  outside: '#dce3e0',
  water: '#a9cbd6',
  /** Water while the Weather layer is on, so a river cannot read as rain. */
  waterQuiet: '#c6d9de',
  road: '#d3dbd7',
  roadCore: '#fcfdfc',
  green: '#d9e9db',
  building: '#e2e7e4',
  /** District names and the national frontier. */
  text: '#12201d',
  textMuted: '#3e4e4a',
  /** Labels outside Bangladesh. */
  textQuiet: '#586763',
  waterText: '#1c5266',
  border: '#55655f',
  brand: '#005a43',
} as const;

export const LIGHT_WATER_NAMES_SOURCE_ID = 'water-names';
export const LIGHT_WATER_NAME_LAYER_IDS = ['sea-name', 'country-names', 'river-names'] as const;
export const LIGHT_RIVER_COURSES_LAYER_ID = 'river-courses';

/** Basemap layers and our river courses that carry the water colour. */
export const LIGHT_WATER_LAYERS = [
  ['water', 'fill-color'],
  ['waterway', 'line-color'],
  [LIGHT_RIVER_COURSES_LAYER_ID, 'line-color'],
] as const;

export function lightWaterColor(ctx: MapLayerContext): string {
  return ctx.overlays.weather ? LIGHT_CANVAS.waterQuiet : LIGHT_CANVAS.water;
}

/** Place names of the basemap inside the country give way to our district names until this zoom. */
const BASEMAP_PLACES_MIN_ZOOM = 9.5;

/** The few places beyond the frontier worth naming at country scale. */
const OUTSIDE_PLACES = [
  'Kolkata',
  'Haldia',
  'Asansol',
  'Krishnanagar',
  'Malda',
  'Siliguri',
  'Patna',
  'Bhagalpur',
  'Ranchi',
  'Cuttack',
  'Bhubaneswar',
  'Kathmandu',
  'Gangtok',
  'Guwahati',
  'Shillong',
  'Itanagar',
  'Dibrugarh',
  'Kohima',
  'Imphal',
  'Silchar',
  'Agartala',
  'Aizawl',
  'Mandalay',
  'Naypyidaw',
  'Sittwe',
  'Yangon',
  'Lhasa',
];

const outsidePlace = [
  'in',
  ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name'], ''],
  ['literal', OUTSIDE_PLACES],
];

type LooseLayer = {
  id: string;
  type: string;
  'source-layer'?: string;
  minzoom?: number;
  filter?: unknown;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
};

function withPaint(layer: LooseLayer, paint: Record<string, unknown>): LooseLayer {
  return { ...layer, paint: { ...layer.paint, ...paint } };
}

function hide(layer: LooseLayer): LooseLayer {
  return { ...layer, layout: { ...layer.layout, visibility: 'none' } };
}

/** Narrows an expression filter. Every place layer of Positron has one. */
function withFilter(layer: LooseLayer, extra: unknown): LooseLayer {
  return { ...layer, filter: layer.filter === undefined ? extra : ['all', layer.filter, extra] };
}

function colorLabel(layer: LooseLayer, color: string, halo: string): LooseLayer {
  return withPaint(layer, {
    'text-color': color,
    'text-halo-color': halo,
    'text-halo-width': 1.25,
  });
}

function recolorSymbol(layer: LooseLayer): LooseLayer {
  const source = layer['source-layer'];
  if (source === 'water') {
    // The sea and the great rivers carry our own names; small waters appear once there is room
    if (/ocean|sea/.test(layer.id)) return hide(layer);
    return {
      ...colorLabel(layer, LIGHT_CANVAS.waterText, LIGHT_CANVAS.land),
      minzoom: Math.max(layer.minzoom ?? 0, 10),
    };
  }
  if (source === 'places') {
    // Neighbouring countries carry our own names, placed beside the frontier
    if (/country|state|continent/.test(layer.id)) return hide(layer);
    if (/city|capital/.test(layer.id)) {
      const label = colorLabel(layer, LIGHT_CANVAS.textQuiet, LIGHT_CANVAS.outside);
      return withFilter(withPaint(label, { 'icon-opacity': 0.6 }), [
        'case',
        insideBangladesh,
        ['>=', ['zoom'], BASEMAP_PLACES_MIN_ZOOM],
        outsidePlace,
      ]);
    }
    return {
      ...withFilter(
        colorLabel(layer, LIGHT_CANVAS.textMuted, LIGHT_CANVAS.land),
        insideBangladesh
      ),
      minzoom: Math.max(layer.minzoom ?? 0, BASEMAP_PLACES_MIN_ZOOM),
    };
  }
  if (source === 'roads') return colorLabel(layer, LIGHT_CANVAS.textMuted, LIGHT_CANVAS.land);
  // Shops, parks and house numbers compete with our own pins
  return source ? hide(layer) : layer;
}

function recolorLayer(layer: LooseLayer, ctx: MapLayerContext): LooseLayer {
  const source = layer['source-layer'];
  if (layer.type === 'background') {
    return withPaint(layer, { 'background-color': LIGHT_CANVAS.outside });
  }
  if (layer.type === 'symbol') {
    return localizeBasemapLabel(recolorSymbol(layer), 'light', ctx.language);
  }
  // Our own frontier and district lines replace the basemap's
  if (source === 'boundaries') return hide(layer);
  if (source === 'water') {
    if (/shadow/.test(layer.id)) return hide(layer);
    const color = lightWaterColor(ctx);
    return layer.type === 'fill'
      ? withPaint(layer, { 'fill-color': color })
      : withPaint(layer, { 'line-color': color });
  }
  if (source === 'landuse' && layer.type === 'fill') {
    const isResidential = /residential/.test(layer.id);
    // Forests and reserves are a few huge straight-edged shapes, so green waits for street level
    const [from, to] = isResidential ? [9, 11] : [12, 14];
    return {
      ...withPaint(layer, {
        'fill-color': isResidential ? LIGHT_CANVAS.building : LIGHT_CANVAS.green,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], from, 0, to, isResidential ? 0.4 : 0.9],
      }),
      minzoom: Math.max(layer.minzoom ?? 0, from),
    };
  }
  if (source === 'buildings' && layer.type === 'fill') {
    return withPaint(layer, {
      'fill-color': LIGHT_CANVAS.building,
      'fill-outline-color': LIGHT_CANVAS.building,
    });
  }
  if ((source === 'roads' || source === 'landuse') && layer.type === 'line') {
    return withPaint(layer, {
      'line-color': /fill|dash/.test(layer.id) ? LIGHT_CANVAS.roadCore : LIGHT_CANVAS.road,
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 6.5, 0, 8.5, 1],
    });
  }
  return layer;
}

/**
 * Recoloured basemap layers: our land directly above the background, then every line and fill, the
 * exterior veil over them, and the labels on top so neighbouring names stay readable.
 */
export function buildLightBasemapLayers(
  layers: readonly LayerSpecification[],
  ctx: MapLayerContext,
  veil: LayerSpecification
): LayerSpecification[] {
  const recolored = layers.map(
    (layer) => recolorLayer(layer as unknown as LooseLayer, ctx) as unknown as LayerSpecification
  );
  const land: LayerSpecification = {
    id: 'districts-land',
    type: 'fill',
    source: 'bangladesh-districts',
    paint: {
      'fill-color': LIGHT_CANVAS.land,
      // Hides the hairline seams between neighbouring districts
      'fill-outline-color': LIGHT_CANVAS.land,
    },
  };
  const ground = recolored.filter((l) => l.type === 'background');
  const shapes = recolored.filter((l) => l.type !== 'background' && l.type !== 'symbol');
  const labels = recolored.filter((l) => l.type === 'symbol');
  return [...ground, land, ...shapes, veil, ...labels];
}

const river = (en: string, bn: string, coordinates: [number, number][]): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { kind: 'river', en, bn },
  geometry: { type: 'LineString', coordinates },
});
const name = (
  kind: 'sea' | 'country',
  en: string,
  bn: string,
  coordinates: [number, number]
): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { kind, en, bn },
  geometry: { type: 'Point', coordinates },
});

/**
 * Courses of the three great rivers, generalised by hand. They carry the river names, and below
 * zoom 6.5, where the tiles leave the rivers out, they draw them too.
 */
export const LIGHT_WATER_NAMES: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    river('Jamuna', 'যমুনা', [
      [89.83, 25.95], [89.76, 25.75], [89.68, 25.5], [89.65, 25.25], [89.7, 25.05], [89.67, 24.85],
      [89.75, 24.6], [89.77, 24.4], [89.74, 24.2], [89.79, 24.0], [89.74, 23.83],
    ]),
    river('Padma', 'পদ্মা', [
      [88.3, 24.52], [88.55, 24.34], [88.75, 24.25], [88.95, 24.1], [89.1, 24.02], [89.3, 23.9],
      [89.5, 23.87], [89.74, 23.81], [89.9, 23.65], [90.1, 23.52], [90.28, 23.44], [90.45, 23.33], [90.62, 23.25],
    ]),
    river('Meghna', 'মেঘনা', [
      [91.0, 24.05], [90.82, 23.85], [90.68, 23.6], [90.63, 23.4], [90.62, 23.22], [90.68, 23.05],
      [90.76, 22.85], [90.9, 22.65], [91.0, 22.45],
    ]),
    name('sea', 'Bay of Bengal', 'বঙ্গোপসাগর', [90.35, 21.15]),
    name('country', 'India', 'ভারত', [91.05, 25.62]),
    name('country', 'India', 'ভারত', [87.35, 23.95]),
    name('country', 'India', 'ভারত', [92.62, 23.9]),
    name('country', 'Myanmar', 'মিয়ানমার', [93.35, 21.55]),
  ],
};

const FONT_ITALIC = ['Montserrat Regular Italic', 'Open Sans Italic', 'Noto Sans Regular'];
const FONT_PLAIN = ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular'];

const nameField = (ctx: MapLayerContext): ExpressionSpecification => [
  'get',
  ctx.language === 'bn' ? 'bn' : 'en',
];

/** The great rivers drawn below zoom 6.5, where the tiles leave them out. */
export function buildLightRiverCoursesLayer(ctx: MapLayerContext): LayerSpecification {
  return {
    id: LIGHT_RIVER_COURSES_LAYER_ID,
    type: 'line',
    source: LIGHT_WATER_NAMES_SOURCE_ID,
    filter: ['==', ['get', 'kind'], 'river'],
    maxzoom: 6.5,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lightWaterColor(ctx),
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2.2, 6, 3.6],
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 1, 6.5, 0],
    },
  };
}

export function buildLightWaterNameLayers(ctx: MapLayerContext): LayerSpecification[] {
  const field = nameField(ctx);
  return [
    {
      id: 'sea-name',
      type: 'symbol',
      source: LIGHT_WATER_NAMES_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'sea'],
      maxzoom: 10,
      layout: {
        'text-field': field,
        'text-font': FONT_ITALIC,
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 13, 7, 17],
      },
      paint: { 'text-color': LIGHT_CANVAS.waterText },
    } as LayerSpecification,
    {
      id: 'country-names',
      type: 'symbol',
      source: LIGHT_WATER_NAMES_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'country'],
      maxzoom: 8.5,
      layout: {
        'text-field': field,
        'text-font': FONT_PLAIN,
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 13, 7, 16],
      },
      paint: { 'text-color': LIGHT_CANVAS.textQuiet },
    } as LayerSpecification,
    {
      id: 'river-names',
      type: 'symbol',
      source: LIGHT_WATER_NAMES_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'river'],
      maxzoom: 11,
      layout: {
        'symbol-placement': 'line-center',
        'text-field': field,
        'text-font': FONT_ITALIC,
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 12, 6.5, 13.5, 9, 17],
        'text-offset': [0, -1.05],
        'text-max-angle': 70,
        'text-padding': 1,
      },
      paint: {
        'text-color': LIGHT_CANVAS.waterText,
        'text-halo-color': LIGHT_CANVAS.land,
        'text-halo-width': 1.5,
      },
    } as LayerSpecification,
  ];
}
