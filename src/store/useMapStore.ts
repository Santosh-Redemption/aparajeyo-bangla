import { create } from 'zustand';
import type {
  FoodCategory,
  FoodClientErrorCode,
  FoodPinFeature,
  FoodPinSort,
  LngLat,
} from '@/features/food';
import {
  bstDateMinuteToEpoch,
  getTodayBstDate,
  isoToBstDate,
  type ClusterRemovedPayload,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
  type NewsPinDetail,
  type NewsPinFeature,
} from '@/features/news';
import type { MapLayerType, Theme, Language, NewsCategory } from '@/types';
import { districtPcodeToSlug, districtSlugToPcode } from '@/lib/districtPcodes';

export const STORAGE_KEY_THEME = 'ab.theme';
export const STORAGE_KEY_LANG = 'ab.lang';

export type MapLens = 'map' | 'food' | 'news';

export interface MapOverlays {
  alerts: boolean;
  labels: 'auto' | 'off';
}

export type MapSelection =
  | null
  | { kind: 'district'; slug: string }
  | { kind: 'place'; id: string }
  | { kind: 'story'; id: string };

export type PanelSection = 'overview' | 'alerts' | 'news' | 'food';
export type PanelDetent = 'peek' | 'half' | 'full';
export type SelectionSource = 'map' | 'alert' | 'news' | 'search' | 'url';

export interface MapPanelState {
  open: boolean;
  section: PanelSection;
  detent: PanelDetent;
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

export interface NewsStatus {
  loading: boolean;
  sseConnected: boolean;
  error: string | null;
}

/** Derives the legacy `activeLayers` Set from the v2 `(lens, overlays)` state. */
export function deriveActiveLayers(
  lens: MapLens,
  overlays: MapOverlays
): Set<MapLayerType> {
  const next = new Set<MapLayerType>();
  if (overlays.alerts) next.add('priority');
  if (lens === 'news') next.add('news');
  if (lens === 'food') next.add('food');
  if (overlays.labels === 'auto') next.add('civic');
  return next;
}

/** Default panel section corresponding to a lens. */
export function sectionForLens(lens: MapLens): PanelSection {
  switch (lens) {
    case 'food':
      return 'food';
    case 'news':
      return 'news';
    case 'map':
    default:
      return 'overview';
  }
}

/** Panel section when opening a district, based on interaction source and active lens. */
export function sectionForDistrict(
  lens: MapLens,
  source?: SelectionSource
): PanelSection {
  if (source === 'alert') return 'alerts';
  if (source === 'news') return 'news';
  return sectionForLens(lens);
}

function drawerTabForSection(
  section: PanelSection,
  fallback: 'priority' | 'news' | 'info' = 'priority'
): 'priority' | 'news' | 'info' {
  switch (section) {
    case 'alerts':
      return 'priority';
    case 'news':
      return 'news';
    case 'overview':
      return 'info';
    case 'food':
    default:
      return fallback;
  }
}

function sectionForDrawerTab(tab: 'priority' | 'news' | 'info'): PanelSection {
  switch (tab) {
    case 'priority':
      return 'alerts';
    case 'news':
      return 'news';
    case 'info':
      return 'overview';
  }
}

function readStorage(key: string): string | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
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
  overlays: MapOverlays;
  selection: MapSelection;
  panel: MapPanelState;

  // Legacy / compatibility state (kept in sync with v2 model)
  /** District slug (GeoJSON `district_code`, e.g. `tangail`). */
  selectedDistrictCode: string | null;
  /** ADM2_PCODE of the selected district (e.g. `BD3093`); always in sync with `selectedDistrictCode`. */
  selectedDistrictPcode: string | null;
  hoveredDistrictCode: string | null;
  /** Derived from `(lens, overlays)` for v1 compatibility. */
  activeLayers: Set<MapLayerType>;
  theme: Theme;
  homeTheme: Theme;
  language: Language;
  activeNewsCategory: NewsCategory;
  searchQuery: string;
  isDrawerOpen: boolean;
  drawerActiveTab: 'priority' | 'news' | 'info';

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

  // News overlay state
  selectedNewsPinId: string | null;
  hoveredNewsPinId: string | null;
  newsFlyToCoordinates: LngLat | null;
  newsDate: string;
  newsScrubberMinute: number | null;
  newsCategories: ContractNewsCategory[];
  newsDaySlice: NewsDaySliceFeatureCollection | null;
  newsNationalClusters: NewsPinDetail[];
  newsStatus: NewsStatus;

