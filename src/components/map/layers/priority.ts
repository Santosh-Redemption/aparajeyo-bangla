import type { LayerSpecification } from 'maplibre-gl';
import type { MapLayerContext } from './types';

/** Pure MapLibre layer specs for priority alert beacons. */
export function buildPriorityLayers(ctx: MapLayerContext): LayerSpecification[] {
  const showPriority = ctx.activeLayers.has('priority');
  const visibility = showPriority ? 'visible' : 'none';

  return [
    // Priority Beacons — Outer Halo Ring
    {
      id: 'priority-beacons-halo',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: { visibility },
      paint: {
        'circle-radius': 17,
        'circle-color': ['get', 'beaconHaloColor'],
        'circle-stroke-width': 1.2,
        'circle-stroke-color': ['get', 'beaconColor'],
        'circle-stroke-opacity': 0.6,
      },
    } as LayerSpecification,

    // Priority Beacons — Inner Color-coded Circular Badge
    {
      id: 'priority-beacons-circle',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: { visibility },
      paint: {
        'circle-radius': 9.5,
        'circle-color': ['get', 'beaconColor'],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    } as LayerSpecification,

    // Priority Beacons — Active Alert Count Number
    {
      id: 'priority-beacons-count',
      type: 'symbol',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: {
        visibility,
        'text-field': ['to-string', ['get', 'alertCount']],
        'text-font': ['Open Sans Bold'],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#ffffff',
      },
    } as LayerSpecification,
  ];
}
