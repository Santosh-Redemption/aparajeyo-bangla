import { sectionForLens, deriveActiveLayers, useMapStore } from '@/store/useMapStore';
import {
  parseV2UrlState,
  serializeV2UrlSearch,
  type ParsedV2UrlState,
  type UrlCameraState,
} from './mapUrlState';

export const AB_PANEL_HISTORY_KEY = 'abNav';
export const AB_PANEL_HISTORY_VALUE = 'panel';

let isApplyingHistoryPop = false;
let lastKnownCamera: { lng: number; lat: number; zoom: number } | null = null;

export function isApplyingV2Popstate(): boolean {
  return isApplyingHistoryPop;
}

export function setV2TrackedCamera(
  cam: { lng: number; lat: number; zoom: number } | null
): void {
  lastKnownCamera = cam;
}

export function getV2TrackedCamera(): {
  lng: number;
  lat: number;
  zoom: number;
} | null {
  return lastKnownCamera;
}

/** Unique string key for the currently open selection (null when panel is closed). */
export function getSelectionKey(
  panelOpen: boolean,
  selection: ReturnType<typeof useMapStore.getState>['selection']
): string | null {
  if (!panelOpen || !selection) return null;
  if (selection.kind === 'district') return `district:${selection.slug}`;
  if (selection.kind === 'place') return `place:${selection.id}`;
  return `story:${selection.id}`;
}

/** Applies parsed v2 URL state into `useMapStore` without touching theme or language. */
export function applyParsedV2UrlToStore(parsed: ParsedV2UrlState): void {
  useMapStore.setState((state) => {
    const alerts = parsed.alertsOn ?? state.overlays.alerts;
    const overlays = { ...state.overlays, alerts };
    const activeLayers = deriveActiveLayers(parsed.lens, overlays);
    const isDistrict = parsed.selection?.kind === 'district';
    const isStory = parsed.selection?.kind === 'story';
    const isPlace = parsed.selection?.kind === 'place';

    let drawerActiveTab = state.drawerActiveTab;
    if (parsed.panelSection === 'alerts') drawerActiveTab = 'priority';
    else if (parsed.panelSection === 'news') drawerActiveTab = 'news';
    else if (parsed.panelSection === 'overview') drawerActiveTab = 'info';

    return {
      lens: parsed.lens,
      overlays,
      activeLayers,
      selection: parsed.selection,
      panel: {
        open: parsed.panelOpen,
        section: parsed.panelSection ?? sectionForLens(parsed.lens),
        detent: parsed.panelOpen ? state.panel.detent : 'peek',
        source: parsed.panelOpen ? 'url' : undefined,
      },
      selectedDistrictCode: parsed.selectedDistrictCode,
      selectedDistrictPcode: parsed.selectedDistrictPcode,
      isDrawerOpen: parsed.panelOpen && (isDistrict || (isStory && Boolean(parsed.selectedDistrictCode))),
      drawerActiveTab,
      selectedFoodPinId: isPlace ? parsed.selectedFoodPinId : null,
      foodFlyToCoordinates: null,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      foodCategories: parsed.foodCategories,
      foodHasVideoOnly: parsed.foodHasVideoOnly,
      foodDistrictPcode: parsed.foodDistrictPcode,
      foodSort: parsed.foodSort,
      isFoodListOpen: parsed.foodSort !== 'default' && !isPlace,
    };
  });

  if (parsed.camera) {
    lastKnownCamera = {
      lng: parsed.camera.center[0],
      lat: parsed.camera.center[1],
      zoom: parsed.camera.zoom ?? 12,
    };
  }
}

/** Hydrates v2 state directly from `window.location.search` before first HUD paint. */
export function hydrateV2FromLocation(): UrlCameraState | null {
  if (typeof window === 'undefined') return null;
  const parsed = parseV2UrlState(window.location.search);
  applyParsedV2UrlToStore(parsed);
  return parsed.camera;
}

/** Returns true when current history entry was pushed by opening a panel selection. */
export function hasPushedPanelHistoryEntry(): boolean {
  if (typeof window === 'undefined') return false;
  const st = window.history.state as Record<string, unknown> | null;
  return Boolean(st && st[AB_PANEL_HISTORY_KEY] === AB_PANEL_HISTORY_VALUE);
}

/** Builds a clean relative URL path + query reflecting the current v2 store. */
export function buildCurrentV2RelativeUrl(
  cameraOverride?: { lng: number; lat: number; zoom: number } | null
): string {
  if (typeof window === 'undefined') return '/';
  const s = useMapStore.getState();
  const search = serializeV2UrlSearch(
    {
      lens: s.lens,
      selection: s.selection,
      panel: { open: s.panel.open, section: s.panel.section },
      selectedDistrictCode: s.selectedDistrictCode,
      foodCategories: s.foodCategories,
      foodHasVideoOnly: s.foodHasVideoOnly,
      foodDistrictPcode: s.foodDistrictPcode,
    },
    window.location.search,
    cameraOverride !== undefined ? cameraOverride : lastKnownCamera
  );
  return `${window.location.pathname}${search}`;
}

/**
 * Unified UI close handler for MapPanel, DistrictPanelV2, PlacePanelV2 and Escape:
 * pops our pushed history entry via `history.back()` if it is current, otherwise
 * closes the panel in the store directly (so we never leave the site).
 */
export function requestCloseV2Panel(): void {
  if (typeof window !== 'undefined' && hasPushedPanelHistoryEntry()) {
    window.history.back();
    return;
  }
  useMapStore.getState().closePanel();
}

/** Runs `fn` while marking popstate in progress so the store subscriber does not rewrite history. */
export function runWithPopstateLock(fn: () => void): void {
  isApplyingHistoryPop = true;
  try {
    fn();
  } finally {
    isApplyingHistoryPop = false;
  }
}
