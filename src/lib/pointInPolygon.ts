/**
 * Ray-casting point-in-polygon helpers for matching a user location against
 * the 64-district Bangladesh GeoJSON. Coordinates are `[lng, lat]`.
 */

type Position = number[];

function pointInRing(lng: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(lng: number, lat: number, rings: Position[][]): boolean {
  if (rings.length === 0 || !pointInRing(lng, lat, rings[0])) return false;
  // Exclude holes
  for (let h = 1; h < rings.length; h++) {
    if (pointInRing(lng, lat, rings[h])) return false;
  }
  return true;
}

export function isPointInGeometry(
  lngLat: [number, number],
  geometry: GeoJSON.Geometry | null | undefined
): boolean {
  if (!geometry) return false;
  const [lng, lat] = lngLat;
  if (geometry.type === 'Polygon') {
    return pointInPolygonRings(lng, lat, geometry.coordinates);
  }
  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates.some((poly) => pointInPolygonRings(lng, lat, poly));
  }
  return false;
}

/**
 * Returns the first feature whose polygon contains `[lng, lat]`, or `null`
 * when the point lies outside every district (e.g. outside Bangladesh).
 */
export function findContainingFeature(
  lngLat: [number, number],
  collection: GeoJSON.FeatureCollection
): GeoJSON.Feature | null {
  if (!Number.isFinite(lngLat[0]) || !Number.isFinite(lngLat[1])) return null;
  for (const feature of collection.features) {
    if (isPointInGeometry(lngLat, feature.geometry)) return feature;
  }
  return null;
}
