/** Pure snap and velocity rules for the mobile bottom sheet. */

export type SheetSnap = 'minimized' | 'peek' | 'half' | 'full';

/** Share of the viewport height the tall detents cover, in dvh. */
export const SHEET_DVH = { half: 50, full: 92 } as const;
/** District sheet: the name row alone, and with the tab bar under it. Content-fitted, in px. */
export const MINIMIZED_PX = 70;
export const PEEK_PX = 132;
/** Tall-header sheets have no minimized step, so their peek stays proportional. */
export const TALL_PEEK_DVH = 30;
/**
 * A place peek is floored so its header and action row (281px with a two-line name) stay above the
 * fold. The dvh cap holds that floor under `half` on very short screens.
 */
const PLACE_PEEK_MIN_PX = 284;
const PLACE_PEEK_MAX_DVH = 45;
export const PLACE_PEEK_CSS = `max(${TALL_PEEK_DVH}dvh, min(${PLACE_PEEK_MIN_PX}px, ${PLACE_PEEK_MAX_DVH}dvh))`;

/** `PLACE_PEEK_CSS` in px, without the safe area. */
export function placePeekPx(viewportHeight: number): number {
  const share = (dvh: number) => Math.round((viewportHeight * dvh) / 100);
  return Math.max(share(TALL_PEEK_DVH), Math.min(PLACE_PEEK_MIN_PX, share(PLACE_PEEK_MAX_DVH)));
}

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

/** `district` is sized to its header, `place` keeps its action row, `story` is every other sheet. */
export type SheetKind = 'district' | 'place' | 'story';

/** CSS height of a detent. */
export function sheetSnapCss(detent: SheetSnap, kind: SheetKind = 'district'): string {
  const fixed = (px: number) => `calc(${px}px + env(safe-area-inset-bottom, 0px))`;
  if (detent === 'minimized') return fixed(MINIMIZED_PX);
  if (detent === 'peek') {
    if (kind === 'district') return fixed(PEEK_PX);
    if (kind === 'story') return `${TALL_PEEK_DVH}dvh`;
    return `calc(${PLACE_PEEK_CSS} + env(safe-area-inset-bottom, 0px))`;
  }
  return `${SHEET_DVH[detent]}dvh`;
}

export function sheetSnapHeights(
  viewportHeight: number,
  safeTopPx = 0,
  safeBottomPx = 0,
  kind: SheetKind = 'district'
): SheetHeights {
  const share = (dvh: number) => Math.round((viewportHeight * dvh) / 100);
  const peek = {
    district: PEEK_PX + safeBottomPx,
    place: placePeekPx(viewportHeight) + safeBottomPx,
    story: share(TALL_PEEK_DVH),
  }[kind];
  return {
    minimized: MINIMIZED_PX + safeBottomPx,
    peek,
    half: share(SHEET_DVH.half),
    full: Math.min(share(SHEET_DVH.full), viewportHeight - safeTopPx - FULL_TOP_GAP_PX),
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
  canMinimize = true,
}: {
  /** Detent the drag began on. */
  start: SheetSnap;
  /** Height of the sheet showing at release, in px. */
  visible: number;
  velocity: number;
  heights: SheetHeights;
  /** False for place sheets, whose lowest step is peek. */
  canMinimize?: boolean;
}): SheetSnap | 'close' {
  if (velocity <= -FLICK_VELOCITY) return 'full';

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
      const nearFull = visible > (heights.half + heights.full) / 2;
      return nearFull ? 'full' : 'half';
    }
    return 'peek';
  }

  if (flickDown) {
    if (visible < heights.peek) return strongDown && start === 'half' ? 'close' : floor;
    return strongDown && start === 'half' ? floor : 'peek';
  }

  const targets: SheetSnap[] = [floor, 'peek', 'half', 'full'];
  return targets.reduce((best, next) =>
    Math.abs(heights[next] - visible) < Math.abs(heights[best] - visible) ? next : best
  );
}

/** Under this the HUD takes its short-screen layout: a phone held sideways. */
export const SHORT_SCREEN_PX = 500;

export interface ViewportState {
  width: number;
  height: number;
  /** The height without the on-screen keyboard, as far as it is known. */
  restingHeight: number;
  isShort: boolean;
}

/**
 * With `interactiveWidget: 'resizes-content'` the keyboard shrinks the window. Height lost while a
 * text box has focus and the width holds is the keyboard, not a sideways phone.
 */
export function resolveViewport(
  previous: ViewportState | null,
  { width, height }: { width: number; height: number },
  textFocused: boolean
): ViewportState {
  const keyboardMayBeOpen =
    textFocused && previous?.width === width && height < previous.restingHeight;
  const restingHeight = keyboardMayBeOpen ? previous.restingHeight : height;
  // A screen narrower than it is tall was never sideways, even if it loaded with the keyboard up
  const isShort =
    restingHeight < SHORT_SCREEN_PX && !(textFocused && width < restingHeight);
  return { width, height, restingHeight, isShort };
}
