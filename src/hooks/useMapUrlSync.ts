'use client';

import { useEffect, useRef } from 'react';
import { useMapInstance } from '@/components/map/MapContext';
import { getDataStatus, type DataSourceStatus } from '@/config/dataStatus';
import {
  AB_PANEL_HISTORY_KEY,
  getSelectionKey,
  getV2TrackedCamera,
  applyParsedV2UrlToStore,
  isApplyingV2Popstate,
  runWithPopstateLock,
  setV2TrackedCamera,
} from '@/lib/mapHistory';
import { overlayHistory, pushPanelEntry, settleHistoryAfterOverlayPop } from '@/lib/overlayHistory';
import {
  parseV2UrlState,
  serializeV2UrlSearch,
  type ParsedV2UrlState,
  type UrlCameraState,
} from '@/lib/mapUrlState';
import {
  resolvePopstateRestoreCamera,
  restoreCameraOnPopstate,
} from '@/lib/moveCamera';
import { useMapStore, type MapState } from '@/store/useMapStore';

const VIEWPORT_SYNC_DEBOUNCE_MS = 500;

/** Event data for camera moves a button makes for the user, so the view they chose reaches the URL. */
export const USER_MOVE = { userMove: true };

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Applies Contract v2.2 News & Official Alerts URL fields (`newsDate`, `newsScrubberMinute`,
 * `selectedNewsPinId`, `selectedAlertId`) on top of `applyParsedV2UrlToStore`.
 */
export function applyV2NewsAndAlertsUrlState(
  parsed: ParsedV2UrlState,
  options?: { alertsStatus?: DataSourceStatus }
): void {
  const store = useMapStore.getState();
  if (parsed.developingEventId) {
    store.enterDevelopingEvent(parsed.developingEventId, parsed.developingEventDate);
    return;
  }

  if (store.activeDevelopingEventId !== null) {
    store.exitDevelopingEvent();
  }

  const alertsHidden =
    options?.alertsStatus !== undefined
      ? options.alertsStatus === 'hidden'
      : typeof window !== 'undefined' &&
        getDataStatus('alerts', undefined, window.location.search) === 'hidden';

  useMapStore.setState((state) => {
    const patch: Partial<MapState> = {};

    if (parsed.newsDate) {
      patch.newsDate = parsed.newsDate;
      if (parsed.newsDate !== state.newsDate) {
        patch.newsDaySlice = null;
        patch.travelNewsAlertsSlice = null;
        patch.newsNationalClusters = [];
        patch.newsColocatedFilterIds = null;
        patch.newsColocatedTravelOnly = false;
        patch.newsColocatedCategory = 'all';
        patch.newsColocatedLabel = null;
        patch.newsColocatedScopeKind = null;
      }
    }
    if (parsed.newsScrubberMinute !== null) {
      patch.newsScrubberMinute = parsed.newsScrubberMinute;
    } else if (parsed.lens === 'news') {
      patch.newsScrubberMinute = null;
    }

    if (parsed.selectedNewsPinId) {
      patch.lens = parsed.lens === 'travel' ? 'travel' : 'news';
      patch.overlays = { ...state.overlays, alerts: false };
      patch.selection = { kind: 'story', id: parsed.selectedNewsPinId };
      patch.selectedNewsPinId = parsed.selectedNewsPinId;
      patch.panel = { ...state.panel, open: false, detent: 'peek' };
      patch.selectedFoodPinId = null;
      patch.foodFlyToCoordinates = null;
      patch.selectedTravelPinId = null;
      patch.travelFlyToCoordinates = null;
      patch.selectedAlertId = null;
      patch.alertFlyToCoordinates = null;
    } else if (parsed.selectedAlertId && !alertsHidden) {
      patch.lens = 'map';
      patch.selectedAlertId = parsed.selectedAlertId;
      patch.panel = { ...state.panel, open: false, detent: 'peek' };
      patch.selectedFoodPinId = null;
      patch.foodFlyToCoordinates = null;
      patch.selectedTravelPinId = null;
      patch.travelFlyToCoordinates = null;
      patch.selectedNewsPinId = null;
      patch.newsFlyToCoordinates = null;
      patch.selection = null;
      patch.overlays = { ...state.overlays, alerts: true, weather: false };
    } else {
      patch.selectedNewsPinId = null;
      patch.selectedAlertId = null;
      if (alertsHidden) {
        patch.overlays = { ...state.overlays, alerts: false };
      }
    }

    return patch;
  });
}

function getDrawerSelectionKey(state: MapState): string | null {
  if (state.activeDevelopingEventId) return `event:${state.activeDevelopingEventId}`;
  if (state.selectedAlertId) return `alert:${state.selectedAlertId}`;
  if (state.selectedNewsPinId) return `story:${state.selectedNewsPinId}`;
  return getSelectionKey(state.panel.open, state.selection);
}

