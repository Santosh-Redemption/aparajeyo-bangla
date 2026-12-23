import type { PaddingOptions } from 'maplibre-gl';
import { SHEET_DVH } from '@/components/hud/sheetPhysics';
import {
  computeV2MapPadding as basePadding,
  computeV2PanelInsets as baseInsets,
  type V2PanelInsets,
  type V2PanelInsetsInput,
} from '@/lib/mapPadding';

/**
 * The shared camera maths with the phone sheet's half detent at its real height. Everything else
 * comes straight from `@/lib/mapPadding`.
 */
function halfSheetPx(input: V2PanelInsetsInput): number | null {
  const short = input.viewportHeight < 500;
  const isHalf = input.detent === 'half' || (short && input.detent === 'full');
  if (!input.panelOpen || input.drawer || input.viewportWidth >= 768 || !isHalf) return null;
  return Math.round((input.viewportHeight * SHEET_DVH.half) / 100);
}

export function computeV2PanelInsets(input: V2PanelInsetsInput): V2PanelInsets {
  const insets = baseInsets(input);
  const sheetPx = halfSheetPx(input);
  return sheetPx === null
    ? insets
    : { ...insets, sheetInsetBottomPx: sheetPx, sheetInsetBottomCss: `${SHEET_DVH.half}dvh` };
}

export function computeV2MapPadding(input: V2PanelInsetsInput): PaddingOptions {
  const padding = basePadding(input);
  const sheetPx = halfSheetPx(input);
  return sheetPx === null ? padding : { ...padding, bottom: sheetPx + 16 };
}
