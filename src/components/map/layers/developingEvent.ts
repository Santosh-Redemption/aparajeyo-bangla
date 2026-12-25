import type { LayerSpecification } from 'maplibre-gl';
import type { DevelopingEventDetail, DevelopingEventTier } from '@/features/news';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { EMPTY_GEOJSON, type MapLayerContext } from './types';

export const DEVELOPING_EVENT_PINS_SOURCE_ID = 'developing-event-pins';
export const DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID = 'developing-event-trajectory';
export const DEVELOPING_EVENT_HEATMAP_LAYER_ID = 'developing-event-heatmap';

export const DEVELOPING_EVENT_DISTRICT_LAYER_IDS = [
  'districts-event-affected-fill',
  'districts-event-affected-outline',
] as const;

export const DEVELOPING_EVENT_LAYER_IDS = [
  DEVELOPING_EVENT_HEATMAP_LAYER_ID,
  'developing-event-trajectory-line',
  'developing-event-pins-halo',
  'developing-event-pins-circle',
  'developing-event-pins-number',
  'developing-event-pins-label',
] as const;

export const DEVELOPING_EVENT_PINS_SOURCE_OPTIONS = {
  type: 'geojson' as const,
  promoteId: 'cluster_id',
};

export interface DevelopingEventGeoJsonBundle {
  pins: GeoJSON.FeatureCollection;
  trajectory: GeoJSON.FeatureCollection;
}

/**
 * Builds `developing-event-pins` and `developing-event-trajectory` GeoJSON collections
 * from a `DevelopingEventDetail`, strictly excluding `National` steps (`coordinates: null`)
 * so nationwide briefings are never plotted onto Dhaka's centroid.
 */
export function buildDevelopingEventGeoJson(
  detail: DevelopingEventDetail | null,
  selectedBstDate: string | null
): DevelopingEventGeoJsonBundle {
  if (!detail) {
    return { pins: EMPTY_GEOJSON, trajectory: EMPTY_GEOJSON };
  }

  const filtered = detail.developments
    .filter((item) => selectedBstDate === null || item.bst_date === selectedBstDate)
    .slice()
    .sort((a, b) => a.step_no - b.step_no);

  const pinFeatures: GeoJSON.Feature[] = [];
  const trajectoryCoords: [number, number][] = [];

  for (const item of filtered) {
    const { cluster } = item;
    if (
      cluster.location_precision === 'National' ||
      !Array.isArray(cluster.coordinates) ||
      cluster.coordinates.length !== 2
    ) {
      continue;
    }

    const [lng, lat] = cluster.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

    pinFeatures.push({
      type: 'Feature',
      id: cluster.id,
      geometry: {
        type: 'Point',
        coordinates: [lng, lat],
      },
      properties: {
        cluster_id: cluster.id,
        step_no: item.step_no,
        step_label: String(item.step_no),
        day_number: item.day_number,
        bst_date: item.bst_date,
        location_precision: cluster.location_precision,
        category: cluster.category,
        headline_en: cluster.headline_en,
        headline_bn: cluster.headline_bn,
        corroboration_index: cluster.corroboration_index,
        tier: detail.sensitivity_tier,
      },
    });

    const prev = trajectoryCoords[trajectoryCoords.length - 1];
    if (!prev || prev[0] !== lng || prev[1] !== lat) {
      trajectoryCoords.push([lng, lat]);
    }
  }

  const trajectory: GeoJSON.FeatureCollection =
    trajectoryCoords.length >= 2
      ? {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: `${detail.id}-trajectory`,
              properties: {
                event_id: detail.id,
                tier: detail.sensitivity_tier,
              },
              geometry: {
                type: 'LineString',
                coordinates: trajectoryCoords,
              },
            },
          ],
        }
      : EMPTY_GEOJSON;

  return {
    pins: {
      type: 'FeatureCollection',
      features: pinFeatures,
    },
    trajectory,
  };
}

/** Converts affected ADM2 P-codes to GeoJSON `district_code` slugs. */
export function getAffectedDistrictSlugs(
  detail: DevelopingEventDetail | null
): string[] {
  if (!detail) return [];
  const slugs = new Set<string>();
  const pcodes = [
    ...(detail.primary_district_id ? [detail.primary_district_id] : []),
    ...detail.affected_district_ids,
  ];
  for (const pcode of pcodes) {
    const slug = districtPcodeToSlug(pcode);
    if (slug) slugs.add(slug);
  }
  return Array.from(slugs);
}

export function getDevelopingEventAccentColor(
  tier: DevelopingEventTier | undefined,
  theme: 'light' | 'dark'
): string {
  if (tier === 'trending') {
    return theme === 'dark' ? '#60a5fa' : '#2563eb';
  }
  return theme === 'dark' ? '#f87171' : '#dc2626';
}

/**
 * 5-step graduated district choropleth color expression scaled by update count.
 * Always falls back to a plain color string when there are no counted districts
 * (MapLibre rejects a `match` expression with zero label/output pairs).
 */
