'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useMapStore } from '@/store/useMapStore';
import { formatBstMinute, isValidBstDate, parseBstTimeParam } from '@/features/news';
import { isValidAdm2Pcode } from '@/lib/foodGeo';
import { isFoodPinSort } from '@/lib/foodFormat';
import { districtPcodeToSlug, districtSlugToPcode } from '@/lib/districtPcodes';
import { findContainingFeature } from '@/lib/pointInPolygon';
import { hydrateV2FromLocation } from '@/lib/mapHistory';
import { MapProvider } from '@/components/map/MapContext';
import { useMapUiVersion } from '@/hooks/useMapUiVersion';
import { cn } from '@/lib/utils';

// Dynamically import client components to avoid SSR issues with MapLibre GL
const BangladeshMap = dynamic(
  () => import('@/components/map/BangladeshMap'),
  { ssr: false }
);

const MapControls = dynamic(
  () => import('@/components/map/MapControls'),
  { ssr: false }
);

const MapLegend = dynamic(
  () => import('@/components/map/MapLegend'),
  { ssr: false }
);

const LeftLayerRail = dynamic(
  () => import('@/components/hud/LeftLayerRail'),
  { ssr: false }
);

const TopSearchBar = dynamic(
  () => import('@/components/hud/TopSearchBar'),
  { ssr: false }
);

const PriorityTicker = dynamic(
  () => import('@/components/hud/PriorityTicker'),
  { ssr: false }
);

const NationalNewsBanner = dynamic(
  () => import('@/components/hud/NationalNewsBanner').then((m) => m.NationalNewsBanner),
  { ssr: false }
);

const NewsTimeBar = dynamic(
  () => import('@/components/map/NewsTimeBar').then((m) => m.NewsTimeBar),
  { ssr: false }
);

const DistrictDrawer = dynamic(
  () => import('@/components/drawer/DistrictDrawer').then((m) => m.DistrictDrawer),
  { ssr: false }
);

const FoodPinDrawer = dynamic(
  () => import('@/components/drawer/FoodPinDrawer').then((m) => m.FoodPinDrawer),
  { ssr: false }
);

const NewsPinDrawer = dynamic(
  () => import('@/components/drawer/NewsPinDrawer').then((m) => m.NewsPinDrawer),
  { ssr: false }
);

const FoodFilterBar = dynamic(
  () => import('@/components/map/FoodFilterBar').then((m) => m.FoodFilterBar),
  { ssr: false }
);

const FoodRankedList = dynamic(
  () => import('@/components/map/FoodRankedList').then((m) => m.FoodRankedList),
  { ssr: false }
);

const MapHudV2 = dynamic(
  () => import('@/components/hud/MapHudV2'),
  { ssr: false }
);

