import type { LayerSpecification } from 'maplibre-gl';
import { localizeBasemapLabel } from './basemapLabels';
import type { MapLayerContext } from './types';

/**
 * Colour profile of the dark map canvas. It recolours Carto Dark Matter: Bangladesh is the lit land,
 * everything outside it steps back, and water is the brightest thing on the ground. The light map is
 * not touched, and neither is any UI token.
 */
export const DARK_CANVAS = {
  land: '#1b2522',
  /** Ground outside Bangladesh. Also the exterior veil, so the veil never shows a seam. */
  outside: '#0f1715',
  water: '#1d4f5e',
  /** Water while the Weather layer is on, so a river cannot read as rain. */
  waterQuiet: '#0b1517',
  road: '#2f3c38',
  roadCore: '#3a4a45',
  green: '#1d3427',
  building: '#243029',
  text: '#e8efec',
  textMuted: '#b0bdb8',
  textQuiet: '#8f9d98',
  waterText: '#9ccbd9',
  border: '#90a09a',
  brand: '#5cc29d',
} as const;

export const DARK_LAND_LAYER_ID = 'districts-land';

/** Basemap layers that carry the water colour, with the paint property that holds it. */
export const DARK_WATER_LAYERS = [
  ['water', 'fill-color'],
  ['waterway', 'line-color'],
] as const;

export function darkWaterColor(ctx: MapLayerContext): string {
  return ctx.overlays.weather ? DARK_CANVAS.waterQuiet : DARK_CANVAS.water;
}

type LooseLayer = {
  id: string;
  type: string;
  'source-layer'?: string;
  paint?: Record<string, unknown>;
};

function withPaint(layer: LooseLayer, paint: Record<string, unknown>): LooseLayer {
  return { ...layer, paint: { ...layer.paint, ...paint } };
}

function recolorLabel(layer: LooseLayer): LooseLayer {
  const source = layer['source-layer'];
  const isCity = source === 'places' && /city|capital|country|state|continent/.test(layer.id);
  const color =
    source === 'water'
      ? DARK_CANVAS.waterText
      : source === 'places'
        ? isCity
          ? DARK_CANVAS.textQuiet
          : DARK_CANVAS.textMuted
        : source === 'roads'
          ? DARK_CANVAS.textMuted
          : DARK_CANVAS.textQuiet;
  // House numbers are drawn transparent by Dark Matter and stay that way
  if (source === 'buildings') return layer;
  return withPaint(layer, {
    'text-color': color,
    'text-halo-color': isCity ? DARK_CANVAS.outside : DARK_CANVAS.land,
  });
}

function recolorLayer(layer: LooseLayer, ctx: MapLayerContext): LooseLayer {
  const source = layer['source-layer'];
  if (layer.type === 'background') {
    return withPaint(layer, { 'background-color': DARK_CANVAS.outside });
  }
  if (layer.type === 'symbol') {
    return localizeBasemapLabel(recolorLabel(layer), 'dark', ctx.language);
  }
  if (source === 'boundaries') return withPaint(layer, { 'line-color': DARK_CANVAS.road });
  if (source === 'water') {
    // The shadow layer is transparent and stays so
    if (/shadow/.test(layer.id)) return layer;
    const color = darkWaterColor(ctx);
    return layer.type === 'fill'
      ? withPaint(layer, { 'fill-color': color })
      : withPaint(layer, { 'line-color': color });
  }
  if (source === 'landuse' && layer.type === 'fill') {
    const isResidential = /residential/.test(layer.id);
    // Forests and reserves are a few huge straight-edged shapes, so green waits for street level
    const [from, to] = isResidential ? [9, 11] : [12, 14];
    return withPaint(layer, {
      'fill-color': isResidential ? DARK_CANVAS.building : DARK_CANVAS.green,
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], from, 0, to, isResidential ? 0.4 : 0.9],
    });
  }
  if (source === 'buildings' && layer.type === 'fill') {
    return withPaint(layer, {
      'fill-color': DARK_CANVAS.building,
      'fill-outline-color': DARK_CANVAS.building,
    });
  }
  if ((source === 'roads' || source === 'landuse') && layer.type === 'line') {
    return withPaint(layer, {
      'line-color': /fill|dash/.test(layer.id) ? DARK_CANVAS.roadCore : DARK_CANVAS.road,
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 6.5, 0, 8.5, 1],
    });
  }
  return layer;
}

/** Recoloured basemap layers, with the district land directly above the background. */
export function buildDarkBasemapLayers(
  layers: readonly LayerSpecification[],
  ctx: MapLayerContext
): LayerSpecification[] {
  const recolored = layers.map(
    (layer) => recolorLayer(layer as unknown as LooseLayer, ctx) as unknown as LayerSpecification
  );
  const land: LayerSpecification = {
    id: DARK_LAND_LAYER_ID,
    type: 'fill',
    source: 'bangladesh-districts',
    paint: {
      'fill-color': DARK_CANVAS.land,
      // Hides the hairline seams between neighbouring districts
      'fill-outline-color': DARK_CANVAS.land,
    },
  };
  const landAt = recolored.findIndex((l) => l.type !== 'background');
  const at = landAt < 0 ? recolored.length : landAt;
  return [...recolored.slice(0, at), land, ...recolored.slice(at)];
}
