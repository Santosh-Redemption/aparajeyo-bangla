import { getDataStatus } from '@/config/dataStatus';
import { sectionForLens, useMapStore } from '@/store/useMapStore';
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
  if (selection.kind === 'travel_place') return `travel:${selection.id}`;
  return `story:${selection.id}`;
}

/** Applies parsed v2 URL state into `useMapStore` without touching theme or language. */
export function applyParsedV2UrlToStore(parsed: ParsedV2UrlState): void {
  useMapStore.setState((state) => {
    const rawAlerts =
      parsed.alertsOn ?? (parsed.weatherOn ? false : state.overlays.alerts);
    const rawWeather = parsed.weatherOn ?? Boolean(state.overlays.weather);
    const alerts = parsed.lens !== 'map' ? false : rawAlerts;
    const weather = parsed.lens !== 'map' || alerts ? false : rawWeather;
    const overlays = { ...state.overlays, alerts, weather };
    const isPlace = parsed.selection?.kind === 'place';
    const isTravelPlace = parsed.selection?.kind === 'travel_place';

    return {
      lens: parsed.lens,
      overlays,
      weatherMetric: parsed.weatherMetric,
      weatherHour: parsed.weatherHour,
      selection: parsed.selection,
      panel: {
        open: parsed.panelOpen,
        section: parsed.panelSection ?? sectionForLens(parsed.lens),
        detent: parsed.panelOpen ? state.panel.detent : 'peek',
        source: parsed.panelOpen ? 'url' : undefined,
      },
      selectedDistrictCode: parsed.selectedDistrictCode,
      selectedDistrictPcode: parsed.selectedDistrictPcode,
      selectedFoodPinId: isPlace ? parsed.selectedFoodPinId : null,
      foodFlyToCoordinates: null,
      selectedTravelPinId: isTravelPlace ? parsed.selectedTravelPinId : null,
      travelFlyToCoordinates: null,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      foodCategories: parsed.foodCategories,
      foodHasVideoOnly: parsed.foodHasVideoOnly,
      foodDistrictPcode: parsed.foodDistrictPcode,
      foodSort: parsed.foodSort,
      isFoodListOpen: parsed.foodSort !== 'default' && !isPlace,
      travelCategories: parsed.travelCategories,
      travelSeasons: parsed.travelSeasons,
      travelHasVideoOnly: parsed.travelHasVideoOnly,
      travelShowNewsAlerts: parsed.travelShowNewsAlerts,
      travelDistrictPcode: parsed.travelDistrictPcode,
      travelSort: parsed.travelSort,
      isTravelListOpen: parsed.travelSort !== 'default' && !isTravelPlace,
    };
  });

  if (parsed.camera) {
    lastKnownCamera = {
      lng: parsed.camera.center[0],
      lat: parsed.camera.center[1],
      zoom: parsed.camera.zoom ?? 12,
    };
  } else {
    lastKnownCamera = null;
  }
}

/** Hydrates v2 state directly from `window.location.search` before first HUD paint. */
export function hydrateV2FromLocation(): UrlCameraState | null {
  if (typeof window === 'undefined') return null;
  const parsed = parseV2UrlState(window.location.search, {
    alertsStatus: getDataStatus('alerts', undefined, window.location.search),
  });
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
      foodSort: s.foodSort,
      travelCategories: s.travelCategories,
      travelSeasons: s.travelSeasons,
      travelHasVideoOnly: s.travelHasVideoOnly,
      travelShowNewsAlerts: s.travelShowNewsAlerts,
      travelDistrictPcode: s.travelDistrictPcode,
      travelSort: s.travelSort,
      alertsOn: s.overlays.alerts,
      weatherOn: Boolean(s.overlays.weather),
      weatherMetric: s.weatherMetric,
      weatherHour: s.weatherHour,
      developingEventId: s.activeDevelopingEventId,
      developingEventDate: s.selectedEventBstDate,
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