  // v2 actions
  setLens: (lens: MapLens) => void;
  setOverlay: <K extends keyof MapOverlays>(key: K, value: MapOverlays[K]) => void;
  selectDistrict: (slug: string, source?: SelectionSource) => void;
  selectPlace: (id: string, source?: SelectionSource, coords?: LngLat | null) => void;
  /**
   * Select a news story. When `districtSlug` is given (e.g. from search), the story's
   * district panel opens on its News section so the story is visible in context.
   */
  selectStory: (id: string, source?: SelectionSource, districtSlug?: string | null) => void;
  setPanelSection: (section: PanelSection) => void;
  setPanelDetent: (detent: PanelDetent) => void;
  closePanel: () => void;
  hydratePreferences: () => void;

  // Legacy / compatibility actions
  setSelectedDistrict: (code: string | null) => void;
  setHoveredDistrict: (code: string | null) => void;
  toggleLayer: (layer: MapLayerType) => void;
  enableLayer: (layer: MapLayerType) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setHomeTheme: (theme: Theme) => void;
  toggleHomeTheme: () => void;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  setActiveNewsCategory: (cat: NewsCategory) => void;
  setSearchQuery: (q: string) => void;
  setDrawerActiveTab: (tab: 'priority' | 'news' | 'info') => void;
  openDrawer: (districtCode: string, tab?: 'priority' | 'news' | 'info') => void;
  closeDrawer: () => void;
  /** Select (or clear with `null`) a district by ADM2_PCODE, keeping slug + pcode in sync. */
  selectDistrictByPcode: (pcode: string | null, options?: { openDrawer?: boolean }) => void;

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

  // News overlay actions
  openNewsPin: (pinId: string, coords?: LngLat | null) => void;
  closeNewsPin: () => void;
  setHoveredNewsPinId: (pinId: string | null) => void;
  setNewsFlyToCoordinates: (coords: LngLat | null) => void;
  setNewsDate: (date: string) => void;
  setNewsScrubberMinute: (minute: number | null) => void;
  toggleNewsCategory: (category: ContractNewsCategory) => void;
  clearNewsCategories: () => void;
  setNewsDaySlice: (fc: NewsDaySliceFeatureCollection | null) => void;
  upsertNewsFeature: (feature: NewsPinFeature) => void;
  removeNewsFeature: (payload: ClusterRemovedPayload) => void;
  setNationalClusters: (items: NewsPinDetail[]) => void;
  upsertNationalCluster: (detail: NewsPinDetail) => void;
  setNewsStatus: (patch: Partial<NewsStatus>) => void;
}

// Calm first-visit defaults (SPEC.md §2.1 & Chunk 4)
const INITIAL_LENS: MapLens = 'map';
const INITIAL_OVERLAYS: MapOverlays = { alerts: false, labels: 'auto' };

