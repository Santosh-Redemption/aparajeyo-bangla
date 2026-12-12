/** Web Mercator z12 outward bounding-box snapping so adjacent viewports share cache keys. */
const Z12_TILES = 2 ** 12;
const MAX_MERCATOR_LAT = 85.05112877980659;

export type Bbox = readonly [minLng: number, minLat: number, maxLng: number, maxLat: number];

export interface SnappedBbox {
  readonly minLng: number;
  readonly minLat: number;
  readonly maxLng: number;
  readonly maxLat: number;
  readonly x0: number;
  readonly x1: number;
  /** Row y grows southwards: y0 is the northern row, y1 is the southern row. */
  readonly y0: number;
  readonly y1: number;
  readonly tileKey: string;
}

function lngToTileX(lng: number): number {
  const raw = Math.floor(((lng + 180) / 360) * Z12_TILES);
  return Math.max(0, Math.min(Z12_TILES - 1, raw));
}

function latToTileY(lat: number): number {
  const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const rad = (clamped * Math.PI) / 180;
  const raw = Math.floor(
    ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * Z12_TILES,
  );
  return Math.max(0, Math.min(Z12_TILES - 1, raw));
}

function tileXToWestLng(x: number): number {
  return (x / Z12_TILES) * 360 - 180;
}

function tileYToNorthLat(y: number): number {
  return (
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / Z12_TILES))) * 180) / Math.PI
  );
}

/**
 * Snaps an arbitrary WGS84 bounding box outward to the Web Mercator z12 tile grid.
 * The returned envelope always encloses the input box.
 */
export function snapBboxToZ12(bbox: Bbox): SnappedBbox {
  const [rawMinLng, rawMinLat, rawMaxLng, rawMaxLat] = bbox;
  if (
    !Number.isFinite(rawMinLng) ||
    !Number.isFinite(rawMinLat) ||
    !Number.isFinite(rawMaxLng) ||
    !Number.isFinite(rawMaxLat)
  ) {
    throw new RangeError("Bounding box coordinates must be finite numbers");
  }
  if (rawMinLng >= rawMaxLng || rawMinLat >= rawMaxLat) {
    throw new RangeError("Bounding box requires minLng < maxLng and minLat < maxLat");
  }

  const x0 = lngToTileX(rawMinLng);
  const x1 = lngToTileX(rawMaxLng);
  const y0 = latToTileY(rawMaxLat);
  const y1 = latToTileY(rawMinLat);

  const minLng = tileXToWestLng(x0);
  const maxLng = tileXToWestLng(x1 + 1);
  const maxLat = tileYToNorthLat(y0);
  const minLat = tileYToNorthLat(y1 + 1);

  return {
    minLng,
    minLat,
    maxLng,
    maxLat,
    x0,
    x1,
    y0,
    y1,
    tileKey: `z12:${x0}-${x1}:${y0}-${y1}`,
  };
}
