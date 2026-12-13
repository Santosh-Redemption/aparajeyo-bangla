import type { LayerSpecification } from 'maplibre-gl';
import type { DevelopingEventDetail, DevelopingEventTier } from '@/features/news';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { EMPTY_GEOJSON, type MapLayerContext } from './types';

export const DEVELOPING_EVENT_PINS_SOURCE_ID = 'developing-event-pins';
export const DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID = 'developing-event-trajectory';

export const DEVELOPING_EVENT_DISTRICT_LAYER_IDS = [
  'districts-event-affected-fill',
  'districts-event-affected-outline',
] as const;

export const DEVELOPING_EVENT_LAYER_IDS = [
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

/** District polygon highlight layers for Event Story Mode. */
export function buildDevelopingEventDistrictLayers(
  ctx: MapLayerContext
): LayerSpecification[] {
  const visibility = ctx.developingEventActive ? 'visible' : 'none';
  const slugs = ctx.developingEventAffectedSlugs ?? [];
  const accent = getDevelopingEventAccentColor(ctx.developingEventTier, ctx.theme);
  const filter: unknown[] = ['in', ['get', 'district_code'], ['literal', slugs]];

  return [
    {
      id: 'districts-event-affected-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      filter: filter as never,
      layout: { visibility },
      paint: {
        'fill-color': accent,
        'fill-opacity': ctx.theme === 'dark' ? 0.16 : 0.12,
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
        'line-width': 2,
        'line-opacity': 0.85,
      },
    } as LayerSpecification,
  ];
}

/** Trajectory + numbered step markers for Contract v2.5 Event Story Mode. */
export function buildDevelopingEventLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const visibility = ctx.developingEventActive ? 'visible' : 'none';
  const accent = getDevelopingEventAccentColor(ctx.developingEventTier, ctx.theme);

  const labelField =
    ctx.language === 'bn'
      ? ['coalesce', ['get', 'headline_bn'], ['get', 'headline_en'], '']
      : ['coalesce', ['get', 'headline_en'], ['get', 'headline_bn'], ''];

  return [
    {
      id: 'developing-event-trajectory-line',
      type: 'line',
      source: DEVELOPING_EVENT_TRAJECTORY_SOURCE_ID,
      layout: {
        visibility,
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
      layout: { visibility },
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
      layout: { visibility },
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
        visibility,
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
        visibility,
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