export const useMapStore = create<MapState>((set, get) => ({
  lens: INITIAL_LENS,
  overlays: INITIAL_OVERLAYS,
  selection: null,
  panel: {
    open: false,
    section: sectionForLens(INITIAL_LENS),
    detent: 'peek',
  },

  selectedDistrictCode: null,
  selectedDistrictPcode: null,
  hoveredDistrictCode: null,
  activeLayers: deriveActiveLayers(INITIAL_LENS, INITIAL_OVERLAYS),
  theme: readStoredTheme() ?? 'light',
  homeTheme: 'light',
  language: 'en',
  activeNewsCategory: 'All',
  searchQuery: '',
  isDrawerOpen: false,
  drawerActiveTab: 'priority',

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

  selectedNewsPinId: null,
  hoveredNewsPinId: null,
  newsFlyToCoordinates: null,
  newsDate: getTodayBstDate(),
  newsScrubberMinute: null,
  newsCategories: [],
  newsDaySlice: null,
  newsNationalClusters: [],
  newsStatus: {
    loading: false,
    sseConnected: false,
    error: null,
  },

  // ── v2 Actions ──────────────────────────────────────────────────────────

  setLens: (nextLens) =>
    set((state) => {
      if (state.lens === nextLens) return state;

      const activeLayers = deriveActiveLayers(nextLens, state.overlays);
      const nextSection = sectionForLens(nextLens);
      const leavingFood = state.lens === 'food' && nextLens !== 'food';
      const leavingNews = state.lens === 'news' && nextLens !== 'news';
      const newsCleanup = leavingNews
        ? {
            selectedNewsPinId: null,
            hoveredNewsPinId: null,
            newsFlyToCoordinates: null,
            newsStatus: { ...state.newsStatus, sseConnected: false },
          }
        : {};

      // Clear place/story selections belonging to the previous lens
      if (state.selection && state.selection.kind !== 'district') {
        return {
          lens: nextLens,
          activeLayers,
          selection: null,
          panel: { ...state.panel, open: false, section: nextSection },
          isDrawerOpen: false,
          selectedFoodPinId: null,
          foodFlyToCoordinates: null,
          hoveredFoodPinId: leavingFood ? null : state.hoveredFoodPinId,
          isFoodListOpen: leavingFood ? false : state.isFoodListOpen,
          ...newsCleanup,
        };
      }

      // Keep an open district selected, updating its section to follow the new lens
      if (state.selection?.kind === 'district') {
        return {
          lens: nextLens,
          activeLayers,
          panel: { ...state.panel, section: nextSection },
          drawerActiveTab: drawerTabForSection(nextSection, state.drawerActiveTab),
          hoveredFoodPinId: leavingFood ? null : state.hoveredFoodPinId,
          isFoodListOpen: leavingFood ? false : state.isFoodListOpen,
          ...newsCleanup,
        };
      }

      return {
        lens: nextLens,
        activeLayers,
        panel: { ...state.panel, section: nextSection },
        selectedFoodPinId: leavingFood ? null : state.selectedFoodPinId,
        foodFlyToCoordinates: leavingFood ? null : state.foodFlyToCoordinates,
        hoveredFoodPinId: leavingFood ? null : state.hoveredFoodPinId,
        isFoodListOpen: leavingFood ? false : state.isFoodListOpen,
        ...newsCleanup,
      };
    }),

  setOverlay: (key, value) =>
    set((state) => {
      if (state.overlays[key] === value) return state;
      const overlays: MapOverlays = { ...state.overlays, [key]: value };
      return {
        overlays,
        activeLayers: deriveActiveLayers(state.lens, overlays),
      };
    }),

  selectDistrict: (slug, source) =>
    set((state) => {
      const section = sectionForDistrict(state.lens, source);
      return {
        selection: { kind: 'district', slug },
        panel: { ...state.panel, open: true, section, source },
        selectedDistrictCode: slug,
        selectedDistrictPcode: districtSlugToPcode(slug),
        isDrawerOpen: true,
        drawerActiveTab: drawerTabForSection(section),
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        selectedNewsPinId: null,
        newsFlyToCoordinates: null,
      };
    }),

  selectPlace: (id, source, coords = null) =>
    set((state) => {
      const lens: MapLens = 'food';
      return {
        lens,
        activeLayers: deriveActiveLayers(lens, state.overlays),
        selection: { kind: 'place', id },
        panel: { ...state.panel, open: true, section: 'food', source },
        selectedFoodPinId: id,
        foodFlyToCoordinates: coords,
        selectedNewsPinId: null,
        newsFlyToCoordinates: null,
        isDrawerOpen: false,
      };
    }),

  selectStory: (id, source, districtSlug = null) =>
    set((state) => {
      const lens: MapLens = 'news';
      return {
        lens,
        activeLayers: deriveActiveLayers(lens, state.overlays),
        selection: { kind: 'story', id },
        panel: { ...state.panel, open: true, section: 'news', source },
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        hoveredFoodPinId: null,
        isFoodListOpen: false,
        ...(districtSlug
          ? {
              selectedDistrictCode: districtSlug,
              selectedDistrictPcode: districtSlugToPcode(districtSlug),
              isDrawerOpen: true,
              drawerActiveTab: 'news' as const,
            }
          : {}),
      };
    }),

  setPanelSection: (section) =>
    set((state) => ({
      panel: { ...state.panel, section },
      drawerActiveTab: drawerTabForSection(section, state.drawerActiveTab),
    })),

  setPanelDetent: (detent) =>
    set((state) => ({
      panel: { ...state.panel, detent },
    })),

  closePanel: () =>
    set((state) => ({
      selection: null,
      panel: { ...state.panel, open: false, detent: 'peek' },
      isDrawerOpen: false,
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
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

  // ── Legacy / Compatibility Actions ──────────────────────────────────────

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

  toggleLayer: (layer) => {
    const state = get();
    switch (layer) {
      case 'priority':
        state.setOverlay('alerts', !state.overlays.alerts);
        return;
      case 'civic':
        state.setOverlay('labels', state.overlays.labels === 'auto' ? 'off' : 'auto');
        return;
      case 'news':
        state.setLens(state.lens === 'news' ? 'map' : 'news');
        return;
      case 'food':
        state.setLens(state.lens === 'food' ? 'map' : 'food');
        return;
      default:
        return;
    }
  },

  enableLayer: (layer) => {
    const state = get();
    switch (layer) {
      case 'priority':
        state.setOverlay('alerts', true);
        return;
      case 'civic':
        state.setOverlay('labels', 'auto');
        return;
      case 'news':
        state.setLens('news');
        return;
      case 'food':
        state.setLens('food');
        return;
      default:
        return;
    }
  },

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

  setDrawerActiveTab: (tab) =>
    set((state) => ({
      drawerActiveTab: tab,
      panel: { ...state.panel, section: sectionForDrawerTab(tab) },
    })),

  openDrawer: (districtCode, tab = 'priority') =>
    set((state) => {
      const section = sectionForDrawerTab(tab);
      return {
        selection: { kind: 'district', slug: districtCode },
        panel: { ...state.panel, open: true, section },
        selectedDistrictCode: districtCode,
        selectedDistrictPcode: districtSlugToPcode(districtCode),
        isDrawerOpen: true,
        drawerActiveTab: tab,
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        selectedNewsPinId: null,
        newsFlyToCoordinates: null,
      };
    }),

  closeDrawer: () =>
    set((state) => ({
      isDrawerOpen: false,
      selectedDistrictCode: null,
      selectedDistrictPcode: null,
      selection: state.selection?.kind === 'district' ? null : state.selection,
      panel:
        state.selection?.kind === 'district'
          ? { ...state.panel, open: false }
          : state.panel,
    })),

  selectDistrictByPcode: (pcode, options) =>
    set((state) => {
      if (!pcode) {
        return {
          isDrawerOpen: false,
          selectedDistrictCode: null,
          selectedDistrictPcode: null,
          foodDistrictPcode: null,
          selection: state.selection?.kind === 'district' ? null : state.selection,
          panel:
            state.selection?.kind === 'district'
              ? { ...state.panel, open: false }
              : state.panel,
        };
      }
      const slug = districtPcodeToSlug(pcode);
      if (!slug) return state;
      const openDrawer = Boolean(options?.openDrawer);
      return {
        selectedDistrictCode: slug,
        selectedDistrictPcode: pcode.toUpperCase(),
        foodDistrictPcode: pcode.toUpperCase(),
        isDrawerOpen: openDrawer ? true : state.isDrawerOpen,
        selection: openDrawer ? { kind: 'district', slug } : state.selection,
        panel: openDrawer ? { ...state.panel, open: true } : state.panel,
      };
    }),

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

  openNewsPin: (pinId, coords = null) =>
    set((state) => {
      const lens: MapLens = 'news';
      return {
        lens,
        activeLayers: deriveActiveLayers(lens, state.overlays),
        selection: { kind: 'story', id: pinId },
        selectedNewsPinId: pinId,
        newsFlyToCoordinates: coords,
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        isDrawerOpen: false,
      };
    }),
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
            newsNationalClusters: [],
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

      return {
        newsDaySlice: {
          ...baseSlice,
          features: nextFeatures,
        },
      };
    }),
  removeNewsFeature: (payload) =>
    set((state) => {
      const nextSelectedId =
        state.selectedNewsPinId === payload.id && payload.merged_into_id
          ? payload.merged_into_id
          : state.selectedNewsPinId;

      if (!state.newsDaySlice) {
        return nextSelectedId !== state.selectedNewsPinId
          ? { selectedNewsPinId: nextSelectedId }
          : state;
      }

      const matchesDate =
        payload.date === state.newsDate ||
        payload.date === state.newsDaySlice.metadata.date ||
        state.newsDaySlice.features.some(
          (f) => f.id === payload.id && isoToBstDate(f.properties.event_time) === payload.date
        );

      if (!matchesDate) {
        return nextSelectedId !== state.selectedNewsPinId
          ? { selectedNewsPinId: nextSelectedId }
          : state;
      }

      const nextFeatures = state.newsDaySlice.features.filter((f) => f.id !== payload.id);
      return {
        selectedNewsPinId: nextSelectedId,
        newsDaySlice:
          nextFeatures.length !== state.newsDaySlice.features.length
            ? { ...state.newsDaySlice, features: nextFeatures }
            : state.newsDaySlice,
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
}));
