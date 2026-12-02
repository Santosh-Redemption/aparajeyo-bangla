import type { LngLatBounds } from 'maplibre-gl';

/** Bangladesh bbox limits mandated by Food Contract §2.1 */
const BD_MIN_LNG = 87.5;
const BD_MAX_LNG = 93.5;
const BD_MIN_LAT = 20.0;
const BD_MAX_LAT = 27.0;
const MAX_BBOX_SPAN_DEG = 2.0;

/**
 * Computes a contract-valid bbox string `"minLng,minLat,maxLng,maxLat"` from the
 * current MapLibre viewport bounds, or returns `null` when zoomed out past 2.0°
 * on either axis or completely outside Bangladesh.
 */
export function computeValidFoodBbox(bounds: LngLatBounds): string | null {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();

  const minLng = Math.max(BD_MIN_LNG, sw.lng);
  const maxLng = Math.min(BD_MAX_LNG, ne.lng);
  const minLat = Math.max(BD_MIN_LAT, sw.lat);
  const maxLat = Math.min(BD_MAX_LAT, ne.lat);

  if (minLng >= maxLng || minLat >= maxLat) {
    return null;
  }

  const lngSpan = maxLng - minLng;
  const latSpan = maxLat - minLat;

  if (lngSpan > MAX_BBOX_SPAN_DEG || latSpan > MAX_BBOX_SPAN_DEG) {
    return null;
  }

  // Avoid degenerate zero-area boxes
  if (lngSpan < 0.002 || latSpan < 0.002) {
    return null;
  }

  return `${minLng.toFixed(5)},${minLat.toFixed(5)},${maxLng.toFixed(5)},${maxLat.toFixed(5)}`;
}

/** Validates an ADM2_PCODE (e.g. BD3026) format before sending as district_id. */
export function isValidAdm2Pcode(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^BD\d{4}$/.test(value);
}
