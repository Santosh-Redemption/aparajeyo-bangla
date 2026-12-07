import type { LayerSpecification } from 'maplibre-gl';
import type { MapLayerContext } from './types';

/** Pure MapLibre layer specs for district centroid name labels ("civic" layer). */
export function buildLabelLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const showCivic = ctx.activeLayers.has('civic');

  return [
    {
      id: 'civic-labels',
      type: 'symbol',
      source: 'district-centroids',
      minzoom: 7.4,
      layout: {
        visibility: showCivic ? 'visible' : 'none',
        'text-field': ['get', ctx.language === 'bn' ? 'district_name_bn' : 'district_name'],
        'text-font': ['Open Sans Regular'],
        'text-size': 10,
        'text-offset': [0, 2.0],
        'text-anchor': 'top',
        'text-allow-overlap': false,
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? 'rgba(241, 245, 249, 0.9)' : 'rgba(15, 23, 42, 0.95)',
        'text-halo-color': isDark ? '#020617' : '#ffffff',
        'text-halo-width': 1.5,
      },
    } as LayerSpecification,
  ];
}
