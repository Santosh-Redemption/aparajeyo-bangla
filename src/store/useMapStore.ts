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
  getTodayBstDate,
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
  sortOfficialAlerts,
} from '@/lib/alerts';
import { track } from '@/lib/analytics';
import { districtSlugToPcode } from '@/lib/districtPcodes';

export const STORAGE_KEY_THEME = 'ab.theme';
export const STORAGE_KEY_LANG = 'ab.lang';

export type MapLens = 'map' | 'food' | 'news' | 'travel';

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
  newsDaySlice: NewsDaySliceFeatureCollection | null;
  newsNationalClusters: NewsPinDetail[];
  newsStatus: NewsStatus;

  // Official Public-Safety Alerts overlay state (v2.2 / v2.3)
  alertsOverlay: AlertOverlayFeatureCollection | null;
  alertsList: AlertDetail[];
  selectedAlertId: string | null;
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

  // Weather overlay state (Phase 3)
  weatherMetric: WeatherUiMetric;
  weatherHour: number | null;
  weatherOverlay: WeatherOverlayResponse | null;
  weatherStatus: WeatherStatus;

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
  setFoodPinsStatus: (patch: Partial<FoodPinsStatus>) => void;
  triggerFoodReload: () => void;
  setFoodToastMessage: (msg: string | null) => void;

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
    }
  ) => void;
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
  selectEventStep: (clusterId: string | null) => void;

  // Weather overlay actions (Phase 3)
  setWeatherMetric: (metric: WeatherUiMetric) => void;
  setWeatherHour: (hour: number | null) => void;
  setWeatherOverlay: (payload: WeatherOverlayResponse | null) => void;
  setWeatherStatus: (patch: Partial<WeatherStatus>) => void;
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
} as const;

