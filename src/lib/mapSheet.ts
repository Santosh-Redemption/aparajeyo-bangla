import type { PanelDetent } from '@/store/useMapStore';

/** Clamps sheet detent to `'half'` when viewport height < 500px (SPEC.md §2.3). */
export function effectiveSheetDetent(
  detent: PanelDetent,
  isShortViewport: boolean
): PanelDetent {
  if (isShortViewport && detent === 'full') return 'half';
  return detent;
}

/** Returns the dvh height percentage for a given sheet detent. */
export function sheetHeightDvh(
  detent: PanelDetent,
  isShortViewport: boolean
): 30 | 60 | 92 {
  const effective = effectiveSheetDetent(detent, isShortViewport);
  if (effective === 'full') return 92;
  if (effective === 'half') return 60;
  return 30;
}

/**
 * Cycles sheet detents on handle button click/keyboard activation (WCAG 2.5.7):
 * - Normal viewport: peek → half → full → peek
 * - Short viewport (<500px): peek → half → peek
 */
export function nextSheetDetent(
  current: PanelDetent,
  isShortViewport: boolean
): PanelDetent {
  const effective = effectiveSheetDetent(current, isShortViewport);
  if (effective === 'peek') return 'half';
  if (effective === 'half') return isShortViewport ? 'peek' : 'full';
  return 'peek';
}

/** True when activating the handle button expands the sheet; false when it collapses. */
export function isSheetExpandAction(
  current: PanelDetent,
  isShortViewport: boolean
): boolean {
  const effective = effectiveSheetDetent(current, isShortViewport);
  if (effective === 'peek') return true;
  if (effective === 'half') return !isShortViewport;
  return false;
}

/**
 * Resolves the target detent (or `'close'`) after a vertical pointer drag on the handle.
 * Positive `deltaY` = dragged downward; negative `deltaY` = dragged upward.
 */
export function snapDetentFromDrag(
  current: PanelDetent,
  deltaY: number,
  isShortViewport: boolean
): PanelDetent | 'close' {
  const effective = effectiveSheetDetent(current, isShortViewport);
  const threshold = 40;

  if (deltaY < -threshold) {
    if (effective === 'peek') return 'half';
    if (effective === 'half' && !isShortViewport) return 'full';
    return effective;
  }

  if (deltaY > threshold) {
    if (effective === 'full') return 'half';
    if (effective === 'half') return 'peek';
    if (deltaY > 65) return 'close';
    return 'peek';
  }

  return effective;
}

export type EscapeAction = 'popover' | 'search' | 'panel' | 'bloom' | 'none';

/**
 * Strict Escape key priority order for Map UI v2 (SPEC.md §2.2 & Chunk 12):
 * 1. Popover / menu
 * 2. Search results
 * 3. Panel / sheet
 * 4. Active pin bloom
 * Escape never changes the lens.
 */
export function resolveEscapeAction(state: {
  hasOpenPopover: boolean;
  hasOpenSearch: boolean;
  hasOpenPanel: boolean;
  hasOpenBloom?: boolean;
}): EscapeAction {
  if (state.hasOpenPopover) return 'popover';
  if (state.hasOpenSearch) return 'search';
  if (state.hasOpenPanel) return 'panel';
  if (state.hasOpenBloom) return 'bloom';
  return 'none';
}
