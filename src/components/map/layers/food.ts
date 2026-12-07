import type { LayerSpecification } from 'maplibre-gl';
import { FOOD_CATEGORIES, SUGGESTED_CATEGORY_STYLE } from '@/features/food';
import { categoryToFoodGroup } from '@/lib/foodGroups';
import { MAP_TOKENS } from '@/styles/mapTokens';
import { getFoodGlyphImageId, getFoodVideoBadgeImageId } from '../icons';
import type { MapLayerContext } from './types';

/** Pure MapLibre layer specs for Food POI clusters, pins, glyphs/video, and labels. */
export function buildFoodLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const visibility = ctx.activeLayers.has('food') ? 'visible' : 'none';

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

  if (ctx.uiVersion === 'v2') {
    const tokens = MAP_TOKENS[ctx.theme];
    const glyphMatch: unknown[] = ['match', ['get', 'category']];
    for (const cat of FOOD_CATEGORIES) {
      glyphMatch.push(cat, getFoodGlyphImageId(categoryToFoodGroup(cat)));
    }
    glyphMatch.push(getFoodGlyphImageId('other'));

    return [
      // 1. Clusters — single lens hue, three size steps
      {
        id: 'food-clusters',
        type: 'circle',
        source: 'food-pois',
        filter: ['has', 'point_count'],
        layout: { visibility },
        paint: {
          'circle-color': tokens.lensFood,
          'circle-radius': ['step', ['get', 'point_count'], 15, 15, 19, 50, 24],
          'circle-stroke-width': 2,
          'circle-stroke-color': isDark ? '#0f172a' : '#ffffff',
          'circle-opacity': 0.94,
        },
      } as LayerSpecification,

      // 2. Cluster count
      {
        id: 'food-cluster-count',
        type: 'symbol',
        source: 'food-pois',
        filter: ['has', 'point_count'],
        layout: {
          visibility,
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Open Sans Bold'],
          'text-size': 11,
        },
        paint: {
          'text-color': isDark ? '#0f172a' : '#ffffff',
        },
      } as LayerSpecification,

      // 3. Selected pin outer halo (visible only when feature-state selected === true)
      {
        id: 'food-pois-selected-halo',
        type: 'circle',
        source: 'food-pois',
        filter: ['!', ['has', 'point_count']],
        layout: { visibility },
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            11.5,
            12,
            14.5,
            16,
            17.5,
          ],
          'circle-color': 'rgba(0, 0, 0, 0)',
          'circle-stroke-color': tokens.selectionHalo,
          'circle-stroke-width': 3,
          'circle-stroke-opacity': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            0.95,
            0,
          ],
        },
      } as LayerSpecification,

      // 4. Single-hue Food pins — 1.5px white stroke, 1.3x selected size + selection ring
      {
        id: 'food-pois-circle',
        type: 'circle',
        source: 'food-pois',
        filter: ['!', ['has', 'point_count']],
        layout: { visibility },
        paint: {
          'circle-color': tokens.lensFood,
          'circle-radius': zoomInteractiveRadius(
            [6, 7.2, 7.8],
            [8, 9.5, 10.4],
            [10, 11.5, 13]
          ) as never,
          'circle-stroke-color': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            tokens.selectionRing,
            '#ffffff',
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

      // 5. Group SDF glyph from z13+
      {
        id: 'food-pois-glyph',
        type: 'symbol',
        source: 'food-pois',
        minzoom: 13,
        filter: ['!', ['has', 'point_count']],
        layout: {
          visibility,
          'icon-image': glyphMatch as never,
          'icon-size': 0.65,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
        paint: {
          'icon-color': isDark ? '#0f172a' : '#ffffff',
        },
      } as LayerSpecification,

      // 6. Shape-based video play badge offset top-right
      {
        id: 'food-pois-video-badge',
        type: 'symbol',
        source: 'food-pois',
        filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'has_video'], true]],
        layout: {
          visibility,
          'icon-image': getFoodVideoBadgeImageId(ctx.theme),
          'icon-size': 0.85,
          'icon-offset': [8, -8],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      } as LayerSpecification,

      // 7. Food POI labels from z12+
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
          'text-offset': [0, 1.4],
          'text-anchor': 'top',
          'text-optional': true,
        },
        paint: {
          'text-color': tokens.hudText,
          'text-halo-color': isDark ? '#0f172a' : '#ffffff',
          'text-halo-width': 1.5,
        },
      } as LayerSpecification,
    ];
  }

  // v1 layers (unchanged)
  const categoryColorMatch: unknown[] = ['match', ['get', 'category']];
  for (const cat of FOOD_CATEGORIES) {
    categoryColorMatch.push(cat, SUGGESTED_CATEGORY_STYLE[cat].color);
  }
  categoryColorMatch.push('#10b981');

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
