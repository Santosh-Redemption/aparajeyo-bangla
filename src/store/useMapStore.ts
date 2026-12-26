import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import type {
  FoodCategory,
  FoodClientErrorCode,
  FoodPinFeature,
  FoodPinSort,
  LngLat,
} from '@/features/food';
import type {
  TravelCategory,
  TravelClientErrorCode,
  TravelPinFeature,
  TravelPinSort,
  TravelSeason,
} from '@/features/travel';
import type { WeatherOverlayResponse } from '@/features/weather';
import type { WeatherUiMetric } from '@/lib/weatherUi';
import {
  bstDateMinuteToEpoch,
  getNewsTimeWindow,
  getTodayBstDate,
  getYesterdayBstDate,
  isEpochInNewsWindow,
  isoToBstDate,
  type AlertCategory,
  type AlertDetail,
  type AlertExpiredPayload,
  type AlertOverlayFeatureCollection,
  type AlertPinFeature,
  type AlertSeverity,
  type AlertUpsertedPayload,
  type ClusterRemovedPayload,
  type DevelopingEventDetail,
  type DevelopingEventRetiredPayload,
  type DevelopingEventSummary,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
  type NewsPinDetail,
  type NewsPinFeature,
} from '@/features/news';
import { getMockDevelopingEventDetail } from '@/data/developingEventsMock';
import { getNewsService, isNewsApiError } from '@/services/newsClient';
import type { Theme, Language, NewsCategory } from '@/types';
import {
  alertUpsertedToDetail,
  alertUpsertedToFeature,
  matchesAlertFilters,
  sortOfficialAlerts,
  type AlertOverlayFilters,
} from '@/lib/alerts';
import { resolveNewsCategory } from '@/components/map/newsIcons';
import { track } from '@/lib/analytics';
import { districtSlugToPcode } from '@/lib/districtPcodes';

export const STORAGE_KEY_THEME = 'ab.theme';
export const STORAGE_KEY_LANG = 'ab.lang';

export type MapLens = 'map' | 'food' | 'news' | 'travel';

export type DevelopingEventMapView = 'editorial' | 'heatmap';

export interface DevelopingEventLocationFilter {
  labelEn: string;
  labelBn: string;
  clusterIds: string[];
  districtSlug: string | null;
}

export interface MapOverlays {
  alerts: boolean;
  weather?: boolean;
  /** Place names always follow zoom; there is no off switch. */
  labels: 'auto';
}

export type MapSelection =
  | null
  | { kind: 'district'; slug: string }
  | { kind: 'place'; id: string }
  | { kind: 'travel_place'; id: string }
  | { kind: 'story'; id: string };

export type PanelSection = 'overview' | 'weather' | 'alerts' | 'news' | 'food' | 'travel';
export type PanelDetent = 'peek' | 'half' | 'full';
export type SelectionSource = 'map' | 'weather' | 'alert' | 'news' | 'search' | 'url';

export interface MapPanelState {
  open: boolean;
  section: PanelSection;
  detent: PanelDetent;
  minimized?: boolean;
  source?: SelectionSource;
}

export interface FoodPinsStatus {
  loading: boolean;
  totalCount: number;
  truncated: boolean;
  /** True when the pins are the curated national set, not every place in a district or view. */
  featured?: boolean;
  datasetVersion: string | null;
  attributionText: string | null;
  staleCode: FoodClientErrorCode | null;
  error: { code: FoodClientErrorCode; message: string } | null;
}

export interface TravelPinsStatus {
  loading: boolean;
  totalCount: number;
  truncated: boolean;
  datasetVersion: string | null;
  attributionText: string | null;
  staleCode: TravelClientErrorCode | null;
  error: { code: TravelClientErrorCode; message: string } | null;
}

export interface NewsStatus {
  loading: boolean;
  sseConnected: boolean;
  error: string | null;
}

export interface AlertsStatus {
  loading: boolean;
  sseConnected: boolean;
  unsupported: boolean;
  error: string | null;
  /** The last list request hit its cap, so the loaded alerts may not be all of them. */
  truncated?: boolean;
  /** The server's own total, when it is larger than what it sent. */
  reportedTotal?: number | null;
}

export interface WeatherStatus {
  loading: boolean;
  source: 'live' | 'stale' | 'mock' | null;
  error: string | null;
}

/** Default panel section corresponding to a lens. */
export function sectionForLens(lens: MapLens): PanelSection {
  switch (lens) {
    case 'food':
      return 'food';
    case 'travel':
      return 'travel';
    case 'news':
      return 'news';
    case 'map':
    default:
      return 'overview';
  }
}

/** Panel section when opening a district, based on interaction source, active lens, and weather overlay. */
export function sectionForDistrict(
  lens: MapLens,
  source?: SelectionSource,
  weatherOn?: boolean
): PanelSection {
  if (source === 'alert') return 'alerts';
  if (source === 'news') return 'news';
  if (source === 'weather') return 'weather';
  if (weatherOn && lens === 'map') return 'weather';
  return sectionForLens(lens);
}

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    // Reading `window.localStorage` itself can throw SecurityError when site data is blocked.
    if (typeof window.localStorage === 'undefined') return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.localStorage === 'undefined') return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode security errors
  }
}

export function readStoredTheme(): Theme | null {
  const raw = readStorage(STORAGE_KEY_THEME);
  return raw === 'dark' || raw === 'light' ? raw : null;
}

export function readStoredLanguage(): Language | null {
  const raw = readStorage(STORAGE_KEY_LANG);
  return raw === 'en' || raw === 'bn' ? raw : null;
}

export interface MapState {
  // v2 canonical model (SPEC.md §2.2)
  lens: MapLens;
  /** Transient map-only lens preview when hovering a dock icon. */
  previewLens: MapLens | null;
  overlays: MapOverlays;
  selection: MapSelection;
  panel: MapPanelState;

  // District & UI state
  /** District slug (GeoJSON `district_code`, e.g. `tangail`). */
  selectedDistrictCode: string | null;
  /** ADM2_PCODE of the selected district (e.g. `BD3093`); always in sync with `selectedDistrictCode`. */
  selectedDistrictPcode: string | null;
  /** District of the last panel the user closed, so the next pick still counts as a switch. */
  closedDistrictPcode: string | null;
  hoveredDistrictCode: string | null;
  theme: Theme;
  /** `/docs` only. The map and `/home` share `theme`, saved as `ab.theme`. */
  homeTheme: Theme;
  language: Language;
  activeNewsCategory: NewsCategory;
  searchQuery: string;

  // Food overlay state (unchanged)
  selectedFoodPinId: string | null;
  hoveredFoodPinId: string | null;
  foodFlyToCoordinates: LngLat | null;
  foodCategories: FoodCategory[];
  foodHasVideoOnly: boolean;
  foodDistrictPcode: string | null;
  foodSort: FoodPinSort;
  foodPins: FoodPinFeature[];
  isFoodListOpen: boolean;
  foodColocatedFilterIds: string[] | null;
  foodColocatedLabel: string | null;
  foodPinsStatus: FoodPinsStatus;
  foodReloadNonce: number;
  foodToastMessage: string | null;

  // Travel overlay state (v0.1)
  selectedTravelPinId: string | null;
  hoveredTravelPinId: string | null;
  travelFlyToCoordinates: LngLat | null;
  travelCategories: TravelCategory[];
  travelSeasons: TravelSeason[];
  travelHasVideoOnly: boolean;
  travelShowNewsAlerts: boolean;
  travelDistrictPcode: string | null;
  travelSort: TravelPinSort;
  travelPins: TravelPinFeature[];
  isTravelListOpen: boolean;
  travelColocatedFilterIds: string[] | null;
  travelColocatedLabel: string | null;
  travelPinsStatus: TravelPinsStatus;
  travelReloadNonce: number;
  travelNewsAlertsSlice: NewsDaySliceFeatureCollection | null;

  // News overlay state
  selectedNewsPinId: string | null;
  hoveredNewsPinId: string | null;
  newsFlyToCoordinates: LngLat | null;
  newsDate: string;
  newsScrubberMinute: number | null;
  newsCategories: ContractNewsCategory[];
  newsColocatedFilterIds: string[] | null;
  newsColocatedTravelOnly: boolean;
  newsColocatedCategory: ContractNewsCategory | 'all';
  newsColocatedLabel: string | null;
  newsColocatedScopeKind: 'dc_office' | 'mini_orbit' | 'street_stack' | null;
  newsDaySlice: NewsDaySliceFeatureCollection | null;
  newsNationalClusters: NewsPinDetail[];
  newsStatus: NewsStatus;

  // Official Public-Safety Alerts overlay state (v2.2 / v2.3)
  alertsOverlay: AlertOverlayFeatureCollection | null;
  alertsList: AlertDetail[];
  selectedAlertId: string | null;
  /** District open when the alert drawer was entered; listed first among its areas. */
  alertReaderDistrictPcode: string | null;
  hoveredAlertPinId: string | null;
  alertFlyToCoordinates: LngLat | null;
  alertsStatus: AlertsStatus;
  alertCategories: AlertCategory[];
  alertSeverities: AlertSeverity[];
  alertHighPriorityOnly: boolean;
  alertShowNational: boolean;

  // Developing Events & Event Story Mode state (v2.5)
  developingEvents: {
    spotlight: DevelopingEventSummary | null;
    others: DevelopingEventSummary[];
  };
  activeDevelopingEventId: string | null;
  activeDevelopingEventDetail: DevelopingEventDetail | null;
  selectedEventBstDate: string | null;
  selectedEventStepId: string | null;
  selectedEventStepFocusNonce: number;
  eventMapView: DevelopingEventMapView;
  eventShowFlowArcs: boolean;
  eventShowDistrictHeat: boolean;
  eventShowMilestones: boolean;
  eventAutoDissolveHeatmap: boolean;
  eventLocationFilter: DevelopingEventLocationFilter | null;
  eventLocationFilterFocusNonce: number;
  eventCategoryFilter: ContractNewsCategory | null;
  hoveredEventDistrictSlug: string | null;
  eventReplayPlaying: boolean;

  // Weather overlay state (Phase 3)
  weatherMetric: WeatherUiMetric;
  weatherHour: number | null;
  weatherOverlay: WeatherOverlayResponse | null;
  weatherStatus: WeatherStatus;
  /** Bumped by Retry to load the weather overlay again. */
  weatherReloadSeq: number;

