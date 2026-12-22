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

/**
 * Extracts the outer country border (land + coastline) from adjacent district polygons
 * by keeping edges that appear only once across all district rings, then chaining
 * connected segments into continuous LineString features for clean MapLibre tiling.
 */
export function buildCountryBorderCollection(
  geojson: GeoJSON.FeatureCollection
): GeoJSON.FeatureCollection {
  const counts = new Map<string, number>();
  const segments = new Map<string, [number[], number[]]>();

  const coordKey = (pt: number[]) => `${pt[0].toFixed(5)},${pt[1].toFixed(5)}`;

  for (const f of geojson.features) {
    const geom = f.geometry;
    const polys =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
          ? geom.coordinates
          : [];

    for (const poly of polys) {
      for (const ring of poly) {
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i];
          const b = ring[i + 1];
          const ka = coordKey(a);
          const kb = coordKey(b);
          if (ka === kb) continue;
          const edgeKey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
          counts.set(edgeKey, (counts.get(edgeKey) ?? 0) + 1);
          if (!segments.has(edgeKey)) {
            segments.set(edgeKey, [a, b]);
          }
        }
      }
    }
  }

  // Build adjacency list of boundary edges (count === 1) to chain into continuous polylines
  const adj = new Map<string, Array<{ nextKey: string; pt: number[]; edgeKey: string }>>();
  const points = new Map<string, number[]>();
  const unvisited = new Set<string>();

  for (const [edgeKey, count] of counts.entries()) {
    if (count !== 1) continue;
    const seg = segments.get(edgeKey);
    if (!seg) continue;
    const [a, b] = seg;
    const ka = coordKey(a);
    const kb = coordKey(b);
    points.set(ka, a);
    points.set(kb, b);
    unvisited.add(edgeKey);

    if (!adj.has(ka)) adj.set(ka, []);
    if (!adj.has(kb)) adj.set(kb, []);
    adj.get(ka)!.push({ nextKey: kb, pt: b, edgeKey });
    adj.get(kb)!.push({ nextKey: ka, pt: a, edgeKey });
  }

  const features: GeoJSON.Feature[] = [];
  let lineIdx = 0;

  for (const startEdgeKey of unvisited) {
    const seg = segments.get(startEdgeKey);
    if (!seg) continue;
    unvisited.delete(startEdgeKey);

    const chain: number[][] = [seg[0], seg[1]];
    let headKey = coordKey(seg[0]);
    let tailKey = coordKey(seg[1]);

    // Extend forward from tail
    while (true) {
      const neighbors = adj.get(tailKey);
      const next = neighbors?.find((n) => unvisited.has(n.edgeKey));
      if (!next) break;
      unvisited.delete(next.edgeKey);
      chain.push(next.pt);
      tailKey = next.nextKey;
    }

    // Extend backward from head
    while (true) {
      const neighbors = adj.get(headKey);
      const prev = neighbors?.find((n) => unvisited.has(n.edgeKey));
      if (!prev) break;
      unvisited.delete(prev.edgeKey);
      chain.unshift(prev.pt);
      headKey = prev.nextKey;
    }

    features.push({
      type: 'Feature',
      id: `country-border-${lineIdx++}`,
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: chain,
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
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
  const exploredSlugs = ctx.exploredDistrictSlugs ?? [];
  const showExplored =
    Boolean(ctx.showExploredLayer) &&
    !ctx.overlays.weather &&
    exploredSlugs.length > 0;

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

    // 0.5 Opt-in GPU-accelerated "Explored Districts" illumination layer (Fog-of-World style)
    {
      id: 'districts-explored-fill',
      type: 'fill',
      source: 'bangladesh-districts',
      layout: {
        visibility: showExplored ? 'visible' : 'none',
      },
      filter: ['in', ['get', 'district_code'], ['literal', exploredSlugs]],
      paint: {
        'fill-color': isDark ? '#10b981' : '#005a43',
        'fill-opacity': isDark ? 0.18 : 0.14,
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

    // 1.5 Bold Country Border Layer (outer Bangladesh boundary)
    {
      id: 'bangladesh-country-border',
      type: 'line',
      source: 'bangladesh-country-border',
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': isDark ? '#10b981' : '#005a43',
        'line-width': ['interpolate', ['linear'], ['zoom'], 5.5, 1.75, 8, 2.0, 12, 2.2],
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
