import { getDataStatus, type DataSourceStatus } from '@/config/dataStatus';
import {
  MAP_REGISTRY,
  getActiveKeyEntries,
  type MapRegistryEntry,
} from '@/features/map/registry';
import type { MapLens, MapOverlays } from '@/store/useMapStore';

export const MAP_KEY_DRAWER_WIDTH_PX = 240;
export const MAP_KEY_RAIL_GAP_PX = 12;
export const MAP_KEY_MAX_HEIGHT_RATIO = 0.25;
export const MAP_KEY_MIN_HEIGHT_PX = 160;
export const MAP_KEY_COMPACT_MIN_HEIGHT_PX = 88;
export const MAP_KEY_COLLAPSED_HEIGHT_PX = 44;
export const MAP_KEY_CONTROLS_GAP_PX = 12;
export const MAP_KEY_BOTTOM_STACK_GAP_PX = 12;

export const MAP_CONTROLS_FULL_HEIGHT_PX = 204;
export const MAP_CONTROLS_COMPACT_HEIGHT_PX = 132;
export const PHONE_CONTROLS_FULL_HEIGHT_PX = 198;
export const PHONE_CONTROLS_COMPACT_HEIGHT_PX = 122;
export const DEVELOPING_TRIGGER_SLOT_DESKTOP_PX = 52;
export const DEVELOPING_TRIGGER_SLOT_MOBILE_PX = 44;

export function computeLeftRailHeights({
  isMobile,
  hasDevelopingEvents,
}: {
  isMobile: boolean;
  hasDevelopingEvents: boolean;
}): { fullHeightPx: number; compactHeightPx: number } {
  const baseFull = isMobile ? PHONE_CONTROLS_FULL_HEIGHT_PX : MAP_CONTROLS_FULL_HEIGHT_PX;
  const baseCompact = isMobile ? PHONE_CONTROLS_COMPACT_HEIGHT_PX : MAP_CONTROLS_COMPACT_HEIGHT_PX;
  const extra = hasDevelopingEvents
    ? isMobile
      ? DEVELOPING_TRIGGER_SLOT_MOBILE_PX
      : DEVELOPING_TRIGGER_SLOT_DESKTOP_PX
    : 0;
  return {
    fullHeightPx: baseFull + extra,
    compactHeightPx: baseCompact + extra,
  };
}

export interface ActiveMapKeyContext {
  lens: MapLens;
  overlays: MapOverlays;
  alertsStatus?: DataSourceStatus;
  newsStatus?: DataSourceStatus;
}

/**
 * Returns true when at least one active lens or overlay requires a map key block.
 * Mirrors the rendering condition of `MapKeyV2`.
 */
export function hasActiveMapKey(
  ctx: ActiveMapKeyContext,
  entries: readonly MapRegistryEntry[] = MAP_REGISTRY
): boolean {
  const activeKeys = getActiveKeyEntries(
    {
      lens: ctx.lens,
      overlays: ctx.overlays,
      alertsStatus: ctx.alertsStatus,
    },
    entries
  );
  if (activeKeys.length > 0) return true;
  const newsStatus = ctx.newsStatus ?? getDataStatus('news');
  return ctx.lens === 'news' && newsStatus !== 'hidden';
}

export interface LeftRailOffsetInput {
  isMobile: boolean;
  hasKey: boolean;
  drawerExpanded: boolean;
  gutterPx: number;
}

/**
 * Left offset (px) for the `MapControls` rail. The lower-left 1/4 Map Key drawer
 * keeps controls anchored on the left edge (nudging them vertically instead).
 */
export function computeLeftRailOffsetPx({ gutterPx }: LeftRailOffsetInput): number {
  return gutterPx;
}

/**
 * Left offset (px) for desktop ranked Food/Travel lists so they clear the
 * expanded lower-left Map Key drawer when visible and sit beside MapControls otherwise.
 */
export function computeRankedListLeftPx({
  isMobile,
  hasKey,
  drawerExpanded,
  gutterPx,
}: LeftRailOffsetInput): number {
  if (!isMobile && hasKey && drawerExpanded) {
    return gutterPx + MAP_KEY_DRAWER_WIDTH_PX + MAP_KEY_RAIL_GAP_PX;
  }
  return gutterPx + 56;
}

