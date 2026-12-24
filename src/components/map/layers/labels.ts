import { DARK_CANVAS } from './darkCanvas';
import { LIGHT_CANVAS } from './lightCanvas';
import type { LayerSpecification } from 'maplibre-gl';
import type { MapLayerContext } from './types';

/** Pure MapLibre layer specs for district centroid name labels. */
export function buildLabelLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';

  return [
    {
      id: 'civic-labels',
      type: 'symbol',
      source: 'district-centroids',
      minzoom: 7.4,
      layout: {
        'text-field': ['get', ctx.language === 'bn' ? 'district_name_bn' : 'district_name'],
        'text-font': ['Open Sans Regular'],
        'text-size': 10,
        'text-offset': [0, 2.0],
        'text-anchor': 'top',
        'text-allow-overlap': false,
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? DARK_CANVAS.text : LIGHT_CANVAS.text,
        'text-halo-color': isDark ? DARK_CANVAS.land : LIGHT_CANVAS.land,
        'text-halo-width': 1.5,
      },
    } as LayerSpecification,
  ];
}
