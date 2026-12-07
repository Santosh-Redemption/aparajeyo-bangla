'use client';

import { useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import {
  Map as MapLibreMap,
  LngLatBounds,
  setWorkerUrl,
  type MapLayerMouseEvent,
  type ErrorEvent as MapLibreErrorEvent,
  type LayerSpecification,
  type StyleSpecification,
  type GeoJSONSource,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useMapStore } from '@/store/useMapStore';
import { getAllDistrictSummaries } from '@/services/dataService';
import {
  FOOD_CATEGORIES,
  FOOD_OVERLAY_SPEC,
  SUGGESTED_CATEGORY_STYLE,
  getFoodDeepLink,
  getFoodDisplayName,
  type FoodCategory,
  type FoodClientErrorCode,
  type FoodPinsFeatureCollection,
} from '@/features/food';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  NEWS_OVERLAY_SPEC,
  bstDateMinuteToEpoch,
  type LocationPrecision,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
} from '@/features/news';
import {
  getFoodService,
  isFoodApiError,
  subscribeFoodStale,
} from '@/services/foodClient';
import { getNewsService, isNewsApiError } from '@/services/newsClient';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { computeValidFoodBbox, isValidAdm2Pcode } from '@/lib/foodGeo';
import { formatCompactCount, formatRatingScore } from '@/lib/foodFormat';
import type { DistrictSummary, Theme, Language, MapLayerType } from '@/types';

// ── Explicit Worker URL for Next.js 16 Turbopack ────────────────────────────
if (typeof window !== 'undefined') {
  setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
}

const STYLE_URLS = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
} as const;

// ── Geographic bounds for all 64 districts of Bangladesh ─────────────────────
const BANGLADESH_BOUNDS: [[number, number], [number, number]] = [
  [88.0, 20.55], // Southwest [lng, lat]
  [92.7, 26.65], // Northeast [lng, lat]
];

// Constrain pan extent so user cannot wander endlessly into empty ocean
const MAX_BOUNDS: [[number, number], [number, number]] = [
  [85.5, 19.5],
  [95.0, 27.5],
];

const EMPTY_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const FOOD_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: FOOD_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 12,
  clusterRadius: 38,
};

const NEWS_CLUSTER_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: NEWS_OVERLAY_SPEC.promote_id,
  cluster: true,
  clusterMaxZoom: 10,
  clusterRadius: 42,
};

const NEWS_ALL_LAYER_IDS = [
  'news-clusters',
  'news-cluster-count',
  'news-pins-upazila-ring',
  'news-pins-district',
  'news-pins-upazila',
  'news-pins-exact',
  'news-pins-label',
] as const;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFillColor(theme: Theme, severity: string | null): string {
  if (theme === 'dark') {
    switch (severity) {
      case 'Critical':
        return 'rgba(229, 77, 46, 0.45)'; // Crimson
      case 'High':
        return 'rgba(245, 158, 11, 0.40)'; // Amber
      case 'Advisory':
        return 'rgba(56, 189, 248, 0.32)'; // Sky Blue
      default:
        return 'rgba(100, 116, 139, 0.08)';
    }
  } else {
    switch (severity) {
      case 'Critical':
        return 'rgba(229, 77, 46, 0.55)';
      case 'High':
        return 'rgba(245, 158, 11, 0.50)';
      case 'Advisory':
        return 'rgba(2, 132, 199, 0.42)';
      default:
        return 'rgba(148, 163, 184, 0.12)';
    }
  }
}

// ── Pure Geometric Centroid Calculator (Polygon & MultiPolygon Safe) ─────────
function computeDistrictCentroid(feature: GeoJSON.Feature): [number, number] {
  try {
    const geom = feature.geometry;
    if (geom.type === 'Polygon') {
      const ring = (geom as GeoJSON.Polygon).coordinates[0];
      if (ring && ring.length > 0) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        const lng = (minX + maxX) / 2;
        const lat = (minY + maxY) / 2;
        if (Number.isFinite(lng) && Number.isFinite(lat)) {
          return [lng, lat];
        }
      }
    } else if (geom.type === 'MultiPolygon') {
      // Pick the polygon with the largest bounding box area (mainland / main body)
      let maxRing: number[][] = [];
      let maxArea = -1;

      for (const poly of (geom as GeoJSON.MultiPolygon).coordinates) {
        const ring = poly[0];
        if (!ring || ring.length === 0) continue;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        const area = (maxX - minX) * (maxY - minY);
        if (area > maxArea) {
          maxArea = area;
          maxRing = ring;
        }
      }

      if (maxRing.length > 0) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [x, y] of maxRing) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        const lng = (minX + maxX) / 2;
        const lat = (minY + maxY) / 2;
        if (Number.isFinite(lng) && Number.isFinite(lat)) {
          return [lng, lat];
        }
      }
    }
  } catch {
    // fallback below
  }

  // Fallback to feature property coordinates or center of Bangladesh
  const pLon = Number(feature.properties?.lon);
  const pLat = Number(feature.properties?.lat);
  if (Number.isFinite(pLon) && Number.isFinite(pLat)) {
    return [pLon, pLat];
  }
  return [90.356, 23.685];
}

