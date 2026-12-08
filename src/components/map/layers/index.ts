import type { LayerSpecification } from 'maplibre-gl';
import { buildLayersFromRegistry } from '@/features/map/registry';
import { buildAlertPinLayers } from './alerts';
import type { MapLayerContext } from './types';

export * from './types';
export * from './districts';
export * from './news';
export * from './priority';
export * from './alerts';
export * from './labels';
export * from './food';

/**
 * Returns every custom map layer in canonical stacking order driven by `MAP_REGISTRY`:
 * districts-hit -> outlines -> selection -> news -> alerts (district + pins) -> place labels -> food.
 */
export function buildAllMapLayers(ctx: MapLayerContext): LayerSpecification[] {
  const registryLayers = buildLayersFromRegistry(ctx);
  const alertPinLayers = buildAlertPinLayers(ctx);
  const badgeIdx = registryLayers.findIndex((l) => l.id === 'districts-alert-badge');
  if (badgeIdx >= 0) {
    return [
      ...registryLayers.slice(0, badgeIdx + 1),
      ...alertPinLayers,
      ...registryLayers.slice(badgeIdx + 1),
    ];
  }
  const labelIdx = registryLayers.findIndex((l) => l.id === 'civic-labels');
  if (labelIdx >= 0) {
    return [
      ...registryLayers.slice(0, labelIdx),
      ...alertPinLayers,
      ...registryLayers.slice(labelIdx),
    ];
  }
  return [...registryLayers, ...alertPinLayers];
}
