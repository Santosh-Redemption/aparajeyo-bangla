import type { LayerSpecification } from 'maplibre-gl';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
} from '@/features/news';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import type { MapLayerContext } from './types';

export const NEWS_PIN_LAYER_IDS = [
  'news-clusters',
  'news-cluster-count',
  'news-pins-upazila-ring',
  'news-pins-district',
  'news-pins-upazila',
  'news-pins-exact',
  'news-pins-label',
] as const;

export function getNewsLayerFilters(
  newsCategories: ContractNewsCategory[],
  scrubberEpoch: number | null
) {
  const extra: unknown[] = [];
  if (newsCategories.length > 0) {
    extra.push(['in', ['get', 'category'], ['literal', newsCategories]]);
  }
  if (scrubberEpoch !== null) {
    extra.push(['>=', ['get', 'event_time_epoch'], scrubberEpoch - 7200]);
    extra.push(['<=', ['get', 'event_time_epoch'], scrubberEpoch]);
  }
  return {
    exact: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'location_precision'], 'Exact'], ...extra],
    upazila: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'location_precision'], 'Upazila'], ...extra],
    district: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'location_precision'], 'District-wide'], ...extra],
    allUnclustered: [
      'all',
      ['!', ['has', 'point_count']],
      ['!=', ['get', 'location_precision'], 'National'],
      ...extra,
    ],
  };
}

export function getNewsPinOpacity(
  scrubberEpoch: number | null,
  maxOpacity = 0.95,
  minOpacity = 0.14
) {
  if (scrubberEpoch === null) return maxOpacity;
  return [
    'interpolate',
    ['linear'],
    ['get', 'event_time_epoch'],
    scrubberEpoch - 7200,
    minOpacity,
    scrubberEpoch - 3600,
    maxOpacity,
    scrubberEpoch,
    maxOpacity,
  ];
}

export function applyNewsCountsToCentroids(
  centroids: GeoJSON.FeatureCollection,
  newsFc: NewsDaySliceFeatureCollection | null,
  scrubberEpoch: number | null
): GeoJSON.FeatureCollection {
  const countsBySlug = new Map<string, number>();
  if (newsFc) {
    const windowStart = scrubberEpoch !== null ? scrubberEpoch - 7200 : null;
    for (const feature of newsFc.features) {
      if ((feature.properties.location_precision as string) === 'National' || !feature.properties.district_id) {
        continue;
      }
      if (
        scrubberEpoch !== null &&
        windowStart !== null &&
        (feature.properties.event_time_epoch < windowStart ||
          feature.properties.event_time_epoch > scrubberEpoch)
      ) {
        continue;
      }
      const slug = districtPcodeToSlug(feature.properties.district_id);
      if (!slug) continue;
      countsBySlug.set(slug, (countsBySlug.get(slug) ?? 0) + 1);
    }
  }

  return {
    ...centroids,
    features: centroids.features.map((f) => {
      const slug = String(f.properties?.district_code ?? '');
      return {
        ...f,
        properties: {
          ...f.properties,
          newsCount: countsBySlug.get(slug) ?? 0,
        },
      };
    }),
  };
}

/** Pure MapLibre layer specs for legacy news density circles and live Contract v2.1 news pins. */
export function buildNewsLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const showNews = ctx.lens === 'news';
  const scrubberEpoch = ctx.newsScrubberEpoch ?? null;
  const newsCategories = ctx.newsCategories ?? [];
  const pinVisibility = showNews ? 'visible' : 'none';
  const clusterVisibility = showNews && scrubberEpoch === null ? 'visible' : 'none';

  const categoryColorMatch: unknown[] = ['match', ['get', 'category']];
  for (const cat of NEWS_CATEGORIES) {
    categoryColorMatch.push(cat, NEWS_CATEGORY_STYLE[cat].color);
  }
  categoryColorMatch.push('#94a3b8');

  const filters = getNewsLayerFilters(newsCategories, scrubberEpoch);
  const pinOpacity = getNewsPinOpacity(scrubberEpoch, 0.95, 0.14);
  const haloOpacity = getNewsPinOpacity(scrubberEpoch, 0.22, 0.04);

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];

  const interactiveRadius = (normal: number, hover: number, selected: number) => [
    'case',
    ['boolean', ['feature-state', 'selected'], false],
    selected,
    ['boolean', ['feature-state', 'hover'], false],
    hover,
    normal,
  ];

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
    {
      id: 'news-clusters',
      type: 'circle',
      source: 'news-pins',
      filter: ['has', 'point_count'],
      layout: { visibility: clusterVisibility },
      paint: {
        'circle-color': [
          'step',
          ['get', 'point_count'],
          '#0284c7',
          10,
          '#0369a1',
          30,
          '#1d4ed8',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 15, 10, 19, 30, 24],
        'circle-stroke-width': 2,
        'circle-stroke-color': isDark ? '#020617' : '#ffffff',
        'circle-opacity': 0.9,
      },
    } as LayerSpecification,
    {
      id: 'news-cluster-count',
      type: 'symbol',
      source: 'news-pins',
      filter: ['has', 'point_count'],
      layout: {
        visibility: clusterVisibility,
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
      },
      paint: {
        'text-color': '#ffffff',
      },
    } as LayerSpecification,
    {
      id: 'news-pins-upazila-ring',
      type: 'circle',
      source: 'news-pins',
      filter: filters.upazila as never,
      layout: { visibility: pinVisibility },
      paint: {
        'circle-radius': interactiveRadius(13, 16, 18) as never,
        'circle-color': categoryColorMatch as never,
        'circle-opacity': haloOpacity as never,
        'circle-stroke-color': categoryColorMatch as never,
        'circle-stroke-width': 1.5,
        'circle-stroke-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-district',
      type: 'circle',
      source: 'news-pins',
      filter: filters.district as never,
      layout: { visibility: pinVisibility },
      paint: {
        'circle-radius': interactiveRadius(9, 11, 12.5) as never,
        'circle-color': isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)',
        'circle-opacity': pinOpacity as never,
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#fbbf24',
          categoryColorMatch,
        ] as never,
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          3,
          2.4,
        ],
        'circle-stroke-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-upazila',
      type: 'circle',
      source: 'news-pins',
      filter: filters.upazila as never,
      layout: { visibility: pinVisibility },
      paint: {
        'circle-radius': interactiveRadius(5.5, 7.5, 8.5) as never,
        'circle-color': categoryColorMatch as never,
        'circle-opacity': pinOpacity as never,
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
          1.5,
        ],
        'circle-stroke-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-exact',
      type: 'circle',
      source: 'news-pins',
      filter: filters.exact as never,
      layout: { visibility: pinVisibility },
      paint: {
        'circle-radius': interactiveRadius(6.5, 9, 10.5) as never,
        'circle-color': categoryColorMatch as never,
        'circle-opacity': pinOpacity as never,
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#fbbf24',
          isDark ? '#020617' : '#ffffff',
        ],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.8,
          ['boolean', ['feature-state', 'hover'], false],
          2.2,
          1.8,
        ],
        'circle-stroke-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
    {
      id: 'news-pins-label',
      type: 'symbol',
      source: 'news-pins',
      minzoom: 11.5,
      filter: filters.allUnclustered as never,
      layout: {
        visibility: pinVisibility,
        'text-field': labelField as never,
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.4],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#f8fafc' : '#0f172a',
        'text-halo-color': isDark ? '#020617' : '#ffffff',
        'text-halo-width': 1.5,
        'text-opacity': pinOpacity as never,
      },
    } as LayerSpecification,
  ];
}
