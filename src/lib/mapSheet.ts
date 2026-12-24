import type { PanelDetent } from '@/store/useMapStore';

/** Returns the dvh height percentage for a given sheet detent. */
export function sheetHeightDvh(detent: PanelDetent): 30 | 50 | 92 {
  if (detent === 'full') return 92;
  if (detent === 'half') return 50;
  return 30;
}

/**
 * Cycles sheet detents on handle button click/keyboard activation (WCAG 2.5.7):
 * peek → half → full → peek. Short screens too: half there is too small to read in.
 */
export function nextSheetDetent(current: PanelDetent): PanelDetent {
  if (current === 'peek') return 'half';
  if (current === 'half') return 'full';
  return 'peek';
}

/** True when activating the handle button expands the sheet; false when it collapses. */
export function isSheetExpandAction(current: PanelDetent): boolean {
  return current !== 'full';
}

/**
 * Resolves the target detent (or `'close'`) after a vertical pointer drag on the handle.
 * Positive `deltaY` = dragged downward; negative `deltaY` = dragged upward.
 */
export function snapDetentFromDrag(current: PanelDetent, deltaY: number): PanelDetent | 'close' {
  const threshold = 40;

  if (deltaY < -threshold) {
    if (current === 'peek') return 'half';
    return 'full';
  }

  if (deltaY > threshold) {
    if (current === 'full') return 'half';
    if (current === 'half') return 'peek';
    if (deltaY > 65) return 'close';
    return 'peek';
  }

  return current;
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