export function buildDevelopingEventDistrictFillColorExpression(
  countsBySlug: Readonly<Record<string, number>> | undefined,
  tier: DevelopingEventTier | undefined,
  theme: 'light' | 'dark'
): string | unknown[] {
  const accent = getDevelopingEventAccentColor(tier, theme);
  if (!countsBySlug) return accent;

  const entries = Object.entries(countsBySlug).filter(([, count]) => count > 0);
  if (entries.length === 0) return accent;

  const isTrend = tier === 'trending';
  const ramp: readonly string[] = isTrend
    ? theme === 'light'
      ? ['#dbeafe', '#93c5fd', '#60a5fa', '#2563eb', '#1e3a8a']
      : ['#172554', '#1e3a8a', '#1d4ed8', '#2563eb', '#3b82f6']
    : theme === 'light'
      ? ['#fee2e2', '#fca5a5', '#f87171', '#dc2626', '#7f1d1d']
      : ['#2a0f18', '#5c141d', '#8c1a20', '#b91c1c', '#dc2626'];

  const maxCount = Math.max(5, ...entries.map(([, count]) => count));
  const fallbackColor = isTrend
    ? theme === 'light'
      ? '#eff6ff'
      : '#0f172a'
    : theme === 'light'
      ? '#fef2f2'
      : '#1f0d14';

  const expr: unknown[] = ['match', ['get', 'district_code']];
  for (const [slug, count] of entries) {
    const ratio = count / maxCount;
    const color =
      ratio <= 0.12
        ? ramp[0]
        : ratio <= 0.30
          ? ramp[1]
          : ratio <= 0.55
            ? ramp[2]
            : ratio <= 0.80
              ? ramp[3]
              : ramp[4];
    expr.push(slug, color);
  }
  expr.push(fallbackColor);
  return expr;
}

export function buildDevelopingEventDistrictFillOpacityExpression(
  countsBySlug: Readonly<Record<string, number>> | undefined,
  showHeat: boolean,
  isHeatmap: boolean,
  theme: 'light' | 'dark'
): number {
  if (isHeatmap || !showHeat) {
    return theme === 'dark' ? 0.08 : 0.06;
  }
  if (countsBySlug && Object.keys(countsBySlug).length > 0) {
    return theme === 'dark' ? 0.56 : 0.46;
  }
  return theme === 'dark' ? 0.16 : 0.12;
}

/**
 * Native MapLibre WebGL heatmap paint tuned for dark/light themes and Crisis/Trending tiers.
 */
export function buildDevelopingEventHeatmapPaint(
  tier: DevelopingEventTier | undefined,
  theme: 'light' | 'dark',
  autoDissolve = true
): Record<string, unknown> {
  const isTrend = tier === 'trending';
  const isLight = theme === 'light';

  const colorRamp: unknown[] = isTrend
    ? isLight
      ? [
          'interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(147,197,253,0)',
          0.25, 'rgba(147,197,253,0.45)',
          0.55, 'rgba(59,130,246,0.68)',
          0.82, 'rgba(30,64,175,0.82)',
          1, 'rgba(15,23,42,0.90)',
        ]
      : [
          'interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(56,189,248,0)',
          0.25, 'rgba(56,189,248,0.45)',
          0.55, 'rgba(59,130,246,0.72)',
          0.82, 'rgba(129,140,248,0.86)',
          1, 'rgba(248,250,252,0.94)',
        ]
    : isLight
      ? [
          'interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(253,186,116,0)',
          0.25, 'rgba(253,186,116,0.48)',
          0.55, 'rgba(249,115,22,0.72)',
          0.82, 'rgba(220,38,38,0.86)',
          1, 'rgba(127,29,29,0.92)',
        ]
      : [
          'interpolate', ['linear'], ['heatmap-density'],
          0, 'rgba(249,115,22,0)',
          0.25, 'rgba(249,115,22,0.46)',
          0.55, 'rgba(239,68,68,0.72)',
          0.82, 'rgba(250,204,21,0.88)',
          1, 'rgba(255,251,235,0.95)',
        ];

  return {
    'heatmap-weight': ['interpolate', ['linear'], ['coalesce', ['get', 'corroboration_index'], 50], 0, 0.4, 100, 1],
    'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 9, 1.8, 12, 2.2],
    'heatmap-color': colorRamp,
    'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 5, 22, 8, 34, 11, 46],
    'heatmap-opacity': autoDissolve
      ? ['interpolate', ['linear'], ['zoom'], 8.2, isLight ? 0.84 : 0.90, 9.4, 0]
      : isLight
        ? 0.84
        : 0.90,
  };
}

