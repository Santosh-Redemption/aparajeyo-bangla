/** Pure snap and velocity rules for the mobile bottom sheet. */

export type SheetSnap = 'minimized' | 'peek' | 'half' | 'full';

/** Share of the viewport height the tall detents cover, in dvh. */
export const SHEET_DVH = { half: 50, full: 92 } as const;
/** District sheet: the name row alone, and with the tab bar under it. Content-fitted, in px. */
export const MINIMIZED_PX = 70;
export const PEEK_PX = 132;
/** Place sheets have a taller header and no minimized step, so their peek stays proportional. */
export const PLACE_PEEK_DVH = 30;

/** Release speed (px/ms) from which a drag counts as a flick. */
export const FLICK_VELOCITY = 0.5;
/** Downward speed from which a flick closes from peek, or skips to the bottom step from half. */
export const STRONG_FLICK_VELOCITY = 1.15;
/** A release below this share of the lowest detent closes the sheet. */
export const CLOSE_RATIO = 0.6;
/** Downward travel, in px, from which a gentle swipe leaves peek or minimized. */
export const GENTLE_SWIPE_PX = 20;
/** Upward travel, in px, from which a slow drag off peek goes to half. */
export const SLOW_RAISE_PX = 48;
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

/** CSS height of a detent. `compact` is the district sheet, sized to its header. */
export function sheetSnapCss(
  detent: SheetSnap,
  isShortViewport: boolean,
  compact = true
): string {
  const fixed = (px: number) => `calc(${px}px + env(safe-area-inset-bottom, 0px))`;
  if (detent === 'minimized') return fixed(MINIMIZED_PX);
  if (detent === 'peek') return compact ? fixed(PEEK_PX) : `${PLACE_PEEK_DVH}dvh`;
  return `${SHEET_DVH[isShortViewport ? 'half' : detent]}dvh`;
}

export function sheetSnapHeights(
  viewportHeight: number,
  isShortViewport: boolean,
  safeTopPx = 0,
  safeBottomPx = 0,
  compact = true
): SheetHeights {
  const share = (dvh: number) => Math.round((viewportHeight * dvh) / 100);
  return {
    minimized: MINIMIZED_PX + safeBottomPx,
    peek: compact ? PEEK_PX + safeBottomPx : share(PLACE_PEEK_DVH),
    half: share(SHEET_DVH.half),
    full: Math.min(
      share(SHEET_DVH[isShortViewport ? 'half' : 'full']),
      viewportHeight - safeTopPx - FULL_TOP_GAP_PX
    ),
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
  canMinimize = true,
}: {
  /** Detent the drag began on. */
  start: SheetSnap;
  /** Height of the sheet showing at release, in px. */
  visible: number;
  velocity: number;
  heights: SheetHeights;
  isShort: boolean;
  /** False for place sheets, whose lowest step is peek. */
  canMinimize?: boolean;
}): SheetSnap | 'close' {
  if (velocity <= -FLICK_VELOCITY) return isShort ? 'half' : 'full';

  const floor: SheetSnap = canMinimize ? 'minimized' : 'peek';
  const draggedPast = visible < heights[floor] * CLOSE_RATIO;
  const flickDown = velocity >= FLICK_VELOCITY;
  const strongDown = velocity >= STRONG_FLICK_VELOCITY;

  if (draggedPast) return 'close';

  if (start === 'minimized') {
    if (flickDown || heights.minimized - visible > GENTLE_SWIPE_PX) return 'close';
    if (visible - heights.minimized <= GENTLE_SWIPE_PX) return 'minimized';
    return visible > (heights.peek + heights.half) / 2 ? 'half' : 'peek';
  }

  if (start === 'peek') {
    const lowered = heights.peek - visible;
    if (canMinimize) {
      if (strongDown) return 'close';
      if (flickDown || lowered > GENTLE_SWIPE_PX) return 'minimized';
    } else if (flickDown) {
      return 'close';
    }
    if (-lowered > SLOW_RAISE_PX) {
      const nearFull = !isShort && visible > (heights.half + heights.full) / 2;
      return nearFull ? 'full' : 'half';
    }
    return 'peek';
  }

  if (flickDown) {
    if (visible < heights.peek) return strongDown && start === 'half' ? 'close' : floor;
    return strongDown && start === 'half' ? floor : 'peek';
  }

  const targets: SheetSnap[] = [floor, 'peek', 'half'];
  if (!isShort) targets.push('full');
  return targets.reduce((best, next) =>
    Math.abs(heights[next] - visible) < Math.abs(heights[best] - visible) ? next : best
  );
}
