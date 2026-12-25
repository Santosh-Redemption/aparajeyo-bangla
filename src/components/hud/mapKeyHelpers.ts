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
export const MAP_KEY_COLLAPSED_HEIGHT_PX = 44;
export const MAP_KEY_CONTROLS_GAP_PX = 12;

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
 * Maximum height (px) for the expanded lower-left desktop Map Key (~25% of viewport height).
 */
export function computeMapKeyMaxHeightPx(viewportHeight: number): number {
  return Math.max(
    MAP_KEY_MIN_HEIGHT_PX,
    Math.round(viewportHeight * MAP_KEY_MAX_HEIGHT_RATIO)
  );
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
