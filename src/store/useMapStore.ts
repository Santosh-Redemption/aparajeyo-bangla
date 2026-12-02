import { create } from 'zustand';
import type { FoodCategory, FoodClientErrorCode, LngLat } from '@/features/food';
import type { MapLayerType, Theme, Language, NewsCategory } from '@/types';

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

interface MapState {
  selectedDistrictCode: string | null;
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
  foodDistrictFilterAdm2: string | null;
  foodPinsStatus: FoodPinsStatus;
  foodReloadNonce: number;
  foodToastMessage: string | null;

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
  applyCalibrationToMap: (values: SignalCalibrationValues) => void;

  // Food overlay actions
  openFoodPin: (pinId: string, coords?: LngLat | null) => void;
  closeFoodPin: () => void;
  setHoveredFoodPinId: (pinId: string | null) => void;
  setFoodFlyToCoordinates: (coords: LngLat | null) => void;
  toggleFoodCategory: (category: FoodCategory) => void;
  clearFoodCategories: () => void;
  setFoodHasVideoOnly: (hasVideoOnly: boolean) => void;
  setFoodDistrictFilterAdm2: (adm2: string | null) => void;
  setFoodPinsStatus: (patch: Partial<FoodPinsStatus>) => void;
  triggerFoodReload: () => void;
  setFoodToastMessage: (msg: string | null) => void;
}

export const useMapStore = create<MapState>((set) => ({
  selectedDistrictCode: null,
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
  foodDistrictFilterAdm2: null,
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

  setSelectedDistrict: (code) => set({ selectedDistrictCode: code }),
  setHoveredDistrict: (code) => set({ hoveredDistrictCode: code }),
  toggleLayer: (layer) =>
    set((state) => {
      const next = new Set(state.activeLayers);
      if (next.has(layer)) {
        next.delete(layer);
        if (layer === 'food') {
          return { activeLayers: next, selectedFoodPinId: null, hoveredFoodPinId: null };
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
      isDrawerOpen: true,
      drawerActiveTab: tab,
      selectedFoodPinId: null,
    }),
  closeDrawer: () => set({ isDrawerOpen: false, selectedDistrictCode: null }),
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
  setFoodDistrictFilterAdm2: (foodDistrictFilterAdm2) => set({ foodDistrictFilterAdm2 }),
  setFoodPinsStatus: (patch) =>
    set((state) => ({
      foodPinsStatus: { ...state.foodPinsStatus, ...patch },
    })),
  triggerFoodReload: () =>
    set((state) => ({ foodReloadNonce: state.foodReloadNonce + 1 })),
  setFoodToastMessage: (foodToastMessage) => set({ foodToastMessage }),
}));
