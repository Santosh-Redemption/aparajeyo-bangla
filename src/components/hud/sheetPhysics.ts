/** Pure snap and velocity rules for the mobile bottom sheet. */

export type SheetSnap = 'peek' | 'half' | 'full';

/** Share of the viewport height each detent covers, in dvh. */
export const SHEET_DVH = { peek: 30, half: 50, full: 92 } as const;

/** Release speed (px/ms) from which a drag counts as a flick. */
export const FLICK_VELOCITY = 0.5;
/** Speed from which a flick down from half closes the sheet instead of collapsing it. */
export const STRONG_FLICK_VELOCITY = 1.2;
/** A slow release below this share of the peek height closes the sheet. */
export const CLOSE_RATIO = 0.65;
export const VELOCITY_WINDOW_MS = 100;
/** Silence before release (ms) beyond which a flick counts as a hold (zero velocity). */
export const PAUSE_THRESHOLD_MS = 60;
/** Room kept above the full sheet, on top of the safe area. */
const FULL_TOP_GAP_PX = 8;

export interface DragSample {
  y: number;
  t: number;
}

export type SheetHeights = Record<SheetSnap, number>;

export function sheetSnapDvh(detent: SheetSnap, isShortViewport: boolean): number {
  return SHEET_DVH[isShortViewport && detent === 'full' ? 'half' : detent];
}

export function sheetSnapHeights(
  viewportHeight: number,
  isShortViewport: boolean,
  safeTopPx = 0
): SheetHeights {
  const px = (detent: SheetSnap) =>
    Math.round((viewportHeight * sheetSnapDvh(detent, isShortViewport)) / 100);
  return {
    peek: px('peek'),
    half: px('half'),
    full: Math.min(px('full'), viewportHeight - safeTopPx - FULL_TOP_GAP_PX),
  };
}

/** Pointer speed in px/ms over the last `VELOCITY_WINDOW_MS`; positive means downward. */
export function releaseVelocity(samples: readonly DragSample[], now: number): number {
  const from = samples.findIndex((s) => now - s.t <= VELOCITY_WINDOW_MS);
  // Nothing recent: the finger was held still before lifting
  if (from === -1) return 0;
  const last = samples[samples.length - 1];
  if (now - last.t > PAUSE_THRESHOLD_MS) return 0;
  // A slow frame can leave one sample in the window, so measure from the one before it
  const first = samples[from === samples.length - 1 ? Math.max(0, from - 1) : from];
  return last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
}

export function resolveSheetRelease({
  start,
  visible,
  velocity,
  heights,
  isShort,
}: {
  /** Detent the drag began on. */
  start: SheetSnap;
  /** Height of the sheet showing at release, in px. */
  visible: number;
  velocity: number;
  heights: SheetHeights;
  isShort: boolean;
}): SheetSnap | 'close' {
  if (velocity <= -FLICK_VELOCITY) return isShort ? 'half' : 'full';

  if (velocity >= FLICK_VELOCITY) {
    if (visible < heights.peek * 0.9) return 'close';
    if (start === 'peek' && visible <= heights.peek + 1) return 'close';
    if (start === 'half' && velocity >= STRONG_FLICK_VELOCITY && visible <= heights.half + 1) {
      return 'close';
    }
    return 'peek';
  }

  if (visible < heights.peek * CLOSE_RATIO) return 'close';
  const targets: SheetSnap[] = isShort ? ['peek', 'half'] : ['peek', 'half', 'full'];
  return targets.reduce((best, next) =>
    Math.abs(heights[next] - visible) < Math.abs(heights[best] - visible) ? next : best
  );
}
