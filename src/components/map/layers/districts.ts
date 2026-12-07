import { LngLatBounds, type LayerSpecification } from 'maplibre-gl';
import { formatAlertBadgeLabel } from '@/lib/alerts';
import { formatNumber } from '@/i18n/map';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { DistrictSummary, Theme } from '@/types';
import type { MapLayerContext } from './types';

export function getFillColor(theme: Theme, severity: string | null): string {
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
      fillColorDark: getFillColor('dark', sev),
      fillColorLight: getFillColor('light', sev),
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
        alertCountEn: alertCount > 0 ? formatNumber(alertCount, 'en') : '',
        alertCountBn: alertCount > 0 ? formatNumber(alertCount, 'bn') : '',
        alertBadgeEn: formatAlertBadgeLabel(sev, alertCount, 'en'),
        alertBadgeBn: formatAlertBadgeLabel(sev, alertCount, 'bn'),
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

/** Pure MapLibre layer specs for district hit-testing, severity fill (v1), and outlines. */
export function buildDistrictBaseLayers(ctx: MapLayerContext): LayerSpecification[] {
  const isDark = ctx.theme === 'dark';
  const showPriority = ctx.activeLayers.has('priority');
  const isV2 = ctx.uiVersion === 'v2';

  const layers: LayerSpecification[] = [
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
  ];

  // 1. Districts Fill Layer (v1 Severity Choropleth — replaced by alert outlines in v2)
  if (!isV2) {
    layers.push({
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
    } as LayerSpecification);
  }

  layers.push(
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
      filter: ['==', ['get', 'district_code'], ctx.hoveredDistrictCode || ''],
      paint: {
        'line-color': isDark ? '#38bdf8' : '#0284c7',
        'line-width': 2.0,
      },
    } as LayerSpecification
  );

  // 4a. Selected District 0.10 fill tint (v2 only — Chunk 11)
  if (isV2) {
    layers.push({
      id: 'districts-selected-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], ctx.selectedDistrictCode || ''],
      paint: {
        'fill-color': MAP_TOKENS[ctx.theme].selectionRing,
        'fill-opacity': 0.1,
      },
    } as LayerSpecification);
  }

  layers.push(
    // 4b. Selected District Highlight Border (2.5px selection ring)
    {
      id: 'districts-selected-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], ctx.selectedDistrictCode || ''],
      paint: {
        'line-color': isV2
          ? MAP_TOKENS[ctx.theme].selectionRing
          : isDark
            ? '#38bdf8'
            : '#0f172a',
        'line-width': 2.5,
      },
    } as LayerSpecification
  );

  return layers;
}
