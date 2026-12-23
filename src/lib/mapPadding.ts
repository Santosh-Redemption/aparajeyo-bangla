import type { PaddingOptions } from 'maplibre-gl';
import { PEEK_PX, PLACE_PEEK_DVH, SHEET_DVH } from '@/components/hud/sheetPhysics';
import type { PanelDetent } from '@/store/useMapStore';

export const V2_PANEL_WIDTH_DESKTOP = 400; // >= 1024px (SPEC.md §2.3)
export const V2_PANEL_WIDTH_TABLET = 360; // 768–1023px (SPEC.md §2.3)
export const V2_HUD_GUTTER_DESKTOP = 16;

export interface V2PanelInsetsInput {
  panelOpen: boolean;
  viewportWidth: number;
  viewportHeight: number;
  detent: PanelDetent;
  /** The panel on show is the district sheet, whose peek is a fixed height on phones. */
  districtOpen?: boolean;
  /** The drawer on show, if any. On phones a drawer keeps one height, whatever the panel's detent. */
  drawer?: V2Drawer | null;
}

/** News stories and alerts open a tall drawer, developing events a short one (`drawerShell.ts`). */
export type V2Drawer = 'tall' | 'short';

/** Phones: share of the height each drawer covers, and where the HUD rows above it end. */
const V2_PHONE_DRAWER: Record<V2Drawer, { dvh: number; top: number }> = {
  tall: { dvh: 78, top: 108 },
  // The event's day filter hangs under the banner
  short: { dvh: 68, top: 182 },
};
/** Room a pin needs between the HUD above and the drawer below. */
const V2_PHONE_PIN_ROOM = 36;

export interface V2PanelInsets {
  /** Right inset in pixels occupied by the desktop/tablet panel (0 on mobile or when closed). */
  panelInsetRightPx: number;
  /** CSS value for `--panel-inset-right` (e.g. `'416px'` or `'0px'`). */
  panelInsetRightCss: string;
  /** Bottom inset in pixels occupied by the mobile sheet (0 on desktop or when closed). */
  sheetInsetBottomPx: number;
  /** CSS value for `--sheet-inset-bottom` (e.g. `'30dvh'` or `'0px'`). */
  sheetInsetBottomCss: string;
}

/**
 * Computes CSS insets (`--panel-inset-right`, `--sheet-inset-bottom`) and pixel equivalents
 * matching SPEC.md §2.3 responsive breakpoints.
 */
export function computeV2PanelInsets({
  panelOpen,
  viewportWidth,
  viewportHeight,
  detent,
  districtOpen,
}: V2PanelInsetsInput): V2PanelInsets {
  if (!panelOpen) {
    return {
      panelInsetRightPx: 0,
      panelInsetRightCss: '0px',
      sheetInsetBottomPx: 0,
      sheetInsetBottomCss: '0px',
    };
  }

  if (viewportWidth >= 768) {
    const panelWidth =
      viewportWidth >= 1024 ? V2_PANEL_WIDTH_DESKTOP : V2_PANEL_WIDTH_TABLET;
    const insetRight = panelWidth + V2_HUD_GUTTER_DESKTOP;
    return {
      panelInsetRightPx: insetRight,
      panelInsetRightCss: `${insetRight}px`,
      sheetInsetBottomPx: 0,
      sheetInsetBottomCss: '0px',
    };
  }

  // Mobile (<768px): bottom sheet detents (capped at half when height < 500px)
  const effectiveDetent: PanelDetent =
    viewportHeight < 500 && detent === 'full' ? 'half' : detent;
  const fixed = effectiveDetent === 'peek' && districtOpen;
  const dvh = effectiveDetent === 'peek' ? PLACE_PEEK_DVH : SHEET_DVH[effectiveDetent];
  const sheetPx = fixed ? PEEK_PX : Math.round((viewportHeight * dvh) / 100);

  return {
    panelInsetRightPx: 0,
    panelInsetRightCss: '0px',
    sheetInsetBottomPx: sheetPx,
    sheetInsetBottomCss: fixed ? `${PEEK_PX}px` : `${dvh}dvh`,
  };
}

/**
 * Computes MapLibre camera padding for Map UI v2 so `flyTo` and `fitBounds`
 * centre targets inside the unobstructed visible canvas area.
 */
