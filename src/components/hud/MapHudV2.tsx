'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { Globe, Moon, MoreHorizontal, Sun } from 'lucide-react';
import { ChatPanel, type Navigate } from '@/features/chatbot';
import { CompanionDock } from '@/components/companion';
import { useMapStore } from '@/store/useMapStore';
import { useMapInstance } from '@/components/map/MapContext';
import { getDataStatus } from '@/config/dataStatus';
import { getNationalPriorityIssues } from '@/services/dataService';
import { useMapKeyboard } from '@/hooks/useMapKeyboard';
import { useMapUrlSync } from '@/hooks/useMapUrlSync';
import { applyChatDeepLink } from '@/lib/chatNavigation';
import { hasPushedPanelHistoryEntry, requestCloseV2Panel } from '@/lib/mapHistory';
import { track } from '@/lib/analytics';
import { effectiveSheetDetent } from '@/lib/mapSheet';
import { HudSurface, IconButton, Popover } from '@/components/hud/primitives';
import AlertBell from '@/components/hud/AlertBell';
import CriticalAlertBanner from '@/components/hud/CriticalAlertBanner';
import DevelopingEventBanner from '@/components/hud/DevelopingEventBanner';
import FirstRunHint from '@/components/hud/FirstRunHint';
import LensDock from '@/components/hud/LensDock';
import LayersMenu from '@/components/hud/LayersMenu';
import MapKeyV2 from '@/components/hud/MapKeyV2';
import MapPanel from '@/components/hud/MapPanel';
import SearchComboboxV2 from '@/components/hud/SearchComboboxV2';
import { computeV2MapPadding, computeV2PanelInsets } from '@/lib/mapPadding';
import { t } from '@/i18n/map';
import type { PriorityIssue } from '@/types';
import { cn } from '@/lib/utils';
import {
  LanguagePillToggle,
  LanguagePillVisual,
  ThemePillToggle,
  ThemePillVisual,
} from '@/components/shared/TactileToggles';

const MapControls = dynamic(() => import('@/components/map/MapControls'), {
  ssr: false,
});

const FoodFilterStripV2 = dynamic(
  () => import('@/components/hud/FoodFilterStripV2'),
  { ssr: false }
);

const TravelFilterStripV2 = dynamic(
  () => import('@/components/hud/TravelFilterStripV2'),
  { ssr: false }
);

const AlertsFilterStripV2 = dynamic(
  () => import('@/components/hud/AlertsFilterStripV2'),
  { ssr: false }
);

const WeatherFilterStripV2 = dynamic(
  () => import('@/components/hud/WeatherFilterStripV2'),
  { ssr: false }
);

const FoodRankedList = dynamic(
  () => import('@/components/map/FoodRankedList').then((m) => m.FoodRankedList),
  { ssr: false }
);

const TravelRankedList = dynamic(
  () => import('@/components/map/TravelRankedList').then((m) => m.TravelRankedList),
  { ssr: false }
);

const DistrictPanelV2 = dynamic(
  () => import('@/components/drawer/DistrictPanelV2').then((m) => m.DistrictPanelV2),
  { ssr: false }
);

const PlacePanelV2 = dynamic(
  () => import('@/components/drawer/PlacePanelV2').then((m) => m.PlacePanelV2),
  { ssr: false }
);

const TravelPlacePanelV2 = dynamic(
  () => import('@/components/drawer/TravelPlacePanelV2').then((m) => m.TravelPlacePanelV2),
  { ssr: false }
);

const NewsPinDrawer = dynamic(
  () => import('@/components/drawer/NewsPinDrawer').then((m) => m.NewsPinDrawer),
  { ssr: false }
);

const AlertDetailDrawer = dynamic(
  () => import('@/components/drawer/AlertDetailDrawer').then((m) => m.AlertDetailDrawer),
  { ssr: false }
);

const NewsTimeBar = dynamic(
  () => import('@/components/map/NewsTimeBar').then((m) => m.NewsTimeBar),
  { ssr: false }
);

const WeatherTimeBar = dynamic(
  () => import('@/components/map/WeatherTimeBar').then((m) => m.WeatherTimeBar),
  { ssr: false }
);

const NationalNewsBanner = dynamic(
  () => import('@/components/hud/NationalNewsBanner').then((m) => m.NationalNewsBanner),
  { ssr: false }
);

const DevelopingEventStepper = dynamic(
  () => import('@/components/map/DevelopingEventStepper').then((m) => m.DevelopingEventStepper),
  { ssr: false }
);

const DevelopingEventDrawer = dynamic(
  () => import('@/components/drawer/DevelopingEventDrawer').then((m) => m.DevelopingEventDrawer),
  { ssr: false }
);

interface ViewportSize {
  width: number;
  height: number;
}

const SERVER_VIEWPORT: ViewportSize = { width: 1280, height: 800 };
let cachedViewport: ViewportSize = SERVER_VIEWPORT;

function getViewportSnapshot(): ViewportSize {
  if (typeof window === 'undefined') return SERVER_VIEWPORT;
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (cachedViewport.width !== width || cachedViewport.height !== height) {
    cachedViewport = { width, height };
  }
  return cachedViewport;
}

function getServerViewportSnapshot(): ViewportSize {
  return SERVER_VIEWPORT;
}

