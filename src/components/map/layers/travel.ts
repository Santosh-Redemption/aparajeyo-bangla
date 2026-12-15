import type { LayerSpecification } from 'maplibre-gl';
import { TRAVEL_CATEGORIES } from '@/features/travel';
import { categoryToTravelGlyph } from '@/lib/travelMeta';
import { MAP_TOKENS } from '@/styles/mapTokens';
import { getTravelGlyphImageId, getTravelVideoBadgeImageId } from '../icons';
import type { MapLayerContext } from './types';

export const TRAVEL_LAYER_IDS = [
  'travel-clusters',
  'travel-cluster-count',
  'travel-pois-selected-halo',
  'travel-pois-circle',
  'travel-pois-glyph',
  'travel-pois-video-badge',
  'travel-pois-label',
] as const;

/** Pure MapLibre layer specs for Travel POI clusters, single-hue pins, glyphs/video, and labels. */
export function buildTravelLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const visibility = ctx.lens === 'travel' ? 'visible' : 'none';
  const tokens = MAP_TOKENS[ctx.theme];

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

  const glyphMatch: unknown[] = ['match', ['get', 'category']];
  for (const cat of TRAVEL_CATEGORIES) {
    glyphMatch.push(cat, getTravelGlyphImageId(categoryToTravelGlyph(cat)));
  }
  glyphMatch.push(getTravelGlyphImageId('other'));

  return [
    // 1. Clusters — single travel lens hue, three size steps
    {
      id: 'travel-clusters',
      type: 'circle',
      source: 'travel-pois',
      filter: ['has', 'point_count'],
      layout: { visibility },
      paint: {
        'circle-color': tokens.lensTravel,
        'circle-radius': ['step', ['get', 'point_count'], 15, 15, 19, 50, 24],
        'circle-stroke-width': 2,
        'circle-stroke-color': isDark ? '#0f172a' : '#ffffff',
        'circle-opacity': 0.94,
      },
    } as LayerSpecification,

    // 2. Cluster count
    {
      id: 'travel-cluster-count',
      type: 'symbol',
      source: 'travel-pois',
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
      id: 'travel-pois-selected-halo',
      type: 'circle',
      source: 'travel-pois',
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
        ] as never,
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

    // 4. Single-hue Travel pins — 1.5px white stroke, 1.3x selected size + selection ring
    {
      id: 'travel-pois-circle',
      type: 'circle',
      source: 'travel-pois',
      filter: ['!', ['has', 'point_count']],
      layout: { visibility },
      paint: {
        'circle-color': tokens.lensTravel,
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

    // 5. Category SDF glyph from z13+
    {
      id: 'travel-pois-glyph',
      type: 'symbol',
      source: 'travel-pois',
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
      id: 'travel-pois-video-badge',
      type: 'symbol',
      source: 'travel-pois',
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'has_video'], true]],
      layout: {
        visibility,
        'icon-image': getTravelVideoBadgeImageId(ctx.theme),
        'icon-size': 0.85,
        'icon-offset': [8, -8],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    } as LayerSpecification,

    // 7. Travel POI labels from z12+
    {
      id: 'travel-pois-label',
      type: 'symbol',
      source: 'travel-pois',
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
