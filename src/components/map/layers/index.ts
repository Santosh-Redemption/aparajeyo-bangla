import type { LayerSpecification } from 'maplibre-gl';
import { buildLayersFromRegistry } from '@/features/map/registry';
import { buildAlertPinLayers } from './alerts';
import {
  buildDevelopingEventDistrictLayers,
  buildDevelopingEventLayers,
} from './developingEvent';
import { WEATHER_LAYER_IDS } from './weather';
import { buildExteriorVeilLayer } from './districts';
import type { MapLayerContext } from './types';

export * from './types';
export * from './districts';
export * from './weather';
export * from './news';
export * from './priority';
export * from './alerts';
export * from './developingEvent';
export * from './labels';
export * from './food';
export * from './travel';

/**
 * Returns every custom map layer in canonical stacking order driven by `MAP_REGISTRY`:
 * outside-veil (basemap only) -> districts-hit -> outlines -> selection -> event-affected-districts -> news -> alerts (district + pins) -> event story trajectory/markers -> place labels -> food.
 */
export function buildAllMapLayers(ctx: MapLayerContext): LayerSpecification[] {
  return [buildExteriorVeilLayer(ctx), ...buildOverlayLayers(ctx)];
}

function buildOverlayLayers(ctx: MapLayerContext): LayerSpecification[] {
  const rawRegistryLayers = buildLayersFromRegistry(ctx);
  const weatherLayerIdSet = new Set<string>(WEATHER_LAYER_IDS);
  const weatherLayers = rawRegistryLayers.filter((l) => weatherLayerIdSet.has(l.id));
  const nonWeatherLayers = rawRegistryLayers.filter((l) => !weatherLayerIdSet.has(l.id));
  const hitIdx = nonWeatherLayers.findIndex((l) => l.id === 'districts-hit');
  const registryLayers =
    hitIdx >= 0 && weatherLayers.length > 0
      ? [
          ...nonWeatherLayers.slice(0, hitIdx + 1),
          ...weatherLayers,
          ...nonWeatherLayers.slice(hitIdx + 1),
        ]
      : rawRegistryLayers;

  const alertPinLayers = buildAlertPinLayers(ctx);
  const eventDistrictLayers = buildDevelopingEventDistrictLayers(ctx);
  const eventStoryLayers = buildDevelopingEventLayers(ctx);

  // Insert affected district polygons right after districts-selected-outline
  const selOutlineIdx = registryLayers.findIndex(
    (l) => l.id === 'districts-selected-outline'
  );
  const withEventDistricts =
    selOutlineIdx >= 0
      ? [
          ...registryLayers.slice(0, selOutlineIdx + 1),
          ...eventDistrictLayers,
          ...registryLayers.slice(selOutlineIdx + 1),
        ]
      : [...eventDistrictLayers, ...registryLayers];

  const badgeIdx = withEventDistricts.findIndex((l) => l.id === 'districts-alert-badge');
  if (badgeIdx >= 0) {
    return [
      ...withEventDistricts.slice(0, badgeIdx + 1),
      ...alertPinLayers,
      ...eventStoryLayers,
      ...withEventDistricts.slice(badgeIdx + 1),
    ];
  }
  const labelIdx = withEventDistricts.findIndex((l) => l.id === 'civic-labels');
  if (labelIdx >= 0) {
    return [
      ...withEventDistricts.slice(0, labelIdx),
      ...alertPinLayers,
      ...eventStoryLayers,
      ...withEventDistricts.slice(labelIdx),
    ];
  }
  return [...withEventDistricts, ...alertPinLayers, ...eventStoryLayers];
}
