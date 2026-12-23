export const STREET_BLOOM_BADGE_SIZE = 32;
export const ORBIT_BLOOM_BEAT_SIZE = 34;
export const MAGNETIC_FAN_SHIFT_Y = 12;

export interface BloomOffset {
  readonly x: number;
  readonly y: number;
}

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

function getMagneticFanParams(count: number): { radius: number; spanDeg: number } {
  if (count <= 2) return { radius: 26, spanDeg: 92 };
  if (count === 3) return { radius: 40, spanDeg: 132 };
  if (count === 4) return { radius: 46, spanDeg: 156 };
  if (count === 5) return { radius: 52, spanDeg: 176 };
  return { radius: 56, spanDeg: 192 };
}

/**
 * Computes symmetric top-weighted arc offsets (screen px) for Magnetic Fan
 * street clusters (`2 <= count <= 6`), leaving the street label below clear.
 */
export function computeMagneticFanOffsets(count: number): BloomOffset[] {
  if (count <= 1) {
    return [{ x: 0, y: 0 }];
  }
  const { radius, spanDeg } = getMagneticFanParams(count);
  const startDeg = -90 - spanDeg / 2;
  const offsets: BloomOffset[] = [];
  for (let i = 0; i < count; i++) {
    const deg = startDeg + (spanDeg * i) / (count - 1);
    const rad = (deg * Math.PI) / 180;
    offsets.push({
      x: normalizeZero(Math.round(Math.cos(rad) * radius)),
      y: normalizeZero(Math.round(Math.sin(rad) * radius) + MAGNETIC_FAN_SHIFT_Y),
    });
  }
  return offsets;
}

/**
 * Concentric frosted Soft Halo diameter (px) framing all 32px Magnetic Fan badges.
 */
export function computeMagneticFanHaloDiameter(count: number): number {
  if (count <= 1) return STREET_BLOOM_BADGE_SIZE + 24;
  const { radius } = getMagneticFanParams(count);
  return (radius + 24) * 2;
}

/**
 * Uniform orbital radius (px) for DC Office and Mini-Hub Orbital Bloom rings.
 */
export function computeOrbitalBloomRadius(beatCount: number): number {
  if (beatCount <= 1) return 38;
  if (beatCount <= 2) return 40;
  if (beatCount <= 4) return 46;
  if (beatCount <= 6) return 52;
  return Math.max(58, Math.ceil(21 / Math.sin(Math.PI / beatCount)));
}

/**
 * Clockwise equal-angle orbital offsets (px) starting at 12 o'clock for
 * uniform 34px DC Office and Mini-Hub beat badges.
 */
export function computeOrbitalBloomOffsets(beatCount: number): BloomOffset[] {
  if (beatCount <= 0) return [];
  const radius = computeOrbitalBloomRadius(beatCount);
  if (beatCount === 1) {
    return [{ x: 0, y: normalizeZero(-radius) }];
  }
  const offsets: BloomOffset[] = [];
  for (let i = 0; i < beatCount; i++) {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / beatCount;
    offsets.push({
      x: normalizeZero(Math.round(Math.cos(ang) * radius)),
      y: normalizeZero(Math.round(Math.sin(ang) * radius)),
    });
  }
  return offsets;
}

/**
 * Concentric frosted Civic Halo diameter (px) framing all 34px Orbital Bloom beats
 * plus their corner count pills cleanly.
 */
export function computeOrbitalBloomHaloDiameter(beatCount: number): number {
  return (computeOrbitalBloomRadius(beatCount) + 32) * 2;
}