export function computeV2MapPadding(input: V2PanelInsetsInput): PaddingOptions {
  const { viewportWidth, viewportHeight } = input;
  const insets = computeV2PanelInsets(input);

  if (viewportWidth >= 768) {
    const maxRight = Math.max(40, Math.floor(viewportWidth * 0.55));
    const right =
      insets.panelInsetRightPx > 0
        ? Math.min(insets.panelInsetRightPx + 24, maxRight)
        : 76;

    return {
      top: 76,
      bottom: 76,
      left: 40,
      right,
    };
  }

  if (input.panelOpen && input.drawer) {
    const { dvh, top } = V2_PHONE_DRAWER[input.drawer];
    const bottom = Math.round((viewportHeight * dvh) / 100);
    return {
      top: Math.max(0, Math.min(top, viewportHeight - bottom - V2_PHONE_PIN_ROOM)),
      bottom,
      left: 24,
      right: 24,
    };
  }

  const maxBottom = Math.max(76, Math.floor(viewportHeight * 0.65));
  const bottom =
    insets.sheetInsetBottomPx > 0
      ? Math.min(insets.sheetInsetBottomPx + 16, maxBottom)
      : 84;

  return {
    top: 72,
    bottom,
    left: 24,
    right: 68,
  };
}

/** The store fields that decide which panel or drawer covers the map. */
export interface V2PanelCameraState {
  panel: { open: boolean; detent: PanelDetent; minimized?: boolean };
  selectedDistrictCode: string | null;
  selectedFoodPinId: string | null;
  selectedTravelPinId: string | null;
  selectedNewsPinId: string | null;
  selectedAlertId: string | null;
  activeDevelopingEventId: string | null;
}

export interface V2PanelCamera {
  /** The district panel is the one on show (minimized or not), not a place, story, alert or event. */
  districtOpen: boolean;
  /** A panel or drawer covers part of the map. A minimized district panel does not count. */
  panelOpen: boolean;
  detent: PanelDetent;
  drawer: V2Drawer | null;
}

/**
 * Resolves what covers the map, so the HUD's padding and the district camera moves aim at the same
 * padding and the HUD has nothing left to correct after a fly or fit.
 */
export function resolveV2PanelCamera(state: V2PanelCameraState): V2PanelCamera {
  const placeOpen = state.selectedFoodPinId !== null || state.selectedTravelPinId !== null;
  const drawer: V2Drawer | null =
    state.selectedNewsPinId !== null || state.selectedAlertId !== null
      ? 'tall'
      : state.activeDevelopingEventId !== null
        ? 'short'
        : null;
  const drawerOpen = drawer !== null;
  const districtOpen =
    state.panel.open && state.selectedDistrictCode !== null && !placeOpen && !drawerOpen;
  return {
    districtOpen,
    panelOpen: placeOpen || drawerOpen || (districtOpen && !state.panel.minimized),
    detent: drawerOpen ? 'full' : state.panel.detent,
    drawer,
  };
}

/** The part of the MapLibre map that `followMapPadding` uses. */
export interface PaddingMap {
  isMoving: () => boolean;
  getPadding: () => PaddingOptions;
  setPadding: (padding: PaddingOptions) => unknown;
  easeTo: (options: { padding: PaddingOptions; duration: number }) => unknown;
  on: (type: 'moveend', listener: () => void) => unknown;
  off: (type: 'moveend', listener: () => void) => unknown;
}

const PADDING_SIDES = ['top', 'bottom', 'left', 'right'] as const;
const PADDING_EASE_MS = 200;

/**
 * Brings the map's padding to `padding` without cutting off a camera move.
 *
 * In maplibre-gl 6.19.0 `setPadding` is a `jumpTo`, and both it and `easeTo` end the move in
 * progress. So while the map moves this waits for `moveend`, then corrects only what differs: a fly
 * or fit that already carried this padding needs nothing more. Returns a cleanup function.
 */
export function followMapPadding(
  map: PaddingMap,
  padding: PaddingOptions,
  { animate, reducedMotion }: { animate: boolean; reducedMotion: boolean }
): () => void {
  let frame: number | null = null;

  const settle = (eased: boolean) => {
    try {
      if (map.isMoving()) return;
      const current = map.getPadding();
      if (PADDING_SIDES.every((side) => Math.abs((current[side] ?? 0) - (padding[side] ?? 0)) < 1)) {
        return;
      }
      if (eased && !reducedMotion) {
        map.easeTo({ padding, duration: PADDING_EASE_MS });
      } else {
        map.setPadding(padding);
      }
    } catch {
      // Ignore if map instance is tearing down
    }
  };

  // `moveend` also fires for a move that a new one is replacing, before the new one starts. Look a
  // frame later, when the new move is running and can be left alone.
  const onMoveEnd = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      settle(true);
    });
  };

  map.on('moveend', onMoveEnd);
  settle(animate);

  return () => {
    map.off('moveend', onMoveEnd);
    if (frame !== null) cancelAnimationFrame(frame);
  };
}
