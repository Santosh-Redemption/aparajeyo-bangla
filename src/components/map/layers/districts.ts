import { LngLatBounds, type LayerSpecification } from 'maplibre-gl';
import { formatAlertBadgeLabel } from '@/lib/alerts';
import { formatNumber } from '@/i18n/map';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { DistrictSummary } from '@/types';
import type { MapLayerContext } from './types';

/** Pure geometric centroid calculator (Polygon & MultiPolygon safe). */
export function computeDistrictCentroid(feature: GeoJSON.Feature): [number, number] {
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

  const pLon = Number(feature.properties?.lon);
  const pLat = Number(feature.properties?.lat);
  if (Number.isFinite(pLon) && Number.isFinite(pLat)) {
    return [pLon, pLat];
  }
  return [90.356, 23.685];
}

export function colorizeDistrictFeatures(
  geojson: GeoJSON.FeatureCollection,
  lookup: Map<string, DistrictSummary>
): void {
  for (const f of geojson.features) {
    const code = (f.properties?.district_code as string) ?? '';
    const summary = lookup.get(code);
    const sev = summary?.highestSeverity ?? null;

    f.properties = {
      ...f.properties,
      highestSeverity: sev,
      alertCount: summary?.activePriorityCount ?? 0,
      newsCount: summary?.newsCount ?? 0,
      nameEn: summary?.nameEn ?? f.properties?.district_name ?? '',
      nameBn: summary?.nameBn ?? f.properties?.district_name_bn ?? '',
      division: summary?.division ?? f.properties?.division ?? '',
    };
  }
}

export function buildCentroidsCollection(
  geojson: GeoJSON.FeatureCollection,
  lookup: Map<string, DistrictSummary>
): GeoJSON.FeatureCollection {
  const centroidFeatures: GeoJSON.Feature[] = geojson.features.map((f) => {
    const code = (f.properties?.district_code as string) ?? '';
    const summary = lookup.get(code);
    const sev = summary?.highestSeverity ?? null;
    const alertCount = summary?.activePriorityCount ?? 0;
    const newsCount = summary?.newsCount ?? 0;
    const [lon, lat] = computeDistrictCentroid(f);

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
        alertCountEn: alertCount > 0 ? formatNumber(alertCount, 'en') : '',
        alertCountBn: alertCount > 0 ? formatNumber(alertCount, 'bn') : '',
        alertBadgeEn: formatAlertBadgeLabel(sev, alertCount, 'en'),
        alertBadgeBn: formatAlertBadgeLabel(sev, alertCount, 'bn'),
        newsCount,
        highestSeverity: sev,
      },
    };
  });

  return {
    type: 'FeatureCollection' as const,
    features: centroidFeatures,
  };
}

export function computeFeatureBounds(feature: GeoJSON.Feature): LngLatBounds {
  const bounds = new LngLatBounds();
  if (feature.geometry.type === 'Polygon') {
    const coords = (feature.geometry as GeoJSON.Polygon).coordinates[0];
    if (coords) {
      coords.forEach((c) => bounds.extend(c as [number, number]));
    }
  } else if (feature.geometry.type === 'MultiPolygon') {
    const polys = (feature.geometry as GeoJSON.MultiPolygon).coordinates;
    for (const p of polys) {
      if (p[0]) {
        p[0].forEach((c) => bounds.extend(c as [number, number]));
      }
    }
  }
  return bounds;
}

/** Pure MapLibre layer specs for district hit-testing, outlines, and selection ring. */
export function buildDistrictBaseLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';

  return [
    // 0. Invisible District Hit Layer (always visible, below all visual & pin layers)
    {
      id: 'districts-hit',
      type: 'fill',
      source: 'bangladesh-districts',
      layout: {
        visibility: 'visible',
      },
      paint: {
        'fill-color': '#000000',
        'fill-opacity': 0,
      },
    } as LayerSpecification,

    // 1. Districts Outline Layer
    {
      id: 'districts-outline',
      type: 'line',
      source: 'bangladesh-districts',
      paint: {
        'line-color': isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(30, 41, 59, 0.48)',
        'line-width': 1.1,
      },
    } as LayerSpecification,

    // 2. Hover Outline Highlight
    {
      id: 'districts-hover-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], ctx.hoveredDistrictCode || ''],
      paint: {
        'line-color': isDark ? '#38bdf8' : '#0284c7',
        'line-width': 2.0,
      },
    } as LayerSpecification,

    // 3. Selected District 0.10 fill tint
    {
      id: 'districts-selected-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], ctx.selectedDistrictCode || ''],
      paint: {
        'fill-color': MAP_TOKENS[ctx.theme].selectionRing,
        'fill-opacity': 0.1,
      },
    } as LayerSpecification,

    // 4. Selected District Highlight Border (2.5px selection ring)
    {
      id: 'districts-selected-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], ctx.selectedDistrictCode || ''],
      paint: {
        'line-color': MAP_TOKENS[ctx.theme].selectionRing,
        'line-width': 2.5,
      },
    } as LayerSpecification,
  ];
}
