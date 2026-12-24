import { LngLatBounds, type LayerSpecification } from 'maplibre-gl';
import { formatAlertBadgeLabel } from '@/lib/alerts';
import { formatNumber } from '@/i18n/map';
import { DARK_CANVAS } from './darkCanvas';
import { LIGHT_CANVAS } from './lightCanvas';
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

/** Where the land border leaves the coast: the Raimangal mouth in the west, the Naf mouth in the east. */
const LAND_BORDER_WEST: [number, number] = [89.04, 22.22];
const LAND_BORDER_EAST: [number, number] = [92.33, 20.75];

/** The part of the mainland outline shared with India and Myanmar, west to east. */
function findLandBorder(outline: number[][]): number[][] | null {
  const ring = outline.slice(0, -1);
  if (ring.length < 4) return null;
  const nearest = ([x, y]: [number, number]) => {
    let best = 0;
    let bestDistance = Infinity;
    ring.forEach((p, i) => {
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    });
    return best;
  };
  const west = nearest(LAND_BORDER_WEST);
  const east = nearest(LAND_BORDER_EAST);
  if (west === east) return null;
  const walk = (from: number, to: number) => {
    const path = [ring[from]];
    for (let i = from; i !== to; ) {
      i = (i + 1) % ring.length;
      path.push(ring[i]);
    }
    return path;
  };
  // Of the two ways round, the land border is the one that reaches the north
  const north = (path: number[][]) => path.reduce((max, p) => Math.max(max, p[1]), -Infinity);
  const forward = walk(west, east);
  const backward = walk(east, west).reverse();
  return north(forward) >= north(backward) ? forward : backward;
}

/**
 * Extracts the country's land border from adjacent district polygons: keeps the edges that appear
 * only once across all district rings, chains them into continuous outlines, and takes the part of
 * the mainland outline that borders India and Myanmar. The coast is left out: a bold line around
 * every creek and island of the Sundarbans and the estuary reads as a scribble.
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

  let mainland: number[][] = [];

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

    if (chain.length > mainland.length) mainland = chain;
  }

  const landBorder = findLandBorder(mainland);
  return {
    type: 'FeatureCollection',
    features: landBorder
      ? [
          {
            type: 'Feature',
            id: 'country-border-land',
            properties: {},
            geometry: { type: 'LineString', coordinates: landBorder },
          },
        ]
      : [],
  };
}

export const EXTERIOR_VEIL_SOURCE_ID = 'bangladesh-exterior-veil';
export const EXTERIOR_VEIL_LAYER_ID = 'outside-veil';

/**
 * Takes the land border on round our neighbours' side, east end to west end. The two coastal legs run
 * inland of the Myanmar and Indian shores, so the veil never reaches the sea: no offshore island or
 * Sundarbans creek can fall under it.
 */
const EXTERIOR_RING_TAIL: [number, number][] = [
  [92.55, 20.62], [93.05, 20.15], [93.6, 19.85], [94.1, 19.0], [94.5, 17.8], [94.7, 15.8],
  [106, 14], [106, 36], [76, 36], [76, 13],
  [80.2, 15.5], [82.4, 17.2], [84.6, 19.4], [85.9, 20.3], [86.4, 21.0], [86.8, 21.6],
  [87.5, 21.9], [88.2, 22.05], [88.75, 22.1],
];

function isInsideRing([x, y]: number[], ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The neighbouring land, as one polygon whose inner edge is the land border. District parts that lie
 * wholly beyond that line (the Dahagram side of Lalmonirhat, slivers in Kurigram and on the Naf) are
 * cut out of it as holes.
 */
export function buildExteriorVeilCollection(
  countryBorder: GeoJSON.FeatureCollection | null,
  districtShapes: GeoJSON.FeatureCollection | null
): GeoJSON.FeatureCollection {
  const border = countryBorder?.features[0]?.geometry;
  if (border?.type !== 'LineString') return { type: 'FeatureCollection', features: [] };
  const line = border.coordinates;
  const outer = [...line, ...EXTERIOR_RING_TAIL, line[0]];
  const holes = (districtShapes?.features ?? []).flatMap(({ geometry }) => {
    const parts =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : [];
    // A part that touches the border has vertices on or behind it, so only detached ones pass
    return parts.map((part) => part[0]).filter((ring) => ring.every((p) => isInsideRing(p, outer)));
  });
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [outer, ...holes] },
      },
    ],
  };
}

/**
 * Softens the basemap beyond the land border. The colour is exactly the ground each canvas paints
 * (`background-color`), so only what lies on it fades and the legs that run across neighbouring land
 * never read as an edge.
 */
export function buildExteriorVeilLayer(ctx: MapLayerContext): LayerSpecification {
  const isDark = ctx.theme === 'dark';
  return {
    id: EXTERIOR_VEIL_LAYER_ID,
    type: 'fill',
    source: EXTERIOR_VEIL_SOURCE_ID,
    paint: {
      'fill-color': isDark ? DARK_CANVAS.outside : LIGHT_CANVAS.outside,
      'fill-opacity': 0.68,
      'fill-antialias': false,
    },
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
        'line-color': isDark ? DARK_CANVAS.border : LIGHT_CANVAS.border,
        'line-width': isDark ? 1.1 : ['interpolate', ['linear'], ['zoom'], 5, 0.5, 6.5, 0.8, 9, 1.2],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.55, 7, 0.75, 9, 1],
      },
    } as LayerSpecification,

    // 1.5 Bold Country Border Layer (land border only, the coast keeps its thin district outline)
    {
      id: 'bangladesh-country-border',
      type: 'line',
      source: 'bangladesh-country-border',
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': isDark ? DARK_CANVAS.text : LIGHT_CANVAS.text,
        'line-width': isDark
          ? ['interpolate', ['linear'], ['zoom'], 5.5, 1.75, 8, 2.0, 12, 2.2]
          : ['interpolate', ['linear'], ['zoom'], 5, 1.4, 6.5, 2, 8, 2.25],
      },
    } as LayerSpecification,

    // 2. Hover Outline Highlight
    {
      id: 'districts-hover-outline',
      type: 'line',
      source: 'bangladesh-districts',
      filter: ['==', ['get', 'district_code'], ctx.hoveredDistrictCode || ''],
      paint: {
        'line-color': isDark ? DARK_CANVAS.brand : LIGHT_CANVAS.brand,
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
        'fill-color': isDark ? DARK_CANVAS.text : LIGHT_CANVAS.text,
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
        'line-color': isDark ? DARK_CANVAS.text : LIGHT_CANVAS.text,
        'line-width': 2.5,
      },
    } as LayerSpecification,
  ];
}
