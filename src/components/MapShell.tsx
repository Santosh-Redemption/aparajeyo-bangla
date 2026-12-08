'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useMapStore } from '@/store/useMapStore';
import { findContainingFeature } from '@/lib/pointInPolygon';
import { hydrateV2FromLocation } from '@/lib/mapHistory';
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

  // Hydrate stored theme/language preferences and URL state before first paint
  useLayoutEffect(() => {
    hydratePreferences();
    hydrateV2FromLocation();
  }, [hydratePreferences]);

  // Synchronize document root with active theme
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Synchronize <html lang> with active language
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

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

        state.selectDistrict(slug, 'map');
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

  return (
    <MapProvider>
      <div
        data-theme={theme}
        className={cn(
          'fixed inset-0 h-[100dvh] w-screen overflow-hidden select-none',
          isDark ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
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