  // v2 actions
  setLens: (lens: MapLens) => void;
  setPreviewLens: (lens: MapLens | null) => void;
  setOverlay: <K extends keyof MapOverlays>(key: K, value: MapOverlays[K]) => void;
  selectDistrict: (slug: string, source?: SelectionSource) => void;
  selectPlace: (id: string, source?: SelectionSource, coords?: LngLat | null) => void;
  selectTravelPlace: (id: string, source?: SelectionSource, coords?: LngLat | null) => void;
  /**
   * Select a news story. When `districtSlug` is given (e.g. from search), the story's
   * district panel opens on its News section so the story is visible in context.
   */
  selectStory: (id: string, source?: SelectionSource, districtSlug?: string | null) => void;
  setPanelSection: (section: PanelSection) => void;
  setPanelDetent: (detent: PanelDetent) => void;
  setPanelMinimized: (minimized: boolean) => void;
  closePanel: () => void;
  hydratePreferences: () => void;

  // Map UI actions
  setSelectedDistrict: (code: string | null) => void;
  setHoveredDistrict: (code: string | null) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setHomeTheme: (theme: Theme) => void;
  toggleHomeTheme: () => void;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  setActiveNewsCategory: (cat: NewsCategory) => void;
  setSearchQuery: (q: string) => void;

  // Food overlay actions
  openFoodPin: (pinId: string, coords?: LngLat | null) => void;
  closeFoodPin: () => void;
  setHoveredFoodPinId: (pinId: string | null) => void;
  setFoodFlyToCoordinates: (coords: LngLat | null) => void;
  toggleFoodCategory: (category: FoodCategory) => void;
  setFoodCategories: (categories: FoodCategory[]) => void;
  clearFoodCategories: () => void;
  setFoodDistrictPcode: (pcode: string | null) => void;
  setFoodHasVideoOnly: (hasVideoOnly: boolean) => void;
  setFoodSort: (sort: FoodPinSort) => void;
  setFoodPins: (pins: FoodPinFeature[]) => void;
  setIsFoodListOpen: (open: boolean) => void;
  openColocatedFood: (memberIds: string[], scopeLabel?: string | null) => void;
  clearFoodColocatedFilter: () => void;
  setFoodPinsStatus: (patch: Partial<FoodPinsStatus>) => void;
  triggerFoodReload: () => void;
  setFoodToastMessage: (msg: string | null) => void;
  /** The district borders are drawn: what points at the map can start. */
  districtsReady: boolean;
  setDistrictsReady: (ready: boolean) => void;

  // Travel overlay actions (v0.1)
  openTravelPin: (pinId: string, coords?: LngLat | null) => void;
  closeTravelPin: () => void;
  setHoveredTravelPinId: (pinId: string | null) => void;
  setTravelFlyToCoordinates: (coords: LngLat | null) => void;
  toggleTravelCategory: (category: TravelCategory) => void;
  setTravelCategories: (categories: TravelCategory[]) => void;
  clearTravelCategories: () => void;
  toggleTravelSeason: (season: TravelSeason) => void;
  setTravelSeasons: (seasons: TravelSeason[]) => void;
  clearTravelSeasons: () => void;
  setTravelDistrictPcode: (pcode: string | null) => void;
  setTravelHasVideoOnly: (hasVideoOnly: boolean) => void;
  setTravelShowNewsAlerts: (show: boolean) => void;
  setTravelSort: (sort: TravelPinSort) => void;
  setTravelPins: (pins: TravelPinFeature[]) => void;
  setIsTravelListOpen: (open: boolean) => void;
  openColocatedTravel: (memberIds: string[], scopeLabel?: string | null) => void;
  clearTravelColocatedFilter: () => void;
  setTravelPinsStatus: (patch: Partial<TravelPinsStatus>) => void;
  triggerTravelReload: () => void;
  setTravelNewsAlertsSlice: (fc: NewsDaySliceFeatureCollection | null) => void;
  openCoRenderedTravelAlertPin: (pinId: string, coords?: LngLat | null) => void;

  // News overlay actions
  openNewsPin: (pinId: string, coords?: LngLat | null) => void;
  closeNewsPin: () => void;
  setHoveredNewsPinId: (pinId: string | null) => void;
  setNewsFlyToCoordinates: (coords: LngLat | null) => void;
  setNewsDate: (date: string) => void;
  setNewsScrubberMinute: (minute: number | null) => void;
  toggleNewsCategory: (category: ContractNewsCategory) => void;
  clearNewsCategories: () => void;
  openColocatedNews: (
    slug: string | null,
    memberIds: string[],
    travelOnly: boolean,
    opts?: {
      initialCategory?: ContractNewsCategory | 'all';
      scopeLabel?: string | null;
      scopeKind?: 'dc_office' | 'mini_orbit' | 'street_stack' | null;
    }
  ) => void;
  setNewsColocatedCategory: (cat: ContractNewsCategory | 'all') => void;
  clearNewsColocatedFilter: () => void;
  setNewsDaySlice: (fc: NewsDaySliceFeatureCollection | null) => void;
  upsertNewsFeature: (feature: NewsPinFeature) => void;
  removeNewsFeature: (payload: ClusterRemovedPayload) => void;
  setNationalClusters: (items: NewsPinDetail[]) => void;
  upsertNationalCluster: (detail: NewsPinDetail) => void;
  setNewsStatus: (patch: Partial<NewsStatus>) => void;

  // Official Public-Safety Alerts overlay actions (v2.2 / v2.3)
  setAlertsOverlay: (fc: AlertOverlayFeatureCollection | null) => void;
  setAlertsList: (items: AlertDetail[]) => void;
  upsertAlert: (payload: AlertUpsertedPayload) => void;
  expireAlert: (payload: AlertExpiredPayload | string) => void;
  openAlertDetail: (alertId: string, coords?: LngLat | null) => void;
  closeAlertDetail: () => void;
  setHoveredAlertPinId: (alertId: string | null) => void;
  setAlertFlyToCoordinates: (coords: LngLat | null) => void;
  setAlertsStatus: (patch: Partial<AlertsStatus>) => void;
  toggleAlertCategory: (category: AlertCategory) => void;
  setAlertCategories: (categories: AlertCategory[]) => void;
  toggleAlertSeverity: (severity: AlertSeverity) => void;
  setAlertHighPriorityOnly: (only: boolean) => void;
  setAlertShowNational: (show: boolean) => void;
  resetAlertFilters: () => void;

  // Developing Events & Event Story Mode actions (v2.5)
  setDevelopingEvents: (payload: {
    spotlight: DevelopingEventSummary | null;
    others: DevelopingEventSummary[];
  }) => void;
  upsertDevelopingEvent: (summary: DevelopingEventSummary) => void;
  retireDevelopingEvent: (payload: DevelopingEventRetiredPayload) => void;
  enterDevelopingEvent: (id: string, bstDate?: string | null) => void;
  exitDevelopingEvent: () => void;
  setEventDayFilter: (bstDate: string | null) => void;
  selectEventStep: (clusterId: string | null, opts?: { focusDrawer?: boolean }) => void;
  setEventMapView: (view: DevelopingEventMapView) => void;
  setEventShowFlowArcs: (show: boolean) => void;
  setEventShowDistrictHeat: (show: boolean) => void;
  setEventShowMilestones: (show: boolean) => void;
  setEventAutoDissolveHeatmap: (auto: boolean) => void;
  setEventLocationFilter: (
    filter: DevelopingEventLocationFilter | null,
    opts?: { focusDrawer?: boolean }
  ) => void;
  setEventCategoryFilter: (category: ContractNewsCategory | null) => void;
  setHoveredEventDistrictSlug: (slug: string | null) => void;
  setEventReplayPlaying: (playing: boolean) => void;

  // Weather overlay actions (Phase 3)
  setWeatherMetric: (metric: WeatherUiMetric) => void;
  setWeatherHour: (hour: number | null) => void;
  setWeatherOverlay: (payload: WeatherOverlayResponse | null) => void;
  setWeatherStatus: (patch: Partial<WeatherStatus>) => void;
  retryWeather: () => void;
}

// Calm first-visit defaults (SPEC.md §2.1 & Chunk 4)
const INITIAL_LENS: MapLens = 'map';
const INITIAL_OVERLAYS: MapOverlays = { alerts: false, weather: false, labels: 'auto' };

let developingEventDetailSeq = 0;

const CLEARED_DEVELOPING_EVENT_STATE = {
  activeDevelopingEventId: null,
  activeDevelopingEventDetail: null,
  selectedEventBstDate: null,
  selectedEventStepId: null,
  selectedEventStepFocusNonce: 0,
  eventLocationFilter: null,
  eventLocationFilterFocusNonce: 0,
  eventCategoryFilter: null,
  hoveredEventDistrictSlug: null,
  eventReplayPlaying: false,
} as const;

const CLEARED_NEWS_COLOCATED_STATE = {
  newsColocatedFilterIds: null,
  newsColocatedTravelOnly: false,
  newsColocatedCategory: 'all' as const,
  newsColocatedLabel: null,
  newsColocatedScopeKind: null,
} as const;

const CLEARED_FOOD_COLOCATED_STATE = {
  foodColocatedFilterIds: null,
  foodColocatedLabel: null,
} as const;

const CLEARED_TRAVEL_COLOCATED_STATE = {
  travelColocatedFilterIds: null,
  travelColocatedLabel: null,
} as const;

function resetSheetPanel(panel: MapPanelState): MapPanelState {
  return { ...panel, detent: 'peek', minimized: false };
}

function clearHiddenSelectedNews(
  state: MapState,
  nextCategories: readonly ContractNewsCategory[],
  nextMinute: number | null
): Partial<MapState> {
  const id = state.selectedNewsPinId;
  if (!id) return {};

  const feature =
    state.newsDaySlice?.features.find((f) => f.id === id) ??
    state.travelNewsAlertsSlice?.features.find((f) => f.id === id);
  const national = feature
    ? undefined
    : state.newsNationalClusters.find((n) => n.id === id);
  const target = feature
    ? {
        category: feature.properties.category,
        eventTimeEpoch: feature.properties.event_time_epoch,
      }
    : national
      ? {
          category: national.category,
          eventTimeEpoch: national.event_time_epoch,
        }
      : null;

  if (!target) return {};

  const excludedByCategory =
    nextCategories.length > 0 &&
    !nextCategories.includes(resolveNewsCategory(target.category));
  const timeWindow = getNewsTimeWindow(state.newsDate, nextMinute);
  const excludedByTime = !isEpochInNewsWindow(target.eventTimeEpoch, timeWindow);

  if (!excludedByCategory && !excludedByTime) return {};

  return {
    selectedNewsPinId: null,
    newsFlyToCoordinates: null,
    selection: state.selection?.kind === 'story' ? null : state.selection,
    panel:
      state.selection?.kind === 'story'
        ? { ...resetSheetPanel(state.panel), open: false }
        : resetSheetPanel(state.panel),
  };
}

