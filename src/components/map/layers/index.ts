import type { LayerSpecification } from 'maplibre-gl';
import { buildLayersFromRegistry } from '@/features/map/registry';
import { buildAlertPinLayers } from './alerts';
import {
  buildDevelopingEventDistrictLayers,
  buildDevelopingEventLayers,
} from './developingEvent';
import { NEWS_PIN_LAYER_IDS } from './news';
import { WEATHER_LAYER_IDS } from './weather';
import { buildExteriorVeilLayer } from './districts';
import { buildLightRiverCoursesLayer, buildLightWaterNameLayers } from './lightCanvas';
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
export * from './pinGrouping';

/**
 * Returns every custom map layer in canonical stacking order driven by `MAP_REGISTRY`:
 * outside-veil (basemap only) -> districts-hit -> weather -> outlines -> selection -> event-affected-districts -> alerts (district + pins) -> place labels -> food -> travel -> news -> event story trajectory/markers.
 */
export function buildAllMapLayers(ctx: MapLayerContext): LayerSpecification[] {
  const layers = [buildExteriorVeilLayer(ctx), ...buildOverlayLayers(ctx)];
  return ctx.theme === 'light' ? withWaterNames(layers, ctx) : layers;
}

/** River courses go under the district lines, water and neighbour names just under ours. */
function withWaterNames(
  layers: LayerSpecification[],
  ctx: MapLayerContext
): LayerSpecification[] {
  const result = [...layers];
  const before = (id: string, added: LayerSpecification[]) => {
    const at = result.findIndex((l) => l.id === id);
    result.splice(at < 0 ? result.length : at, 0, ...added);
  };
  before('districts-outline', [buildLightRiverCoursesLayer(ctx)]);
  before('civic-labels', buildLightWaterNameLayers(ctx));
  return result;
}

function buildOverlayLayers(ctx: MapLayerContext): LayerSpecification[] {
  const rawRegistryLayers = buildLayersFromRegistry(ctx);
  const weatherLayerIdSet = new Set<string>(WEATHER_LAYER_IDS);
  const newsLayerIdSet = new Set<string>(NEWS_PIN_LAYER_IDS);
  const weatherLayers = rawRegistryLayers.filter((l) => weatherLayerIdSet.has(l.id));
  const newsLayers = rawRegistryLayers.filter((l) => newsLayerIdSet.has(l.id));
  const baseRegistryLayers = rawRegistryLayers.filter(
    (l) => !weatherLayerIdSet.has(l.id) && !newsLayerIdSet.has(l.id)
  );
  const hitIdx = baseRegistryLayers.findIndex((l) => l.id === 'districts-hit');
  const registryLayers =
    hitIdx >= 0 && weatherLayers.length > 0
      ? [
          ...baseRegistryLayers.slice(0, hitIdx + 1),
          ...weatherLayers,
          ...baseRegistryLayers.slice(hitIdx + 1),
        ]
      : baseRegistryLayers;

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

  const outlineIdx = withEventDistricts.findIndex((l) => l.id === 'districts-alert-outline');
  if (outlineIdx >= 0) {
    return [
      ...withEventDistricts.slice(0, outlineIdx + 1),
      ...alertPinLayers,
      ...withEventDistricts.slice(outlineIdx + 1),
      ...newsLayers,
      ...eventStoryLayers,
    ];
  }
  const labelIdx = withEventDistricts.findIndex((l) => l.id === 'civic-labels');
  if (labelIdx >= 0) {
    return [
      ...withEventDistricts.slice(0, labelIdx),
      ...alertPinLayers,
      ...withEventDistricts.slice(labelIdx),
      ...newsLayers,
      ...eventStoryLayers,
    ];
  }
  return [...withEventDistricts, ...alertPinLayers, ...newsLayers, ...eventStoryLayers];
}