const CLEARED_NEWS_COLOCATED_STATE = {
  newsColocatedFilterIds: null,
  newsColocatedTravelOnly: false,
  newsColocatedCategory: 'all' as const,
  newsColocatedLabel: null,
} as const;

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
  const nextList = state.alertsList.filter((a) => a.id !== alertId);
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
    selectedAlertId: clearedSelection ? null : state.selectedAlertId,
    alertFlyToCoordinates: clearedSelection ? null : state.alertFlyToCoordinates,
    hoveredAlertPinId: state.hoveredAlertPinId === alertId ? null : state.hoveredAlertPinId,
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
  newsDate: getTodayBstDate(),
  newsScrubberMinute: null,
  newsCategories: [],
  newsColocatedFilterIds: null,
  newsColocatedTravelOnly: false,
  newsColocatedCategory: 'all',
  newsColocatedLabel: null,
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

  weatherMetric: 'rain',
  weatherHour: null,
  weatherOverlay: null,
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
      const newsCleanup =
        leavingNews || (leavingTravel && nextLens !== 'news')
          ? {
              selectedNewsPinId: null,
              hoveredNewsPinId: null,
              newsFlyToCoordinates: null,
              ...(leavingNews
                ? {
                    newsStatus: { ...state.newsStatus, sseConnected: false },
                    ...CLEARED_DEVELOPING_EVENT_STATE,
                  }
                : {}),
            }
          : {};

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
          panel: { ...state.panel, open: false, section: nextSection, minimized: false },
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
          newsColocatedFilterIds: null,
          newsColocatedTravelOnly: false,
          newsColocatedCategory: 'all',
          newsColocatedLabel: null,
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
          newsColocatedFilterIds: null,
          newsColocatedTravelOnly: false,
          newsColocatedCategory: 'all',
          newsColocatedLabel: null,
          ...newsCleanup,
        };
      }

      return {
        lens: nextLens,
        previewLens: null,
        ...nextOverlays,
        panel: { ...state.panel, section: nextSection },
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
        newsColocatedFilterIds: null,
        newsColocatedTravelOnly: false,
        newsColocatedCategory: 'all',
        newsColocatedLabel: null,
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
              : { ...state.panel, open: false, section: 'overview', minimized: false },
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
            ...CLEARED_DEVELOPING_EVENT_STATE,
          };
        }
        if (isDistrict && state.panel.open) {
          return {
            overlays,
            panel: { ...state.panel, section: 'alerts', minimized: false },
            ...CLEARED_NEWS_COLOCATED_STATE,
          };
        }
        return { overlays, ...CLEARED_NEWS_COLOCATED_STATE };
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
              : { ...state.panel, open: false, section: 'weather', minimized: false },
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
          };
        }
        return {
          overlays,
          selectedAlertId: null,
          alertFlyToCoordinates: null,
          ...CLEARED_NEWS_COLOCATED_STATE,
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
        newsColocatedFilterIds: null,
        newsColocatedTravelOnly: false,
        newsColocatedCategory: 'all',
        newsColocatedLabel: null,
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
      selectedFoodPinId: id,
      foodFlyToCoordinates: coords,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      newsColocatedFilterIds: null,
      newsColocatedTravelOnly: false,
      newsColocatedCategory: 'all',
      newsColocatedLabel: null,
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
      selectedTravelPinId: id,
      travelFlyToCoordinates: coords,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      hoveredFoodPinId: null,
      isFoodListOpen: false,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
      newsColocatedFilterIds: null,
      newsColocatedTravelOnly: false,
      newsColocatedCategory: 'all',
      newsColocatedLabel: null,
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
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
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
      newsColocatedFilterIds: null,
      newsColocatedTravelOnly: false,
      newsColocatedCategory: 'all',
      newsColocatedLabel: null,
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
      return { foodCategories: next };
    }),
  setFoodCategories: (foodCategories) => set({ foodCategories: [...foodCategories] }),
  clearFoodCategories: () => set({ foodCategories: [] }),
  setFoodDistrictPcode: (pcode) =>
    set({ foodDistrictPcode: pcode ? pcode.toUpperCase() : null }),
  setFoodHasVideoOnly: (foodHasVideoOnly) => set({ foodHasVideoOnly }),
  setFoodSort: (foodSort) => set({ foodSort }),
  setFoodPins: (foodPins) => set({ foodPins }),
  setIsFoodListOpen: (isFoodListOpen) => set({ isFoodListOpen }),
  setFoodPinsStatus: (patch) =>
    set((state) => ({
      foodPinsStatus: { ...state.foodPinsStatus, ...patch },
    })),
  triggerFoodReload: () =>
    set((state) => ({ foodReloadNonce: state.foodReloadNonce + 1 })),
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
      return { travelCategories: next };
    }),
  setTravelCategories: (travelCategories) => set({ travelCategories: [...travelCategories] }),
  clearTravelCategories: () => set({ travelCategories: [] }),
  toggleTravelSeason: (season) =>
    set((state) => {
      const exists = state.travelSeasons.includes(season);
      const next = exists
        ? state.travelSeasons.filter((s) => s !== season)
        : [...state.travelSeasons, season];
      return { travelSeasons: next };
    }),
  setTravelSeasons: (travelSeasons) => set({ travelSeasons: [...travelSeasons] }),
  clearTravelSeasons: () => set({ travelSeasons: [] }),
  setTravelDistrictPcode: (pcode) =>
    set({ travelDistrictPcode: pcode ? pcode.toUpperCase() : null }),
  setTravelHasVideoOnly: (travelHasVideoOnly) => set({ travelHasVideoOnly }),
  setTravelShowNewsAlerts: (travelShowNewsAlerts) =>
    set((state) => ({
      travelShowNewsAlerts,
      ...(travelShowNewsAlerts === false && state.lens === 'travel'
        ? {
            selectedNewsPinId: null,
            hoveredNewsPinId: null,
            newsFlyToCoordinates: null,
            selection: state.selection?.kind === 'story' ? null : state.selection,
          }
        : {}),
    })),
  setTravelSort: (travelSort) => set({ travelSort }),
  setTravelPins: (travelPins) => set({ travelPins }),
  setIsTravelListOpen: (isTravelListOpen) => set({ isTravelListOpen }),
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
      panel: { ...state.panel, open: false, detent: 'peek' },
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
      panel: { ...state.panel, open: false, detent: 'peek' },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedNewsPinId: pinId,
      newsFlyToCoordinates: coords,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      isFoodListOpen: false,
      selectedTravelPinId: null,
      travelFlyToCoordinates: null,
      hoveredTravelPinId: null,
      isTravelListOpen: false,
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
          ? { ...state.panel, open: false, detent: 'peek' }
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
            ...CLEARED_NEWS_COLOCATED_STATE,
          }
    ),
  setNewsScrubberMinute: (newsScrubberMinute) => set({ newsScrubberMinute }),
  toggleNewsCategory: (category) =>
    set((state) => {
      const exists = state.newsCategories.includes(category);
      const next = exists
        ? state.newsCategories.filter((c) => c !== category)
        : [...state.newsCategories, category];
      return { newsCategories: next };
    }),
  clearNewsCategories: () => set({ newsCategories: [] }),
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
          open: true,
          section: 'news',
          minimized: false,
          source: 'news',
        },
        newsColocatedFilterIds: [...memberIds],
        newsColocatedTravelOnly: travelOnly,
        newsColocatedCategory: opts?.initialCategory ?? 'all',
        newsColocatedLabel: opts?.scopeLabel ?? null,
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
  clearNewsColocatedFilter: () =>
    set({
      newsColocatedFilterIds: null,
      newsColocatedTravelOnly: false,
      newsColocatedCategory: 'all',
      newsColocatedLabel: null,
    }),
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

      return {
        alertsList: nextList,
        alertsOverlay: nextOverlay,
      };
    }),

  expireAlert: (payload) =>
    set((state) => {
      const id = typeof payload === 'string' ? payload : payload.id;
      return removeAlertFromState(state, id);
    }),

  openAlertDetail: (alertId, coords = null) => {
    developingEventDetailSeq += 1;
    set((state) => ({
      lens: 'map',
      overlays:
        state.overlays.alerts && !state.overlays.weather
          ? state.overlays
          : { ...state.overlays, alerts: true, weather: false },
      selectedAlertId: alertId,
      alertFlyToCoordinates: coords,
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
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selection: null,
      panel: { ...state.panel, open: false, detent: 'peek' },
      ...CLEARED_NEWS_COLOCATED_STATE,
      ...CLEARED_DEVELOPING_EVENT_STATE,
    }));
  },

  closeAlertDetail: () =>
    set({
      selectedAlertId: null,
      alertFlyToCoordinates: null,
    }),

  setHoveredAlertPinId: (hoveredAlertPinId) => set({ hoveredAlertPinId }),

  setAlertFlyToCoordinates: (alertFlyToCoordinates) => set({ alertFlyToCoordinates }),

  setAlertsStatus: (patch) =>
    set((state) => ({
      alertsStatus: { ...state.alertsStatus, ...patch },
    })),

  toggleAlertCategory: (category) =>
    set((state) => ({
      alertCategories: state.alertCategories.includes(category)
        ? state.alertCategories.filter((c) => c !== category)
        : [...state.alertCategories, category],
    })),

  setAlertCategories: (alertCategories) => set({ alertCategories }),

  toggleAlertSeverity: (severity) =>
    set((state) => ({
      alertSeverities: state.alertSeverities.includes(severity)
        ? state.alertSeverities.filter((s) => s !== severity)
        : [...state.alertSeverities, severity],
    })),

  setAlertHighPriorityOnly: (alertHighPriorityOnly) => set({ alertHighPriorityOnly }),

  setAlertShowNational: (alertShowNational) => set({ alertShowNational }),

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

    set((state) => ({
      lens: 'news',
      overlays:
        state.overlays.alerts || state.overlays.weather
          ? { ...state.overlays, alerts: false, weather: false }
          : state.overlays,
      previewLens: null,
      selection: null,
      panel: { ...state.panel, open: false, detent: 'peek' },
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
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
      selectedEventBstDate: bstDate ?? null,
      selectedEventStepId: sameEvent ? state.selectedEventStepId : null,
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
    set(CLEARED_DEVELOPING_EVENT_STATE);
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
      };
    }),

  selectEventStep: (clusterId) => set({ selectedEventStepId: clusterId }),

  // ── Weather Overlay Actions (Phase 3) ───────────────────────────────────

  setWeatherMetric: (weatherMetric) => set({ weatherMetric }),
  setWeatherHour: (weatherHour) => set({ weatherHour }),
  setWeatherOverlay: (weatherOverlay) => set({ weatherOverlay }),
  setWeatherStatus: (patch) =>
    set((state) => ({
      weatherStatus: { ...state.weatherStatus, ...patch },
    })),
}));