function findAlertFilterTarget(state: MapState, alertId: string) {
  return (
    state.alertsList.find((a) => a.id === alertId) ??
    state.alertsOverlay?.features.find((f) => f.id === alertId)?.properties ??
    null
  );
}

function clearHiddenSelectedAlert(
  state: MapState,
  nextFilters: AlertOverlayFilters
): Partial<MapState> {
  if (!state.selectedAlertId) return {};
  const target = findAlertFilterTarget(state, state.selectedAlertId);
  if (!target || matchesAlertFilters(target, nextFilters)) return {};
  return {
    selectedAlertId: null,
    alertFlyToCoordinates: null,
    panel: resetSheetPanel(state.panel),
  };
}

function sortDevelopingEventSummaries(
  items: readonly DevelopingEventSummary[]
): DevelopingEventSummary[] {
  return [...items].sort((a, b) => {
    const pinnedDiff = Number(b.is_pinned_spotlight) - Number(a.is_pinned_spotlight);
    if (pinnedDiff !== 0) return pinnedDiff;
    const scoreDiff = b.spotlight_score - a.spotlight_score;
    if (scoreDiff !== 0) return scoreDiff;
    return b.last_development_at_epoch - a.last_development_at_epoch;
  });
}

function removeAlertFromState(state: MapState, alertId: string): Partial<MapState> {
  const prevAlert = state.alertsList.find((a) => a.id === alertId) ?? null;
  const nextList = state.alertsList.filter((a) => a.id !== alertId);
  const removedActive = Boolean(prevAlert?.is_active);
  const prevReportedTotal = state.alertsStatus.reportedTotal;
  const nextAlertsStatus =
    removedActive && typeof prevReportedTotal === 'number'
      ? (() => {
          const decremented = Math.max(0, prevReportedTotal - 1);
          const nextActiveCount = state.alertsList.length === 0 ? 0 : nextList.filter((a) => a.is_active).length;
          if (nextList.length === 0 || decremented <= nextActiveCount) {
            return { ...state.alertsStatus, reportedTotal: null, truncated: false };
          }
          return { ...state.alertsStatus, reportedTotal: decremented };
        })()
      : removedActive && nextList.length === 0 && state.alertsStatus.truncated
        ? { ...state.alertsStatus, truncated: false, reportedTotal: null }
        : state.alertsStatus;
  const nextOverlay = state.alertsOverlay
    ? (() => {
        const filtered = state.alertsOverlay.features.filter((f) => f.id !== alertId);
        return filtered.length !== state.alertsOverlay.features.length
          ? {
              ...state.alertsOverlay,
              metadata: {
                ...state.alertsOverlay.metadata,
                total_count: filtered.length,
              },
              features: filtered,
            }
          : state.alertsOverlay;
      })()
    : null;

  const clearedSelection = state.selectedAlertId === alertId;
  return {
    alertsList: nextList.length !== state.alertsList.length ? nextList : state.alertsList,
    alertsOverlay: nextOverlay,
    alertsStatus: nextAlertsStatus,
    selectedAlertId: clearedSelection ? null : state.selectedAlertId,
    alertFlyToCoordinates: clearedSelection ? null : state.alertFlyToCoordinates,
    hoveredAlertPinId: state.hoveredAlertPinId === alertId ? null : state.hoveredAlertPinId,
    panel: clearedSelection ? resetSheetPanel(state.panel) : state.panel,
  };
}

