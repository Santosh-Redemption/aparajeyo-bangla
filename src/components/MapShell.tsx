'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useMapStore } from '@/store/useMapStore';
import { findContainingFeature } from '@/lib/pointInPolygon';
import { hydrateV2FromLocation } from '@/lib/mapHistory';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { getDataStatus } from '@/config/dataStatus';
import { hasGeolocationGrant } from '@/lib/geolocationConsent';
import { syncThemeColorMeta } from '@/lib/themeColor';
import { applyV2NewsAndAlertsUrlState } from '@/hooks/useMapUrlSync';
import { MapProvider } from '@/components/map/MapContext';
import { cn } from '@/lib/utils';

// Dynamically import client components to avoid SSR issues with MapLibre GL
const BangladeshMap = dynamic(
  () => import('@/components/map/BangladeshMap'),
  { ssr: false }
);

const MapHudV2 = dynamic(
  () => import('@/components/hud/MapHudV2'),
  { ssr: false }
);

export default function MapShell() {
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const hydratePreferences = useMapStore((s) => s.hydratePreferences);
  const foodToastMessage = useMapStore((s) => s.foodToastMessage);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);
  const isDark = theme === 'dark';
  const geolocationAttemptedRef = useRef(false);
  const prevThemeRef = useRef(theme);

  // Hydrate stored theme/language preferences and URL state before first paint
  useLayoutEffect(() => {
    hydratePreferences();
    hydrateV2FromLocation();
    if (typeof window !== 'undefined') {
      applyV2NewsAndAlertsUrlState(
        parseV2UrlState(window.location.search, {
          alertsStatus: getDataStatus('alerts', undefined, window.location.search),
        })
      );
    }
  }, [hydratePreferences]);

  // Synchronize document root with active theme + smooth cross-fade
  useEffect(() => {
    const root = document.documentElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (prevThemeRef.current !== theme) {
      prevThemeRef.current = theme;
      root.classList.add('theme-transitioning');
      timer = setTimeout(() => root.classList.remove('theme-transitioning'), 400);
    }
    root.classList.toggle('dark', theme === 'dark');
    root.setAttribute('data-theme', theme);
    syncThemeColorMeta(theme, document);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [theme]);

  // Synchronize <html lang> with active language
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // One-shot centring on load, only for people who already granted location: asking is left to the
  // Locate button. Skipped for shared deep links (?district / ?pin / ?d / ?place / ?story / ?ll).
  // Never watches position; failures are silent.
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
      params.has('tplace') ||
      params.has('story') ||
      params.has('alert') ||
      params.has('overlay') ||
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

        // Never fight the user: skip if they already picked a district, pin, or alert
        const state = useMapStore.getState();
        if (
          state.selectedDistrictCode ||
          state.selectedFoodPinId ||
          state.selectedTravelPinId ||
          state.selectedNewsPinId ||
          state.selectedAlertId
        ) {
          return;
        }

        state.selectDistrict(slug, 'map');
      } catch {
        // Silent: stay on default national view
      }
    };

    void hasGeolocationGrant(navigator.permissions).then((granted) => {
      if (!granted) return;
      try {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            void handleSuccess(pos);
          },
          () => {
            // Unavailable / timeout: stay on default national view
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 }
        );
      } catch {
        // Silent
      }
    });
  }, []);

  // Auto-dismiss transient Food toast notices
  useEffect(() => {
    if (!foodToastMessage) return;
    const timer = setTimeout(() => setFoodToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [foodToastMessage, setFoodToastMessage]);

  return (
    <MapProvider>
      <div
        // Styles scoped to the map page key off this (see globals.css)
        data-map-page
        data-theme={theme}
        className={cn(
          'fixed inset-0 h-[100dvh] w-screen overflow-hidden select-none transition-colors duration-350 ease-out',
          isDark ? 'dark bg-[#121620] text-slate-100' : 'bg-[#f2f2f2] text-slate-900'
        )}
      >
        {/* Full-screen Map Canvas */}
        <BangladeshMap />

        {/* Map UI HUD */}
        <MapHudV2 />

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