export interface BottomLeftMapKeyFitInput {
  isMobile: boolean;
  viewportWidth: number;
  panelInsetRightPx: number;
  gutterPx: number;
  dockWidthPx: number;
}

/**
 * Returns true when the expanded bottom-left desktop Map Key (240px wide) fits
 * beside the centered `LensDock` overlay buttons without overlapping them.
 * When false, the Map Key hides from the canvas and moves into `LayersMenu`.
 */
export function canShowBottomLeftMapKey({
  isMobile,
  viewportWidth,
  panelInsetRightPx,
  gutterPx,
  dockWidthPx,
}: BottomLeftMapKeyFitInput): boolean {
  if (isMobile) return false;
  const canvasWidthPx = Math.max(0, viewportWidth - panelInsetRightPx);
  const dockLeftPx = (canvasWidthPx - dockWidthPx) / 2;
  const keyRightClearancePx =
    gutterPx + MAP_KEY_DRAWER_WIDTH_PX + MAP_KEY_BOTTOM_STACK_GAP_PX;
  return dockLeftPx >= keyRightClearancePx;
}

export interface AutoFoldScrubberInput {
  hasBottomLeftKey: boolean;
  viewportWidth: number;
  panelInsetRightPx: number;
  gutterPx: number;
  expandedBarWidthPx: number;
  barHorizontalInsetPx?: number;
}

/**
 * Returns true when the expanded desktop time scrubber would either overflow its
 * available horizontal space or collide with the bottom-left Map Key, so the
 * scrubber auto-folds into a compact centered pill.
 */
export function shouldAutoFoldDesktopScrubber({
  hasBottomLeftKey,
  viewportWidth,
  panelInsetRightPx,
  gutterPx,
  expandedBarWidthPx,
  barHorizontalInsetPx = gutterPx,
}: AutoFoldScrubberInput): boolean {
  const canvasWidthPx = Math.max(0, viewportWidth - panelInsetRightPx);
  const availableBarWidthPx = canvasWidthPx - 2 * barHorizontalInsetPx;
  if (availableBarWidthPx < expandedBarWidthPx) return true;
  if (!hasBottomLeftKey) return false;
  const barLeftPx = (canvasWidthPx - expandedBarWidthPx) / 2;
  const keyRightClearancePx =
    gutterPx + MAP_KEY_DRAWER_WIDTH_PX + MAP_KEY_BOTTOM_STACK_GAP_PX;
  return barLeftPx < keyRightClearancePx;
}

/**
 * Maximum height (px) for the expanded lower-left desktop Map Key (~25% of viewport height),
 * optionally clamped to `maxAvailableHeightPx` on short screens so controls never overlap it.
 */
export function computeMapKeyMaxHeightPx(
  viewportHeight: number,
  maxAvailableHeightPx?: number
): number {
  const base = Math.max(
    MAP_KEY_MIN_HEIGHT_PX,
    Math.round(viewportHeight * MAP_KEY_MAX_HEIGHT_RATIO)
  );
  if (maxAvailableHeightPx !== undefined) {
    return Math.max(
      MAP_KEY_COMPACT_MIN_HEIGHT_PX,
      Math.min(base, Math.floor(maxAvailableHeightPx))
    );
  }
  return base;
}

export interface DesktopControlsTopInput {
  viewportHeight: number;
  topClearancePx: number;
  keyBottomPx: number;
  keyHeightPx: number;
  controlsHeightPx: number;
}

/**
 * Top offset (px) for the left-edge `MapControls` rail when nudged cleanly above
 * the expanded lower-left desktop Map Key drawer.
 */
export function computeDesktopControlsTopPx({
  viewportHeight,
  topClearancePx,
  keyBottomPx,
  keyHeightPx,
  controlsHeightPx,
}: DesktopControlsTopInput): number {
  return Math.max(
    topClearancePx,
    viewportHeight -
      keyBottomPx -
      keyHeightPx -
      MAP_KEY_CONTROLS_GAP_PX -
      controlsHeightPx
  );
}
