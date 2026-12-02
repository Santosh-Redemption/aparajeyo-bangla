import { create } from 'zustand';
import type { MapLayerType, Theme, Language, NewsCategory } from '@/types';

export interface SignalCalibrationValues {
  noise: number;
  priority: number;
  news: number;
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

  setSelectedDistrict: (code: string | null) => void;
  setHoveredDistrict: (code: string | null) => void;
  toggleLayer: (layer: MapLayerType) => void;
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

  setSelectedDistrict: (code) => set({ selectedDistrictCode: code }),
  setHoveredDistrict: (code) => set({ hoveredDistrictCode: code }),
  toggleLayer: (layer) =>
    set((state) => {
      const next = new Set(state.activeLayers);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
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
    set({ selectedDistrictCode: districtCode, isDrawerOpen: true, drawerActiveTab: tab }),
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
}));
