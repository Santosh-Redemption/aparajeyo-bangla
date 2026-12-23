export const EXACT_COLLISION_DEG = 0.0005;
export const NEIGHBOR_RADIUS_DEG = 0.012;
export const CLOSE_NEIGHBOR_DEG = 0.0035;
export const MAX_SPREAD_GROUP_SIZE = 6;
export const OVERLAY_BLOOM_DIM_OPACITY = 0.26;

export interface ColocatedGroup<T> {
  lng: number;
  lat: number;
  bucketKey: string;
  items: T[];
}

interface InternalGroup<T> {
  bucketKey: string;
  cellX: number;
  cellY: number;
  sumLng: number;
  sumLat: number;
  lng: number;
  lat: number;
  items: T[];
}

function isValidCoords(
  coords: readonly [number, number] | null
): coords is readonly [number, number] {
  return (
    coords !== null &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  );
}

/**
 * O(N) average spatial-grid co-location grouper.
 * Groups items within `collisionDeg` Euclidean degree distance inside the same `bucketKey`.
 * Items with null or non-finite coordinates are dropped silently.
 */
export function groupColocatedPoints<T>(
  items: readonly T[],
  getCoords: (item: T) => readonly [number, number] | null,
  getBucketKey: (item: T) => string,
  collisionDeg: number = EXACT_COLLISION_DEG
): ColocatedGroup<T>[] {
  const cellSize = collisionDeg > 0 ? collisionDeg : EXACT_COLLISION_DEG;
  const grid = new Map<string, InternalGroup<T>[]>();
  const groups: InternalGroup<T>[] = [];

  for (const item of items) {
    const coords = getCoords(item);
    if (!isValidCoords(coords)) continue;

    const lng = coords[0];
    const lat = coords[1];
    const bucketKey = getBucketKey(item);
    const cellX = Math.floor(lng / cellSize);
    const cellY = Math.floor(lat / cellSize);

    let matched: InternalGroup<T> | null = null;
    for (let dx = -1; dx <= 1 && matched === null; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${bucketKey}:${cellX + dx}:${cellY + dy}`;
        const candidates = grid.get(key);
        if (!candidates) continue;

        for (const grp of candidates) {
          const dLng = Math.abs(lng - grp.lng);
          const dLat = Math.abs(lat - grp.lat);
          if (
            dLng <= cellSize &&
            dLat <= cellSize &&
            Math.hypot(dLng, dLat) <= cellSize
          ) {
            matched = grp;
            break;
          }
        }
        if (matched !== null) break;
      }
    }

    if (matched !== null) {
      matched.items.push(item);
      matched.sumLng += lng;
      matched.sumLat += lat;
      const len = matched.items.length;
      matched.lng = matched.sumLng / len;
      matched.lat = matched.sumLat / len;
      const nextX = Math.floor(matched.lng / cellSize);
      const nextY = Math.floor(matched.lat / cellSize);
      if (nextX !== matched.cellX || nextY !== matched.cellY) {
        const oldKey = `${matched.bucketKey}:${matched.cellX}:${matched.cellY}`;
        const oldList = grid.get(oldKey);
        if (oldList) {
          const idx = oldList.indexOf(matched);
          if (idx !== -1) oldList.splice(idx, 1);
          if (oldList.length === 0) grid.delete(oldKey);
        }
        matched.cellX = nextX;
        matched.cellY = nextY;
        const newKey = `${matched.bucketKey}:${nextX}:${nextY}`;
        const newList = grid.get(newKey);
        if (newList) {
          newList.push(matched);
        } else {
          grid.set(newKey, [matched]);
        }
      }
    } else {
      const grp: InternalGroup<T> = {
        bucketKey,
        cellX,
        cellY,
        sumLng: lng,
        sumLat: lat,
        lng,
        lat,
        items: [item],
      };
      groups.push(grp);
      const cellKey = `${bucketKey}:${cellX}:${cellY}`;
      const list = grid.get(cellKey);
      if (list) {
        list.push(grp);
      } else {
        grid.set(cellKey, [grp]);
      }
    }
  }

  return groups.map((grp) => ({
    lng: grp.lng,
    lat: grp.lat,
    bucketKey: grp.bucketKey,
    items: grp.items,
  }));
}

/**
 * O(N) average spatial-grid adaptive density scale calculator.
 * Returns:
 * - `1` when isolated (0 neighbors within `neighborRadiusDeg`)
 * - `0.86` with 1 neighbor
 * - `0.72` with 2–3 neighbors
 * - `0.58` with 4+ neighbors or any close neighbor within `closeNeighborDeg`
 */
export function computeAdaptiveDensityScales(
  anchors: readonly (readonly [number, number])[],
  neighborRadiusDeg: number = NEIGHBOR_RADIUS_DEG,
  closeNeighborDeg: number = CLOSE_NEIGHBOR_DEG
): number[] {
  const n = anchors.length;
  const scales = new Array<number>(n).fill(1);
  if (n <= 1) return scales;

  const cellSize = neighborRadiusDeg > 0 ? neighborRadiusDeg : NEIGHBOR_RADIUS_DEG;
  const grid = new Map<string, number[]>();

  for (let i = 0; i < n; i++) {
    const anchor = anchors[i];
    if (!Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1])) continue;
    const cx = Math.floor(anchor[0] / cellSize);
    const cy = Math.floor(anchor[1] / cellSize);
    const key = `${cx}:${cy}`;
    const bucket = grid.get(key);
    if (bucket) {
      bucket.push(i);
    } else {
      grid.set(key, [i]);
    }
  }

  for (let i = 0; i < n; i++) {
    const anchor = anchors[i];
    const lng = anchor[0];
    const lat = anchor[1];
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      scales[i] = 1;
      continue;
    }

    const cx = Math.floor(lng / cellSize);
    const cy = Math.floor(lat / cellSize);
    let neighborCount = 0;
    let hasCloseNeighbor = false;

    for (let dx = -1; dx <= 1 && !hasCloseNeighbor; dx++) {
      for (let dy = -1; dy <= 1 && !hasCloseNeighbor; dy++) {
        const bucket = grid.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;

        for (const j of bucket) {
          if (j === i) continue;
          const other = anchors[j];
          const dLng = Math.abs(lng - other[0]);
          const dLat = Math.abs(lat - other[1]);
          if (dLng > cellSize || dLat > cellSize) continue;

          const dist = Math.hypot(dLng, dLat);
          if (dist <= cellSize) {
            neighborCount++;
            if (dist <= closeNeighborDeg || neighborCount >= 4) {
              hasCloseNeighbor = true;
              break;
            }
          }
        }
      }
    }

    if (hasCloseNeighbor || neighborCount >= 4) {
      scales[i] = 0.58;
    } else if (neighborCount >= 2) {
      scales[i] = 0.72;
    } else if (neighborCount === 1) {
      scales[i] = 0.86;
    } else {
      scales[i] = 1;
    }
  }

  return scales;
}

function parseMemberIds(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const out: string[] = [];
    for (const entry of raw) {
      if (entry !== null && entry !== undefined && String(entry).length > 0) {
        out.push(String(entry));
      }
    }
    return out;
  }
  if (typeof raw === 'string' && raw.length > 0) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((entry) => entry !== null && entry !== undefined && String(entry).length > 0)
          .map(String);
      }
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Maps every representative ID and every member ID listed in `properties.colocated_member_ids`
 * to its resting representative feature ID so selection halos remain visible on collapsed stacks.
 */
export function buildMemberRepMap(
  features: readonly { id?: string | number; properties?: Record<string, unknown> }[]
): Map<string, string> {
  const repMap = new Map<string, string>();

  for (const feature of features) {
    const rawId = feature.id ?? feature.properties?.id;
    if (rawId === null || rawId === undefined || String(rawId).length === 0) {
      continue;
    }
    const repId = String(rawId);
    repMap.set(repId, repId);

    const memberIds = parseMemberIds(feature.properties?.colocated_member_ids);
    for (const memberId of memberIds) {
      repMap.set(memberId, repId);
    }
  }

  return repMap;
}
