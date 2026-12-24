import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import type { MapLayerContext } from './types';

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

/**
 * Coarse outline of Bangladesh (land frontier within about 3 km, then out to sea), used only to
 * decide which basemap labels are ours. The frontier that is drawn comes from the district data.
 */
export const BANGLADESH_COARSE: [number, number][] = [
  [89.04, 22.22], [88.94, 22.56], [88.96, 22.7], [88.91, 22.76], [88.97, 22.85], [88.84, 23.01], [88.88, 23.01], [88.87, 23.1], [89, 23.21],
  [88.72, 23.25], [88.7, 23.3], [88.75, 23.31], [88.8, 23.5], [88.74, 23.48], [88.56, 23.65], [88.56, 23.79], [88.6, 23.82], [88.58, 23.86],
  [88.67, 23.87], [88.77, 23.98], [88.69, 24.11], [88.75, 24.15], [88.74, 24.28], [88.33, 24.38], [88.14, 24.51], [88.01, 24.67], [88.17, 24.86],
  [88.14, 24.94], [88.22, 24.96], [88.26, 24.88], [88.33, 24.87], [88.34, 24.94], [88.4, 24.95], [88.45, 25.04], [88.45, 25.2], [88.7, 25.21],
  [88.81, 25.17], [88.84, 25.21], [88.92, 25.16], [88.96, 25.26], [89.01, 25.26], [89.01, 25.3], [88.84, 25.36], [88.81, 25.52], [88.7, 25.47],
  [88.54, 25.51], [88.44, 25.6], [88.45, 25.66], [88.27, 25.81], [88.15, 25.78], [88.1, 25.83], [88.09, 25.92], [88.18, 26.03], [88.18, 26.15],
  [88.35, 26.22], [88.35, 26.28], [88.46, 26.38], [88.52, 26.36], [88.49, 26.46], [88.33, 26.48], [88.4, 26.63], [88.44, 26.54], [88.56, 26.46],
  [88.62, 26.47], [88.7, 26.33], [88.75, 26.35], [88.68, 26.32], [88.68, 26.26], [88.79, 26.31], [88.84, 26.23], [88.9, 26.29], [89.05, 26.24],
  [89.06, 26.29], [89, 26.29], [88.91, 26.41], [88.96, 26.46], [89.09, 26.4], [89.16, 26.14], [89.36, 26.01], [89.43, 26.04], [89.58, 25.97],
  [89.61, 26.06], [89.65, 26.06], [89.59, 26.16], [89.65, 26.16], [89.63, 26.23], [89.68, 26.24], [89.67, 26.17], [89.75, 26.16], [89.79, 26.09],
  [89.77, 26.04], [89.87, 25.98], [89.83, 25.95], [89.89, 25.95], [89.82, 25.81], [89.88, 25.62], [89.83, 25.3], [89.97, 25.3], [90.44, 25.14],
  [91.27, 25.21], [91.47, 25.13], [91.61, 25.18], [91.64, 25.12], [91.75, 25.18], [92.06, 25.19], [92.35, 25.07], [92.43, 25.03], [92.45, 24.94],
  [92.49, 24.95], [92.49, 24.88], [92.4, 24.85], [92.3, 24.92], [92.23, 24.9], [92.3, 24.74], [92.22, 24.52], [92.16, 24.53], [92.17, 24.42],
  [92.09, 24.37], [91.97, 24.38], [92, 24.32], [91.92, 24.34], [91.9, 24.14], [91.84, 24.23], [91.75, 24.25], [91.76, 24.14], [91.69, 24.16],
  [91.67, 24.23], [91.64, 24.1], [91.59, 24.07], [91.37, 24.11], [91.38, 23.98], [91.3, 24], [91.28, 23.92], [91.23, 23.93], [91.23, 23.75],
  [91.15, 23.71], [91.21, 23.68], [91.2, 23.65], [91.16, 23.67], [91.16, 23.6], [91.32, 23.36], [91.29, 23.32], [91.35, 23.1], [91.42, 23.06],
  [91.38, 23.21], [91.41, 23.29], [91.45, 23.26], [91.54, 23], [91.62, 22.94], [91.84, 23.09], [91.76, 23.3], [91.97, 23.48], [91.95, 23.73],
  [92.05, 23.65], [92.16, 23.74], [92.21, 23.65], [92.24, 23.72], [92.29, 23.7], [92.4, 23.24], [92.35, 23.24], [92.37, 22.94], [92.45, 22.89],
  [92.47, 22.75], [92.52, 22.72], [92.61, 22.16], [92.61, 22.12], [92.56, 22.13], [92.63, 21.88], [92.6, 21.65], [92.68, 21.29], [92.6, 21.24],
  [92.56, 21.38], [92.44, 21.37], [92.38, 21.48], [92.33, 21.42], [92.27, 21.43], [92.2, 21.32], [92.22, 21.23], [92.17, 21.17], [92.27, 21.06],
  [92.33, 20.75],
  [92.33, 20.4], [91.5, 20.4], [89.0, 21.3], [89.04, 22.22],
];

const insideBangladesh = [
  'within',
  { type: 'Polygon', coordinates: [BANGLADESH_COARSE] },
];

const outsidePlace = [
  'in',
  ['coalesce', ['get', 'name_en'], ['get', 'name'], ''],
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
  if (layer.type === 'symbol') return recolorSymbol(layer);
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
