import type { LayerSpecification } from 'maplibre-gl';
import type { MapLayerContext } from './types';

/** Pure MapLibre layer specs for news density circles. */
export function buildNewsLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const showNews = ctx.activeLayers.has('news');

  return [
    {
      id: 'news-density-circles',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'newsCount'], 0],
      layout: {
        visibility: showNews ? 'visible' : 'none',
      },
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['get', 'newsCount'],
          1, 6,
          4, 11,
          10, 18,
        ],
        'circle-color': isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(2, 132, 199, 0.25)',
        'circle-stroke-width': 1.4,
        'circle-stroke-color': isDark ? 'rgba(56, 189, 248, 0.75)' : 'rgba(2, 132, 199, 0.8)',
      },
    } as LayerSpecification,
  ];
}
