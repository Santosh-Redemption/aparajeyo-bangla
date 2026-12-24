export const NATIVE_BLOOM_GUARD_EVENTS = [
  'click',
  'mousedown',
  'dblclick',
  'pointerdown',
  'touchstart',
] as const;

/**
 * Stops native DOM events inside a bloom Marker container from bubbling to
 * MapLibre's canvas container (preventing accidental map click/dblclick zoom).
 */
export function attachNativeBloomEventGuards(el: HTMLElement): () => void {
  const stop = (e: Event) => {
    e.stopPropagation();
  };
  for (const eventName of NATIVE_BLOOM_GUARD_EVENTS) {
    el.addEventListener(eventName, stop);
  }
  return () => {
    for (const eventName of NATIVE_BLOOM_GUARD_EVENTS) {
      el.removeEventListener(eventName, stop);
    }
  };
}

/**
 * Dismisses an active bloom only when zooming OUT across/below the threshold.
 * Prevents zoom-in animations (e.g. flyTo) from immediately collapsing a bloom.
 */
export function shouldDismissBloomOnZoom(
  prevZoom: number,
  nextZoom: number,
  threshold: number
): boolean {
  return nextZoom < prevZoom - 0.01 && nextZoom <= threshold;
}

/**
 * Tracks the highest zoom reached since opening or last dismissal so slow
 * frame-by-frame zoom-outs still cross the dismissal threshold delta check.
 */
export function advanceZoomWaterMark(waterMark: number, nextZoom: number): number {
  return Math.max(waterMark, nextZoom);
}

interface ActiveBloomEscapeEntry {
  token: number;
  onClose: () => void;
}

let nextBloomEscapeToken = 1;
let activeBloomEscape: ActiveBloomEscapeEntry | null = null;

/**
 * Registers the active bloom's Escape dismissal callback with a token-guarded
 * disposer so stale cleanup from an older bloom cannot clear a newer bloom.
 */
export function registerActiveBloomEscape(onClose: () => void): () => void {
  const token = nextBloomEscapeToken++;
  activeBloomEscape = { token, onClose };
  return () => {
    if (activeBloomEscape && activeBloomEscape.token === token) {
      activeBloomEscape = null;
    }
  };
}

export function hasActiveBloomEscape(): boolean {
  return activeBloomEscape !== null;
}

export function dismissActiveBloomEscape(): boolean {
  if (!activeBloomEscape) return false;
  const entry = activeBloomEscape;
  activeBloomEscape = null;
  entry.onClose();
  return true;
}

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n;
}

function computeAxisPanDelta(
  pos: number,
  extStart: number,
  extEnd: number,
  safeStart: number,
  safeEnd: number
): number {
  const safeSize = safeEnd - safeStart;
  const bloomSize = extStart + extEnd;
  let delta = 0;
  if (bloomSize > safeSize) {
    const bloomCenter = pos + (extEnd - extStart) / 2;
    const safeCenter = (safeStart + safeEnd) / 2;
    delta = bloomCenter - safeCenter;
  } else if (pos - extStart < safeStart) {
    delta = pos - extStart - safeStart;
  } else if (pos + extEnd > safeEnd) {
    delta = pos + extEnd - safeEnd;
  }
  return Number.isFinite(delta) ? normalizeZero(Math.round(delta)) : 0;
}

/**
 * Computes the integer pixel delta `[dx, dy]` for `map.panBy([dx, dy])` so a
 * bloom anchored at `point` with pixel `extents` fits inside `safeRect`.
 * Returns `{ dx: 0, dy: 0 }` when already unobstructed; centers oversized blooms.
 */
export function computeBloomPanDelta(
  point: { x: number; y: number },
  extents: { left: number; right: number; top: number; bottom: number },
  safeRect: { left: number; right: number; top: number; bottom: number }
): { dx: number; dy: number } {
  return {
    dx: computeAxisPanDelta(
      point.x,
      extents.left,
      extents.right,
      safeRect.left,
      safeRect.right
    ),
    dy: computeAxisPanDelta(
      point.y,
      extents.top,
      extents.bottom,
      safeRect.top,
      safeRect.bottom
    ),
  };
}
