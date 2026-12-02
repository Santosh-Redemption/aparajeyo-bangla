'use client';

import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useMapStore } from '@/store/useMapStore';
import { isValidAdm2Pcode } from '@/lib/foodGeo';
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

const DistrictDrawer = dynamic(
  () => import('@/components/drawer/DistrictDrawer').then((m) => m.DistrictDrawer),
  { ssr: false }
);

const FoodPinDrawer = dynamic(
  () => import('@/components/drawer/FoodPinDrawer').then((m) => m.FoodPinDrawer),
  { ssr: false }
);

const FoodFilterBar = dynamic(
  () => import('@/components/map/FoodFilterBar').then((m) => m.FoodFilterBar),
  { ssr: false }
);

export default function MapShell() {
  const theme = useMapStore((s) => s.theme);
  const closeDrawer = useMapStore((s) => s.closeDrawer);
  const openDrawer = useMapStore((s) => s.openDrawer);
  const enableLayer = useMapStore((s) => s.enableLayer);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const closeFoodPin = useMapStore((s) => s.closeFoodPin);
  const setFoodDistrictFilterAdm2 = useMapStore((s) => s.setFoodDistrictFilterAdm2);
  const foodToastMessage = useMapStore((s) => s.foodToastMessage);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);
  const setSearchQuery = useMapStore((s) => s.setSearchQuery);
  const isDark = theme === 'dark';

  // Synchronize document root with active theme
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Deep-linking: support /?district=<code>, /?view=priority, and /?overlay=food&pin=...&district=BDxxxx
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const overlayParam = params.get('overlay');
    const viewParam = params.get('view');
    const pinParam = params.get('pin');
    const districtParam = params.get('district');

    if (viewParam === 'priority') {
      enableLayer('priority');
    }

    if (overlayParam === 'food' || pinParam) {
      enableLayer('food');
      if (districtParam && isValidAdm2Pcode(districtParam)) {
        setFoodDistrictFilterAdm2(districtParam);
      }
      if (pinParam) {
        openFoodPin(pinParam);
      }
      return;
    }

    if (districtParam) {
      openDrawer(districtParam.toLowerCase(), 'priority');
    }
  }, [enableLayer, openDrawer, openFoodPin, setFoodDistrictFilterAdm2]);

  // Auto-dismiss transient Food toast notices
  useEffect(() => {
    if (!foodToastMessage) return;
    const timer = setTimeout(() => setFoodToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [foodToastMessage, setFoodToastMessage]);

  // Global Escape key handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDrawer();
        closeFoodPin();
        setSearchQuery('');
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          if (url.searchParams.has('pin')) {
            url.searchParams.delete('pin');
            window.history.replaceState(null, '', url.pathname + url.search);
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeDrawer, closeFoodPin, setSearchQuery]);

  return (
    <div
      data-theme={theme}
      className={cn(
        'fixed inset-0 w-screen h-screen overflow-hidden select-none',
        isDark ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      )}
    >
      {/* Full-screen Map Canvas */}
      <BangladeshMap />

      {/* Floating HUD Overlays */}
      <LeftLayerRail />
      <TopSearchBar />
      <PriorityTicker />
      <FoodFilterBar />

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

      {/* Map Interactive Controls */}
      <MapControls />
      <MapLegend />

      {/* District Intelligence Slide-over Drawer */}
      <DistrictDrawer />

      {/* Food Rich Pin Card Slide-over Drawer */}
      <FoodPinDrawer />
    </div>
  );
}
