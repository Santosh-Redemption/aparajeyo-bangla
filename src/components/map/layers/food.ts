import type { LayerSpecification } from 'maplibre-gl';
import { FOOD_CATEGORIES, SUGGESTED_CATEGORY_STYLE } from '@/features/food';
import type { MapLayerContext } from './types';

/** Pure MapLibre layer specs for Food POI clusters, video rings, pins, and labels. */
export function buildFoodLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const visibility = ctx.activeLayers.has('food') ? 'visible' : 'none';

  const categoryColorMatch: unknown[] = ['match', ['get', 'category']];
  for (const cat of FOOD_CATEGORIES) {
    categoryColorMatch.push(cat, SUGGESTED_CATEGORY_STYLE[cat].color);
  }
  categoryColorMatch.push('#10b981');

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
      : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], ''];

  const zoomStop = (normal: number, hover: number, selected: number) => [
    'case',
    ['boolean', ['feature-state', 'selected'], false],
    selected,
    ['boolean', ['feature-state', 'hover'], false],
    hover,
    normal,
  ];

  const zoomInteractiveRadius = (
    z6: [number, number, number],
    z12: [number, number, number],
    z16: [number, number, number]
  ) => [
    'interpolate',
    ['linear'],
    ['zoom'],
    6,
    zoomStop(...z6),
    12,
    zoomStop(...z12),
    16,
    zoomStop(...z16),
  ];

  return [
    {
      id: 'food-clusters',
      type: 'circle',
      source: 'food-pois',
      filter: ['has', 'point_count'],
      layout: { visibility },
      paint: {
        'circle-color': [
          'step',
          ['get', 'point_count'],
          '#10b981',
          15,
          '#059669',
          50,
          '#047857',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 15, 15, 19, 50, 24],
        'circle-stroke-width': 2,
        'circle-stroke-color': isDark ? '#020617' : '#ffffff',
        'circle-opacity': 0.92,
      },
    } as LayerSpecification,
    {
      id: 'food-cluster-count',
      type: 'symbol',
      source: 'food-pois',
      filter: ['has', 'point_count'],
      layout: {
        visibility,
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
      },
      paint: {
        'text-color': '#ffffff',
      },
    } as LayerSpecification,
    {
      id: 'food-pois-video-ring',
      type: 'circle',
      source: 'food-pois',
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'has_video'], true]],
      layout: { visibility },
      paint: {
        'circle-radius': zoomInteractiveRadius(
          [8, 11.5, 13],
          [10.5, 13, 15],
          [12, 14.5, 17]
        ) as never,
        'circle-color': 'rgba(244, 63, 94, 0.18)',
        'circle-stroke-color': '#f43f5e',
        'circle-stroke-width': 1.5,
      },
    } as LayerSpecification,
    {
      id: 'food-pois-circle',
      type: 'circle',
      source: 'food-pois',
      filter: ['!', ['has', 'point_count']],
      layout: { visibility },
      paint: {
        'circle-color': categoryColorMatch as never,
        'circle-radius': zoomInteractiveRadius(
          [5, 7.5, 8.5],
          [6.5, 8.5, 10],
          [8, 10, 12]
        ) as never,
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#fbbf24',
          isDark ? '#020617' : '#ffffff',
        ],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.5,
          ['boolean', ['feature-state', 'hover'], false],
          2,
          1.5,
        ],
        'circle-opacity': 0.96,
      },
    } as LayerSpecification,
    {
      id: 'food-pois-label',
      type: 'symbol',
      source: 'food-pois',
      minzoom: 12,
      filter: ['!', ['has', 'point_count']],
      layout: {
        visibility,
        'text-field': labelField as never,
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#f8fafc' : '#0f172a',
        'text-halo-color': isDark ? '#020617' : '#ffffff',
        'text-halo-width': 1.5,
      },
    } as LayerSpecification,
  ];
}