// ── Pure Style-Builder Helper with Beacons & Density Indicators ─────────────
function buildDistrictLayers(
  theme: Theme,
  hoveredCode: string | null = null,
  selectedCode: string | null = null,
  activeLayers: Set<MapLayerType> = new Set(['priority', 'news', 'civic']),
  language: Language = 'en'
): LayerSpecification[] {
  const isDark = theme === 'dark';
  const showPriority = activeLayers.has('priority');
  const showNews = activeLayers.has('news');
  const showCivic = activeLayers.has('civic');

  return [
    // 1. Districts Fill Layer (Severity Choropleth)
    {
      id: 'districts-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      layout: {
        visibility: showPriority ? 'visible' : 'none',
      },
      paint: {
        'fill-color': isDark
          ? [
            'case',
            ['has', 'fillColorDark'],
            ['get', 'fillColorDark'],
            'rgba(100, 116, 139, 0.08)',
          ]
          : [
            'case',
            ['has', 'fillColorLight'],
            ['get', 'fillColorLight'],
            'rgba(148, 163, 184, 0.12)',
          ],
        'fill-opacity': isDark ? 0.9 : 0.95,
      },
    } as LayerSpecification,

    // 2. Districts Outline Layer (Crisp, clearly visible in both themes)
    {
      id: 'districts-outline',
      type: 'line',
      source: 'bangladesh-districts',
      paint: {
        'line-color': isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(30, 41, 59, 0.48)',
        'line-width': 1.1,
      },
    } as LayerSpecification,

    // 3. Hover Outline Highlight (Filter-driven, robust against style rebuilds)
    {
      id: 'districts-hover-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], hoveredCode || ''],
      paint: {
        'line-color': isDark ? '#38bdf8' : '#0284c7',
        'line-width': 2.0,
      },
    } as LayerSpecification,

    // 4. Selected District Highlight Border (High contrast)
    {
      id: 'districts-selected-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], selectedCode || ''],
      paint: {
        'line-color': isDark ? '#38bdf8' : '#0f172a',
        'line-width': 2.5,
      },
    } as LayerSpecification,

    // 5. News Density Indicators (Circles scaled by news story volume)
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
          10, 18
        ],
        'circle-color': isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(2, 132, 199, 0.25)',
        'circle-stroke-width': 1.4,
        'circle-stroke-color': isDark ? 'rgba(56, 189, 248, 0.75)' : 'rgba(2, 132, 199, 0.8)',
      },
    } as LayerSpecification,

    // 6. Priority Beacons — Outer Halo Ring
    {
      id: 'priority-beacons-halo',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: {
        visibility: showPriority ? 'visible' : 'none',
      },
      paint: {
        'circle-radius': 17,
        'circle-color': ['get', 'beaconHaloColor'],
        'circle-stroke-width': 1.2,
        'circle-stroke-color': ['get', 'beaconColor'],
        'circle-stroke-opacity': 0.6,
      },
    } as LayerSpecification,

    // 7. Priority Beacons — Inner Color-coded Circular Badge
    {
      id: 'priority-beacons-circle',
      type: 'circle',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: {
        visibility: showPriority ? 'visible' : 'none',
      },
      paint: {
        'circle-radius': 9.5,
        'circle-color': ['get', 'beaconColor'],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
      },
    } as LayerSpecification,

    // 8. Priority Beacons — Active Alert Count Number
    {
      id: 'priority-beacons-count',
      type: 'symbol',
      source: 'district-centroids',
      filter: ['>', ['get', 'alertCount'], 0],
      layout: {
        visibility: showPriority ? 'visible' : 'none',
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

    // 9. Civic District Centroid Labels
    {
      id: 'civic-labels',
      type: 'symbol',
      source: 'district-centroids',
      minzoom: 7.4,
      layout: {
        visibility: showCivic ? 'visible' : 'none',
        'text-field': ['get', language === 'bn' ? 'district_name_bn' : 'district_name'],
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

function buildFoodLayers(
  theme: Theme,
  activeLayers: Set<MapLayerType>,
  language: Language
): LayerSpecification[] {
  const isDark = theme === 'dark';
  const visibility = activeLayers.has('food') ? 'visible' : 'none';

  const categoryColorMatch: unknown[] = ['match', ['get', 'category']];
  for (const cat of FOOD_CATEGORIES) {
    categoryColorMatch.push(cat, SUGGESTED_CATEGORY_STYLE[cat].color);
  }
  categoryColorMatch.push('#10b981');

  const labelField =
    language === 'bn'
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

function getNewsLayerFilters(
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
    allUnclustered: ['all', ['!', ['has', 'point_count']], ...extra],
  };
}

function getNewsPinOpacity(scrubberEpoch: number | null, maxOpacity = 0.95, minOpacity = 0.14) {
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

function applyNewsCountsToCentroids(
  centroids: GeoJSON.FeatureCollection,
  newsFc: NewsDaySliceFeatureCollection | null,
  scrubberEpoch: number | null
): GeoJSON.FeatureCollection {
  const countsBySlug = new Map<string, number>();
  if (newsFc) {
    const windowStart = scrubberEpoch !== null ? scrubberEpoch - 7200 : null;
    for (const feature of newsFc.features) {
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

function buildNewsLayers(
  isDark: boolean,
  activeLayers: Set<MapLayerType>,
  newsCategories: ContractNewsCategory[],
  scrubberEpoch: number | null,
  language: Language = 'en'
): LayerSpecification[] {
  const showNews = activeLayers.has('news');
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
    language === 'bn'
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
    // Upazila area-radius halo ring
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
    // District-wide approximate badge (hollow thick-ring badge)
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
    // Upazila center pin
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
    // Exact sharp primary pin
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
    // Unclustered News headline label at closer zoom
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

export default function BangladeshMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Persistent reference to enriched GeoJSON data & centroids
  const enrichedGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const districtCentroidsGeoJsonRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const foodGeoJsonRef = useRef<FoodPinsFeatureCollection | null>(null);
  const newsGeoJsonRef = useRef<NewsDaySliceFeatureCollection | null>(null);
  const summariesRef = useRef<Map<string, DistrictSummary>>(new Map());
  const hoveredFoodIdRef = useRef<string | null>(null);
  const selectedFoodIdRef = useRef<string | null>(null);
  const hoveredNewsIdRef = useRef<string | null>(null);
  const selectedNewsIdRef = useRef<string | null>(null);
  const foodFetchSeqRef = useRef(0);
  const newsFetchSeqRef = useRef(0);

  // Store & sync reactive refs
  const theme = useMapStore((s) => s.theme);
  const currentThemeRef = useRef<Theme>(theme);
  const lastAppliedThemeRef = useRef<Theme>(theme);

  const language = useMapStore((s) => s.language);
  const currentLanguageRef = useRef(language);

  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const selectedDistrictRef = useRef(selectedDistrictCode);

  const isDrawerOpen = useMapStore((s) => s.isDrawerOpen);
  const isDrawerOpenRef = useRef(isDrawerOpen);

  const hoveredDistrictRef = useRef<string | null>(null);

  const activeLayers = useMapStore((s) => s.activeLayers);
  const activeLayersRef = useRef(activeLayers);

  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsCategoriesRef = useRef(newsCategories);

  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const scrubberEpoch =
    newsScrubberMinute !== null ? bstDateMinuteToEpoch(newsDate, newsScrubberMinute) : null;
  const scrubberEpochRef = useRef<number | null>(scrubberEpoch);

  // Mirror reactive store values into refs before any other effect runs
  useLayoutEffect(() => {
    currentThemeRef.current = theme;
    currentLanguageRef.current = language;
    selectedDistrictRef.current = selectedDistrictCode;
    isDrawerOpenRef.current = isDrawerOpen;
    activeLayersRef.current = activeLayers;
    newsCategoriesRef.current = newsCategories;
    scrubberEpochRef.current = scrubberEpoch;
  }, [theme, language, selectedDistrictCode, isDrawerOpen, activeLayers, newsCategories, scrubberEpoch]);

  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const foodFlyToCoordinates = useMapStore((s) => s.foodFlyToCoordinates);
  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodSort = useMapStore((s) => s.foodSort);
  const selectedDistrictPcode = useMapStore((s) => s.selectedDistrictPcode);
  const foodReloadNonce = useMapStore((s) => s.foodReloadNonce);

  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const newsFlyToCoordinates = useMapStore((s) => s.newsFlyToCoordinates);

  const openDrawer = useMapStore((s) => s.openDrawer);
  const setHoveredDistrict = useMapStore((s) => s.setHoveredDistrict);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const setHoveredFoodPinId = useMapStore((s) => s.setHoveredFoodPinId);
  const openNewsPin = useMapStore((s) => s.openNewsPin);
  const setHoveredNewsPinId = useMapStore((s) => s.setHoveredNewsPinId);
  const setNewsDaySlice = useMapStore((s) => s.setNewsDaySlice);
  const upsertNewsFeature = useMapStore((s) => s.upsertNewsFeature);
  const removeNewsFeature = useMapStore((s) => s.removeNewsFeature);
  const setNationalClusters = useMapStore((s) => s.setNationalClusters);
  const upsertNationalCluster = useMapStore((s) => s.upsertNationalCluster);
  const setNewsStatus = useMapStore((s) => s.setNewsStatus);
  const selectDistrictByPcode = useMapStore((s) => s.selectDistrictByPcode);
  const clearFoodCategories = useMapStore((s) => s.clearFoodCategories);
  const setFoodPins = useMapStore((s) => s.setFoodPins);
  const setFoodPinsStatus = useMapStore((s) => s.setFoodPinsStatus);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);

  // ── Stamp severity colours and metadata onto features ────────────────────
  const colorizeFeatures = useCallback((geojson: GeoJSON.FeatureCollection) => {
    const lookup = summariesRef.current;
    for (const f of geojson.features) {
      const code = (f.properties?.district_code as string) ?? '';
      const summary = lookup.get(code);
      const sev = summary?.highestSeverity ?? null;

      f.properties = {
        ...f.properties,
        fillColorDark: getFillColor('dark', sev),
        fillColorLight: getFillColor('light', sev),
        alertCount: summary?.activePriorityCount ?? 0,
        newsCount: summary?.newsCount ?? 0,
        nameEn: summary?.nameEn ?? f.properties?.district_name ?? '',
        nameBn: summary?.nameBn ?? f.properties?.district_name_bn ?? '',
        division: summary?.division ?? f.properties?.division ?? '',
      };
    }
  }, []);

  // ── Build Point Centroids Collection ─────────────────────────────────────
  const buildCentroidsCollection = useCallback((geojson: GeoJSON.FeatureCollection) => {
    const lookup = summariesRef.current;
    const centroidFeatures: GeoJSON.Feature[] = geojson.features.map((f) => {
      const code = (f.properties?.district_code as string) ?? '';
      const summary = lookup.get(code);
      const sev = summary?.highestSeverity ?? null;
      const alertCount = summary?.activePriorityCount ?? 0;
      const newsCount = summary?.newsCount ?? 0;
      const [lon, lat] = computeDistrictCentroid(f);

      let beaconColor = '#64748b';
      let beaconHaloColor = 'rgba(100, 116, 139, 0.2)';
      if (sev === 'Critical') {
        beaconColor = '#ef4444';
        beaconHaloColor = 'rgba(239, 68, 68, 0.35)';
      } else if (sev === 'High') {
        beaconColor = '#f59e0b';
        beaconHaloColor = 'rgba(245, 158, 11, 0.35)';
      } else if (sev === 'Advisory') {
        beaconColor = '#0ea5e9';
        beaconHaloColor = 'rgba(14, 165, 233, 0.35)';
      }

      return {
        type: 'Feature',
        id: code,
        geometry: {
          type: 'Point',
          coordinates: [lon, lat],
        },
        properties: {
          district_code: code,
          district_name: f.properties?.district_name ?? '',
          district_name_bn: f.properties?.district_name_bn ?? '',
          division: f.properties?.division ?? '',
          alertCount,
          newsCount,
          highestSeverity: sev,
          beaconColor,
          beaconHaloColor,
        },
      };
    });

    return {
      type: 'FeatureCollection' as const,
      features: centroidFeatures,
    };
  }, []);

  // ── Idempotent Fallback Mounter (for style recovery & initial load) ───────
  const ensureDistrictsMounted = useCallback((map: MapLibreMap, activeTheme: Theme) => {
    if (!map.isStyleLoaded()) return;

    const distData = enrichedGeoJsonRef.current || EMPTY_GEOJSON;
    const centData = districtCentroidsGeoJsonRef.current || EMPTY_GEOJSON;
    const foodData = foodGeoJsonRef.current || EMPTY_GEOJSON;
    const newsData = newsGeoJsonRef.current || EMPTY_GEOJSON;

    if (!map.getSource('bangladesh-districts')) {
      map.addSource('bangladesh-districts', {
        type: 'geojson',
        data: distData,
        promoteId: 'district_code',
      });
    }

    if (!map.getSource('district-centroids')) {
      map.addSource('district-centroids', {
        type: 'geojson',
        data: centData,
        promoteId: 'district_code',
      });
    }

    if (!map.getSource('food-pois')) {
      map.addSource('food-pois', {
        ...FOOD_CLUSTER_SOURCE_OPTIONS,
        data: foodData,
      });
    }

    if (!map.getSource('news-pins')) {
      map.addSource('news-pins', {
        ...NEWS_CLUSTER_SOURCE_OPTIONS,
        data: newsData,
      });
    }

    const layers = [
      ...buildDistrictLayers(
        activeTheme,
        hoveredDistrictRef.current,
        selectedDistrictRef.current,
        activeLayersRef.current,
        currentLanguageRef.current
      ),
      ...buildFoodLayers(
        activeTheme,
        activeLayersRef.current,
        currentLanguageRef.current
      ),
      ...buildNewsLayers(
        activeTheme === 'dark',
        activeLayersRef.current,
        newsCategoriesRef.current,
        scrubberEpochRef.current,
        currentLanguageRef.current
      ),
    ];

    for (const layer of layers) {
      if (!map.getLayer(layer.id)) {
        map.addLayer(layer);
      }
    }
  }, []);

  // ── Fly to selected district with desktop camera padding offset ───────────
  const flyToDistrict = useCallback((code: string) => {
    const map = mapRef.current;
    if (!map || !enrichedGeoJsonRef.current) return;

    const feat = enrichedGeoJsonRef.current.features.find(
      (f) => f.properties?.district_code === code
    );
    if (feat) {
      const bounds = new LngLatBounds();
      if (feat.geometry.type === 'Polygon') {
        const coords = (feat.geometry as GeoJSON.Polygon).coordinates[0];
        if (coords) {
          coords.forEach((c) => bounds.extend(c as [number, number]));
        }
      } else if (feat.geometry.type === 'MultiPolygon') {
        const polys = (feat.geometry as GeoJSON.MultiPolygon).coordinates;
        for (const p of polys) {
          if (p[0]) {
            p[0].forEach((c) => bounds.extend(c as [number, number]));
          }
        }
      }

      if (!bounds.isEmpty()) {
        const center = bounds.getCenter();
        const containerWidth =
          containerRef.current?.clientWidth ||
          (typeof window !== 'undefined' ? window.innerWidth : 1000);
        const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
        const rightPad =
          isDesktop && isDrawerOpenRef.current
            ? Math.min(440, Math.floor(containerWidth * 0.4))
            : 40;

        map.flyTo({
          center,
          zoom: 8.8,
          duration: 1100,
          essential: true,
          padding: { top: 80, bottom: 40, left: 80, right: rightPad },
        });
      }
    }
  }, []);

  // ── Initialise Map Canvas ────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialTheme = currentThemeRef.current;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: STYLE_URLS[initialTheme],
      bounds: BANGLADESH_BOUNDS,
      fitBoundsOptions: {
        padding: { top: 80, bottom: 40, left: 80, right: 40 },
      },
      minZoom: 5.5,
      maxZoom: 17,
      maxBounds: MAX_BOUNDS,
      attributionControl: false,
      transformStyle: (_previousStyle, nextStyle): StyleSpecification => {
        try {
          return {
            ...nextStyle,
            sources: {
              ...nextStyle.sources,
              'bangladesh-districts': {
                type: 'geojson',
                data: enrichedGeoJsonRef.current || EMPTY_GEOJSON,
                promoteId: 'district_code',
              },
              'district-centroids': {
                type: 'geojson',
                data: districtCentroidsGeoJsonRef.current || EMPTY_GEOJSON,
                promoteId: 'district_code',
              },
              'food-pois': {
                ...FOOD_CLUSTER_SOURCE_OPTIONS,
                data: foodGeoJsonRef.current || EMPTY_GEOJSON,
              },
              'news-pins': {
                ...NEWS_CLUSTER_SOURCE_OPTIONS,
                data: newsGeoJsonRef.current || EMPTY_GEOJSON,
              },
            },
            layers: [
              ...nextStyle.layers,
              ...buildDistrictLayers(
                currentThemeRef.current,
                hoveredDistrictRef.current,
                selectedDistrictRef.current,
                activeLayersRef.current,
                currentLanguageRef.current
              ),
              ...buildFoodLayers(
                currentThemeRef.current,
                activeLayersRef.current,
                currentLanguageRef.current
              ),
              ...buildNewsLayers(
                currentThemeRef.current === 'dark',
                activeLayersRef.current,
                newsCategoriesRef.current,
                scrubberEpochRef.current,
                currentLanguageRef.current
              ),
            ],
          } as StyleSpecification;
        } catch (err) {
          console.error('[Aparajeyo transformStyle error]', err);
          return nextStyle;
        }
      },
    });

    mapRef.current = map;
    (window as unknown as Record<string, unknown>).__aparajeyo_map = map;

    // ResizeObserver prevents canvas clipping
    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    // Diagnostics logger — Step 2: Never swallow errors
    map.on('error', (e: MapLibreErrorEvent) => {
      console.error('[MapLibre]', e?.error || e);
    });

    // Fallback watcher: if initial data fetch finished after style was ready
    map.on('idle', () => {
      ensureDistrictsMounted(map, currentThemeRef.current);
    });

    // Initial Data Fetch
    map.on('load', async () => {
      try {
        const [geojsonRes, summaries] = await Promise.all([
          fetch('/data/bangladesh-districts.geojson').then((r) => r.json()),
          getAllDistrictSummaries(),
        ]);

        const geojson = geojsonRes as GeoJSON.FeatureCollection;

        for (const s of summaries) {
          summariesRef.current.set(s.districtCode, s);
        }

        geojson.features.forEach((f, i) => {
          f.id = f.properties?.district_code || i;
        });

        colorizeFeatures(geojson);
        enrichedGeoJsonRef.current = geojson;
        let centroids: GeoJSON.FeatureCollection = buildCentroidsCollection(geojson);
        if (getNewsService() !== null) {
          centroids = applyNewsCountsToCentroids(
            centroids,
            newsGeoJsonRef.current,
            scrubberEpochRef.current
          );
        }
        districtCentroidsGeoJsonRef.current = centroids;

        // Push real data into sources
        const distSrc = map.getSource('bangladesh-districts') as GeoJSONSource | undefined;
        if (distSrc) {
          distSrc.setData(geojson);
        } else {
          map.addSource('bangladesh-districts', {
            type: 'geojson',
            data: geojson,
            promoteId: 'district_code',
          });
        }

        const centSrc = map.getSource('district-centroids') as GeoJSONSource | undefined;
        if (centSrc) {
          centSrc.setData(centroids);
        } else {
          map.addSource('district-centroids', {
            type: 'geojson',
            data: centroids,
            promoteId: 'district_code',
          });
        }

        ensureDistrictsMounted(map, currentThemeRef.current);

        // A district may have been selected (deep link / geolocation) before the
        // polygons loaded; fly to it now unless a Food or News pin owns the camera.
        if (selectedDistrictRef.current && !selectedFoodIdRef.current && !selectedNewsIdRef.current) {
          if (map.getLayer('districts-selected-outline')) {
            map.setFilter('districts-selected-outline', [
              '==',
              ['get', 'district_code'],
              selectedDistrictRef.current,
            ]);
          }
          flyToDistrict(selectedDistrictRef.current);
        }
      } catch (err) {
        console.error('[Aparajeyo MapLibre] Failed to load initial district data:', err);
      }
    });

    const setFoodHoverState = (pinId: string | null) => {
      const prevId = hoveredFoodIdRef.current;
      if (prevId === pinId) return;
      if (prevId && map.getSource('food-pois')) {
        try {
          map.setFeatureState({ source: 'food-pois', id: prevId }, { hover: false });
        } catch {
          // Ignore if source cleared during zoom/cluster transition
        }
      }
      hoveredFoodIdRef.current = pinId;
      setHoveredFoodPinId(pinId);
      if (pinId && map.getSource('food-pois')) {
        try {
          map.setFeatureState({ source: 'food-pois', id: pinId }, { hover: true });
        } catch {
          // Ignore transient cluster/tile feature state error
        }
      }
    };

    const setNewsHoverState = (pinId: string | null) => {
      const prevId = hoveredNewsIdRef.current;
      if (prevId === pinId) return;
      if (prevId && map.getSource('news-pins')) {
        try {
          map.setFeatureState({ source: 'news-pins', id: prevId }, { hover: false });
        } catch {
          // Ignore if source cleared during zoom/cluster transition
        }
      }
      hoveredNewsIdRef.current = pinId;
      setHoveredNewsPinId(pinId);
      if (pinId && map.getSource('news-pins')) {
        try {
          map.setFeatureState({ source: 'news-pins', id: pinId }, { hover: true });
        } catch {
          // Ignore transient cluster/tile feature state error
        }
      }
    };

    const clearDistrictHover = () => {
      if (hoveredDistrictRef.current !== null) {
        hoveredDistrictRef.current = null;
        setHoveredDistrict(null);
        if (map.getLayer('districts-hover-outline')) {
          map.setFilter('districts-hover-outline', ['==', ['get', 'district_code'], '']);
        }
      }
    };

    // ── Resilient Map-Level Pointer & Click Handlers ────────────────────────
    map.on('mousemove', (e: MapLayerMouseEvent) => {
      // 1. Check active Food POI / cluster layers first
      if (activeLayersRef.current.has('food')) {
        const foodLayers = ['food-pois-circle', 'food-clusters'].filter((id) =>
          map.getLayer(id)
        );
        if (foodLayers.length > 0) {
          const foodHits = map.queryRenderedFeatures(e.point, { layers: foodLayers });
          if (foodHits.length > 0) {
            const hit = foodHits[0];
            setNewsHoverState(null);
            clearDistrictHover();
            map.getCanvas().style.cursor = 'pointer';

            if (hit.layer.id === 'food-clusters') {
              setFoodHoverState(null);
              const count = Number(hit.properties?.point_count ?? 0);
              if (tooltipRef.current) {
                const isBn = currentLanguageRef.current === 'bn';
                tooltipRef.current.innerHTML = `
                  <div class="text-xs font-bold text-emerald-300">
                    ${count} ${isBn ? 'টি খাবার স্পট' : 'food spots'}
                  </div>
                  <div class="text-[11px] text-slate-400 mt-0.5">
                    ${isBn ? 'বিস্তারিত দেখতে ক্লিক করুন' : 'Click to expand cluster'}
                  </div>
                `;
                tooltipRef.current.style.left = `${e.point.x + 16}px`;
                tooltipRef.current.style.top = `${e.point.y + 16}px`;
                tooltipRef.current.style.display = 'block';
              }
              return;
            }

            const pinId = String(hit.properties?.id ?? hit.id ?? '');
            setFoodHoverState(pinId || null);

            if (tooltipRef.current) {
              const currentLang = currentLanguageRef.current;
              const nameEn = (hit.properties?.name_en as string | undefined) ?? null;
              const nameBn = (hit.properties?.name_bn as string | undefined) ?? null;
              const displayName = escapeHtml(
                getFoodDisplayName({ name_en: nameEn, name_bn: nameBn }, currentLang)
              );
              const category = (hit.properties?.category as FoodCategory | undefined) ?? 'other';
              const style = SUGGESTED_CATEGORY_STYLE[category] ?? SUGGESTED_CATEGORY_STYLE.other;
              const categoryLabel = escapeHtml(
                currentLang === 'bn' ? style.label_bn : style.label_en
              );
              const hasVideo = Boolean(hit.properties?.has_video);
              const rawViewCount = hit.properties?.view_count;
              const viewCount =
                typeof rawViewCount === 'number' && Number.isFinite(rawViewCount)
                  ? rawViewCount
                  : Number(rawViewCount ?? 0);
              const rawRating = hit.properties?.rating;
              const rating =
                typeof rawRating === 'number' && Number.isFinite(rawRating)
                  ? rawRating
                  : null;
              const viewsLabel = `${escapeHtml(formatCompactCount(viewCount))} ${
                currentLang === 'bn' ? 'ভিউ' : 'views'
              }`;
              const ratingBadge =
                rating !== null
                  ? `<span class="text-amber-400 font-semibold tabular-nums">★ ${escapeHtml(formatRatingScore(rating))}</span>`
                  : '';

              tooltipRef.current.innerHTML = `
                <div class="flex items-center gap-2">
                  <span class="inline-block w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${style.color};"></span>
                  <span class="font-bold text-sm tracking-wide text-slate-100 truncate">${displayName}</span>
                </div>
                <div class="text-[11px] text-slate-300 mt-1 flex items-center gap-2 flex-wrap">
                  <span>${categoryLabel}</span>
                  ${hasVideo ? `<span class="text-rose-400 font-semibold">· ${currentLang === 'bn' ? 'ভিডিও আছে' : 'Video'}</span>` : ''}
                </div>
                <div class="text-[11px] text-slate-400 mt-1 flex items-center gap-2 tabular-nums">
                  <span>${viewsLabel}</span>
                  ${ratingBadge ? `<span class="text-slate-600">·</span>${ratingBadge}` : ''}
                </div>
              `;
              tooltipRef.current.style.left = `${e.point.x + 16}px`;
              tooltipRef.current.style.top = `${e.point.y + 16}px`;
              tooltipRef.current.style.display = 'block';
            }
            return;
          }
        }
      }

      setFoodHoverState(null);

      // 2. Check active News pin / cluster layers
      if (activeLayersRef.current.has('news')) {
        const newsLayers = [
          'news-pins-exact',
          'news-pins-upazila',
          'news-pins-district',
          'news-clusters',
        ].filter((id) => map.getLayer(id));

        if (newsLayers.length > 0) {
          const newsHits = map.queryRenderedFeatures(e.point, { layers: newsLayers });
          if (newsHits.length > 0) {
            const hit = newsHits[0];
            clearDistrictHover();
            map.getCanvas().style.cursor = 'pointer';

            if (hit.layer.id === 'news-clusters') {
              setNewsHoverState(null);
              const count = Number(hit.properties?.point_count ?? 0);
              if (tooltipRef.current) {
                const isBn = currentLanguageRef.current === 'bn';
                tooltipRef.current.innerHTML = `
                  <div class="text-xs font-bold text-sky-300">
                    ${count} ${isBn ? 'টি সংবাদ ক্লাস্টার' : 'news stories'}
                  </div>
                  <div class="text-[11px] text-slate-400 mt-0.5">
                    ${isBn ? 'বিস্তারিত দেখতে ক্লিক করুন' : 'Click to expand cluster'}
                  </div>
                `;
                tooltipRef.current.style.left = `${e.point.x + 16}px`;
                tooltipRef.current.style.top = `${e.point.y + 16}px`;
                tooltipRef.current.style.display = 'block';
              }
              return;
            }

            const pinId = String(hit.properties?.id ?? hit.id ?? '');
            setNewsHoverState(pinId || null);

            if (tooltipRef.current) {
              const currentLang = currentLanguageRef.current;
              const headlineEn = (hit.properties?.headline_en as string | undefined) ?? '';
              const headlineBn = (hit.properties?.headline_bn as string | undefined) ?? '';
              const headline = escapeHtml(
                currentLang === 'bn' ? headlineBn || headlineEn : headlineEn || headlineBn
              );
              const category =
                (hit.properties?.category as ContractNewsCategory | undefined) ?? 'other';
              const catMeta = NEWS_CATEGORY_STYLE[category] ?? NEWS_CATEGORY_STYLE.other;
              const catLabel = escapeHtml(
                currentLang === 'bn' ? catMeta.label_bn : catMeta.label_en
              );
              const precision =
                (hit.properties?.location_precision as LocationPrecision | undefined) ?? 'Exact';
              const precMeta =
                NEWS_LOCATION_PRECISION_META[precision] ?? NEWS_LOCATION_PRECISION_META.Exact;
              const precLabel = escapeHtml(
                currentLang === 'bn' ? precMeta.label_bn : precMeta.label_en
              );
              const rawTrust = Number(hit.properties?.trust_score ?? 0);
              const trustScore = Number.isFinite(rawTrust) ? Math.round(rawTrust) : 0;
              const isTravelAlert = Boolean(hit.properties?.is_travel_alert);

              tooltipRef.current.innerHTML = `
                <div class="flex items-center justify-between gap-2 mb-1">
                  <span class="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style="color: ${catMeta.color};">
                    <span class="inline-block w-2 h-2 rounded-full shrink-0" style="background-color: ${catMeta.color};"></span>
                    ${catLabel}
                  </span>
                  <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300 tabular-nums">
                    ${currentLang === 'bn' ? 'আস্থা' : 'Trust'} ${trustScore}%
                  </span>
                </div>
                <div class="font-semibold text-xs leading-snug text-slate-100 line-clamp-2">
                  ${headline}
                </div>
                <div class="text-[10px] text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                  <span>${precLabel}</span>
                  ${isTravelAlert ? `<span class="text-amber-400 font-semibold">· ${currentLang === 'bn' ? 'ভ্রমণ সতর্কতা' : 'Travel Alert'}</span>` : ''}
                </div>
              `;
              tooltipRef.current.style.left = `${e.point.x + 16}px`;
              tooltipRef.current.style.top = `${e.point.y + 16}px`;
              tooltipRef.current.style.display = 'block';
            }
            return;
          }
        }
      }

      setNewsHoverState(null);

      const interactiveLayers = [
        'priority-beacons-circle',
        'news-density-circles',
        'districts-fill',
      ].filter((id) => map.getLayer(id));

      if (interactiveLayers.length === 0) {
        map.getCanvas().style.cursor = '';
        if (tooltipRef.current) tooltipRef.current.style.display = 'none';
        return;
      }

      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });

      if (features.length > 0) {
        map.getCanvas().style.cursor = 'pointer';
        const feat = features[0];
        const code = (feat.properties?.district_code as string) ?? '';

        if (hoveredDistrictRef.current !== code) {
          hoveredDistrictRef.current = code;
          setHoveredDistrict(code);
          if (map.getLayer('districts-hover-outline')) {
            map.setFilter('districts-hover-outline', ['==', ['get', 'district_code'], code]);
          }
        }

        if (tooltipRef.current) {
          const currentLang = currentLanguageRef.current;
          const nameEn = (feat.properties?.nameEn as string) ?? (feat.properties?.district_name as string) ?? '';
          const nameBn = (feat.properties?.nameBn as string) ?? (feat.properties?.district_name_bn as string) ?? nameEn;
          const division = (feat.properties?.division as string) ?? '';
          const alerts = Number(feat.properties?.alertCount ?? 0);
          const news = Number(feat.properties?.newsCount ?? 0);

          tooltipRef.current.innerHTML = `
            <div class="flex items-center justify-between gap-3">
              <div>
                <span class="font-bold text-sm tracking-wide text-slate-100">${currentLang === 'bn' ? nameBn : nameEn}</span>
                ${nameBn && currentLang !== 'bn' ? `<span class="text-xs text-slate-400 font-bangla ml-1.5 font-normal">(${nameBn})</span>` : ''}
                ${nameEn && currentLang === 'bn' ? `<span class="text-xs text-slate-400 ml-1.5 font-normal">(${nameEn})</span>` : ''}
              </div>
              <span class="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">${division}</span>
            </div>
            <div class="text-xs text-slate-300 mt-1.5 flex items-center gap-2">
              <span class="${alerts > 0 ? 'text-red-400 font-bold' : 'text-slate-400'}">
                ${alerts} ${currentLang === 'bn' ? 'জরুরি সতর্কতা' : alerts === 1 ? 'alert' : 'alerts'}
              </span>
              <span class="text-slate-600">·</span>
              <span class="${news > 0 ? 'text-sky-300 font-medium' : 'text-slate-400'}">
                ${news} ${currentLang === 'bn' ? 'সংবাদ' : 'news'}
              </span>
            </div>
          `;
          tooltipRef.current.style.left = `${e.point.x + 16}px`;
          tooltipRef.current.style.top = `${e.point.y + 16}px`;
          tooltipRef.current.style.display = 'block';
        }
      } else {
        map.getCanvas().style.cursor = '';
        clearDistrictHover();
        if (tooltipRef.current) {
          tooltipRef.current.style.display = 'none';
        }
      }
    });

    const canvas = map.getCanvas();
    const handleMouseLeave = () => {
      canvas.style.cursor = '';
      setFoodHoverState(null);
      setNewsHoverState(null);
      clearDistrictHover();
      if (tooltipRef.current) {
        tooltipRef.current.style.display = 'none';
      }
    };
    canvas.addEventListener('mouseleave', handleMouseLeave);

    map.on('click', (e: MapLayerMouseEvent) => {
      // 1. Prioritize Food clusters & Food POIs when overlay is active
      if (activeLayersRef.current.has('food')) {
        const foodInteractiveLayers = [
          'food-pois-circle',
          'food-pois-video-ring',
          'food-clusters',
        ].filter((id) => map.getLayer(id));

        if (foodInteractiveLayers.length > 0) {
          const foodHits = map.queryRenderedFeatures(e.point, {
            layers: foodInteractiveLayers,
          });
          if (foodHits.length > 0) {
            const hit = foodHits[0];
            if (hit.layer.id === 'food-clusters') {
              const clusterId = Number(hit.properties?.cluster_id);
              const src = map.getSource('food-pois') as GeoJSONSource | undefined;
              const geomCoords =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);
              if (src && !Number.isNaN(clusterId)) {
                src
                  .getClusterExpansionZoom(clusterId)
                  .then((zoom) => {
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) });
                  })
                  .catch(() => { });
              }
              return;
            }

            if (hit.properties?.pin_type === FOOD_OVERLAY_SPEC.pin_type) {
              const pinId = String(hit.properties.id ?? hit.id ?? '');
              if (!pinId) return;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              const districtId =
                typeof hit.properties.district_id === 'string'
                  ? hit.properties.district_id
                  : null;
              openFoodPin(pinId, coords);
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', getFoodDeepLink(pinId, districtId));
              }
              return;
            }
          }
        }
      }

      // 2. Check News clusters & News pins when overlay is active
      if (activeLayersRef.current.has('news')) {
        const newsInteractiveLayers = [
          'news-pins-exact',
          'news-pins-upazila',
          'news-pins-district',
          'news-pins-upazila-ring',
          'news-clusters',
        ].filter((id) => map.getLayer(id));

        if (newsInteractiveLayers.length > 0) {
          const newsHits = map.queryRenderedFeatures(e.point, {
            layers: newsInteractiveLayers,
          });
          if (newsHits.length > 0) {
            const hit = newsHits[0];
            if (hit.layer.id === 'news-clusters') {
              const clusterId = Number(hit.properties?.cluster_id);
              const src = map.getSource('news-pins') as GeoJSONSource | undefined;
              const geomCoords =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : ([e.lngLat.lng, e.lngLat.lat] as [number, number]);
              if (src && !Number.isNaN(clusterId)) {
                src
                  .getClusterExpansionZoom(clusterId)
                  .then((zoom) => {
                    map.easeTo({ center: geomCoords, zoom: Math.min(zoom + 0.5, 16.5) });
                  })
                  .catch(() => {});
              }
              return;
            }

            if (hit.properties?.pin_type === NEWS_OVERLAY_SPEC.pin_type) {
              const pinId = String(hit.properties.id ?? hit.id ?? '');
              if (!pinId) return;
              const coords: [number, number] =
                hit.geometry.type === 'Point'
                  ? (hit.geometry.coordinates as [number, number])
                  : [e.lngLat.lng, e.lngLat.lat];
              openNewsPin(pinId, coords);
              return;
            }
          }
        }
      }

      const interactiveLayers = [
        'priority-beacons-circle',
        'priority-beacons-halo',
        'news-density-circles',
        'districts-fill',
      ].filter((id) => map.getLayer(id));

      if (interactiveLayers.length === 0) return;

      const features = map.queryRenderedFeatures(e.point, { layers: interactiveLayers });
      if (features.length > 0) {
        const feat = features[0];
        const code = feat.properties?.district_code as string;
        if (!code) return;

        // Route directly to the corresponding tab
        if (feat.layer.id.startsWith('priority-beacons')) {
          openDrawer(code, 'priority');
        } else if (feat.layer.id === 'news-density-circles') {
          openDrawer(code, 'news');
        } else {
          openDrawer(code, 'priority');
        }
      }
    });

    return () => {
      canvas.removeEventListener('mouseleave', handleMouseLeave);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      delete (window as unknown as Record<string, unknown>).__aparajeyo_map;
    };
  }, []); // Empty dependency array: Map initializes once and never remounts


  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (map.getLayer('districts-selected-outline')) {
      map.setFilter('districts-selected-outline', [
        '==',
        ['get', 'district_code'],
        selectedDistrictCode || '',
      ]);
    }

    if (!selectedDistrictCode) return;
    flyToDistrict(selectedDistrictCode);
  }, [selectedDistrictCode, isDrawerOpen, flyToDistrict]);

  // ── Sync Active Layers & Language Visibility ─────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;

    const showPriority = activeLayers.has('priority');
    const showNews = activeLayers.has('news');
    const showCivic = activeLayers.has('civic');
    const showFood = activeLayers.has('food');

    if (map.getLayer('districts-fill')) {
      map.setLayoutProperty('districts-fill', 'visibility', showPriority ? 'visible' : 'none');
    }
    if (map.getLayer('priority-beacons-halo')) {
      map.setLayoutProperty('priority-beacons-halo', 'visibility', showPriority ? 'visible' : 'none');
    }
    if (map.getLayer('priority-beacons-circle')) {
      map.setLayoutProperty('priority-beacons-circle', 'visibility', showPriority ? 'visible' : 'none');
    }
    if (map.getLayer('priority-beacons-count')) {
      map.setLayoutProperty('priority-beacons-count', 'visibility', showPriority ? 'visible' : 'none');
    }
    if (map.getLayer('news-density-circles')) {
      map.setLayoutProperty('news-density-circles', 'visibility', showNews ? 'visible' : 'none');
    }
    if (map.getLayer('civic-labels')) {
      map.setLayoutProperty('civic-labels', 'visibility', showCivic ? 'visible' : 'none');
      map.setLayoutProperty(
        'civic-labels',
        'text-field',
        ['get', language === 'bn' ? 'district_name_bn' : 'district_name']
      );
    }

    const foodVisibility = showFood ? 'visible' : 'none';
    for (const layerId of [
      'food-clusters',
      'food-cluster-count',
      'food-pois-video-ring',
      'food-pois-circle',
      'food-pois-label',
    ]) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', foodVisibility);
      }
    }
    if (map.getLayer('food-pois-label')) {
      map.setLayoutProperty(
        'food-pois-label',
        'text-field',
        language === 'bn'
          ? ['coalesce', ['get', 'name_bn'], ['get', 'name_en'], '']
          : ['coalesce', ['get', 'name_en'], ['get', 'name_bn'], '']
      );
    }
    if (!showFood && tooltipRef.current && hoveredFoodIdRef.current !== null) {
      hoveredFoodIdRef.current = null;
      setHoveredFoodPinId(null);
      tooltipRef.current.style.display = 'none';
    }

    const newsClusterVisibility = showNews && scrubberEpoch === null ? 'visible' : 'none';
    const newsPinVisibility = showNews ? 'visible' : 'none';
    for (const layerId of ['news-clusters', 'news-cluster-count'] as const) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', newsClusterVisibility);
      }
    }
    for (const layerId of [
      'news-pins-upazila-ring',
      'news-pins-district',
      'news-pins-upazila',
      'news-pins-exact',
      'news-pins-label',
    ] as const) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', newsPinVisibility);
      }
    }

    const newsFilters = getNewsLayerFilters(newsCategories, scrubberEpoch);
    if (map.getLayer('news-pins-exact')) {
      map.setFilter('news-pins-exact', newsFilters.exact as never);
    }
    if (map.getLayer('news-pins-upazila')) {
      map.setFilter('news-pins-upazila', newsFilters.upazila as never);
    }
    if (map.getLayer('news-pins-upazila-ring')) {
      map.setFilter('news-pins-upazila-ring', newsFilters.upazila as never);
    }
    if (map.getLayer('news-pins-district')) {
      map.setFilter('news-pins-district', newsFilters.district as never);
    }
    if (map.getLayer('news-pins-label')) {
      map.setFilter('news-pins-label', newsFilters.allUnclustered as never);
      map.setLayoutProperty(
        'news-pins-label',
        'text-field',
        language === 'bn'
          ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
          : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], '']
      );
    }

    const pinOpacity = getNewsPinOpacity(scrubberEpoch, 0.95, 0.14);
    const haloOpacity = getNewsPinOpacity(scrubberEpoch, 0.22, 0.04);
    if (map.getLayer('news-pins-exact')) {
      map.setPaintProperty('news-pins-exact', 'circle-opacity', pinOpacity as never);
      map.setPaintProperty('news-pins-exact', 'circle-stroke-opacity', pinOpacity as never);
    }
    if (map.getLayer('news-pins-upazila')) {
      map.setPaintProperty('news-pins-upazila', 'circle-opacity', pinOpacity as never);
      map.setPaintProperty('news-pins-upazila', 'circle-stroke-opacity', pinOpacity as never);
    }
    if (map.getLayer('news-pins-upazila-ring')) {
      map.setPaintProperty('news-pins-upazila-ring', 'circle-opacity', haloOpacity as never);
      map.setPaintProperty('news-pins-upazila-ring', 'circle-stroke-opacity', pinOpacity as never);
    }
    if (map.getLayer('news-pins-district')) {
      map.setPaintProperty('news-pins-district', 'circle-opacity', pinOpacity as never);
      map.setPaintProperty('news-pins-district', 'circle-stroke-opacity', pinOpacity as never);
    }
    if (map.getLayer('news-pins-label')) {
      map.setPaintProperty('news-pins-label', 'text-opacity', pinOpacity as never);
    }

    if (!showNews && tooltipRef.current && hoveredNewsIdRef.current !== null) {
      hoveredNewsIdRef.current = null;
      setHoveredNewsPinId(null);
      tooltipRef.current.style.display = 'none';
    }
  }, [activeLayers, language, newsCategories, scrubberEpoch, setHoveredFoodPinId, setHoveredNewsPinId]);

  // ── Sync Selected News Pin Feature State & Fly-To ────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    const prevId = selectedNewsIdRef.current;
    selectedNewsIdRef.current = selectedNewsPinId;

    if (!map) return;

    if (prevId && prevId !== selectedNewsPinId && map.getSource('news-pins')) {
      try {
        map.setFeatureState({ source: 'news-pins', id: prevId }, { selected: false });
      } catch {
        // Ignore transient cluster transitions
      }
    }

    if (selectedNewsPinId && map.getSource('news-pins')) {
      try {
        map.setFeatureState({ source: 'news-pins', id: selectedNewsPinId }, { selected: true });
      } catch {
        // Ignore if feature is currently inside a cluster
      }
    }

    if (selectedNewsPinId && newsFlyToCoordinates) {
      const containerWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1000);
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
      const rightPad = isDesktop ? Math.min(440, Math.floor(containerWidth * 0.4)) : 40;

      map.flyTo({
        center: newsFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 11.5),
        duration: 900,
        essential: true,
        padding: { top: 80, bottom: 80, left: 80, right: rightPad },
      });
    }
  }, [selectedNewsPinId, newsFlyToCoordinates]);

  // ── Fetch Live News Day Slice & National Clusters ────────────────────────
  const isNewsOverlayActive = activeLayers.has('news');

  useEffect(() => {
    if (!isNewsOverlayActive) {
      setNewsStatus({ loading: false });
      return;
    }

    const newsService = getNewsService();
    if (!newsService) return;

    let cancelled = false;
    const seq = ++newsFetchSeqRef.current;
    setNewsStatus({ loading: true, error: null });

    Promise.all([
      newsService.getDaySlice(newsDate),
      newsService.getNationalClusters(newsDate),
    ])
      .then(([daySlice, nationalResp]) => {
        if (cancelled || seq !== newsFetchSeqRef.current) return;
        setNewsDaySlice(daySlice);
        setNationalClusters(nationalResp.items);
        setNewsStatus({ loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled || seq !== newsFetchSeqRef.current) return;
        const isBn = currentLanguageRef.current === 'bn';
        const message = isNewsApiError(err)
          ? err.message
          : isBn
          ? 'লাইভ সংবাদ ফিড লোড করা যাচ্ছে না'
          : 'Live news feed temporarily unavailable';
        setNewsStatus({ loading: false, error: message });
      });

    return () => {
      cancelled = true;
    };
  }, [isNewsOverlayActive, newsDate, setNationalClusters, setNewsDaySlice, setNewsStatus]);

  // ── Live SSE Subscription while News Overlay is Active ───────────────────
  useEffect(() => {
    if (!isNewsOverlayActive) {
      setNewsStatus({ sseConnected: false });
      return;
    }

    const newsService = getNewsService();
    if (!newsService) return;

    return newsService.connectStream({
      channels: ['news:breaking'],
      onUpserted: upsertNewsFeature,
      onNationalUpserted: upsertNationalCluster,
      onRemoved: removeNewsFeature,
      onStatusChange: (sseConnected) => setNewsStatus({ sseConnected }),
    });
  }, [
    isNewsOverlayActive,
    upsertNewsFeature,
    upsertNationalCluster,
    removeNewsFeature,
    setNewsStatus,
  ]);

  // ── Sync News Day Slice -> 'news-pins' & Per-District Counts ─────────────
  useEffect(() => {
    const map = mapRef.current;
    const hasLiveNewsApi = getNewsService() !== null;
    const categorySet = newsCategories.length > 0 ? new Set(newsCategories) : null;

    if (!newsDaySlice) {
      newsGeoJsonRef.current = null;
      if (map) {
        (map.getSource('news-pins') as GeoJSONSource | undefined)?.setData(EMPTY_GEOJSON);
      }
      if (hasLiveNewsApi && districtCentroidsGeoJsonRef.current) {
        const clearedCentroids = applyNewsCountsToCentroids(
          districtCentroidsGeoJsonRef.current,
          null,
          scrubberEpoch
        );
        districtCentroidsGeoJsonRef.current = clearedCentroids;
        if (map) {
          (map.getSource('district-centroids') as GeoJSONSource | undefined)?.setData(
            clearedCentroids
          );
        }
      }
      return;
    }

    const categoryFiltered: NewsDaySliceFeatureCollection = categorySet
      ? {
          ...newsDaySlice,
          features: newsDaySlice.features.filter((f) => categorySet.has(f.properties.category)),
        }
      : newsDaySlice;

    newsGeoJsonRef.current = categoryFiltered;
    if (map) {
      const newsSrc = map.getSource('news-pins') as GeoJSONSource | undefined;
      if (newsSrc) {
        newsSrc.setData(categoryFiltered);
        if (selectedNewsIdRef.current) {
          try {
            map.setFeatureState(
              { source: 'news-pins', id: selectedNewsIdRef.current },
              { selected: true }
            );
          } catch {
            // Ignore if inside cluster
          }
        }
      }
    }

    // Recompute per-district counts client-side for 'district-centroids' (60fps-synced)
    if (districtCentroidsGeoJsonRef.current) {
      const updatedCentroids = applyNewsCountsToCentroids(
        districtCentroidsGeoJsonRef.current,
        categoryFiltered,
        scrubberEpoch
      );
      districtCentroidsGeoJsonRef.current = updatedCentroids;
      if (map) {
        (map.getSource('district-centroids') as GeoJSONSource | undefined)?.setData(
          updatedCentroids
        );
      }
    }
  }, [newsDaySlice, newsCategories, scrubberEpoch]);

  // ── Sync Selected Food POI Feature State & Fly-To ────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    const prevId = selectedFoodIdRef.current;
    selectedFoodIdRef.current = selectedFoodPinId;

    if (!map) return;

    if (prevId && prevId !== selectedFoodPinId && map.getSource('food-pois')) {
      try {
        map.setFeatureState({ source: 'food-pois', id: prevId }, { selected: false });
      } catch {
        // Ignore transient cluster/tile transitions
      }
    }

    if (selectedFoodPinId && map.getSource('food-pois')) {
      try {
        map.setFeatureState(
          { source: 'food-pois', id: selectedFoodPinId },
          { selected: true }
        );
      } catch {
        // Ignore if feature is currently inside a cluster
      }
    }

    if (selectedFoodPinId && foodFlyToCoordinates) {
      const containerWidth =
        containerRef.current?.clientWidth ||
        (typeof window !== 'undefined' ? window.innerWidth : 1000);
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
      const rightPad = isDesktop ? Math.min(440, Math.floor(containerWidth * 0.4)) : 40;

      map.flyTo({
        center: foodFlyToCoordinates,
        zoom: Math.max(map.getZoom(), 14.5),
        duration: 900,
        essential: true,
        padding: { top: 80, bottom: 40, left: 80, right: rightPad },
      });
    }
  }, [selectedFoodPinId, foodFlyToCoordinates]);

  // ── Fetch Food POIs when Food Overlay / Filters / Viewport Change ────────
  const isFoodOverlayActive = activeLayers.has('food');

  useEffect(() => {
    if (!isFoodOverlayActive) {
      setFoodPinsStatus({ loading: false });
      return;
    }

    const map = mapRef.current;
    if (!map) return;

    let cancelled = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const foodService = getFoodService();

    const validDistrictId =
      selectedDistrictPcode && isValidAdm2Pcode(selectedDistrictPcode)
        ? selectedDistrictPcode
        : undefined;

    // Scope changed to a district: drop previously rendered pins immediately so
    // neighbouring-district pins never linger while the scoped fetch is in flight.
    if (validDistrictId) {
      const currentPins = foodGeoJsonRef.current;
      const hasForeignPins =
        currentPins?.features.some((f) => f.properties.district_id !== validDistrictId) ?? false;
      if (hasForeignPins) {
        const emptyFc = {
          ...currentPins!,
          features: [],
        } as FoodPinsFeatureCollection;
        foodGeoJsonRef.current = emptyFc;
        setFoodPins([]);
        (map.getSource('food-pois') as GeoJSONSource | undefined)?.setData(emptyFc);
      }
    }

    const runFetch = async (forceNational = false) => {
      const seq = ++foodFetchSeqRef.current;
      let staleObservedCode: FoodClientErrorCode | null = null;
      setFoodPinsStatus({ loading: true, error: null, staleCode: null });

      const unsubStale = subscribeFoodStale((evt) => {
        staleObservedCode = evt.code;
      });

      // Never send districtId and bbox together (FRONTEND_HANDOFF v0.2)
      const bbox =
        forceNational || validDistrictId
          ? undefined
          : computeValidFoodBbox(map.getBounds()) ?? undefined;

      const activeSort = foodSort !== 'default' ? foodSort : undefined;

      try {
        const fc = await foodService.getFoodPins(
          validDistrictId
            ? {
                districtId: validDistrictId,
                categories: foodCategories.length > 0 ? foodCategories : undefined,
                hasVideo: foodHasVideoOnly ? true : undefined,
                sort: activeSort,
              }
            : {
                bbox,
                categories: foodCategories.length > 0 ? foodCategories : undefined,
                hasVideo: foodHasVideoOnly ? true : undefined,
                sort: activeSort,
              }
        );

        unsubStale();
        if (cancelled || seq !== foodFetchSeqRef.current) return;

        // Defensive: render only pins belonging to the selected district
        const scopedFc: FoodPinsFeatureCollection = validDistrictId
          ? {
            ...fc,
            features: fc.features.filter(
              (f) =>
                f.properties.district_id == null ||
                f.properties.district_id === validDistrictId
            ),
          }
          : fc;

        foodGeoJsonRef.current = scopedFc;
        setFoodPins(scopedFc.features);
        const src = map.getSource('food-pois') as GeoJSONSource | undefined;
        if (src) {
          src.setData(scopedFc);
          if (selectedFoodIdRef.current) {
            try {
              map.setFeatureState(
                { source: 'food-pois', id: selectedFoodIdRef.current },
                { selected: true }
              );
            } catch {
              // Ignore if outside cluster range
            }
          }
        }

        setFoodPinsStatus({
          loading: false,
          totalCount: fc.metadata.total_count,
          truncated: fc.metadata.truncated,
          datasetVersion: fc.metadata.dataset_version,
          attributionText: fc.metadata.attribution_text,
          error: null,
          staleCode: staleObservedCode,
        });
      } catch (err) {
        unsubStale();
        if (cancelled || seq !== foodFetchSeqRef.current) return;

        const isBn = currentLanguageRef.current === 'bn';

        if (isFoodApiError(err)) {
          if (err.code === 'INVALID_BBOX' && !forceNational) {
            void runFetch(true);
            return;
          }
          if (err.code === 'INVALID_DISTRICT') {
            selectDistrictByPcode(null);
            setFoodToastMessage(
              isBn ? 'জেলা ফিল্টারটি সঠিক নয়, সরানো হয়েছে' : 'Invalid district filter cleared'
            );
            setFoodPinsStatus({ loading: false });
            return;
          }
          if (err.code === 'INVALID_CATEGORY') {
            clearFoodCategories();
            setFoodToastMessage(
              isBn ? 'ক্যাটাগরি ফিল্টার রিসেট করা হয়েছে' : 'Category filter reset'
            );
            setFoodPinsStatus({ loading: false });
            return;
          }
        }

        // UPSTREAM_UNAVAILABLE / INTERNAL_ERROR / network errors preserve existing pins on map
        setFoodPinsStatus({
          loading: false,
          error: {
            code: isFoodApiError(err) ? err.code : 'UPSTREAM_UNAVAILABLE',
            message: isBn
              ? 'খাবারের তথ্য এই মুহূর্তে লোড করা যাচ্ছে না'
              : 'Food spots temporarily unavailable',
          },
        });
      }
    };

    void runFetch(false);

    const handleMoveEnd = () => {
      if (validDistrictId) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void runFetch(false);
      }, 250);
    };

    map.on('moveend', handleMoveEnd);

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      map.off('moveend', handleMoveEnd);
    };
  }, [
    isFoodOverlayActive,
    foodCategories,
    foodHasVideoOnly,
    foodSort,
    selectedDistrictPcode,
    foodReloadNonce,
    setFoodPins,
    setFoodPinsStatus,
    selectDistrictByPcode,
    clearFoodCategories,
    setFoodToastMessage,
  ]);

  // ── Native transformStyle on map.setStyle() ──────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Guard against redundant call on initial mount
    if (theme === lastAppliedThemeRef.current) return;
    lastAppliedThemeRef.current = theme;

    const nextTheme = theme;
    map.setStyle(STYLE_URLS[nextTheme], {
      diff: false,
      transformStyle: (_previousStyle, nextStyle): StyleSpecification => {
        try {
          return {
            ...nextStyle,
            sources: {
              ...nextStyle.sources,
              'bangladesh-districts': {
                type: 'geojson',
                data: enrichedGeoJsonRef.current || EMPTY_GEOJSON,
                promoteId: 'district_code',
              },
              'district-centroids': {
                type: 'geojson',
                data: districtCentroidsGeoJsonRef.current || EMPTY_GEOJSON,
                promoteId: 'district_code',
              },
              'food-pois': {
                ...FOOD_CLUSTER_SOURCE_OPTIONS,
                data: foodGeoJsonRef.current || EMPTY_GEOJSON,
              },
              'news-pins': {
                ...NEWS_CLUSTER_SOURCE_OPTIONS,
                data: newsGeoJsonRef.current || EMPTY_GEOJSON,
              },
            },
            layers: [
              ...nextStyle.layers,
              ...buildDistrictLayers(
                nextTheme,
                hoveredDistrictRef.current,
                selectedDistrictRef.current,
                activeLayersRef.current,
                currentLanguageRef.current
              ),
              ...buildFoodLayers(
                nextTheme,
                activeLayersRef.current,
                currentLanguageRef.current
              ),
              ...buildNewsLayers(
                nextTheme === 'dark',
                activeLayersRef.current,
                newsCategoriesRef.current,
                scrubberEpochRef.current,
                currentLanguageRef.current
              ),
            ],
          } as StyleSpecification;
        } catch (err) {
          console.error('[Aparajeyo transformStyle error]', err);
          return nextStyle;
        }
      },
    });

    // After style has loaded, guarantee state synchronization
    map.once('style.load', () => {
      const showPriority = activeLayersRef.current.has('priority');
      const showNews = activeLayersRef.current.has('news');
      const showCivic = activeLayersRef.current.has('civic');
      const showFood = activeLayersRef.current.has('food');

      if (map.getLayer('districts-fill')) {
        map.setLayoutProperty('districts-fill', 'visibility', showPriority ? 'visible' : 'none');
      }
      if (map.getLayer('priority-beacons-halo')) {
        map.setLayoutProperty('priority-beacons-halo', 'visibility', showPriority ? 'visible' : 'none');
      }
      if (map.getLayer('priority-beacons-circle')) {
        map.setLayoutProperty('priority-beacons-circle', 'visibility', showPriority ? 'visible' : 'none');
      }
      if (map.getLayer('priority-beacons-count')) {
        map.setLayoutProperty('priority-beacons-count', 'visibility', showPriority ? 'visible' : 'none');
      }
      if (map.getLayer('news-density-circles')) {
        map.setLayoutProperty('news-density-circles', 'visibility', showNews ? 'visible' : 'none');
      }
      if (map.getLayer('civic-labels')) {
        map.setLayoutProperty('civic-labels', 'visibility', showCivic ? 'visible' : 'none');
      }
      const foodVisibility = showFood ? 'visible' : 'none';
      for (const layerId of [
        'food-clusters',
        'food-cluster-count',
        'food-pois-video-ring',
        'food-pois-circle',
        'food-pois-label',
      ]) {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, 'visibility', foodVisibility);
        }
      }
      if (selectedFoodIdRef.current && map.getSource('food-pois')) {
        try {
          map.setFeatureState(
            { source: 'food-pois', id: selectedFoodIdRef.current },
            { selected: true }
          );
        } catch {
          // Ignore if clustered
        }
      }
      const newsClusterVisibility =
        showNews && scrubberEpochRef.current === null ? 'visible' : 'none';
      const newsPinVisibility = showNews ? 'visible' : 'none';
      for (const layerId of ['news-clusters', 'news-cluster-count'] as const) {
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, 'visibility', newsClusterVisibility);
        }
      }
      for (const layerId of NEWS_ALL_LAYER_IDS) {
        if (layerId === 'news-clusters' || layerId === 'news-cluster-count') continue;
        if (map.getLayer(layerId)) {
          map.setLayoutProperty(layerId, 'visibility', newsPinVisibility);
        }
      }
      if (selectedNewsIdRef.current && map.getSource('news-pins')) {
        try {
          map.setFeatureState(
            { source: 'news-pins', id: selectedNewsIdRef.current },
            { selected: true }
          );
        } catch {
          // Ignore if clustered
        }
      }
      if (map.getLayer('districts-selected-outline')) {
        map.setFilter('districts-selected-outline', [
          '==',
          ['get', 'district_code'],
          selectedDistrictRef.current || '',
        ]);
      }
      if (map.getLayer('districts-hover-outline')) {
        map.setFilter('districts-hover-outline', [
          '==',
          ['get', 'district_code'],
          hoveredDistrictRef.current || '',
        ]);
      }
    });
  }, [theme]);

  // ── Sync HTML class & data-theme ─────────────────────────────────────────
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return (
    <>
      <div ref={containerRef} className="fixed inset-0 w-full h-full" />
      {/* Floating Tactical Tooltip */}
      <div
        ref={tooltipRef}
        className="pointer-events-none fixed z-[9999] hidden rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl"
        style={{ minWidth: 160, maxWidth: 280 }}
      />
    </>
  );
}
