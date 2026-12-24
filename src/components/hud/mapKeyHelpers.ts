import { getDataStatus, type DataSourceStatus } from '@/config/dataStatus';
import {
  MAP_REGISTRY,
  getActiveKeyEntries,
  type MapRegistryEntry,
} from '@/features/map/registry';
import type { MapLens, MapOverlays } from '@/store/useMapStore';

export const MAP_KEY_DRAWER_WIDTH_PX = 240;
export const MAP_KEY_RAIL_GAP_PX = 12;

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
 * Left offset (px) for the `MapControls` rail so it clears the Option C drawer
 * on `>= 768px` viewports when an active map key is expanded.
 */
export function computeLeftRailOffsetPx({
  isMobile,
  hasKey,
  drawerExpanded,
  gutterPx,
}: LeftRailOffsetInput): number {
  if (!isMobile && hasKey && drawerExpanded) {
    return gutterPx + MAP_KEY_DRAWER_WIDTH_PX + MAP_KEY_RAIL_GAP_PX;
  }
  return gutterPx;
}
