import type { LayerSpecification } from 'maplibre-gl';
import { buildDistrictBaseLayers } from './districts';
import { buildNewsLayers } from './news';
import { buildPriorityLayers } from './priority';
import { buildLabelLayers } from './labels';
import { buildFoodLayers } from './food';
import type { MapLayerContext } from './types';

export * from './types';
export * from './districts';
export * from './news';
export * from './priority';
export * from './labels';
export * from './food';

/**
 * Returns every custom map layer in canonical stacking order:
 * districts-hit -> districts-fill -> outlines -> news -> priority beacons -> civic labels -> food.
 */
export function buildAllMapLayers(ctx: MapLayerContext): LayerSpecification[] {
  return [
    ...buildDistrictBaseLayers(ctx),
    ...buildNewsLayers(ctx),
    ...buildPriorityLayers(ctx),
    ...buildLabelLayers(ctx),
    ...buildFoodLayers(ctx),
  ];
}