function buildFullV2RelativeUrl(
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
      selectedNewsPinId: s.selectedNewsPinId,
      selectedAlertId: s.selectedAlertId,
      newsDate: s.newsDate,
      newsScrubberMinute: s.newsScrubberMinute,
      developingEventId: s.activeDevelopingEventId,
      developingEventDate: s.selectedEventBstDate,
    },
    window.location.search,
    cameraOverride !== undefined ? cameraOverride : getV2TrackedCamera()
  );
  return `${window.location.pathname}${search}`;
}

/**
 * Two-way Map UI v2 URL & browser-history synchronization on `/`:
 * - Pushes a history entry when opening a selection/panel/drawer from closed state
 * - Replaces current entry when switching selections or changing lens, overlay, filter, section, or closing without a pushed entry
 * - Debounces viewport (`ll`, `z`) updates by 500ms on map `moveend`, once the user has moved the map
 * - Listens to `popstate` to restore panel/drawer/lens/filter/camera state without remounting MapLibre
 */
export function useMapUrlSync(enabled: boolean): void {
  const map = useMapInstance();
  const mapRef = useRef(map);
  const preSelectionCameraRef = useRef<UrlCameraState | null>(null);
  const moveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyForMoveSyncRef = useRef(false);

  useEffect(() => {
    mapRef.current = map;
  }, [map]);

  // Store -> URL subscription
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    return useMapStore.subscribe((state, prev) => {
      if (isApplyingV2Popstate()) return;

      const prevSelKey = getDrawerSelectionKey(prev);
      const nextSelKey = getDrawerSelectionKey(state);
      const selectionChanged = prevSelKey !== nextSelKey;
      const openingSelection = selectionChanged && prevSelKey === null && nextSelKey !== null;

      const lensChanged = state.lens !== prev.lens;
      const alertsChanged = state.overlays.alerts !== prev.overlays.alerts;
      const weatherChanged =
        Boolean(state.overlays.weather) !== Boolean(prev.overlays.weather) ||
        (Boolean(state.overlays.weather) &&
          (state.weatherMetric !== prev.weatherMetric ||
            state.weatherHour !== prev.weatherHour));
      const newsParamsChanged =
        (state.lens === 'news' || state.selectedNewsPinId !== null) &&
        state.activeDevelopingEventId === null &&
        (state.newsDate !== prev.newsDate ||
          state.newsScrubberMinute !== prev.newsScrubberMinute);
      const eventParamsChanged =
        state.activeDevelopingEventId !== prev.activeDevelopingEventId ||
        (state.activeDevelopingEventId !== null &&
          state.selectedEventBstDate !== prev.selectedEventBstDate);
      const sectionChanged =
        state.panel.open && prev.panel.open && state.panel.section !== prev.panel.section;
      const filtersChanged =
        !sameStringArray(state.foodCategories, prev.foodCategories) ||
        state.foodHasVideoOnly !== prev.foodHasVideoOnly ||
        state.foodDistrictPcode !== prev.foodDistrictPcode ||
        state.foodSort !== prev.foodSort ||
        !sameStringArray(state.travelCategories, prev.travelCategories) ||
        !sameStringArray(state.travelSeasons, prev.travelSeasons) ||
        state.travelHasVideoOnly !== prev.travelHasVideoOnly ||
        state.travelShowNewsAlerts !== prev.travelShowNewsAlerts ||
        state.travelDistrictPcode !== prev.travelDistrictPcode ||
        state.travelSort !== prev.travelSort;
      const districtChangedInPanel =
        state.panel.open && state.selectedDistrictCode !== prev.selectedDistrictCode;

      if (
        !selectionChanged &&
        !lensChanged &&
        !alertsChanged &&
        !weatherChanged &&
        !newsParamsChanged &&
        !eventParamsChanged &&
        !sectionChanged &&
        !filtersChanged &&
        !districtChangedInPanel
      ) {
        return;
      }

      if (openingSelection) {
        const currentMap = mapRef.current;
        if (currentMap) {
          try {
            const c = currentMap.getCenter();
            preSelectionCameraRef.current = {
              center: [c.lng, c.lat],
              zoom: currentMap.getZoom(),
            };
          } catch {
            preSelectionCameraRef.current = null;
          }
        }
      } else if (selectionChanged && nextSelKey === null) {
        preSelectionCameraRef.current = null;
      }

      const nextUrl = buildFullV2RelativeUrl();
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl === currentUrl && !openingSelection) return;

      if (openingSelection) {
        pushPanelEntry(overlayHistory, window.history, nextUrl);
      } else {
        let nextHistoryState = window.history.state;
        if (
          selectionChanged &&
          nextSelKey === null &&
          nextHistoryState &&
          typeof nextHistoryState === 'object' &&
          AB_PANEL_HISTORY_KEY in nextHistoryState
        ) {
          const cleaned = { ...(nextHistoryState as Record<string, unknown>) };
          delete cleaned[AB_PANEL_HISTORY_KEY];
          nextHistoryState = cleaned;
        }
        window.history.replaceState(nextHistoryState, '', nextUrl);
      }
    });
  }, [enabled]);

  // Browser Back / Forward (`popstate`) -> store + camera
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const handlePopstate = () => {
      const alertsStatus = getDataStatus('alerts', undefined, window.location.search);
      const parsed = parseV2UrlState(window.location.search, { alertsStatus });
      // Back for Ora, the Passport or Layers: the store is newer than this entry's URL
      if (overlayHistory.handlePopstate()) {
        settleHistoryAfterOverlayPop(overlayHistory, {
          history: window.history,
          url: buildFullV2RelativeUrl(),
          hasSelection: getDrawerSelectionKey(useMapStore.getState()) !== null,
          urlHadSelection: Boolean(
            parsed.panelOpen ||
              parsed.developingEventId ||
              parsed.selectedAlertId ||
              parsed.selectedNewsPinId
          ),
        });
        return;
      }
      if (moveTimerRef.current) {
        clearTimeout(moveTimerRef.current);
        moveTimerRef.current = null;
      }
      runWithPopstateLock(() => {
        applyParsedV2UrlToStore(parsed);
        applyV2NewsAndAlertsUrlState(parsed, { alertsStatus });
      });

      const postPopState = useMapStore.getState();
      const hasSelection = getDrawerSelectionKey(postPopState) !== null;
      const restoreTarget = resolvePopstateRestoreCamera(
        parsed.camera,
        preSelectionCameraRef.current,
        hasSelection
      );
      if (parsed.camera || !hasSelection) {
        preSelectionCameraRef.current = null;
      }

      if (map && restoreTarget) {
        try {
          restoreCameraOnPopstate(map, restoreTarget, postPopState);
        } catch {
          // Ignore if map is tearing down
        }
      }
    };

    window.addEventListener('popstate', handlePopstate);
    return () => window.removeEventListener('popstate', handlePopstate);
  }, [enabled, map]);

  // Viewport (`ll`, `z`) debounced 500ms on map `moveend` -> replaceState
  useEffect(() => {
    if (!enabled || !map || typeof window === 'undefined') return;

    readyForMoveSyncRef.current = false;
    const armTimer = setTimeout(() => {
      readyForMoveSyncRef.current = true;
    }, 600);

    const scheduleViewportSync = (e: {
      originalEvent?: unknown;
      userMove?: boolean;
      popstateRestore?: boolean;
    }) => {
      if (e.popstateRestore && !e.originalEvent) return;
      // The app's own flights follow from what is selected, and a shared link repeats them. Only a
      // view the user chose goes into the URL; from then on it is kept up to date.
      const byUser = Boolean(e.originalEvent) || e.userMove === true;
      if (!byUser && getV2TrackedCamera() === null) return;
      if (!readyForMoveSyncRef.current || isApplyingV2Popstate()) return;
      if (moveTimerRef.current) clearTimeout(moveTimerRef.current);

      moveTimerRef.current = setTimeout(() => {
        if (isApplyingV2Popstate() || map.isMoving()) return;
        const center = map.getCenter();
        const zoom = map.getZoom();
        const nextCam = { lng: center.lng, lat: center.lat, zoom };
        const prevCam = getV2TrackedCamera();
        if (
          prevCam &&
          prevCam.lat.toFixed(4) === nextCam.lat.toFixed(4) &&
          prevCam.lng.toFixed(4) === nextCam.lng.toFixed(4) &&
          prevCam.zoom.toFixed(2) === nextCam.zoom.toFixed(2)
        ) {
          return;
        }
        setV2TrackedCamera(nextCam);
        const nextUrl = buildFullV2RelativeUrl(nextCam);
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentUrl) {
          window.history.replaceState(window.history.state, '', nextUrl);
        }
      }, VIEWPORT_SYNC_DEBOUNCE_MS);
    };

    const handleLoad = () => {
      readyForMoveSyncRef.current = true;
    };

    map.on('load', handleLoad);
    map.on('moveend', scheduleViewportSync);

    return () => {
      clearTimeout(armTimer);
      if (moveTimerRef.current) clearTimeout(moveTimerRef.current);
      map.off('load', handleLoad);
      map.off('moveend', scheduleViewportSync);
    };
  }, [enabled, map]);
}