function subscribeViewport(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('resize', onStoreChange, { passive: true });
  return () => window.removeEventListener('resize', onStoreChange);
}

function useViewportSize(): ViewportSize {
  return useSyncExternalStore(
    subscribeViewport,
    getViewportSnapshot,
    getServerViewportSnapshot
  );
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface MapHudV2Props {
  /** Bell slot rendered in the top-right `app` zone (AlertBell in Chunk 9). */
  bellSlot?: ReactNode;
  /** Layers button slot rendered at top of `map-controls` (LayersMenu in Chunk 8). */
  layersSlot?: ReactNode;
  /** Dock content rendered in bottom-centre `dock` zone (LensDock in Chunk 8). */
  dockSlot?: ReactNode;
}

/** Height of the full map control column (layers, zoom in/out, reset, location). */
const MAP_CONTROLS_FULL_HEIGHT = 244;
/** Height of the same column with the zoom buttons hidden. */
const MAP_CONTROLS_COMPACT_HEIGHT = 156;
const MAP_CONTROLS_WIDTH = 54;
/** Vertical gap between neighbouring layers of the bottom stack. */
const BOTTOM_STACK_GAP = 8;
/** Width left beside the panel that fits an expanded legend next to the centred time bar. */
const LEGEND_BESIDE_TIME_BAR_MIN_WIDTH = 1320;

/**
 * Map UI v2 layout shell with non-overlapping `[data-hud-zone]` regions
 * (SPEC.md §2.3), CSS inset variables (`--panel-inset-left`, `--sheet-inset-bottom`),
 * safe-area/dvh sizing, and automatic MapLibre padding updates when a panel opens.
 */
export default function MapHudV2({
  bellSlot,
  layersSlot,
  dockSlot,
}: MapHudV2Props) {
  const map = useMapInstance();
  const viewport = useViewportSize();

  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const toggleTheme = useMapStore((s) => s.toggleTheme);
  const toggleLanguage = useMapStore((s) => s.toggleLanguage);
  const lens = useMapStore((s) => s.lens);
  const overlays = useMapStore((s) => s.overlays);
  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const selectedDistrictPcode = useMapStore((s) => s.selectedDistrictPcode);
  const panelOpen = useMapStore((s) => s.panel.open);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const closeNewsPin = useMapStore((s) => s.closeNewsPin);
  const closeAlertDetail = useMapStore((s) => s.closeAlertDetail);
  const exitDevelopingEvent = useMapStore((s) => s.exitDevelopingEvent);
  const isFoodListOpen = useMapStore((s) => s.isFoodListOpen);
  const isTravelListOpen = useMapStore((s) => s.isTravelListOpen);
  const panelDetent = useMapStore((s) => s.panel.detent);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const setPanelDetent = useMapStore((s) => s.setPanelDetent);

  useMapUrlSync(true);

  useEffect(() => {
    track('ui_version', { version: 'v2' });
  }, []);

  const [overflowOpen, setOverflowOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [foodMoreOpen, setFoodMoreOpen] = useState(false);
  const [travelMoreOpen, setTravelMoreOpen] = useState(false);
  const [alertsMoreOpen, setAlertsMoreOpen] = useState(false);
  const [developingOthersOpen, setDevelopingOthersOpen] = useState(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [isSheetFullModal, setIsSheetFullModal] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [topBarBottomPx, setTopBarBottomPx] = useState(68);
  const [alertIssues, setAlertIssues] = useState<PriorityIssue[]>([]);
  const [topColumnBottomPx, setTopColumnBottomPx] = useState(68);
  const [dockTopPx, setDockTopPx] = useState(75);
  const [timeBarHeightPx, setTimeBarHeightPx] = useState(0);
  const [keyHeightPx, setKeyHeightPx] = useState(0);

  const closeSearchRef = useRef<(() => void) | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  // Set only when the chat closes, to say where focus should go next
  const chatFocusReturnRef = useRef<'close' | 'link' | null>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const backgroundHudRef = useRef<HTMLDivElement>(null);
  const topColumnRef = useRef<HTMLDivElement>(null);
  const hudRootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const timeBarRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<HTMLDivElement>(null);
  const panelHostRef = useRef<HTMLDivElement>(null);

  const registerCloseSearch = useCallback((fn: (() => void) | null) => {
    closeSearchRef.current = fn;
  }, []);

  const alertsStatus = getDataStatus('alerts');
  const weatherStatus = getDataStatus('weather');

  // Keep desktop panel top offset synchronized with the rendered top bar height
  useEffect(() => {
    const el = topBarRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = Math.max(68, Math.ceil(rect.bottom) + 8);
      setTopBarBottomPx((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Publish the bottom edge of the top banner column (ADR 0001)
  useEffect(() => {
    const el = topColumnRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = rect.height > 0 ? Math.ceil(rect.bottom) : topBarBottomPx;
      setTopColumnBottomPx((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [topBarBottomPx]);

  // Mark background HUD & map canvas inert while mobile full-height sheet is modal
  useEffect(() => {
    const bgEl = backgroundHudRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (bgEl) {
      bgEl.inert = isSheetFullModal;
    }
    const canvasHost = map?.getContainer() as (HTMLElement & { inert?: boolean }) | undefined;
    if (canvasHost) {
      canvasHost.inert = isSheetFullModal;
    }
    return () => {
      if (bgEl) bgEl.inert = false;
      if (canvasHost) canvasHost.inert = false;
    };
  }, [isSheetFullModal, map]);

  useEffect(() => {
    if (alertsStatus === 'hidden') return;
    let cancelled = false;
    getNationalPriorityIssues()
      .then((issues) => {
        if (!cancelled) {
          setAlertIssues(issues);
        }
      })
      .catch(() => {
        // Silent: bell shows 0 active alerts on error
      });
    return () => {
      cancelled = true;
    };
  }, [alertsStatus]);

  const handleOverflowChange = (next: boolean) => {
    setOverflowOpen(next);
    if (next) {
      setLayersOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
      setDevelopingOthersOpen(false);
    }
  };

  const handleLayersChange = (next: boolean) => {
    setLayersOpen(next);
    if (next) {
      setOverflowOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
      setDevelopingOthersOpen(false);
    }
  };

  const handleBellChange = (next: boolean) => {
    setBellOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
      setDevelopingOthersOpen(false);
    }
  };

  const handleFoodMoreChange = (next: boolean) => {
    setFoodMoreOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setBellOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
      setDevelopingOthersOpen(false);
    }
  };

  const handleTravelMoreChange = (next: boolean) => {
    setTravelMoreOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setAlertsMoreOpen(false);
      setDevelopingOthersOpen(false);
    }
  };

  const handleAlertsMoreChange = (next: boolean) => {
    setAlertsMoreOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setDevelopingOthersOpen(false);
    }
  };

  const handleDevelopingOthersChange = (next: boolean) => {
    setDevelopingOthersOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleLensSelect = () => {
    setOverflowOpen(false);
    setLayersOpen(false);
    setBellOpen(false);
    setFoodMoreOpen(false);
    setTravelMoreOpen(false);
    setAlertsMoreOpen(false);
    setDevelopingOthersOpen(false);
  };

  const isDark = theme === 'dark';
  const isMobile = viewport.width < 768;
  const isDesktopWide = viewport.width >= 1024;
  const isShortViewport = viewport.height < 500;
  const isFoodPlaceOpen = selectedFoodPinId !== null;
  const isTravelPlaceOpen = selectedTravelPinId !== null;
  const isPlaceOpen = isFoodPlaceOpen || isTravelPlaceOpen;
  const isNewsOpen = selectedNewsPinId !== null;
  const isAlertOpen = selectedAlertId !== null;
  const isDevelopingEventOpen = activeDevelopingEventId !== null;
  const isDistrictOpen =
    panelOpen &&
    selectedDistrictCode !== null &&
    !isPlaceOpen &&
    !isNewsOpen &&
    !isAlertOpen &&
    !isDevelopingEventOpen;
  const isPanelOpen = isDistrictOpen || isPlaceOpen;
  const isAnyDrawerOpen = isPanelOpen || isNewsOpen || isAlertOpen || isDevelopingEventOpen;
  const effectiveDetent = effectiveSheetDetent(panelDetent, isShortViewport);
  const hasFilters = lens === 'food' || lens === 'travel';
  const showAlertsFilters = overlays.alerts && alertsStatus !== 'hidden';
  const showWeatherFilters = Boolean(overlays.weather) && weatherStatus !== 'hidden';
  const isLegendVisible =
    overlays.alerts || showWeatherFilters || lens === 'food' || lens === 'travel';
  const gutterPx = isMobile ? 12 : 16;

  const handleClosePanel = useCallback(() => {
    requestCloseV2Panel();
  }, []);

  const closeChat = useCallback(() => {
    chatFocusReturnRef.current = 'close';
    setChatOpen(false);
  }, []);

  const navigateFromChat: Navigate = useCallback(
    (url: string) => {
      applyChatDeepLink(url, {
        onAfterNavigate: () => {
          if (!isMobile) return;
          chatFocusReturnRef.current = 'link';
          setChatOpen(false);
        },
      });
    },
    [isMobile]
  );

  const handleCloseActiveDrawer = useCallback(() => {
    const st = useMapStore.getState();
    if (st.selectedNewsPinId !== null) {
      if (typeof window !== 'undefined' && hasPushedPanelHistoryEntry()) {
        window.history.back();
        return;
      }
      closeNewsPin();
      return;
    }
    if (st.selectedAlertId !== null) {
      if (typeof window !== 'undefined' && hasPushedPanelHistoryEntry()) {
        window.history.back();
        return;
      }
      closeAlertDetail();
      return;
    }
    if (st.activeDevelopingEventId !== null) {
      if (typeof window !== 'undefined' && hasPushedPanelHistoryEntry()) {
        window.history.back();
        return;
      }
      exitDevelopingEvent();
      return;
    }
    if (
      st.panel.open ||
      st.selectedFoodPinId !== null ||
      st.selectedTravelPinId !== null
    ) {
      requestCloseV2Panel();
      return;
    }
    closeChat();
  }, [closeNewsPin, closeAlertDetail, exitDevelopingEvent, closeChat]);

  // Focus the chat wrapper, not the text box, so the mobile keyboard stays closed. On close, focus
  // goes back to the launcher (or search), unless a chat link opened something that owns it.
  useEffect(() => {
    if (chatOpen) {
      chatRef.current?.focus({ preventScroll: true });
      return;
    }
    const reason = chatFocusReturnRef.current;
    chatFocusReturnRef.current = null;
    if (!reason) return;

    const focusLauncherOrSearch = () => {
      const target =
        document.querySelector<HTMLElement>('[data-testid="chat-launcher"]') ??
        document.querySelector<HTMLElement>('[data-testid="search-input"]');
      target?.focus({ preventScroll: true });
    };
    if (reason === 'close') {
      focusLauncherOrSearch();
      return;
    }
    // Runs after MapPanel's own focus frame, so a panel that took focus keeps it
    const raf = window.requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const heading = document.getElementById('map-panel-heading');
      if (heading) {
        heading.focus({ preventScroll: true });
        return;
      }
      const st = useMapStore.getState();
      // Drawers take no focus of their own; leave it rather than focus something behind them
      if (st.selectedNewsPinId || st.selectedAlertId || st.activeDevelopingEventId) return;
      focusLauncherOrSearch();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chatOpen]);

  const hasOpenPopover =
    overflowOpen ||
    layersOpen ||
    bellOpen ||
    foodMoreOpen ||
    travelMoreOpen ||
    alertsMoreOpen ||
    developingOthersOpen;

  // Single page-level Escape handler for v2: popover → search results → panel/drawer → chat (never changes lens)
  useMapKeyboard({
    enabled: true,
    hasOpenPopover,
    hasOpenSearch: searchDropdownOpen,
    hasOpenPanel: isAnyDrawerOpen || chatOpen,
    onClosePopover: () => {
      setOverflowOpen(false);
      setLayersOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
      setDevelopingOthersOpen(false);
    },
    onCloseSearch: () => {
      closeSearchRef.current?.();
    },
    onClosePanel: handleCloseActiveDrawer,
  });

  const effectiveDrawerOpen = isAnyDrawerOpen && !(isDistrictOpen && panelMinimized);

  const insets = computeV2PanelInsets({
    panelOpen: effectiveDrawerOpen,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    detent: isNewsOpen || isAlertOpen || isDevelopingEventOpen ? 'full' : panelDetent,
  });

  // Sync MapLibre padding when a panel/drawer opens, closes, changes detent, or resizes while open.
  const prevPanelOpenRef = useRef(effectiveDrawerOpen);
  const prevDetentRef = useRef(panelDetent);

  useEffect(() => {
    if (!map) return;

    const wasOpen = prevPanelOpenRef.current;
    const prevDetent = prevDetentRef.current;
    prevPanelOpenRef.current = effectiveDrawerOpen;
    prevDetentRef.current = panelDetent;

    // Avoid mutating initial camera padding until a panel actually opens or closes
    if (!effectiveDrawerOpen && !wasOpen) return;

    const padding = computeV2MapPadding({
      panelOpen: effectiveDrawerOpen,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      detent: isNewsOpen || isAlertOpen || isDevelopingEventOpen ? 'full' : panelDetent,
    });

    const closingOrDetentShift =
      (wasOpen && !effectiveDrawerOpen) ||
      (wasOpen && effectiveDrawerOpen && prevDetent !== panelDetent);

    try {
      if (closingOrDetentShift && !prefersReducedMotion()) {
        map.easeTo({ padding, duration: 200 });
      } else {
        // Use setPadding on open/resize so in-flight flyTo animations are not cancelled
        map.setPadding(padding);
      }
    } catch {
      // Ignore if map instance is tearing down
    }
  }, [
    map,
    effectiveDrawerOpen,
    isNewsOpen,
    isAlertOpen,
    isDevelopingEventOpen,
    panelDetent,
    viewport.width,
    viewport.height,
  ]);

  const isSheetMinimized = isMobile && isDistrictOpen && panelMinimized;
  const showDock = !(isMobile && isAnyDrawerOpen);
  const isDockFullWidth = isMobile && !isShortViewport;
  // Below 1024px the labelled dock reaches the map attribution's corner, so it sits above that strip.
  const isDockAboveAttribution = isMobile || (!isDesktopWide && !isShortViewport);
  const showKey = isLegendVisible && !(isMobile && isAnyDrawerOpen);
  const showWeatherTimeBar = showWeatherFilters && lens === 'map';
  const isRankedListOpen =
    (lens === 'food' && isFoodListOpen) || (lens === 'travel' && isTravelListOpen);
  const showBottomEventStepper = lens === 'news' && isDevelopingEventOpen && !isMobile;
  const showBottomBar =
    (lens === 'news' && !isDevelopingEventOpen) || showBottomEventStepper || showWeatherTimeBar;

  // Publish the bottom stack (ADR 0001): the top edge of the dock, or of the minimized sheet that
  // replaces it on mobile, and the heights of the time bar or event stepper and the legend.
  useEffect(() => {
    const root = hudRootRef.current;
    const base = isSheetMinimized
      ? panelHostRef.current?.querySelector<HTMLElement>('[data-hud-zone="panel"]')
      : dockRef.current;
    const bar = timeBarRef.current;
    const key = keyRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      setDockTopPx(
        !base
          ? 0
          : isSheetMinimized
            ? base.offsetHeight
            : Math.ceil(root.getBoundingClientRect().bottom - base.getBoundingClientRect().top)
      );
      setTimeBarHeightPx(bar?.offsetHeight ?? 0);
      setKeyHeightPx(key?.offsetHeight ?? 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (base) ro.observe(base);
    if (bar) ro.observe(bar);
    if (key) ro.observe(key);
    return () => ro.disconnect();
  }, [isMobile, isSheetMinimized, showDock, showBottomBar, showKey]);

  const bottomStackTopPx =
    dockTopPx + (timeBarHeightPx > 0 ? BOTTOM_STACK_GAP + timeBarHeightPx : 0);

  const chatFloor = isShortViewport ? 'var(--hud-dock-top)' : 'var(--hud-bottom-stack-top)';

  const rootStyle = {
    '--panel-inset-right': insets.panelInsetRightCss,
    '--sheet-inset-bottom': insets.sheetInsetBottomCss,
    '--panel-top-offset': `${topBarBottomPx}px`,
    '--hud-top-column-bottom': `${topColumnBottomPx}px`,
    // Both measured up from the bottom of the screen, safe area included
    '--hud-dock-top': `${dockTopPx}px`,
    '--hud-bottom-stack-top': `${bottomStackTopPx}px`,
  } as CSSProperties;

  // On <1024px (or small desktop 1024–1279px when panel is open), stack Map key
  // above the bottom stack so key, dock and time bar can never overlap.
  const keyAboveDock =
    !isDesktopWide ||
    (isAnyDrawerOpen && viewport.width < 1280) ||
    (showBottomBar &&
      viewport.width - insets.panelInsetRightPx < LEGEND_BESIDE_TIME_BAR_MIN_WIDTH);

  // Map controls stay centred unless the legend or bottom stack on their side needs the space.
  // They then move up, and drop the zoom buttons only when they would run into the banner column.
  const leftStackTopPx = keyAboveDock ? bottomStackTopPx : 0;
  const floorWithKeyStacked =
    viewport.height -
    BOTTOM_STACK_GAP -
    (showKey
      ? leftStackTopPx + (keyAboveDock ? BOTTOM_STACK_GAP : 16) + keyHeightPx
      : leftStackTopPx);
  // Too short to stack even the compact controls over the legend: the legend goes beside them.
  const keyBesideControls =
    showKey &&
    keyAboveDock &&
    floorWithKeyStacked - MAP_CONTROLS_COMPACT_HEIGHT < topColumnBottomPx + 8;
  const controlsFloorPx = keyBesideControls
    ? viewport.height - BOTTOM_STACK_GAP - leftStackTopPx
    : floorWithKeyStacked;
  const controlsCentre = (height: number) =>
    Math.min(viewport.height / 2, controlsFloorPx - height / 2);
  const controlsOverlapColumn =
    controlsCentre(MAP_CONTROLS_FULL_HEIGHT) - MAP_CONTROLS_FULL_HEIGHT / 2 <
    topColumnBottomPx + 8;
  const controlsHeight = controlsOverlapColumn
    ? MAP_CONTROLS_COMPACT_HEIGHT
    : MAP_CONTROLS_FULL_HEIGHT;
  const controlsCentrePx = Math.max(
    controlsCentre(controlsHeight),
    topColumnBottomPx + 8 + controlsHeight / 2
  );
  const showMobileControls = !(
    isMobile &&
    (isNewsOpen ||
      isAlertOpen ||
      isDevelopingEventOpen ||
      (isPanelOpen && effectiveDetent !== 'peek'))
  );
  const selectionKey = isTravelPlaceOpen
    ? `travel:${selectedTravelPinId}`
    : isFoodPlaceOpen
      ? `place:${selectedFoodPinId}`
      : isDistrictOpen && selectedDistrictCode
        ? `district:${selectedDistrictCode}`
        : null;

  return (
    <div
      ref={hudRootRef}
      data-testid="map-hud-v2"
      style={rootStyle}
      className="pointer-events-none fixed inset-0 z-20 h-[100dvh] w-full overflow-hidden"
    >
      {/* Background HUD layer (marked inert while mobile full-height sheet is modal) */}
      <div ref={backgroundHudRef} className="pointer-events-none fixed inset-0">
        {/* Top Bar: Search + inline Filters (>=1024px) + App controls; stacked Filters (<1024px) */}
        <div
          ref={topBarRef}
          className="pointer-events-none fixed inset-x-0 top-0 z-30 flex flex-col gap-2"
          style={{
            paddingTop: `max(${gutterPx}px, env(safe-area-inset-top, 0px))`,
            paddingLeft: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
            paddingRight: `max(${gutterPx}px, env(safe-area-inset-right, 0px))`,
          }}
        >
          <div className="flex w-full items-start gap-2 lg:gap-3">
            {/* Search zone (top-left) */}
            <div
              data-hud-zone="search"
              className="pointer-events-auto min-w-0 flex-1 md:flex-none"
            >
              <SearchComboboxV2
                onDropdownOpenChange={setSearchDropdownOpen}
                registerCloseSearch={registerCloseSearch}
              />
            </div>

          {/* Filters zone (>=1024px: same row, between search and app; food, travel, weather, or alerts) */}
          {isDesktopWide && (hasFilters || showWeatherFilters || showAlertsFilters) && (
            <div
              data-hud-zone="filters"
              className="pointer-events-auto min-w-0 flex-1"
            >
              {lens === 'food' ? (
                <FoodFilterStripV2
                  moreOpen={foodMoreOpen}
                  onMoreOpenChange={handleFoodMoreChange}
                />
              ) : lens === 'travel' ? (
                <TravelFilterStripV2
                  moreOpen={travelMoreOpen}
                  onMoreOpenChange={handleTravelMoreChange}
                />
              ) : showWeatherFilters ? (
                <WeatherFilterStripV2 />
              ) : (
                <AlertsFilterStripV2
                  moreOpen={alertsMoreOpen}
                  onMoreOpenChange={handleAlertsMoreChange}
                />
              )}
            </div>
          )}

          {/* App controls zone (top-right: bell slot, language, theme; <768px uses overflow popover) */}
          <div
            data-hud-zone="app"
            className="pointer-events-auto shrink-0 ml-auto"
          >
            <HudSurface className="flex items-center gap-1 p-1">
              {bellSlot ?? (
                <AlertBell
                  open={bellOpen}
                  onOpenChange={handleBellChange}
                  issues={alertIssues}
                  alertsStatus={alertsStatus}
                />
              )}

              {!isMobile ? (
                <>
                  <LanguagePillToggle
                    data-testid="language-toggle"
                    language={language}
                    isDark={isDark}
                    onToggle={toggleLanguage}
                    ariaLabel={`${t('hud.languageButton', language)} — ${t('hud.switchLanguageTitle', language)}`}
                    tooltip={t('hud.switchLanguageTitle', language)}
                    tooltipSide="bottom"
                  />

                  <ThemePillToggle
                    data-testid="theme-toggle"
                    isDark={isDark}
                    onToggle={toggleTheme}
                    ariaLabel={
                      isDark
                        ? t('controls.switchToLight', language)
                        : t('controls.switchToDark', language)
                    }
                    tooltipSide="bottom-end"
                  />
                </>
              ) : (
                <Popover
                  open={overflowOpen}
                  onOpenChange={handleOverflowChange}
                  align="end"
                  side="bottom"
                  disableEscapeKey
                  aria-label={t('hud.moreOptions', language)}
                  trigger={(triggerProps) => (
                    <IconButton
                      {...triggerProps}
                      data-testid="app-overflow-toggle"
                      aria-label={t('hud.moreOptions', language)}
                      tooltipSide="bottom-end"
                    >
                      <MoreHorizontal size={18} />
                    </IconButton>
                  )}
                >
                  <div className="flex min-w-[216px] flex-col gap-1">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={language === 'bn'}
                      data-testid="language-toggle"
                      onClick={() => {
                        toggleLanguage();
                        setOverflowOpen(false);
                      }}
                      className={cn(
                        'flex h-11 w-full items-center justify-between gap-3 rounded-[var(--radius-hud-control)] px-3',
                        'text-sm font-medium text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)] ease-out cursor-pointer',
                        'hover:bg-slate-500/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Globe size={16} className="text-[var(--hud-text-muted)]" />
                        <span>{t('hud.languageLabel', language)}</span>
                      </span>
                      <LanguagePillVisual language={language} isDark={isDark} size="sm" />
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isDark}
                      data-testid="theme-toggle"
                      onClick={() => {
                        toggleTheme();
                        setOverflowOpen(false);
                      }}
                      className={cn(
                        'flex h-11 w-full items-center justify-between gap-3 rounded-[var(--radius-hud-control)] px-3',
                        'text-sm font-medium text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)] ease-out cursor-pointer',
                        'hover:bg-slate-500/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
                      )}
                    >
                      <span className="flex items-center gap-2">
                        {isDark ? (
                          <Sun size={16} className="text-amber-400" />
                        ) : (
                          <Moon size={16} className="text-[var(--hud-text-muted)]" />
                        )}
                        <span>{t('hud.themeLabel', language)}</span>
                      </span>
                      <ThemePillVisual isDark={isDark} size="sm" />
                    </button>
                  </div>
                </Popover>
              )}
            </HudSurface>
          </div>
        </div>

        {/* Filters zone (<1024px: stacked directly below search; food or travel lens) */}
        {!isDesktopWide && hasFilters && (
          <div
            data-testid={
              lens === 'travel' ? 'mobile-travel-filters-row' : 'mobile-food-filters-row'
            }
            data-hud-zone="filters"
            className="pointer-events-auto w-full min-w-0"
          >
            {lens === 'travel' ? (
              <TravelFilterStripV2
                moreOpen={travelMoreOpen}
                onMoreOpenChange={handleTravelMoreChange}
              />
            ) : (
              <FoodFilterStripV2
                moreOpen={foodMoreOpen}
                onMoreOpenChange={handleFoodMoreChange}
              />
            )}
          </div>
        )}

        {/* Weather filter strip on <1024px */}
        {showWeatherFilters && !isDesktopWide && !hasFilters && (
          <div
            data-testid="weather-filters-row"
            data-hud-zone="filters"
            className="pointer-events-auto w-full min-w-0"
          >
            <WeatherFilterStripV2 />
          </div>
        )}

        {/* Alerts filter strip when Alerts overlay is active alongside Food/Weather or on <1024px */}
        {showAlertsFilters && (!isDesktopWide || hasFilters || showWeatherFilters) && (
          <div
            data-testid="alerts-filters-row"
            data-hud-zone={hasFilters || showWeatherFilters ? 'alerts-filters' : 'filters'}
            className="pointer-events-auto w-full min-w-0"
          >
            <AlertsFilterStripV2
              moreOpen={alertsMoreOpen}
              onMoreOpenChange={handleAlertsMoreChange}
            />
          </div>
        )}
      </div>

      {/* Top banner column (alert, developing event, national news / mobile event stepper) */}
      <div
        ref={topColumnRef}
        data-hud-zone="banners"
        className={cn(
          'pointer-events-none fixed flex flex-col items-start gap-2',
          developingOthersOpen ? 'z-[29]' : 'z-[25]'
        )}
        style={{
          top: `${topBarBottomPx}px`,
          left: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
          right:
            !isMobile && isPanelOpen
              ? `calc(${isDesktopWide ? 400 : 360}px + max(${gutterPx}px, env(safe-area-inset-right, 0px)) + 12px)`
              : `max(${gutterPx}px, env(safe-area-inset-right, 0px))`,
        }}
      >
        <CriticalAlertBanner
          issues={alertIssues}
          alertsStatus={alertsStatus}
          compact={isMobile}
        />
        <DevelopingEventBanner
          othersOpen={developingOthersOpen}
          onOthersOpenChange={handleDevelopingOthersChange}
          compact={isMobile}
        />
        {lens === 'news' && !isDevelopingEventOpen && (
          <NationalNewsBanner compact={isMobile} />
        )}
        {lens === 'news' && isDevelopingEventOpen && isMobile && (
          <DevelopingEventStepper inColumn />
        )}
      </div>

      {/* Map controls zone (left edge: LayersMenu, +, −, reset, current location; hides on mobile half/full) */}
      {showMobileControls && (
        <div
          data-hud-zone="map-controls"
          className={cn(
            'pointer-events-auto fixed -translate-y-1/2',
            layersOpen ? 'z-30' : 'z-20'
          )}
          style={{
            left: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
            top: `${controlsCentrePx}px`,
          }}
        >
          <MapControls
            layersSlot={
              layersSlot ?? (
                <LayersMenu
                  open={layersOpen}
                  onOpenChange={handleLayersChange}
                  activeAlertCount={alertIssues.length}
                  alertsStatus={alertsStatus}
                />
              )
            }
            hideZoom={
              controlsOverlapColumn ||
              (isMobile && isPanelOpen && effectiveDetent !== 'peek')
            }
          />
        </div>
      )}

      {/* Map key zone (bottom-left of visible canvas; hidden on mobile while sheet is open) */}
      {showKey && (
        <div
          ref={keyRef}
          data-hud-zone="key"
          className="pointer-events-auto fixed z-20 transition-[left,bottom] duration-[var(--motion-base)] ease-out"
          style={{
            left: keyBesideControls
              ? `calc(max(${gutterPx}px, env(safe-area-inset-left, 0px)) + ${MAP_CONTROLS_WIDTH + BOTTOM_STACK_GAP}px)`
              : `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
            bottom: keyAboveDock
              ? `calc(var(--hud-bottom-stack-top) + ${BOTTOM_STACK_GAP}px)`
              : 'calc(16px + env(safe-area-inset-bottom, 0px))',
          }}
        >
          <MapKeyV2 />
        </div>
      )}

      {/* First-run hint chip above the dock (only on plain map without overlays so it never crowds key/controls) */}
      {!isAnyDrawerOpen && lens === 'map' && !isLegendVisible && (
        <div
          className={cn(
            'pointer-events-none fixed z-20 flex transition-[right] duration-[var(--motion-base)] ease-out',
            isMobile ? 'justify-start' : 'left-0 justify-center'
          )}
          style={
            isMobile
              ? {
                  left: 'max(12px, env(safe-area-inset-left, 0px))',
                  // Keeps clear of the companion launcher's column
                  right: 'calc(max(12px, env(safe-area-inset-right, 0px)) + 58px)',
                  bottom: `calc(var(--hud-bottom-stack-top) + ${BOTTOM_STACK_GAP}px)`,
                }
              : {
                  right: 'var(--panel-inset-right, 0px)',
                  bottom: `calc(var(--hud-bottom-stack-top) + ${BOTTOM_STACK_GAP}px)`,
                  paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
                  paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
                }
          }
        >
          <div data-hud-zone="hint" className="pointer-events-auto max-w-full">
            <FirstRunHint />
          </div>
        </div>
      )}

      {/* Dock zone (bottom-centre of visible canvas; hidden on <768px while a panel or drawer is open) */}
      {showDock && (
        <div
          className="@container pointer-events-none fixed left-0 z-20 flex justify-center transition-[right] duration-[var(--motion-base)] ease-out"
          style={{
            right: isMobile ? '0px' : 'var(--panel-inset-right, 0px)',
            bottom: isDockAboveAttribution
              ? 'calc(32px + env(safe-area-inset-bottom, 0px))'
              : 'calc(16px + env(safe-area-inset-bottom, 0px))',
            paddingLeft: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
            paddingRight: `max(${gutterPx}px, env(safe-area-inset-right, 0px))`,
          }}
        >
          <div
            ref={dockRef}
            data-hud-zone="dock"
            className={cn('pointer-events-auto max-w-full', isDockFullWidth && 'w-full')}
          >
            {dockSlot ?? (
              <LensDock
                fullWidth={isDockFullWidth}
                compact={isShortViewport}
                onLensSelect={handleLensSelect}
              />
            )}
          </div>
        </div>
      )}

      {/* Bottom stack, above the dock: news time bar, desktop event stepper or 24-hour weather time bar.
          The right inset reserves a column for the companion launcher. */}
      {showBottomBar && (
        <div
          ref={timeBarRef}
          className="pointer-events-none fixed z-30 transition-[right] duration-[var(--motion-base)] ease-out"
          style={{
            left: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
            right: isMobile
              ? 'calc(max(12px, env(safe-area-inset-right, 0px)) + 58px)'
              : 'calc(var(--panel-inset-right, 0px) + 76px)',
            bottom: `calc(var(--hud-dock-top) + ${BOTTOM_STACK_GAP}px)`,
          }}
        >
          {showWeatherTimeBar ? (
            <WeatherTimeBar />
          ) : showBottomEventStepper ? (
            <DevelopingEventStepper />
          ) : (
            <NewsTimeBar />
          )}
        </div>
      )}

      {/* Ranked food & travel lists (lazy-loaded and mounted only when opened) */}
      {isFoodListOpen && <FoodRankedList />}
      {isTravelListOpen && <TravelRankedList />}

      {/* Aparajeyo Assistant ("Ora") companion launcher & panel (Ticket 0019 + Ora Companion; z-[35] stays below z-[39]/z-40 drawers) */}
      <CompanionDock
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((prev) => !prev)}
        isMobile={isMobile}
        aboveSheet={isMobile && effectiveDrawerOpen}
        hidden={
          isMobile &&
          (isRankedListOpen ||
            (effectiveDrawerOpen && !(isPanelOpen && effectiveDetent === 'peek')))
        }
      />

      {chatOpen && (
        <div
          ref={chatRef}
          data-hud-zone="chat"
          role="group"
          aria-label={language === 'bn' ? 'অরা' : 'Ora'}
          tabIndex={-1}
          className={cn(
            'pointer-events-auto fixed z-[35] focus:outline-none',
            isMobile
              ? 'inset-0 bg-[#FFFDF9] dark:bg-[#120D09]'
              : 'w-[380px] max-w-[calc(100vw-var(--panel-inset-right,0px)-32px)]'
          )}
          style={
            isMobile
              ? undefined
              : {
                  right: 'calc(var(--panel-inset-right, 0px) + 16px)',
                  // Above the measured bottom stack (ADR 0001). Very short windows have no room
                  // for it, so there the chat clears the dock only and covers the time bar.
                  bottom: `calc(${chatFloor} + ${BOTTOM_STACK_GAP}px)`,
                  height: `min(600px, calc(100dvh - ${chatFloor} - ${BOTTOM_STACK_GAP}px - var(--panel-top-offset)))`,
                }
          }
        >
          <ChatPanel
            lang={language}
            selectedDistrictPcode={selectedDistrictPcode}
            lens={lens === 'travel' ? 'map' : lens}
            navigate={navigateFromChat}
            onClose={closeChat}
            className={isMobile ? 'rounded-none !backdrop-blur-none' : undefined}
          />
        </div>
      )}
      </div>

      {/* News Rich Pin Drawer, Developing Event Story Drawer & Official Alert Drawer */}
      {isNewsOpen && <NewsPinDrawer onRequestClose={handleCloseActiveDrawer} />}
      {isAlertOpen && <AlertDetailDrawer onRequestClose={handleCloseActiveDrawer} />}
      {isDevelopingEventOpen && (
        <DevelopingEventDrawer onRequestClose={handleCloseActiveDrawer} />
      )}

      {/* Responsive Panel / Mobile Sheet Container (Chunk 12) */}
      <div ref={panelHostRef} className="contents">
        <MapPanel
          open={isPanelOpen}
          selectionKey={selectionKey}
          headingId="map-panel-heading"
          onClose={handleClosePanel}
          isMobile={isMobile}
          isDesktopWide={isDesktopWide}
          isShortViewport={isShortViewport}
          detent={panelDetent}
          onDetentChange={setPanelDetent}
          topOffsetPx={topBarBottomPx}
          onModalChange={setIsSheetFullModal}
          data-testid={isPlaceOpen ? 'place-panel' : 'district-drawer'}
        >
          {isTravelPlaceOpen ? (
            <TravelPlacePanelV2 headingId="map-panel-heading" onRequestClose={handleClosePanel} />
          ) : isFoodPlaceOpen ? (
            <PlacePanelV2 headingId="map-panel-heading" onRequestClose={handleClosePanel} />
          ) : (
            <DistrictPanelV2 headingId="map-panel-heading" onRequestClose={handleClosePanel} />
          )}
        </MapPanel>
      </div>
    </div>
  );
}