export const useMapStore = create<MapState>((set, get) => ({
  lens: INITIAL_LENS,
  previewLens: null,
  overlays: INITIAL_OVERLAYS,
  selection: null,
  panel: {
    open: false,
    section: sectionForLens(INITIAL_LENS),
    detent: 'peek',
    minimized: false,
  },

  selectedDistrictCode: null,
  selectedDistrictPcode: null,
  closedDistrictPcode: null,
  hoveredDistrictCode: null,
  theme: readStoredTheme() ?? 'light',
  homeTheme: 'light',
  language: readStoredLanguage() ?? 'bn',
  activeNewsCategory: 'All',
  searchQuery: '',

  selectedFoodPinId: null,
  hoveredFoodPinId: null,
  foodFlyToCoordinates: null,
  foodCategories: [],
  foodHasVideoOnly: false,
  foodDistrictPcode: null,
  foodSort: 'default',
  foodPins: [],
  isFoodListOpen: false,
  foodColocatedFilterIds: null,
  foodColocatedLabel: null,
  foodPinsStatus: {
    loading: false,
    totalCount: 0,
    truncated: false,
    datasetVersion: null,
    attributionText: null,
    staleCode: null,
    error: null,
  },
  foodReloadNonce: 0,
  foodToastMessage: null,

  selectedTravelPinId: null,
  hoveredTravelPinId: null,
  travelFlyToCoordinates: null,
  travelCategories: [],
  travelSeasons: [],
  travelHasVideoOnly: false,
  travelShowNewsAlerts: true,
  travelDistrictPcode: null,
  travelSort: 'default',
  travelPins: [],
  isTravelListOpen: false,
  travelColocatedFilterIds: null,
  travelColocatedLabel: null,
  travelPinsStatus: {
    loading: false,
    totalCount: 0,
    truncated: false,
    datasetVersion: null,
    attributionText: null,
    staleCode: null,
    error: null,
  },
  travelReloadNonce: 0,
  travelNewsAlertsSlice: null,

  selectedNewsPinId: null,
  hoveredNewsPinId: null,
  newsFlyToCoordinates: null,
  newsDate: getYesterdayBstDate(),
  newsScrubberMinute: null,
  newsCategories: [],
  newsColocatedFilterIds: null,
  newsColocatedTravelOnly: false,
  newsColocatedCategory: 'all',
  newsColocatedLabel: null,
  newsColocatedScopeKind: null,
  newsDaySlice: null,
  newsNationalClusters: [],
  newsStatus: {
    loading: false,
    sseConnected: false,
    error: null,
  },

  alertsOverlay: null,
  alertsList: [],
  selectedAlertId: null,
  alertReaderDistrictPcode: null,
  hoveredAlertPinId: null,
  alertFlyToCoordinates: null,
  alertsStatus: {
    loading: false,
    sseConnected: false,
    unsupported: false,
    error: null,
  },
  alertCategories: [],
  alertSeverities: [],
  alertHighPriorityOnly: false,
  alertShowNational: true,

  developingEvents: {
    spotlight: null,
    others: [],
  },
  activeDevelopingEventId: null,
  activeDevelopingEventDetail: null,
  selectedEventBstDate: null,
  selectedEventStepId: null,
  selectedEventStepFocusNonce: 0,
  eventMapView: 'heatmap',
  eventShowFlowArcs: true,
  eventShowDistrictHeat: true,
  eventShowMilestones: true,
  eventAutoDissolveHeatmap: true,
  eventLocationFilter: null,
  eventLocationFilterFocusNonce: 0,
  eventCategoryFilter: null,
  hoveredEventDistrictSlug: null,
  eventReplayPlaying: false,

  weatherMetric: 'rain',
  weatherHour: null,
  weatherOverlay: null,
  weatherReloadSeq: 0,
  weatherStatus: {
    loading: false,
    source: null,
    error: null,
  },

  // ── v2 Actions ──────────────────────────────────────────────────────────

  setPreviewLens: (previewLens) => set({ previewLens }),

  setLens: (nextLens) => {
    const prevLens = get().lens;
    if (prevLens === nextLens) {
      if (get().previewLens !== null) set({ previewLens: null });
      return;
    }
    track('lens_changed', { from: prevLens, to: nextLens });
    set((state) => {
      if (state.lens === nextLens) return state;

      const nextSection = sectionForLens(nextLens);
      const leavingFood = state.lens === 'food' && nextLens !== 'food';
      const leavingTravel = state.lens === 'travel' && nextLens !== 'travel';
      const leavingNews = state.lens === 'news' && nextLens !== 'news';
      if (leavingNews && state.activeDevelopingEventId !== null) {
        developingEventDetailSeq += 1;
      }
      const keepNewsSse = nextLens === 'travel' && state.travelShowNewsAlerts;
      const newsCleanup =
        leavingNews || (leavingTravel && nextLens !== 'news')
          ? {
              selectedNewsPinId: null,
              hoveredNewsPinId: null,
              newsFlyToCoordinates: null,
              ...(leavingNews
                ? {
                    ...(keepNewsSse
                      ? {}
                      : { newsStatus: { ...state.newsStatus, sseConnected: false } }),
                    ...CLEARED_DEVELOPING_EVENT_STATE,
                  }
                : {}),
            }
          : {};
      const enteringTravelCleanup =
        nextLens === 'travel' && state.lens !== 'travel'
          ? {
              newsDate: getTodayBstDate(),
              newsScrubberMinute: null,
              travelNewsAlertsSlice: null,
            }
          : {};
      const enteringNewsFromTravelCleanup =
        nextLens === 'news' && state.lens === 'travel'
          ? {
              newsDate: getYesterdayBstDate(),
              newsScrubberMinute: null,
              newsDaySlice: null,
              newsNationalClusters: [],
            }
          : {};
      const colocatedCleanup = {
        ...CLEARED_NEWS_COLOCATED_STATE,
        ...(leavingFood ? CLEARED_FOOD_COLOCATED_STATE : {}),
        ...(leavingTravel ? CLEARED_TRAVEL_COLOCATED_STATE : {}),
      };

      const nextOverlays =
        (nextLens === 'food' || nextLens === 'news' || nextLens === 'travel') &&
        (state.overlays.alerts || state.overlays.weather)
          ? { overlays: { ...state.overlays, alerts: false, weather: false } }
          : {};

      // Clear place/story selections belonging to the previous lens
      if (state.selection && state.selection.kind !== 'district') {
        return {
          lens: nextLens,
          previewLens: null,
          ...nextOverlays,
          selection: null,
          panel: { ...resetSheetPanel(state.panel), open: false, section: nextSection },
          selectedFoodPinId: null,
          foodFlyToCoordinates: null,
          hoveredFoodPinId: leavingFood ? null : state.hoveredFoodPinId,
          isFoodListOpen: leavingFood ? false : state.isFoodListOpen,
          selectedTravelPinId: null,
          travelFlyToCoordinates: null,
          hoveredTravelPinId: leavingTravel ? null : state.hoveredTravelPinId,
          isTravelListOpen: leavingTravel ? false : state.isTravelListOpen,
          selectedAlertId: null,
          alertFlyToCoordinates: null,
          ...colocatedCleanup,
          ...enteringTravelCleanup,
          ...enteringNewsFromTravelCleanup,
          ...newsCleanup,
        };
      }

      // Keep an open district selected, updating its section to follow the new lens
      // and minimizing the district card when checking Food, Travel, or News on the map
      if (state.selection?.kind === 'district') {
        const shouldMinimize =
          state.panel.open &&
          (nextLens === 'food' || nextLens === 'news' || nextLens === 'travel');
        return {
          lens: nextLens,
          previewLens: null,
          ...nextOverlays,
          panel: {
            ...state.panel,
            section: nextSection,
            minimized: shouldMinimize,
            ...(shouldMinimize ? { detent: 'peek' as const } : {}),
          },
          hoveredFoodPinId: leavingFood ? null : state.hoveredFoodPinId,
          isFoodListOpen: leavingFood ? false : state.isFoodListOpen,
          hoveredTravelPinId: leavingTravel ? null : state.hoveredTravelPinId,
          isTravelListOpen: leavingTravel ? false : state.isTravelListOpen,
          selectedAlertId: null,
          alertFlyToCoordinates: null,
          ...colocatedCleanup,
          ...enteringTravelCleanup,
          ...enteringNewsFromTravelCleanup,
          ...newsCleanup,
        };
      }

      return {
        lens: nextLens,
        previewLens: null,
        ...nextOverlays,
        panel:
          !state.panel.open &&
          (state.activeDevelopingEventId !== null || state.selectedAlertId !== null)
            ? { ...resetSheetPanel(state.panel), section: nextSection }
            : { ...state.panel, section: nextSection },
        selectedFoodPinId: leavingFood ? null : state.selectedFoodPinId,
        foodFlyToCoordinates: leavingFood ? null : state.foodFlyToCoordinates,
        hoveredFoodPinId: leavingFood ? null : state.hoveredFoodPinId,
        isFoodListOpen: leavingFood ? false : state.isFoodListOpen,
        selectedTravelPinId: leavingTravel ? null : state.selectedTravelPinId,
        travelFlyToCoordinates: leavingTravel ? null : state.travelFlyToCoordinates,
        hoveredTravelPinId: leavingTravel ? null : state.hoveredTravelPinId,
        isTravelListOpen: leavingTravel ? false : state.isTravelListOpen,
        selectedAlertId: null,
        alertFlyToCoordinates: null,
        ...colocatedCleanup,
        ...enteringTravelCleanup,
        ...enteringNewsFromTravelCleanup,
        ...newsCleanup,
      };
    });
  },

  setOverlay: (key, value) => {
    const prevValue = get().overlays[key];
    if (prevValue === value) return;
    track('overlay_toggled', {
      id: key,
      on: key === 'labels' ? value === 'auto' : Boolean(value),
    });
    set((state) => {
      if (state.overlays[key] === value) return state;
      const overlays: MapOverlays =
        key === 'alerts' && value === true
          ? { ...state.overlays, alerts: true, weather: false }
          : key === 'weather' && value === true
            ? { ...state.overlays, weather: true, alerts: false }
            : { ...state.overlays, [key]: value };
      if (key === 'alerts' && value === false) {
        return {
          overlays,
          selectedAlertId: null,
          alertFlyToCoordinates: null,
          panel:
            state.selectedAlertId !== null ? resetSheetPanel(state.panel) : state.panel,
        };
      }
      if (key === 'alerts' && value === true) {
        const isDistrict = state.selection?.kind === 'district';
        if (state.lens !== 'map') {
          const wasNews = state.lens === 'news';
          if (wasNews && state.activeDevelopingEventId !== null) {
            developingEventDetailSeq += 1;
          }
          return {
            overlays,
            lens: 'map',
            previewLens: null,
            selection: isDistrict ? state.selection : null,
            panel: isDistrict
              ? { ...state.panel, section: 'alerts', minimized: false }
              : { ...resetSheetPanel(state.panel), open: false, section: 'overview' },
            selectedFoodPinId: null,
            foodFlyToCoordinates: null,
            hoveredFoodPinId: null,
            isFoodListOpen: false,
            selectedTravelPinId: null,
            travelFlyToCoordinates: null,
            hoveredTravelPinId: null,
            isTravelListOpen: false,
            selectedNewsPinId: null,
            hoveredNewsPinId: null,
            newsFlyToCoordinates: null,
            newsStatus: wasNews
              ? { ...state.newsStatus, sseConnected: false }
              : state.newsStatus,
            ...CLEARED_NEWS_COLOCATED_STATE,
            ...CLEARED_FOOD_COLOCATED_STATE,
            ...CLEARED_TRAVEL_COLOCATED_STATE,
            ...CLEARED_DEVELOPING_EVENT_STATE,
          };
        }
        if (isDistrict && state.panel.open) {
          return {
            overlays,
            panel: { ...state.panel, section: 'alerts', minimized: false },
            ...CLEARED_NEWS_COLOCATED_STATE,
            ...CLEARED_FOOD_COLOCATED_STATE,
            ...CLEARED_TRAVEL_COLOCATED_STATE,
          };
        }
        return {
          overlays,
          ...CLEARED_NEWS_COLOCATED_STATE,
          ...CLEARED_FOOD_COLOCATED_STATE,
          ...CLEARED_TRAVEL_COLOCATED_STATE,
        };
      }
      if (key === 'weather' && value === true) {
        const wasNews = state.lens === 'news';
        if (wasNews && state.activeDevelopingEventId !== null) {
          developingEventDetailSeq += 1;
        }
        const isDistrict = state.selection?.kind === 'district';
        if (state.lens !== 'map') {
          return {
            overlays,
            lens: 'map',
            previewLens: null,
            selection: isDistrict ? state.selection : null,
            panel: isDistrict
              ? { ...state.panel, section: 'weather', minimized: false }
              : { ...resetSheetPanel(state.panel), open: false, section: 'weather' },
            selectedFoodPinId: null,
            foodFlyToCoordinates: null,
            hoveredFoodPinId: null,
            isFoodListOpen: false,
            selectedTravelPinId: null,
            travelFlyToCoordinates: null,
            hoveredTravelPinId: null,
            isTravelListOpen: false,
            selectedNewsPinId: null,
            hoveredNewsPinId: null,
            newsFlyToCoordinates: null,
            selectedAlertId: null,
            alertFlyToCoordinates: null,
            newsStatus: wasNews
              ? { ...state.newsStatus, sseConnected: false }
              : state.newsStatus,
            ...CLEARED_NEWS_COLOCATED_STATE,
            ...CLEARED_FOOD_COLOCATED_STATE,
            ...CLEARED_TRAVEL_COLOCATED_STATE,
            ...CLEARED_DEVELOPING_EVENT_STATE,
          };
        }
        if (isDistrict && state.panel.open) {
          return {
            overlays,
            selectedAlertId: null,
            alertFlyToCoordinates: null,
            panel: { ...state.panel, section: 'weather', minimized: false },
            ...CLEARED_NEWS_COLOCATED_STATE,
            ...CLEARED_FOOD_COLOCATED_STATE,
            ...CLEARED_TRAVEL_COLOCATED_STATE,
          };
        }
        return {
          overlays,
          selectedAlertId: null,
          alertFlyToCoordinates: null,
          panel:
            state.selectedAlertId !== null && !state.panel.open
              ? resetSheetPanel(state.panel)
              : state.panel,
          ...CLEARED_NEWS_COLOCATED_STATE,
          ...CLEARED_FOOD_COLOCATED_STATE,
          ...CLEARED_TRAVEL_COLOCATED_STATE,
        };
      }
      return { overlays };
    });
  },

  selectDistrict: (slug, source) => {
    track('district_opened', { source: source ?? 'map' });
    developingEventDetailSeq += 1;
    set((state) => {
      const pcode = districtSlugToPcode(slug);
      const districtChanged = pcode !== null && pcode !== state.selectedDistrictPcode;
      const openOnDistrict = state.panel.open && state.selection?.kind === 'district';
      // Picking another district on the map or in search keeps the tab the user is reading.
      // Alert and news sources still open their own section.
      const keepSection =
        districtChanged && openOnDistrict && (source === 'map' || source === 'search');
      const section = keepSection
        ? state.panel.section
        : sectionForDistrict(state.lens, source, Boolean(state.overlays.weather));
      // The lens's district filter moves with the selection. Only a switch from an earlier district
      // does this, so a chip the user cleared stays cleared, and the first pick (which may be the
      // location lookup on page load) leaves a filter from the URL alone. URL hydration and
      // Back/Forward never call this action.
      const previous = state.selectedDistrictPcode ?? state.closedDistrictPcode;
      const followsSwitch = (lens: 'food' | 'travel', filter: string | null) =>
        previous !== null &&
        previous !== pcode &&
        districtChanged &&
        state.lens === lens &&
        (filter !== null || (openOnDistrict && state.panel.section === lens));
      return {
        selection: { kind: 'district', slug },
        panel: { ...state.panel, open: true, section, minimized: false, source },
        selectedDistrictCode: slug,
        selectedDistrictPcode: pcode,
        ...(followsSwitch('food', state.foodDistrictPcode) ? { foodDistrictPcode: pcode } : {}),
        ...(followsSwitch('travel', state.travelDistrictPcode)
          ? { travelDistrictPcode: pcode }
          : {}),
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        selectedTravelPinId: null,
        travelFlyToCoordinates: null,
        selectedNewsPinId: null,
        newsFlyToCoordinates: null,
        ...CLEARED_NEWS_COLOCATED_STATE,
        selectedAlertId: null,
        alertFlyToCoordinates: null,
        ...CLEARED_DEVELOPING_EVENT_STATE,
      };
    });
  },

  selectPlace: (id, source, coords = null) => {
    track('place_opened', { source: source ?? 'map' });
    developingEventDetailSeq += 1;
    set((state) => ({
      lens: 'food',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      selection: { kind: 'place', id },
      panel: { ...state.panel, open: true, section: 'food', minimized: false, source },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedFoodPinId: id,
      foodFlyToCoordinates: coords,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
      ...CLEARED_TRAVEL_COLOCATED_STATE,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      ...CLEARED_NEWS_COLOCATED_STATE,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      ...CLEARED_DEVELOPING_EVENT_STATE,
    }));
  },

  selectTravelPlace: (id, source, coords = null) => {
    track('place_opened', { source: source ?? 'map' });
    developingEventDetailSeq += 1;
    set((state) => ({
      lens: 'travel',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      selection: { kind: 'travel_place', id },
      panel: { ...state.panel, open: true, section: 'travel', minimized: false, source },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedTravelPinId: id,
      travelFlyToCoordinates: coords,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      hoveredFoodPinId: null,
      isFoodListOpen: false,
      ...CLEARED_FOOD_COLOCATED_STATE,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      ...CLEARED_NEWS_COLOCATED_STATE,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      ...CLEARED_DEVELOPING_EVENT_STATE,
    }));
  },

  selectStory: (id, source, districtSlug = null) => {
    developingEventDetailSeq += 1;
    set((state) => ({
      lens: 'news',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      selection: { kind: 'story', id },
      panel: { ...state.panel, open: true, section: 'news', minimized: false, source },
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      hoveredFoodPinId: null,
      isFoodListOpen: false,
      ...CLEARED_FOOD_COLOCATED_STATE,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
      ...CLEARED_TRAVEL_COLOCATED_STATE,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      ...CLEARED_NEWS_COLOCATED_STATE,
      ...CLEARED_DEVELOPING_EVENT_STATE,
      ...(districtSlug
        ? {
            selectedDistrictCode: districtSlug,
            selectedDistrictPcode: districtSlugToPcode(districtSlug),
          }
        : {}),
    }));
  },

  setPanelSection: (section) =>
    set((state) => ({
      panel: { ...state.panel, section },
    })),

  setPanelDetent: (detent) => {
    if (get().panel.detent === detent && !get().panel.minimized) return;
    track('sheet_detent_changed', { to: detent });
    set((state) => ({
      panel: { ...state.panel, detent, minimized: false },
    }));
  },

  setPanelMinimized: (minimized) =>
    set((state) => ({
      panel: { ...state.panel, minimized },
    })),

  closePanel: () =>
    set((state) => ({
      closedDistrictPcode: state.selectedDistrictPcode ?? state.closedDistrictPcode,
      selection: null,
      panel: { ...state.panel, open: false, detent: 'peek', minimized: false },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      ...CLEARED_NEWS_COLOCATED_STATE,
      ...CLEARED_FOOD_COLOCATED_STATE,
      ...CLEARED_TRAVEL_COLOCATED_STATE,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
    })),

  hydratePreferences: () =>
    set((state) => {
      const storedTheme = readStoredTheme();
      const storedLang = readStoredLanguage();
      const nextTheme = storedTheme ?? state.theme;
      const nextLang = storedLang ?? state.language;
      if (nextTheme === state.theme && nextLang === state.language) return state;
      return { theme: nextTheme, language: nextLang };
    }),

  // ── Map UI Actions ──────────────────────────────────────────────────────

  setSelectedDistrict: (code) =>
    set((state) => ({
      selectedDistrictCode: code,
      selectedDistrictPcode: districtSlugToPcode(code),
      selection: code
        ? { kind: 'district', slug: code }
        : state.selection?.kind === 'district'
          ? null
          : state.selection,
    })),

  setHoveredDistrict: (code) => set({ hoveredDistrictCode: code }),

  setTheme: (theme) => {
    writeStorage(STORAGE_KEY_THEME, theme);
    set({ theme });
  },

  toggleTheme: () =>
    set((state) => {
      const next: Theme = state.theme === 'dark' ? 'light' : 'dark';
      writeStorage(STORAGE_KEY_THEME, next);
      return { theme: next };
    }),

  setHomeTheme: (homeTheme) => set({ homeTheme }),

  toggleHomeTheme: () =>
    set((state) => ({ homeTheme: state.homeTheme === 'dark' ? 'light' : 'dark' })),

  setLanguage: (language) => {
    writeStorage(STORAGE_KEY_LANG, language);
    set({ language });
  },

  toggleLanguage: () =>
    set((state) => {
      const next: Language = state.language === 'en' ? 'bn' : 'en';
      writeStorage(STORAGE_KEY_LANG, next);
      return { language: next };
    }),

  setActiveNewsCategory: (cat) => set({ activeNewsCategory: cat }),
  setSearchQuery: (q) => set({ searchQuery: q }),

  // ── Food Overlay Actions ────────────────────────────────────────────────

  openFoodPin: (pinId, coords = null) => {
    get().selectPlace(pinId, 'map', coords);
  },

  closeFoodPin: () =>
    set((state) => ({
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      selection: state.selection?.kind === 'place' ? null : state.selection,
      panel:
        state.selection?.kind === 'place'
          ? { ...state.panel, open: false, detent: 'peek' }
          : state.panel,
    })),

  setHoveredFoodPinId: (pinId) => set({ hoveredFoodPinId: pinId }),
  setFoodFlyToCoordinates: (coords) => set({ foodFlyToCoordinates: coords }),
  toggleFoodCategory: (category) =>
    set((state) => {
      const exists = state.foodCategories.includes(category);
      const next = exists
        ? state.foodCategories.filter((c) => c !== category)
        : [...state.foodCategories, category];
      return { foodCategories: next, ...CLEARED_FOOD_COLOCATED_STATE };
    }),
  setFoodCategories: (foodCategories) =>
    set({ foodCategories: [...foodCategories], ...CLEARED_FOOD_COLOCATED_STATE }),
  clearFoodCategories: () => set({ foodCategories: [], ...CLEARED_FOOD_COLOCATED_STATE }),
  setFoodDistrictPcode: (pcode) =>
    set({
      foodDistrictPcode: pcode ? pcode.toUpperCase() : null,
      ...CLEARED_FOOD_COLOCATED_STATE,
    }),
  setFoodHasVideoOnly: (foodHasVideoOnly) =>
    set({ foodHasVideoOnly, ...CLEARED_FOOD_COLOCATED_STATE }),
  setFoodSort: (foodSort) => set({ foodSort, ...CLEARED_FOOD_COLOCATED_STATE }),
  setFoodPins: (foodPins) => set({ foodPins }),
  setIsFoodListOpen: (isFoodListOpen) =>
    set(isFoodListOpen ? { isFoodListOpen } : { isFoodListOpen, ...CLEARED_FOOD_COLOCATED_STATE }),
  openColocatedFood: (memberIds, scopeLabel = null) => {
    developingEventDetailSeq += 1;
    set((state) => {
      const wasNews = state.lens === 'news';
      return {
        lens: 'food',
        previewLens: null,
        overlays:
          state.overlays.alerts || state.overlays.weather
            ? { ...state.overlays, alerts: false, weather: false }
            : state.overlays,
        isFoodListOpen: true,
        foodColocatedFilterIds: [...memberIds],
        foodColocatedLabel: scopeLabel ?? null,
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        selectedTravelPinId: null,
        travelFlyToCoordinates: null,
        hoveredTravelPinId: null,
        isTravelListOpen: false,
        ...CLEARED_TRAVEL_COLOCATED_STATE,
        selectedNewsPinId: null,
        hoveredNewsPinId: null,
        newsFlyToCoordinates: null,
        ...CLEARED_NEWS_COLOCATED_STATE,
        selectedAlertId: null,
        alertFlyToCoordinates: null,
        ...(wasNews ? { newsStatus: { ...state.newsStatus, sseConnected: false } } : {}),
        selectedDistrictCode: null,
        selectedDistrictPcode: null,
        selection: null,
        panel: {
          ...state.panel,
          open: false,
          section: 'food',
          detent: 'peek',
          minimized: false,
        },
        ...CLEARED_DEVELOPING_EVENT_STATE,
      };
    });
  },
  clearFoodColocatedFilter: () => set(CLEARED_FOOD_COLOCATED_STATE),
  setFoodPinsStatus: (patch) =>
    set((state) => ({
      foodPinsStatus: { ...state.foodPinsStatus, ...patch },
    })),
  triggerFoodReload: () =>
    set((state) => ({ foodReloadNonce: state.foodReloadNonce + 1 })),
  districtsReady: false,
  setDistrictsReady: (districtsReady) => set({ districtsReady }),
  setFoodToastMessage: (foodToastMessage) => set({ foodToastMessage }),

  // ── Travel Overlay Actions (v0.1) ───────────────────────────────────────

  openTravelPin: (pinId, coords = null) => {
    get().selectTravelPlace(pinId, 'map', coords);
  },

  closeTravelPin: () =>
    set((state) => ({
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      selection: state.selection?.kind === 'travel_place' ? null : state.selection,
      panel:
        state.selection?.kind === 'travel_place'
          ? { ...state.panel, open: false, detent: 'peek' }
          : state.panel,
    })),

  setHoveredTravelPinId: (hoveredTravelPinId) => set({ hoveredTravelPinId }),
  setTravelFlyToCoordinates: (travelFlyToCoordinates) => set({ travelFlyToCoordinates }),
  toggleTravelCategory: (category) =>
    set((state) => {
      const exists = state.travelCategories.includes(category);
      const next = exists
        ? state.travelCategories.filter((c) => c !== category)
        : [...state.travelCategories, category];
      return { travelCategories: next, ...CLEARED_TRAVEL_COLOCATED_STATE };
    }),
  setTravelCategories: (travelCategories) =>
    set({ travelCategories: [...travelCategories], ...CLEARED_TRAVEL_COLOCATED_STATE }),
  clearTravelCategories: () =>
    set({ travelCategories: [], ...CLEARED_TRAVEL_COLOCATED_STATE }),
  toggleTravelSeason: (season) =>
    set((state) => {
      const exists = state.travelSeasons.includes(season);
      const next = exists
        ? state.travelSeasons.filter((s) => s !== season)
        : [...state.travelSeasons, season];
      return { travelSeasons: next, ...CLEARED_TRAVEL_COLOCATED_STATE };
    }),
  setTravelSeasons: (travelSeasons) =>
    set({ travelSeasons: [...travelSeasons], ...CLEARED_TRAVEL_COLOCATED_STATE }),
  clearTravelSeasons: () => set({ travelSeasons: [], ...CLEARED_TRAVEL_COLOCATED_STATE }),
  setTravelDistrictPcode: (pcode) =>
    set({
      travelDistrictPcode: pcode ? pcode.toUpperCase() : null,
      ...CLEARED_TRAVEL_COLOCATED_STATE,
    }),
  setTravelHasVideoOnly: (travelHasVideoOnly) =>
    set({ travelHasVideoOnly, ...CLEARED_TRAVEL_COLOCATED_STATE }),
  setTravelShowNewsAlerts: (travelShowNewsAlerts) =>
    set((state) => {
      if (travelShowNewsAlerts !== false) {
        return { travelShowNewsAlerts };
      }
      const closeColocatedTravelNewsPanel =
        state.lens === 'travel' && state.newsColocatedTravelOnly;
      return {
        travelShowNewsAlerts,
        travelNewsAlertsSlice: null,
        ...CLEARED_NEWS_COLOCATED_STATE,
        ...(state.lens === 'travel'
          ? {
              selectedNewsPinId: null,
              hoveredNewsPinId: null,
              newsFlyToCoordinates: null,
              selection:
                state.selection?.kind === 'story' ||
                (closeColocatedTravelNewsPanel && state.selection?.kind === 'district')
                  ? null
                  : state.selection,
              ...(closeColocatedTravelNewsPanel
                ? {
                    panel: { ...resetSheetPanel(state.panel), open: false },
                    selectedDistrictCode: null,
                    selectedDistrictPcode: null,
                  }
                : state.selectedNewsPinId !== null
                  ? { panel: resetSheetPanel(state.panel) }
                  : {}),
            }
          : {}),
      };
    }),
  setTravelSort: (travelSort) => set({ travelSort, ...CLEARED_TRAVEL_COLOCATED_STATE }),
  setTravelPins: (travelPins) => set({ travelPins }),
  setIsTravelListOpen: (isTravelListOpen) =>
    set(
      isTravelListOpen
        ? { isTravelListOpen }
        : { isTravelListOpen, ...CLEARED_TRAVEL_COLOCATED_STATE }
    ),
  openColocatedTravel: (memberIds, scopeLabel = null) => {
    developingEventDetailSeq += 1;
    set((state) => {
      const wasNews = state.lens === 'news';
      const enteringTravel = state.lens !== 'travel';
      return {
        lens: 'travel',
        previewLens: null,
        overlays:
          state.overlays.alerts || state.overlays.weather
            ? { ...state.overlays, alerts: false, weather: false }
            : state.overlays,
        isTravelListOpen: true,
        travelColocatedFilterIds: [...memberIds],
        travelColocatedLabel: scopeLabel ?? null,
        selectedTravelPinId: null,
        travelFlyToCoordinates: null,
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        hoveredFoodPinId: null,
        isFoodListOpen: false,
        ...CLEARED_FOOD_COLOCATED_STATE,
        selectedNewsPinId: null,
        hoveredNewsPinId: null,
        newsFlyToCoordinates: null,
        ...CLEARED_NEWS_COLOCATED_STATE,
        selectedAlertId: null,
        alertFlyToCoordinates: null,
        ...(wasNews && !state.travelShowNewsAlerts
          ? { newsStatus: { ...state.newsStatus, sseConnected: false } }
          : {}),
        ...(enteringTravel
          ? {
              newsDate: getTodayBstDate(),
              newsScrubberMinute: null,
              travelNewsAlertsSlice: null,
            }
          : {}),
        selectedDistrictCode: null,
        selectedDistrictPcode: null,
        selection: null,
        panel: {
          ...state.panel,
          open: false,
          section: 'travel',
          detent: 'peek',
          minimized: false,
        },
        ...CLEARED_DEVELOPING_EVENT_STATE,
      };
    });
  },
  clearTravelColocatedFilter: () => set(CLEARED_TRAVEL_COLOCATED_STATE),
  setTravelPinsStatus: (patch) =>
    set((state) => ({
      travelPinsStatus: { ...state.travelPinsStatus, ...patch },
    })),
  triggerTravelReload: () =>
    set((state) => ({ travelReloadNonce: state.travelReloadNonce + 1 })),
  setTravelNewsAlertsSlice: (travelNewsAlertsSlice) => set({ travelNewsAlertsSlice }),
  openCoRenderedTravelAlertPin: (pinId, coords = null) => {
    developingEventDetailSeq += 1;
    set((state) => ({
      lens: 'travel',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      selection: { kind: 'story', id: pinId },
      panel: { ...resetSheetPanel(state.panel), open: false },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedNewsPinId: pinId,
      newsFlyToCoordinates: coords,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      ...CLEARED_NEWS_COLOCATED_STATE,
      ...CLEARED_DEVELOPING_EVENT_STATE,
    }));
  },

  openNewsPin: (pinId, coords = null) => {
    developingEventDetailSeq += 1;
    set((state) => ({
      lens: 'news',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      selection: { kind: 'story', id: pinId },
      panel: { ...resetSheetPanel(state.panel), open: false },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedNewsPinId: pinId,
      newsFlyToCoordinates: coords,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      isFoodListOpen: false,
      ...CLEARED_FOOD_COLOCATED_STATE,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
      ...CLEARED_TRAVEL_COLOCATED_STATE,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      ...CLEARED_NEWS_COLOCATED_STATE,
      ...CLEARED_DEVELOPING_EVENT_STATE,
    }));
  },
  closeNewsPin: () =>
    set((state) => ({
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      selection: state.selection?.kind === 'story' ? null : state.selection,
      panel:
        state.selection?.kind === 'story'
          ? { ...resetSheetPanel(state.panel), open: false }
          : state.selectedNewsPinId !== null
            ? resetSheetPanel(state.panel)
            : state.panel,
    })),
  setHoveredNewsPinId: (hoveredNewsPinId) => set({ hoveredNewsPinId }),
  setNewsFlyToCoordinates: (newsFlyToCoordinates) => set({ newsFlyToCoordinates }),
  setNewsDate: (newsDate) =>
    set((state) =>
      state.newsDate === newsDate
        ? state
        : {
            newsDate,
            newsDaySlice: null,
            travelNewsAlertsSlice: null,
            newsNationalClusters: [],
            selectedNewsPinId: null,
            newsFlyToCoordinates: null,
            selection: state.selection?.kind === 'story' ? null : state.selection,
            panel:
              state.selection?.kind === 'story'
                ? { ...resetSheetPanel(state.panel), open: false }
                : state.selectedNewsPinId !== null
                  ? resetSheetPanel(state.panel)
                  : state.panel,
            ...CLEARED_NEWS_COLOCATED_STATE,
          }
    ),
  setNewsScrubberMinute: (newsScrubberMinute) =>
    set((state) => ({
      newsScrubberMinute,
      ...clearHiddenSelectedNews(state, state.newsCategories, newsScrubberMinute),
    })),
  toggleNewsCategory: (category) =>
    set((state) => {
      const exists = state.newsCategories.includes(category);
      const next = exists
        ? state.newsCategories.filter((c) => c !== category)
        : [...state.newsCategories, category];
      return {
        newsCategories: next,
        ...clearHiddenSelectedNews(state, next, state.newsScrubberMinute),
      };
    }),
  clearNewsCategories: () =>
    set((state) => ({
      newsCategories: [],
      ...clearHiddenSelectedNews(state, [], state.newsScrubberMinute),
    })),
  openColocatedNews: (slug, memberIds, travelOnly, opts) => {
    developingEventDetailSeq += 1;
    set((state) => {
      const pcode = slug ? districtSlugToPcode(slug) : null;
      const hasValidDistrict = Boolean(slug && pcode);
      return {
        ...(hasValidDistrict
          ? {
              selection: { kind: 'district' as const, slug: slug as string },
              selectedDistrictCode: slug,
              selectedDistrictPcode: pcode,
            }
          : {
              selection: null,
              selectedDistrictCode: null,
              selectedDistrictPcode: null,
            }),
        panel: {
          ...state.panel,
          open: hasValidDistrict,
          section: 'news',
          minimized: false,
          source: 'news',
        },
        newsColocatedFilterIds: [...memberIds],
        newsColocatedTravelOnly: travelOnly,
        newsColocatedCategory: opts?.initialCategory ?? 'all',
        newsColocatedLabel: opts?.scopeLabel ?? null,
        newsColocatedScopeKind: opts?.scopeKind ?? null,
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        selectedTravelPinId: null,
        travelFlyToCoordinates: null,
        selectedNewsPinId: null,
        newsFlyToCoordinates: null,
        selectedAlertId: null,
        alertFlyToCoordinates: null,
        ...CLEARED_DEVELOPING_EVENT_STATE,
      };
    });
  },
  setNewsColocatedCategory: (newsColocatedCategory) => set({ newsColocatedCategory }),
  clearNewsColocatedFilter: () => set(CLEARED_NEWS_COLOCATED_STATE),
  setNewsDaySlice: (newsDaySlice) => set({ newsDaySlice }),
  upsertNewsFeature: (feature) =>
    set((state) => {
      const lookbackStart = bstDateMinuteToEpoch(state.newsDate, 0) - 7200;
      const dayEnd = bstDateMinuteToEpoch(state.newsDate, 1439) + 59;
      const inSliceWindow =
        feature.properties.event_time_epoch >= lookbackStart &&
        feature.properties.event_time_epoch <= dayEnd;
      if (!inSliceWindow) return state;

      const baseSlice: NewsDaySliceFeatureCollection = state.newsDaySlice ?? {
        type: 'FeatureCollection',
        metadata: {
          overlay: 'news',
          date: state.newsDate,
          timezone: 'Asia/Dhaka',
          window_default_minutes: 60,
          decay_tail_minutes: 60,
          lookback_start_epoch: lookbackStart,
        },
        features: [],
      };

      const existingIdx = baseSlice.features.findIndex((f) => f.id === feature.id);
      const nextFeatures =
        existingIdx >= 0
          ? baseSlice.features.map((f, idx) => (idx === existingIdx ? feature : f))
          : [...baseSlice.features, feature];

      let nextTravelAlertsSlice = state.travelNewsAlertsSlice;
      if (state.travelNewsAlertsSlice) {
        if (feature.properties.is_travel_alert) {
          const travelIdx = state.travelNewsAlertsSlice.features.findIndex(
            (f) => f.id === feature.id
          );
          const nextTravelFeatures =
            travelIdx >= 0
              ? state.travelNewsAlertsSlice.features.map((f, idx) =>
                  idx === travelIdx ? feature : f
                )
              : [...state.travelNewsAlertsSlice.features, feature];
          nextTravelAlertsSlice = {
            ...state.travelNewsAlertsSlice,
            features: nextTravelFeatures,
          };
        } else {
          const nextTravelFeatures = state.travelNewsAlertsSlice.features.filter(
            (f) => f.id !== feature.id
          );
          if (nextTravelFeatures.length !== state.travelNewsAlertsSlice.features.length) {
            nextTravelAlertsSlice = {
              ...state.travelNewsAlertsSlice,
              features: nextTravelFeatures,
            };
          }
        }
      }

      return {
        newsDaySlice: {
          ...baseSlice,
          features: nextFeatures,
        },
        travelNewsAlertsSlice: nextTravelAlertsSlice,
      };
    }),
  removeNewsFeature: (payload) =>
    set((state) => {
      const nextSelectedId =
        state.selectedNewsPinId === payload.id && payload.merged_into_id
          ? payload.merged_into_id
          : state.selectedNewsPinId;
      const nextSelection =
        state.selection?.kind === 'story' &&
        state.selection.id === payload.id &&
        payload.merged_into_id
          ? { kind: 'story' as const, id: payload.merged_into_id }
          : state.selection;
      const nextNationalClusters = state.newsNationalClusters.filter(
        (item) => item.id !== payload.id
      );
      const nationalChanged =
        nextNationalClusters.length !== state.newsNationalClusters.length;

      if (!state.newsDaySlice && !state.travelNewsAlertsSlice) {
        if (
          nextSelectedId === state.selectedNewsPinId &&
          nextSelection === state.selection &&
          !nationalChanged
        ) {
          return state;
        }
        return {
          selectedNewsPinId: nextSelectedId,
          selection: nextSelection,
          ...(nationalChanged ? { newsNationalClusters: nextNationalClusters } : {}),
        };
      }

      const matchesDate =
        payload.date === state.newsDate ||
        (state.newsDaySlice !== null && payload.date === state.newsDaySlice.metadata.date) ||
        (state.travelNewsAlertsSlice !== null &&
          payload.date === state.travelNewsAlertsSlice.metadata.date) ||
        Boolean(
          state.newsDaySlice?.features.some(
            (f) => f.id === payload.id && isoToBstDate(f.properties.event_time) === payload.date
          )
        ) ||
        Boolean(
          state.travelNewsAlertsSlice?.features.some(
            (f) => f.id === payload.id && isoToBstDate(f.properties.event_time) === payload.date
          )
        );

      if (!matchesDate) {
        if (
          nextSelectedId === state.selectedNewsPinId &&
          nextSelection === state.selection &&
          !nationalChanged
        ) {
          return state;
        }
        return {
          selectedNewsPinId: nextSelectedId,
          selection: nextSelection,
          ...(nationalChanged ? { newsNationalClusters: nextNationalClusters } : {}),
        };
      }

      let nextNewsDaySlice = state.newsDaySlice;
      if (state.newsDaySlice) {
        const nextFeatures = state.newsDaySlice.features.filter((f) => f.id !== payload.id);
        if (nextFeatures.length !== state.newsDaySlice.features.length) {
          nextNewsDaySlice = { ...state.newsDaySlice, features: nextFeatures };
        }
      }

      let nextTravelAlertsSlice = state.travelNewsAlertsSlice;
      if (state.travelNewsAlertsSlice) {
        const nextTravelFeatures = state.travelNewsAlertsSlice.features.filter(
          (f) => f.id !== payload.id
        );
        if (nextTravelFeatures.length !== state.travelNewsAlertsSlice.features.length) {
          nextTravelAlertsSlice = {
            ...state.travelNewsAlertsSlice,
            features: nextTravelFeatures,
          };
        }
      }

      return {
        selectedNewsPinId: nextSelectedId,
        selection: nextSelection,
        newsDaySlice: nextNewsDaySlice,
        travelNewsAlertsSlice: nextTravelAlertsSlice,
        ...(nationalChanged ? { newsNationalClusters: nextNationalClusters } : {}),
      };
    }),
  setNationalClusters: (newsNationalClusters) => set({ newsNationalClusters }),
  upsertNationalCluster: (detail) =>
    set((state) => {
      const eventDate = isoToBstDate(detail.event_time);
      if (eventDate && eventDate !== state.newsDate) return state;

      const exists = state.newsNationalClusters.some((item) => item.id === detail.id);
      const nextItems = exists
        ? state.newsNationalClusters.map((item) => (item.id === detail.id ? detail : item))
        : [detail, ...state.newsNationalClusters];

      return { newsNationalClusters: nextItems };
    }),
  setNewsStatus: (patch) =>
    set((state) => ({
      newsStatus: { ...state.newsStatus, ...patch },
    })),

  // ── Official Public-Safety Alerts Actions (v2.2) ────────────────────────

  setAlertsOverlay: (alertsOverlay) => set({ alertsOverlay }),

  setAlertsList: (items) => set({ alertsList: sortOfficialAlerts(items) }),

  upsertAlert: (payload) =>
    set((state) => {
      if (!payload.is_active) {
        return removeAlertFromState(state, payload.id);
      }

      const existingDetail =
        state.alertsList.find((a) => a.id === payload.id) ??
        state.alertsList.find((a) => a.source_id === payload.source_id) ??
        null;
      const nextDetail = alertUpsertedToDetail(payload, existingDetail);

      const hasDetail = state.alertsList.some((a) => a.id === payload.id);
      const nextList = sortOfficialAlerts(
        hasDetail
          ? state.alertsList.map((a) => (a.id === payload.id ? nextDetail : a))
          : [nextDetail, ...state.alertsList]
      );

      const existingFeature =
        state.alertsOverlay?.features.find((f) => f.id === payload.id) ?? null;

      const excludedByPriorityFilter =
        Boolean(state.alertsOverlay?.metadata.high_priority_only) &&
        !payload.is_high_priority;

      const nextFeature: AlertPinFeature | null = excludedByPriorityFilter
        ? null
        : alertUpsertedToFeature(payload, existingFeature, existingDetail);

      let nextOverlay = state.alertsOverlay;
      if (!nextFeature) {
        if (nextOverlay) {
          const filtered = nextOverlay.features.filter((f) => f.id !== payload.id);
          if (filtered.length !== nextOverlay.features.length) {
            nextOverlay = {
              ...nextOverlay,
              metadata: {
                ...nextOverlay.metadata,
                total_count: filtered.length,
              },
              features: filtered,
            };
          }
        }
      } else {
        const baseOverlay: AlertOverlayFeatureCollection = nextOverlay ?? {
          type: 'FeatureCollection',
          metadata: {
            overlay: 'alerts',
            timezone: 'Asia/Dhaka',
            high_priority_only: false,
            total_count: 0,
          },
          features: [],
        };
        const idx = baseOverlay.features.findIndex((f) => f.id === payload.id);
        const nextFeatures =
          idx >= 0
            ? baseOverlay.features.map((f, i) => (i === idx ? nextFeature : f))
            : [...baseOverlay.features, nextFeature];
        nextOverlay = {
          ...baseOverlay,
          metadata: {
            ...baseOverlay.metadata,
            total_count: nextFeatures.length,
          },
          features: nextFeatures,
        };
      }

      const prevReportedTotal = state.alertsStatus.reportedTotal;
      const nextAlertsStatus =
        !hasDetail && typeof prevReportedTotal === 'number'
          ? {
              ...state.alertsStatus,
              reportedTotal: prevReportedTotal + 1,
            }
          : state.alertsStatus;

      return {
        alertsList: nextList,
        alertsOverlay: nextOverlay,
        alertsStatus: nextAlertsStatus,
      };
    }),

  expireAlert: (payload) =>
    set((state) => {
      const id = typeof payload === 'string' ? payload : payload.id;
      return removeAlertFromState(state, id);
    }),

  openAlertDetail: (alertId, coords = null) => {
    developingEventDetailSeq += 1;
    set((state) => {
      const target = findAlertFilterTarget(state, alertId);
      const relaxedFilters: Partial<MapState> = target
        ? {
            ...(state.alertCategories.length > 0 &&
            !state.alertCategories.includes(target.alert_category)
              ? { alertCategories: [] }
              : {}),
            ...(state.alertSeverities.length > 0 &&
            !state.alertSeverities.includes(target.severity)
              ? { alertSeverities: [] }
              : {}),
            ...(state.alertHighPriorityOnly && !target.is_high_priority
              ? { alertHighPriorityOnly: false }
              : {}),
            ...(!state.alertShowNational && target.location_precision === 'National'
              ? { alertShowNational: true }
              : {}),
          }
        : {};
      return {
        lens: 'map',
        overlays:
          state.overlays.alerts && !state.overlays.weather
            ? state.overlays
            : { ...state.overlays, alerts: true, weather: false },
        ...relaxedFilters,
        selectedAlertId: alertId,
        alertFlyToCoordinates: coords,
        // Opening an alert clears the district, so keep the one the reader had for the drawer
        alertReaderDistrictPcode:
          state.selectedDistrictPcode ??
          (state.selectedAlertId !== null ? state.alertReaderDistrictPcode : null),
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        hoveredFoodPinId: null,
        isFoodListOpen: false,
        ...CLEARED_FOOD_COLOCATED_STATE,
        selectedTravelPinId: null,
        travelFlyToCoordinates: null,
        hoveredTravelPinId: null,
        isTravelListOpen: false,
        ...CLEARED_TRAVEL_COLOCATED_STATE,
        selectedNewsPinId: null,
        hoveredNewsPinId: null,
        newsFlyToCoordinates: null,
        selectedDistrictCode: null,
        selectedDistrictPcode: null,
        selection: null,
        panel: { ...resetSheetPanel(state.panel), open: false },
        ...CLEARED_NEWS_COLOCATED_STATE,
        ...CLEARED_DEVELOPING_EVENT_STATE,
      };
    });
  },

  closeAlertDetail: () =>
    set((state) => ({
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      panel:
        state.selectedAlertId !== null ? resetSheetPanel(state.panel) : state.panel,
    })),

  setHoveredAlertPinId: (hoveredAlertPinId) => set({ hoveredAlertPinId }),

  setAlertFlyToCoordinates: (alertFlyToCoordinates) => set({ alertFlyToCoordinates }),

  setAlertsStatus: (patch) =>
    set((state) => ({
      alertsStatus: { ...state.alertsStatus, ...patch },
    })),

  toggleAlertCategory: (category) =>
    set((state) => {
      const alertCategories = state.alertCategories.includes(category)
        ? state.alertCategories.filter((c) => c !== category)
        : [...state.alertCategories, category];
      return {
        alertCategories,
        ...clearHiddenSelectedAlert(state, {
          categories: alertCategories,
          severities: state.alertSeverities,
          highPriorityOnly: state.alertHighPriorityOnly,
          showNational: state.alertShowNational,
        }),
      };
    }),

  setAlertCategories: (alertCategories) =>
    set((state) => ({
      alertCategories,
      ...clearHiddenSelectedAlert(state, {
        categories: alertCategories,
        severities: state.alertSeverities,
        highPriorityOnly: state.alertHighPriorityOnly,
        showNational: state.alertShowNational,
      }),
    })),

  toggleAlertSeverity: (severity) =>
    set((state) => {
      const alertSeverities = state.alertSeverities.includes(severity)
        ? state.alertSeverities.filter((s) => s !== severity)
        : [...state.alertSeverities, severity];
      return {
        alertSeverities,
        ...clearHiddenSelectedAlert(state, {
          categories: state.alertCategories,
          severities: alertSeverities,
          highPriorityOnly: state.alertHighPriorityOnly,
          showNational: state.alertShowNational,
        }),
      };
    }),

  setAlertHighPriorityOnly: (alertHighPriorityOnly) =>
    set((state) => ({
      alertHighPriorityOnly,
      ...clearHiddenSelectedAlert(state, {
        categories: state.alertCategories,
        severities: state.alertSeverities,
        highPriorityOnly: alertHighPriorityOnly,
        showNational: state.alertShowNational,
      }),
    })),

  setAlertShowNational: (alertShowNational) =>
    set((state) => ({
      alertShowNational,
      ...clearHiddenSelectedAlert(state, {
        categories: state.alertCategories,
        severities: state.alertSeverities,
        highPriorityOnly: state.alertHighPriorityOnly,
        showNational: alertShowNational,
      }),
    })),

  resetAlertFilters: () =>
    set({
      alertCategories: [],
      alertSeverities: [],
      alertHighPriorityOnly: false,
      alertShowNational: true,
    }),

  // ── Developing Events & Event Story Mode Actions (v2.5) ─────────────────

  setDevelopingEvents: ({ spotlight, others }) =>
    set({
      developingEvents: {
        spotlight,
        others: [...others],
      },
    }),

  upsertDevelopingEvent: (summary) =>
    set((state) => {
      if (summary.status === 'resolved' || summary.status === 'archived') {
        const allRemaining = [
          ...(state.developingEvents.spotlight ? [state.developingEvents.spotlight] : []),
          ...state.developingEvents.others,
        ].filter((ev) => ev.id !== summary.id);
        const sorted = sortDevelopingEventSummaries(allRemaining);
        return {
          developingEvents: {
            spotlight: sorted[0] ?? null,
            others: sorted.slice(1),
          },
          activeDevelopingEventDetail:
            state.activeDevelopingEventId === summary.id &&
            state.activeDevelopingEventDetail
              ? { ...state.activeDevelopingEventDetail, ...summary }
              : state.activeDevelopingEventDetail,
        };
      }

      const combined = [
        ...(state.developingEvents.spotlight ? [state.developingEvents.spotlight] : []),
        ...state.developingEvents.others,
      ];
      const existingIdx = combined.findIndex((ev) => ev.id === summary.id);
      const nextList =
        existingIdx >= 0
          ? combined.map((ev, idx) => (idx === existingIdx ? summary : ev))
          : [...combined, summary];
      const sorted = sortDevelopingEventSummaries(nextList);

      return {
        developingEvents: {
          spotlight: sorted[0] ?? null,
          others: sorted.slice(1),
        },
        activeDevelopingEventDetail:
          state.activeDevelopingEventId === summary.id && state.activeDevelopingEventDetail
            ? { ...state.activeDevelopingEventDetail, ...summary }
            : state.activeDevelopingEventDetail,
      };
    }),

  retireDevelopingEvent: ({ id, status }) =>
    set((state) => {
      const remaining = [
        ...(state.developingEvents.spotlight ? [state.developingEvents.spotlight] : []),
        ...state.developingEvents.others,
      ].filter((ev) => ev.id !== id);
      const sorted = sortDevelopingEventSummaries(remaining);

      return {
        developingEvents: {
          spotlight: sorted[0] ?? null,
          others: sorted.slice(1),
        },
        activeDevelopingEventDetail:
          state.activeDevelopingEventId === id && state.activeDevelopingEventDetail
            ? { ...state.activeDevelopingEventDetail, status }
            : state.activeDevelopingEventDetail,
      };
    }),

  enterDevelopingEvent: (id, bstDate = null) => {
    const reqSeq = ++developingEventDetailSeq;
    const prev = get();
    const sameEvent = prev.activeDevelopingEventId === id;
    const nextBstDate = bstDate ?? null;
    const keepFilters = sameEvent && nextBstDate === prev.selectedEventBstDate;

    set((state) => ({
      lens: 'news',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      previewLens: null,
      selection: null,
      panel: { ...resetSheetPanel(state.panel), open: false },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      hoveredFoodPinId: null,
      isFoodListOpen: false,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
      selectedNewsPinId: null,
      hoveredNewsPinId: null,
      newsFlyToCoordinates: null,
      selectedAlertId: null,
      alertFlyToCoordinates: null,
      activeDevelopingEventId: id,
      activeDevelopingEventDetail: sameEvent ? state.activeDevelopingEventDetail : null,
      selectedEventBstDate: nextBstDate,
      selectedEventStepId: sameEvent ? state.selectedEventStepId : null,
      selectedEventStepFocusNonce: sameEvent ? state.selectedEventStepFocusNonce : 0,
      eventLocationFilter: keepFilters ? state.eventLocationFilter : null,
      eventLocationFilterFocusNonce: sameEvent ? state.eventLocationFilterFocusNonce : 0,
      eventCategoryFilter: keepFilters ? state.eventCategoryFilter : null,
      hoveredEventDistrictSlug: null,
      eventReplayPlaying: false,
      ...CLEARED_NEWS_COLOCATED_STATE,
      ...CLEARED_FOOD_COLOCATED_STATE,
      ...CLEARED_TRAVEL_COLOCATED_STATE,
    }));

    const newsService = getNewsService();
    if (!newsService) {
      const mockDetail = getMockDevelopingEventDetail(id);
      if (
        mockDetail &&
        reqSeq === developingEventDetailSeq &&
        get().activeDevelopingEventId === id
      ) {
        set({ activeDevelopingEventDetail: mockDetail });
      }
      return;
    }

    newsService
      .getDevelopingEventDetail(id)
      .then((detail) => {
        if (reqSeq !== developingEventDetailSeq || get().activeDevelopingEventId !== id) {
          return;
        }
        set((state) => {
          const filteredStepId =
            state.selectedEventStepId &&
            detail.developments.some(
              (d) =>
                d.cluster.id === state.selectedEventStepId &&
                (state.selectedEventBstDate === null ||
                  d.bst_date === state.selectedEventBstDate)
            )
              ? state.selectedEventStepId
              : null;
          return {
            activeDevelopingEventDetail: detail,
            selectedEventStepId: filteredStepId,
          };
        });
      })
      .catch((err: unknown) => {
        if (reqSeq !== developingEventDetailSeq || get().activeDevelopingEventId !== id) {
          return;
        }
        if (isNewsApiError(err) && (err.code === 'EVENT_NOT_FOUND' || err.code === 'INVALID_ID')) {
          return;
        }
        const mockFallback = getMockDevelopingEventDetail(id);
        if (mockFallback) {
          set({ activeDevelopingEventDetail: mockFallback });
        }
      });
  },

  exitDevelopingEvent: () => {
    developingEventDetailSeq += 1;
    set((state) => ({
      ...CLEARED_DEVELOPING_EVENT_STATE,
      panel:
        state.activeDevelopingEventId !== null
          ? resetSheetPanel(state.panel)
          : state.panel,
    }));
  },

  setEventDayFilter: (bstDate) =>
    set((state) => {
      const keepStep =
        bstDate === null ||
        !state.selectedEventStepId ||
        Boolean(
          state.activeDevelopingEventDetail?.developments.some(
            (d) => d.cluster.id === state.selectedEventStepId && d.bst_date === bstDate
          )
        );
      return {
        selectedEventBstDate: bstDate,
        selectedEventStepId: keepStep ? state.selectedEventStepId : null,
        eventLocationFilter: null,
        eventCategoryFilter: null,
        hoveredEventDistrictSlug: null,
      };
    }),

  selectEventStep: (clusterId, opts) =>
    set((state) => {
      if (clusterId === null) {
        return { selectedEventStepId: null };
      }
      const next: Partial<MapState> = {
        selectedEventStepId: clusterId,
        eventReplayPlaying: false,
      };
      if (
        state.eventLocationFilter &&
        !state.eventLocationFilter.clusterIds.includes(clusterId)
      ) {
        next.eventLocationFilter = null;
      }
      if (state.eventCategoryFilter && state.activeDevelopingEventDetail) {
        const step = state.activeDevelopingEventDetail.developments.find(
          (d) => d.cluster.id === clusterId
        );
        if (step && step.cluster.category !== state.eventCategoryFilter) {
          next.eventCategoryFilter = null;
        }
      }
      if (opts?.focusDrawer) {
        next.selectedEventStepFocusNonce = state.selectedEventStepFocusNonce + 1;
        if (state.panel.minimized || state.panel.detent === 'peek') {
          next.panel = {
            ...state.panel,
            minimized: false,
            detent: state.panel.detent === 'peek' ? 'half' : state.panel.detent,
          };
        }
      }
      return next;
    }),
  setEventMapView: (eventMapView) => set({ eventMapView }),
  setEventShowFlowArcs: (eventShowFlowArcs) => set({ eventShowFlowArcs }),
  setEventShowDistrictHeat: (eventShowDistrictHeat) => set({ eventShowDistrictHeat }),
  setEventShowMilestones: (eventShowMilestones) => set({ eventShowMilestones }),
  setEventAutoDissolveHeatmap: (eventAutoDissolveHeatmap) => set({ eventAutoDissolveHeatmap }),
  setEventLocationFilter: (eventLocationFilter, opts) =>
    set((state) => {
      const next: Partial<MapState> = {
        eventLocationFilter,
        eventCategoryFilter: null,
        hoveredEventDistrictSlug: null,
      };
      if (eventLocationFilter !== null) {
        next.eventReplayPlaying = false;
        // Clear any previously expanded step so the filtered timeline starts cleanly
        if (
          opts?.focusDrawer ||
          (state.selectedEventStepId &&
            !eventLocationFilter.clusterIds.includes(state.selectedEventStepId))
        ) {
          next.selectedEventStepId = null;
        }
        if (opts?.focusDrawer) {
          next.eventLocationFilterFocusNonce = state.eventLocationFilterFocusNonce + 1;
          if (state.panel.minimized || state.panel.detent === 'peek') {
            next.panel = {
              ...state.panel,
              minimized: false,
              detent: state.panel.detent === 'peek' ? 'half' : state.panel.detent,
            };
          }
        }
      }
      return next;
    }),
  setEventCategoryFilter: (eventCategoryFilter) =>
    set({ eventCategoryFilter, hoveredEventDistrictSlug: null }),
  setHoveredEventDistrictSlug: (hoveredEventDistrictSlug) => set({ hoveredEventDistrictSlug }),
  setEventReplayPlaying: (eventReplayPlaying) => set({ eventReplayPlaying }),

  // ── Weather Overlay Actions (Phase 3) ───────────────────────────────────

  setWeatherMetric: (weatherMetric) => set({ weatherMetric }),
  setWeatherHour: (weatherHour) => set({ weatherHour }),
  setWeatherOverlay: (weatherOverlay) => set({ weatherOverlay }),
  retryWeather: () => set((state) => ({ weatherReloadSeq: state.weatherReloadSeq + 1 })),
  setWeatherStatus: (patch) =>
    set((state) => ({
      weatherStatus: { ...state.weatherStatus, ...patch },
    })),
}));

/**
 * The saved site theme, safe to read while hydrating: the server only knows the light default, so
 * the first client render matches it and the saved theme follows at once.
 */
export function useSiteTheme(): Theme {
  return useSyncExternalStore(
    useMapStore.subscribe,
    () => useMapStore.getState().theme,
    () => 'light'
  );
}
