import type { PaddingOptions } from 'maplibre-gl';
import type { PanelDetent } from '@/store/useMapStore';

export const V2_PANEL_WIDTH_DESKTOP = 400; // >= 1024px (SPEC.md §2.3)
export const V2_PANEL_WIDTH_TABLET = 360; // 768–1023px (SPEC.md §2.3)
export const V2_HUD_GUTTER_DESKTOP = 16;

export interface V2PanelInsetsInput {
  panelOpen: boolean;
  viewportWidth: number;
  viewportHeight: number;
  detent: PanelDetent;
}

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
  const dvh =
    effectiveDetent === 'full' ? 92 : effectiveDetent === 'half' ? 60 : 30;
  const sheetPx = Math.round((viewportHeight * dvh) / 100);

  return {
    panelInsetRightPx: 0,
    panelInsetRightCss: '0px',
    sheetInsetBottomPx: sheetPx,
    sheetInsetBottomCss: `${dvh}dvh`,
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
