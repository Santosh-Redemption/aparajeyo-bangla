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

export interface SignalCalibrationValues {
  noise: number;
  priority: number;
  news: number;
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

interface MapState {
  /** District slug (GeoJSON `district_code`, e.g. `tangail`). */
  selectedDistrictCode: string | null;
  /** ADM2_PCODE of the selected district (e.g. `BD3093`); always in sync with `selectedDistrictCode`. */
  selectedDistrictPcode: string | null;
  hoveredDistrictCode: string | null;
  activeLayers: Set<MapLayerType>;
  theme: Theme;
  homeTheme: Theme;
  language: Language;
  activeNewsCategory: NewsCategory;
  searchQuery: string;
  isPriorityModalOpen: boolean;
  isDrawerOpen: boolean;
  drawerActiveTab: 'priority' | 'news' | 'info';
  signalCalibration: SignalCalibrationValues;

  // Food overlay state
  selectedFoodPinId: string | null;
  hoveredFoodPinId: string | null;
  foodFlyToCoordinates: LngLat | null;
  foodCategories: FoodCategory[];
  foodHasVideoOnly: boolean;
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
  setIsPriorityModalOpen: (open: boolean) => void;
  setDrawerActiveTab: (tab: 'priority' | 'news' | 'info') => void;
  openDrawer: (districtCode: string, tab?: 'priority' | 'news' | 'info') => void;
  closeDrawer: () => void;
  /** Select (or clear with `null`) a district by ADM2_PCODE, keeping slug + pcode in sync. */
  selectDistrictByPcode: (pcode: string | null, options?: { openDrawer?: boolean }) => void;
  applyCalibrationToMap: (values: SignalCalibrationValues) => void;

  // Food overlay actions
  openFoodPin: (pinId: string, coords?: LngLat | null) => void;
  closeFoodPin: () => void;
  setHoveredFoodPinId: (pinId: string | null) => void;
  setFoodFlyToCoordinates: (coords: LngLat | null) => void;
  toggleFoodCategory: (category: FoodCategory) => void;
  clearFoodCategories: () => void;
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

export const useMapStore = create<MapState>((set) => ({
  selectedDistrictCode: null,
  selectedDistrictPcode: null,
  hoveredDistrictCode: null,
  activeLayers: new Set<MapLayerType>(['priority', 'news', 'civic']),
  theme: 'dark',
  homeTheme: 'light',
  language: 'en',
  activeNewsCategory: 'All',
  searchQuery: '',
  isPriorityModalOpen: false,
  isDrawerOpen: false,
  drawerActiveTab: 'priority',
  signalCalibration: { noise: 0.5, priority: 2.0, news: 1.4 },

  selectedFoodPinId: null,
  hoveredFoodPinId: null,
  foodFlyToCoordinates: null,
  foodCategories: [],
  foodHasVideoOnly: false,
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

  setSelectedDistrict: (code) =>
    set({
      selectedDistrictCode: code,
      selectedDistrictPcode: districtSlugToPcode(code),
    }),
  setHoveredDistrict: (code) => set({ hoveredDistrictCode: code }),
  toggleLayer: (layer) =>
    set((state) => {
      const next = new Set(state.activeLayers);
      if (next.has(layer)) {
        next.delete(layer);
        if (layer === 'food') {
          return {
            activeLayers: next,
            selectedFoodPinId: null,
            hoveredFoodPinId: null,
            foodFlyToCoordinates: null,
            isFoodListOpen: false,
          };
        }
        if (layer === 'news') {
          return {
            activeLayers: next,
            selectedNewsPinId: null,
            hoveredNewsPinId: null,
            newsFlyToCoordinates: null,
            newsStatus: { ...state.newsStatus, sseConnected: false },
          };
        }
      } else {
        next.add(layer);
      }
      return { activeLayers: next };
    }),
  enableLayer: (layer) =>
    set((state) => {
      if (state.activeLayers.has(layer)) return state;
      const next = new Set(state.activeLayers);
      next.add(layer);
      return { activeLayers: next };
    }),
  setTheme: (theme) => set({ theme }),
  toggleTheme: () =>
    set((state) => ({ theme: state.theme === 'dark' ? 'light' : 'dark' })),
  setHomeTheme: (homeTheme) => set({ homeTheme }),
  toggleHomeTheme: () =>
    set((state) => ({ homeTheme: state.homeTheme === 'dark' ? 'light' : 'dark' })),
  setLanguage: (language) => set({ language }),
  toggleLanguage: () =>
    set((state) => ({ language: state.language === 'en' ? 'bn' : 'en' })),
  setActiveNewsCategory: (cat) => set({ activeNewsCategory: cat }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setIsPriorityModalOpen: (open) => set({ isPriorityModalOpen: open }),
  setDrawerActiveTab: (tab) => set({ drawerActiveTab: tab }),
  openDrawer: (districtCode, tab = 'priority') =>
    set({
      selectedDistrictCode: districtCode,
      selectedDistrictPcode: districtSlugToPcode(districtCode),
      isDrawerOpen: true,
      drawerActiveTab: tab,
      selectedFoodPinId: null,
      foodFlyToCoordinates: null,
      selectedNewsPinId: null,
      newsFlyToCoordinates: null,
    }),
  closeDrawer: () =>
    set({ isDrawerOpen: false, selectedDistrictCode: null, selectedDistrictPcode: null }),
  selectDistrictByPcode: (pcode, options) =>
    set((state) => {
      if (!pcode) {
        return { isDrawerOpen: false, selectedDistrictCode: null, selectedDistrictPcode: null };
      }
      const slug = districtPcodeToSlug(pcode);
      if (!slug) return state;
      return {
        selectedDistrictCode: slug,
        selectedDistrictPcode: pcode.toUpperCase(),
        isDrawerOpen: options?.openDrawer ? true : state.isDrawerOpen,
      };
    }),
  applyCalibrationToMap: (values) =>
    set(() => {
      const nextLayers = new Set<MapLayerType>(['civic']);
      if (values.priority >= 0.9) nextLayers.add('priority');
      if (values.news >= 0.85) nextLayers.add('news');
      return {
        signalCalibration: values,
        activeLayers: nextLayers,
      };
    }),

  openFoodPin: (pinId, coords = null) =>
    set((state) => {
      const next = new Set(state.activeLayers);
      next.add('food');
      return {
        activeLayers: next,
        selectedFoodPinId: pinId,
        foodFlyToCoordinates: coords,
        selectedNewsPinId: null,
        newsFlyToCoordinates: null,
        isDrawerOpen: false,
      };
    }),
  closeFoodPin: () => set({ selectedFoodPinId: null, foodFlyToCoordinates: null }),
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
  clearFoodCategories: () => set({ foodCategories: [] }),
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
      const next = new Set(state.activeLayers);
      next.add('news');
      return {
        activeLayers: next,
        selectedNewsPinId: pinId,
        newsFlyToCoordinates: coords,
        selectedFoodPinId: null,
        foodFlyToCoordinates: null,
        isDrawerOpen: false,
      };
    }),
  closeNewsPin: () => set({ selectedNewsPinId: null, newsFlyToCoordinates: null }),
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