export default function MapShell() {
  const uiVersion = useMapUiVersion();
  const isV2 = uiVersion === 'v2';
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const hydratePreferences = useMapStore((s) => s.hydratePreferences);
  const closeDrawer = useMapStore((s) => s.closeDrawer);
  const openDrawer = useMapStore((s) => s.openDrawer);
  const enableLayer = useMapStore((s) => s.enableLayer);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const closeFoodPin = useMapStore((s) => s.closeFoodPin);
  const openNewsPin = useMapStore((s) => s.openNewsPin);
  const closeNewsPin = useMapStore((s) => s.closeNewsPin);
  const setNewsDate = useMapStore((s) => s.setNewsDate);
  const setNewsScrubberMinute = useMapStore((s) => s.setNewsScrubberMinute);
  const setFoodSort = useMapStore((s) => s.setFoodSort);
  const setIsFoodListOpen = useMapStore((s) => s.setIsFoodListOpen);
  const selectDistrictByPcode = useMapStore((s) => s.selectDistrictByPcode);
  const foodToastMessage = useMapStore((s) => s.foodToastMessage);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);
  const setSearchQuery = useMapStore((s) => s.setSearchQuery);
  const isDark = theme === 'dark';
  const geolocationAttemptedRef = useRef(false);

  // Hydrate stored theme/language preferences and v2 URL state before first paint
  useLayoutEffect(() => {
    hydratePreferences();
    if (isV2) {
      hydrateV2FromLocation();
    }
  }, [hydratePreferences, isV2]);

  // Synchronize document root with active theme
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Synchronize <html lang> with active language
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Deep-linking (v1 only; v2 hydrates from URL synchronously before first paint via useMapUrlSync)
  useEffect(() => {
    if (isV2 || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const overlayParam = params.get('overlay');
    const viewParam = params.get('view');
    const pinParam = params.get('pin');
    const districtParam = params.get('district');
    const dateParam = params.get('date');
    const timeParam = params.get('time');
    const sortParam = params.get('sort');
    const districtPcode = districtParam
      ? isValidAdm2Pcode(districtParam.toUpperCase())
        ? districtParam.toUpperCase()
        : districtSlugToPcode(districtParam)
      : null;

    if (viewParam === 'priority') {
      enableLayer('priority');
    }

    // Check News overlay FIRST so ?overlay=news&pin=<uuid> never collides with Food
    if (overlayParam === 'news') {
      enableLayer('news');
      if (dateParam && isValidBstDate(dateParam)) {
        setNewsDate(dateParam);
      }
      const parsedMinute = parseBstTimeParam(timeParam);
      if (parsedMinute !== null) {
        setNewsScrubberMinute(parsedMinute);
      }
      if (districtPcode) {
        selectDistrictByPcode(districtPcode);
      }
      if (pinParam) {
        openNewsPin(pinParam);
      }
      return;
    }

    if (overlayParam === 'food' || (!overlayParam && pinParam)) {
      enableLayer('food');
      if (districtPcode) {
        // Select the district (highlight + Food scope) without opening the district drawer
        selectDistrictByPcode(districtPcode);
      }
      if (sortParam && isFoodPinSort(sortParam)) {
        setFoodSort(sortParam);
        if (sortParam !== 'default' && !pinParam) {
          setIsFoodListOpen(true);
        }
      }
      if (pinParam) {
        openFoodPin(pinParam);
      }
      return;
    }

    if (districtParam) {
      const slug = districtPcode ? districtPcodeToSlug(districtPcode) : null;
      openDrawer(slug ?? districtParam.toLowerCase(), 'priority');
    }
  }, [
    isV2,
    enableLayer,
    openDrawer,
    openFoodPin,
    openNewsPin,
    selectDistrictByPcode,
    setFoodSort,
    setIsFoodListOpen,
    setNewsDate,
    setNewsScrubberMinute,
  ]);

  // URL sync (v1 only; v2 syncs via useMapUrlSync in MapHudV2)
  useEffect(() => {
    if (isV2 || typeof window === 'undefined') return;
    return useMapStore.subscribe((state, prev) => {
      const districtChanged =
        state.selectedDistrictCode !== prev.selectedDistrictCode ||
        state.selectedDistrictPcode !== prev.selectedDistrictPcode;
      const foodNow = state.activeLayers.has('food');
      const foodChanged = foodNow !== prev.activeLayers.has('food');
      const sortChanged = state.foodSort !== prev.foodSort;

      const newsNow = state.activeLayers.has('news');
      const newsChanged = newsNow !== prev.activeLayers.has('news');
      const newsPinChanged = state.selectedNewsPinId !== prev.selectedNewsPinId;
      const newsDateChanged = state.newsDate !== prev.newsDate;
      const newsTimeChanged = state.newsScrubberMinute !== prev.newsScrubberMinute;

      if (
        !districtChanged &&
        !foodChanged &&
        !sortChanged &&
        !newsChanged &&
        !newsPinChanged &&
        !newsDateChanged &&
        !newsTimeChanged
      ) {
        return;
      }

      const url = new URL(window.location.href);

      if (districtChanged) {
        const districtValue = state.selectedDistrictPcode ?? state.selectedDistrictCode;
        if (districtValue) {
          url.searchParams.set('district', districtValue);
        } else {
          url.searchParams.delete('district');
        }
      }

      if (foodChanged) {
        if (foodNow) {
          url.searchParams.set('overlay', 'food');
          url.searchParams.delete('date');
          url.searchParams.delete('time');
        } else {
          if (url.searchParams.get('overlay') === 'food') url.searchParams.delete('overlay');
          url.searchParams.delete('pin');
          url.searchParams.delete('sort');
        }
      }

      if (sortChanged || foodChanged) {
        if (foodNow && state.foodSort !== 'default') {
          url.searchParams.set('sort', state.foodSort);
        } else {
          url.searchParams.delete('sort');
        }
      }

      if (newsChanged && !newsNow) {
        if (url.searchParams.get('overlay') === 'news') {
          url.searchParams.delete('overlay');
          url.searchParams.delete('pin');
          url.searchParams.delete('date');
          url.searchParams.delete('time');
        }
      }

      if (newsPinChanged) {
        if (state.selectedNewsPinId) {
          url.searchParams.set('overlay', 'news');
          url.searchParams.set('pin', state.selectedNewsPinId);
          url.searchParams.set('date', state.newsDate);
          if (state.newsScrubberMinute !== null) {
            url.searchParams.set('time', formatBstMinute(state.newsScrubberMinute));
          } else {
            url.searchParams.delete('time');
          }
        } else if (url.searchParams.get('overlay') === 'news') {
          url.searchParams.delete('pin');
        }
      }

      if ((newsDateChanged || newsTimeChanged) && newsNow) {
        url.searchParams.set('overlay', 'news');
        url.searchParams.set('date', state.newsDate);
        if (state.newsScrubberMinute !== null) {
          url.searchParams.set('time', formatBstMinute(state.newsScrubberMinute));
        } else {
          url.searchParams.delete('time');
        }
      }

      const nextSearch = url.searchParams.toString();
      const nextUrl = nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname;
      if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
        window.history.replaceState(null, '', nextUrl);
      }
    });
  }, [isV2]);

  // Optional one-shot geolocation on initial load. Skipped for shared deep links
  // (?district / ?pin / ?d / ?place / ?story / ?ll). Never watches position; failures are silent.
  useEffect(() => {
    if (geolocationAttemptedRef.current) return;
    geolocationAttemptedRef.current = true;
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    if (
      params.has('district') ||
      params.has('pin') ||
      params.has('d') ||
      params.has('place') ||
      params.has('story') ||
      params.has('ll')
    ) {
      return;
    }
    if (!('geolocation' in navigator) || !navigator.geolocation) return;

    const handleSuccess = async (pos: GeolocationPosition) => {
      try {
        const lngLat: [number, number] = [pos.coords.longitude, pos.coords.latitude];
        const res = await fetch('/data/bangladesh-districts.geojson');
        if (!res.ok) return;
        const geojson = (await res.json()) as GeoJSON.FeatureCollection;
        const feature = findContainingFeature(lngLat, geojson);
        const slug = feature?.properties?.district_code;
        if (typeof slug !== 'string' || !slug) return; // Outside Bangladesh: stay national

        // Never fight the user: skip if they already picked a district or pin
        const state = useMapStore.getState();
        if (state.selectedDistrictCode || state.selectedFoodPinId || state.selectedNewsPinId) {
          return;
        }

        // Same handler as clicking the district on the map
        state.openDrawer(slug, 'priority');
      } catch {
        // Silent: stay on default national view
      }
    };

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void handleSuccess(pos);
        },
        () => {
          // Denied / unavailable / timeout: stay on default national view
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
      );
    } catch {
      // Silent
    }
  }, []);

  // Auto-dismiss transient Food toast notices
  useEffect(() => {
    if (!foodToastMessage) return;
    const timer = setTimeout(() => setFoodToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [foodToastMessage, setFoodToastMessage]);

  // Global Escape key handler (v1 only; v2 uses single-listener useMapKeyboard in MapHudV2)
  useEffect(() => {
    if (isV2) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDrawer();
        closeFoodPin();
        closeNewsPin();
        setSearchQuery('');
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          if (url.searchParams.has('pin')) {
            url.searchParams.delete('pin');
            const nextSearch = url.searchParams.toString();
            window.history.replaceState(
              null,
              '',
              nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname
            );
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isV2, closeDrawer, closeFoodPin, closeNewsPin, setSearchQuery]);

  return (
    <MapProvider uiVersion={uiVersion}>
      <div
        data-theme={theme}
        data-ui-version={uiVersion}
        className={cn(
          'fixed inset-0 w-screen overflow-hidden select-none',
          isV2 ? 'h-[100dvh]' : 'h-screen',
          isDark ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
        )}
      >
        {/* Full-screen Map Canvas */}
        <BangladeshMap />

        {isV2 ? (
          <MapHudV2 />
        ) : (
          <>
            {/* Floating HUD Overlays (v1) */}
            <LeftLayerRail />
            <TopSearchBar />
            <PriorityTicker />
            <NationalNewsBanner />
            <FoodFilterBar />
            <FoodRankedList />
            <NewsTimeBar />

            {/* Map Interactive Controls (v1) */}
            <MapControls />
            <MapLegend />

            {/* District Intelligence Slide-over Drawer (v1) */}
            <DistrictDrawer />

            {/* Food Rich Pin Card Slide-over Drawer (v1) */}
            <FoodPinDrawer />

            {/* News Rich Pin Card Slide-over Drawer (v1) */}
            <NewsPinDrawer />
          </>
        )}

        {/* Transient Food Toast Notice */}
        {foodToastMessage && (
          <div
            role="status"
            className={cn(
              'fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-xs font-semibold shadow-xl border backdrop-blur-md',
              isDark
                ? 'bg-slate-900/95 border-slate-700 text-slate-100'
                : 'bg-white/95 border-slate-200 text-slate-900'
            )}
          >
            {foodToastMessage}
          </div>
        )}
      </div>
    </MapProvider>
  );
}
