import type { LayerSpecification } from 'maplibre-gl';
import { buildLayersFromRegistry } from '@/features/map/registry';
import type { MapLayerContext } from './types';

export * from './types';
export * from './districts';
export * from './news';
export * from './priority';
export * from './labels';
export * from './food';

/**
 * Returns every custom map layer in canonical stacking order driven by `MAP_REGISTRY`:
 * districts-hit -> outlines -> selection -> news -> alerts -> place labels -> food.
 */
export function buildAllMapLayers(ctx: MapLayerContext): LayerSpecification[] {
  return buildLayersFromRegistry(ctx);
}