/** District polygon highlight layers for Event Story Mode. */
export function buildDevelopingEventDistrictLayers(
  ctx: MapLayerContext
): LayerSpecification[] {
  const visibility = ctx.developingEventActive ? 'visible' : 'none';
  const slugs = ctx.developingEventAffectedSlugs ?? [];
  const accent = getDevelopingEventAccentColor(ctx.developingEventTier, ctx.theme);
  const isHeatmap = Boolean(
    ctx.developingEventActive &&
      ctx.developingEventClustered &&
      ctx.developingEventMapView === 'heatmap'
  );
  const showHeat = Boolean(ctx.developingEventClustered && ctx.developingEventShowDistrictHeat !== false);
  const fillColor =
    ctx.developingEventClustered && !isHeatmap && showHeat
      ? buildDevelopingEventDistrictFillColorExpression(
          ctx.developingEventDistrictCounts,
          ctx.developingEventTier,
          ctx.theme
        )
      : accent;
  const fillOpacity = buildDevelopingEventDistrictFillOpacityExpression(
    ctx.developingEventClustered ? ctx.developingEventDistrictCounts : undefined,
    ctx.developingEventClustered ? showHeat : true,
    isHeatmap,
    ctx.theme
  );
  const filter: unknown[] = ['in', ['get', 'district_code'], ['literal', slugs]];

  return [
    {
      id: 'districts-event-affected-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      filter: filter as never,
      layout: { visibility },
      paint: {
        'fill-color': fillColor as never,
        'fill-opacity': fillOpacity,
      },
    } as LayerSpecification,
    {
      id: 'districts-event-affected-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: filter as never,
      layout: { visibility },
      paint: {
        'line-color': accent,
        'line-width': 1.6,
        'line-opacity': isHeatmap ? 0.35 : 0.72,
      },
    } as LayerSpecification,
  ];
}

/** Heatmap + trajectory + numbered step markers for Contract v2.5 Event Story Mode. */
export function buildDevelopingEventLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const eventActive = Boolean(ctx.developingEventActive);
  const isClustered = eventActive && Boolean(ctx.developingEventClustered);
  const isHeatmap = isClustered && ctx.developingEventMapView === 'heatmap';
  const classicVisibility = eventActive && !isClustered ? 'visible' : 'none';
  const heatmapVisibility = isHeatmap ? 'visible' : 'none';
  const accent = getDevelopingEventAccentColor(ctx.developingEventTier, ctx.theme);

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];

  return [
    {
      id: DEVELOPING_EVENT_HEATMAP_LAYER_ID,
      type: 'heatmap',
      source: DEVELOPING_EVENT_PINS_SOURCE_ID,
      layout: { visibility: heatmapVisibility },
      paint: buildDevelopingEventHeatmapPaint(
        ctx.developingEventTier,
        ctx.theme,
        ctx.developingEventAutoDissolveHeatmap ?? true
      ) as never,
    } as LayerSpecification,
    {
      id: 'developing-event-trajectory-line',
      type: 'line',
      source: DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID,
      layout: {
        visibility: classicVisibility,
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': accent,
        'line-width': 2.5,
        'line-dasharray': [2, 2],
        'line-opacity': 0.88,
      },
    } as LayerSpecification,
    {
      id: 'developing-event-pins-halo',
      type: 'circle',
      source: DEVELOPING_EVENT_PINS_SOURCE_ID,
      layout: { visibility: classicVisibility },
      paint: {
        'circle-radius': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          21,
          ['boolean', ['feature-state', 'hover'], false],
          18,
          0,
        ],
        'circle-color': accent,
        'circle-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          0.28,
          ['boolean', ['feature-state', 'hover'], false],
          0.18,
          0,
        ],
        'circle-stroke-color': '#fbbf24',
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          2.5,
          0,
        ],
      },
    } as LayerSpecification,
    {
      id: 'developing-event-pins-circle',
      type: 'circle',
      source: DEVELOPING_EVENT_PINS_SOURCE_ID,
      layout: { visibility: classicVisibility },
      paint: {
        'circle-radius': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          15,
          ['boolean', ['feature-state', 'hover'], false],
          14,
          12.5,
        ],
        'circle-color': accent,
        'circle-opacity': 0.98,
        'circle-stroke-color': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          '#fbbf24',
          isDark ? '#020617' : '#ffffff',
        ],
        'circle-stroke-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          3,
          2,
        ],
      },
    } as LayerSpecification,
    {
      id: 'developing-event-pins-number',
      type: 'symbol',
      source: DEVELOPING_EVENT_PINS_SOURCE_ID,
      layout: {
        visibility: classicVisibility,
        'text-field': ['get', 'step_label'],
        'text-font': ['Open Sans Bold'],
        'text-size': 12,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#ffffff',
      },
    } as LayerSpecification,
    {
      id: 'developing-event-pins-label',
      type: 'symbol',
      source: DEVELOPING_EVENT_PINS_SOURCE_ID,
      minzoom: 9,
      layout: {
        visibility: classicVisibility,
        'text-field': labelField as never,
        'text-font': ['Open Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.6],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': isDark ? '#f8fafc' : '#0f172a',
        'text-halo-color': isDark ? '#020617' : '#ffffff',
        'text-halo-width': 1.6,
      },
    } as LayerSpecification,
  ];
}
