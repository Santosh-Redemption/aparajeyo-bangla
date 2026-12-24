import { loadDistrictGeo } from '@/lib/loadDistrictGeo';

export interface DistrictGeoProperties {
  district_code: string;
  district_name: string;
  district_name_bn: string;
  division: string;
  division_bn: string;
  bbs_code: string;
  lat: number;
  lon: number;
}

export type Ring = [number, number][];

export interface ProcessedDistrict {
  code: string;
  bbsCode: string;
  name: string;
  nameBn: string;
  division: string;
  lat: number;
  lon: number;
  centroid2D: [number, number];
  /** Pre-simplified polygon rings in normalized centered world coordinates (centered around BD_CENTER). */
  worldPolygons: Ring[];
}

export interface DistrictSilhouette {
  pathD: string;
  centroidX: number;
  centroidY: number;
}

interface RawGeoFeature {
  type: 'Feature';
  properties: DistrictGeoProperties;
  geometry:
    | { type: 'Polygon'; coordinates: number[][][] }
    | { type: 'MultiPolygon'; coordinates: number[][][][] };
}

interface RawGeoCollection {
  type: 'FeatureCollection';
  features: RawGeoFeature[];
}

const BD_CENTER_LNG = 90.35;
const BD_CENTER_LAT = 23.72;
const COS_CENTER_LAT = Math.cos((BD_CENTER_LAT * Math.PI) / 180);
const WORLD_SCALE = 0.92;

let geoCachePromise: Promise<{
  districts: ProcessedDistrict[];
  silhouettes: Record<string, DistrictSilhouette>;
}> | null = null;

/** Perpendicular distance from point `p` to segment `a -> b`. */
function perpendicularDist(p: number[], a: number[], b: number[]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(p[0] - a[0], p[1] - a[1]);
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Iterative Ramer-Douglas-Peucker simplification for crisp, lightweight polygon rings. */
export function simplifyRing(coords: number[][], epsilon = 0.008): Ring {
  if (coords.length <= 4) {
    return coords.map((pt) => [pt[0], pt[1]]);
  }

  const len = coords.length;
  const keep = new Uint8Array(len);
  keep[0] = 1;
  keep[len - 1] = 1;

  const stack: [number, number][] = [[0, len - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;

    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDist(coords[i], coords[start], coords[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }

    if (maxDist > epsilon && index !== -1) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const simplified: Ring = [];
  for (let i = 0; i < len; i++) {
    if (keep[i]) {
      simplified.push([coords[i][0], coords[i][1]]);
    }
  }
  return simplified;
}

/** Projects (lng, lat) into aspect-corrected normalized world coordinates centered on Bangladesh. */
export function projectToWorld2D(lng: number, lat: number): [number, number] {
  const x = (lng - BD_CENTER_LNG) * COS_CENTER_LAT * WORLD_SCALE;
  const y = (lat - BD_CENTER_LAT) * WORLD_SCALE;
  return [x, y];
}

function ringBboxArea(coords: number[][]): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of coords) {
    if (pt[0] < minX) minX = pt[0];
    if (pt[0] > maxX) maxX = pt[0];
    if (pt[1] < minY) minY = pt[1];
    if (pt[1] > maxY) maxY = pt[1];
  }
  return (maxX - minX) * (maxY - minY);
}

function extractWorldPolygons(geometry: RawGeoFeature['geometry']): Ring[] {
  const rawRings: number[][][] = [];
  if (geometry.type === 'Polygon') {
    if (geometry.coordinates[0]) rawRings.push(geometry.coordinates[0]);
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) {
      if (poly[0]) rawRings.push(poly[0]);
    }
  }

  if (rawRings.length === 0) return [];

  // Filter out tiny river slivers while always keeping at least the largest primary polygon
  const withArea = rawRings.map((ring) => ({ ring, area: ringBboxArea(ring) }));
  withArea.sort((a, b) => b.area - a.area);

  const primary = withArea.filter((item, idx) => idx === 0 || item.area >= 0.00025);

  const result: Ring[] = [];
  for (const { ring } of primary) {
    const simplified = simplifyRing(ring, 0.008);
    if (simplified.length >= 3) {
      result.push(simplified.map(([lng, lat]) => projectToWorld2D(lng, lat)));
    }
  }
  return result;
}

function buildDistrictSilhouette(feature: RawGeoFeature, size = 64, padding = 7): DistrictSilhouette {
  const rawRings: Ring[] = [];
  if (feature.geometry.type === 'Polygon' && feature.geometry.coordinates[0]) {
    rawRings.push(simplifyRing(feature.geometry.coordinates[0], 0.002));
  } else if (feature.geometry.type === 'MultiPolygon') {
    for (const poly of feature.geometry.coordinates) {
      if (poly[0]) rawRings.push(simplifyRing(poly[0], 0.002));
    }
  }

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const ring of rawRings) {
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }

  const cosLat = Math.cos(((feature.properties.lat || BD_CENTER_LAT) * Math.PI) / 180);
  const spanX = Math.max((maxLng - minLng) * cosLat, 0.01);
  const spanY = Math.max(maxLat - minLat, 0.01);
  const inner = size - padding * 2;
  const scale = Math.min(inner / spanX, inner / spanY);
  const offsetX = (size - spanX * scale) / 2;
  const offsetY = (size - spanY * scale) / 2;

  const projectLocal = (lng: number, lat: number): [number, number] => {
    const x = offsetX + (lng - minLng) * cosLat * scale;
    const y = size - (offsetY + (lat - minLat) * scale);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  };

  const pathParts: string[] = [];
  for (const ring of rawRings) {
    if (ring.length < 3) continue;
    const cmds = ring.map(([lng, lat], idx) => {
      const [px, py] = projectLocal(lng, lat);
      return `${idx === 0 ? 'M' : 'L'}${px} ${py}`;
    });
    pathParts.push(`${cmds.join(' ')}Z`);
  }

  const [cx, cy] = projectLocal(feature.properties.lon, feature.properties.lat);

  return {
    pathD: pathParts.join(' '),
    centroidX: cx,
    centroidY: cy,
  };
}

export function loadHeroGeoData(): Promise<{
  districts: ProcessedDistrict[];
  silhouettes: Record<string, DistrictSilhouette>;
}> {
  if (!geoCachePromise) {
    geoCachePromise = loadDistrictGeo()
      .then((shared) => {
        const collection = shared as unknown as RawGeoCollection;
        const districts: ProcessedDistrict[] = [];
        const silhouettes: Record<string, DistrictSilhouette> = {};

        for (const feature of collection.features) {
          const code = feature.properties.district_code.toLowerCase();
          districts.push({
            code,
            bbsCode: feature.properties.bbs_code,
            name: feature.properties.district_name,
            nameBn: feature.properties.district_name_bn,
            division: feature.properties.division,
            lat: feature.properties.lat,
            lon: feature.properties.lon,
            centroid2D: projectToWorld2D(feature.properties.lon, feature.properties.lat),
            worldPolygons: extractWorldPolygons(feature.geometry),
          });

          if (code === 'dhaka' || code === 'sylhet' || code === 'chattogram') {
            silhouettes[code] = buildDistrictSilhouette(feature);
          }
        }

        return { districts, silhouettes };
      })
      .catch(() => {
        // Not kept, so a later visit can load the map again
        geoCachePromise = null;
        return { districts: [], silhouettes: {} };
      });
  }
  return geoCachePromise;
}
