'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Globe, MoreHorizontal, SunMoon } from 'lucide-react';
import { ChatPanel, type Navigate } from '@/features/chatbot';
import { CompanionDock } from '@/components/companion';
import { useMapStore } from '@/store/useMapStore';
import { useMapInstance } from '@/components/map/MapContext';
import { getDataStatus } from '@/config/dataStatus';
import { getNationalPriorityIssues } from '@/services/dataService';
import { useMapKeyboard } from '@/hooks/useMapKeyboard';
import { useMapUrlSync } from '@/hooks/useMapUrlSync';
import { useOverlayHistory } from '@/hooks/useOverlayHistory';
import { applyChatDeepLink } from '@/lib/chatNavigation';
import { hasPushedPanelHistoryEntry, requestCloseV2Panel } from '@/lib/mapHistory';
import { track } from '@/lib/analytics';
import { IconButton, Popover } from '@/components/hud/primitives';
import AlertBell from '@/components/hud/AlertBell';
import CriticalAlertBanner from '@/components/hud/CriticalAlertBanner';
import DevelopingMenu from '@/components/hud/DevelopingMenu';
import { useActiveDevelopingEvents } from '@/components/hud/DevelopingEventsSection';
import LensDock from '@/components/hud/LensDock';
import LayersMenu from '@/components/hud/LayersMenu';
import MapKeyV2, {
  MAP_KEY_DRAWER_WIDTH_PX,
  MAP_KEY_RAIL_GAP_PX,
  computeLeftRailOffsetPx,
  hasActiveMapKey,
} from '@/components/hud/MapKeyV2';
import {
  MAP_KEY_COLLAPSED_HEIGHT_PX,
  MAP_KEY_CONTROLS_GAP_PX,
  canShowBottomLeftMapKey,
  computeDesktopControlsTopPx,
  computeLeftRailHeights,
  computeMapKeyMaxHeightPx,
  computeRankedListLeftPx,
  MAP_KEY_COMPACT_MIN_HEIGHT_PX,
  shouldAutoFoldDesktopScrubber,
} from '@/components/hud/mapKeyHelpers';
import MapPanel from '@/components/hud/MapPanel';
import PassportMenuItem from '@/components/hud/PassportMenuItem';
import SearchComboboxV2 from '@/components/hud/SearchComboboxV2';
import {
  OraSpotlightTour,
  PassportPillButton,
} from '@/components/onboarding';
import { useProgressionTracker } from '@/hooks/useProgressionTracker';
import { useProgressionStore } from '@/store/useProgressionStore';
import { computeV2MapPadding, computeV2PanelInsets } from '@/components/map/sheetPadding';
import { followMapPadding, resolveV2PanelCamera } from '@/lib/mapPadding';
import { t } from '@/i18n/map';
import type { PriorityIssue } from '@/types';
import { cn } from '@/lib/utils';
import {
  LanguagePillToggle,
  LanguagePillVisual,
  ThemePillToggle,
  ThemeChoiceVisual,
} from '@/components/shared/TactileToggles';
import { useKeyboardViewportStyle, useViewportSize } from './useKeyboardViewport';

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

const ExplorerPassportModal = dynamic(
  () => import('@/components/onboarding/ExplorerPassportModal').then((m) => m.ExplorerPassportModal),
  { ssr: false }
);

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

/** Vertical gap between neighbouring layers of the bottom stack. */
const BOTTOM_STACK_GAP = 8;
/** Height of the minimized district bar, and the gap kept between it and the desktop chat. */
const MINIMIZED_BAR_HEIGHT = 44;
const CHAT_MINIMIZED_GAP = 10;
/** Smallest desktop chat height before it stops shrinking for the top and bottom clearances. */
const CHAT_MIN_HEIGHT = 200;
/** On phones Ora sits above the time bar: 8px (its own offset) + this = 11px clear. */
const ORA_BAR_GAP_EXTRA = 3;
/** Gap between the right panel column and the filter rows or banners beside it. */
const BESIDE_PANEL_GAP = 12;
/** Gap between the bottom of the mobile `map-controls` rail and the compact attribution icon.
 * 12px keeps the 24px button's 44x44 touch halo (`inset: -10px`) 2-3px clear of the Locate button. */
const MOBILE_ATTRIB_GAP_PX = 12;
/** Vertical space reserved below the mobile `map-controls` rail for the 24px attribution icon
 * plus its 12px top gap and 10px bottom touch halo. */
const MOBILE_ATTRIB_RAIL_RESERVE_PX = 46;
/** Launcher height before the first measurement (its 44px hit area, PRD decision 10). */
const LAUNCHER_DEFAULT_HEIGHT = 44;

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
  const [developingOpen, setDevelopingOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [mapKeyOpen, setMapKeyOpen] = useState(true);
  const [mobileScrubberOpen, setMobileScrubberOpen] = useState(false);
  const [desktopScrubberOverride, setDesktopScrubberOverride] = useState<boolean | null>(null);
  const [foodMoreOpen, setFoodMoreOpen] = useState(false);
  const [travelMoreOpen, setTravelMoreOpen] = useState(false);
  const [alertsMoreOpen, setAlertsMoreOpen] = useState(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [isSheetFullModal, setIsSheetFullModal] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const passportOpen = useProgressionStore((s) => s.passportOpen);
  const onboardingStatus = useProgressionStore((s) => s.onboardingStatus);
  const onboardingHydrated = useProgressionStore((s) => s.hydrated);
  const arrivedViaDeepLink = useProgressionStore((s) => s.arrivedViaDeepLink);
  const [hasMountedPassport, setHasMountedPassport] = useState(false);
  useEffect(() => {
    if (passportOpen && !hasMountedPassport) {
      queueMicrotask(() => setHasMountedPassport(true));
    }
  }, [passportOpen, hasMountedPassport]);
  useProgressionTracker(chatOpen);
  const [topBarBottomPx, setTopBarBottomPx] = useState(68);
  const [firstRowBottomPx, setFirstRowBottomPx] = useState(68);
  const [appWidthPx, setAppWidthPx] = useState(200);
  const [launcherHeightPx, setLauncherHeightPx] = useState(LAUNCHER_DEFAULT_HEIGHT);
  const [alertIssues, setAlertIssues] = useState<PriorityIssue[]>([]);
  const [topColumnBottomPx, setTopColumnBottomPx] = useState(68);
  const [dockTopPx, setDockTopPx] = useState(75);
  const [dockWidthPx, setDockWidthPx] = useState(480);
  const [timeBarHeightPx, setTimeBarHeightPx] = useState(0);
  const [mapKeyHeightPx, setMapKeyHeightPx] = useState(0);
  const [measuredControlsHeightPx, setMeasuredControlsHeightPx] = useState(0);

  const closeSearchRef = useRef<(() => void) | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  // Set only when the chat closes, to say where focus should go next
  const chatFocusReturnRef = useRef<'close' | 'link' | null>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const mapKeyRef = useRef<HTMLDivElement>(null);
  const mapControlsRef = useRef<HTMLDivElement>(null);
  const firstRowRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const backgroundHudRef = useRef<HTMLDivElement>(null);
  const topColumnRef = useRef<HTMLDivElement>(null);
  const hudRootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const timeBarRef = useRef<HTMLDivElement>(null);
  const panelHostRef = useRef<HTMLDivElement>(null);

  const registerCloseSearch = useCallback((fn: (() => void) | null) => {
    closeSearchRef.current = fn;
  }, []);

  const alertsStatus = getDataStatus('alerts');
  const weatherStatus = getDataStatus('weather');

  // Measure the whole top bar (banners start below it) and its first row, search and app controls
  // (the tablet panel starts below that, beside the filter rows). The minimized panel takes the
  // width of the app controls above it.
  useEffect(() => {
    const el = topBarRef.current;
    const row = firstRowRef.current;
    const app = appRef.current;
    if (!el || !row || !app || typeof ResizeObserver === 'undefined') return;
    const below = (node: HTMLElement) =>
      Math.max(68, Math.ceil(node.getBoundingClientRect().bottom) + 8);
    const measure = () => {
      const next = below(el);
      const nextRow = below(row);
      setTopBarBottomPx((prev) => (prev === next ? prev : next));
      setFirstRowBottomPx((prev) => (prev === nextRow ? prev : nextRow));
      setAppWidthPx(app.offsetWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(row);
    ro.observe(app);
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

  // Mark background HUD & map canvas inert while the mobile full-height sheet is modal, or while
  // full-screen mobile chat covers them. The chat sits outside the background layer, so only the
  // modal sheet makes it inert.
  const isMobileChatOpen = chatOpen && viewport.width < 768;
  const oraKeyboardStyle = useKeyboardViewportStyle(isMobileChatOpen);
  useEffect(() => {
    const backgroundInert = isSheetFullModal || isMobileChatOpen;
    const bgEl = backgroundHudRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (bgEl) {
      bgEl.inert = backgroundInert;
    }
    const chatEl = chatRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (chatEl) {
      chatEl.inert = isSheetFullModal;
    }
    const canvasHost = map?.getContainer() as (HTMLElement & { inert?: boolean }) | undefined;
    if (canvasHost) {
      canvasHost.inert = backgroundInert;
    }
    return () => {
      if (bgEl) bgEl.inert = false;
      if (chatEl) chatEl.inert = false;
      if (canvasHost) canvasHost.inert = false;
    };
  }, [isSheetFullModal, isMobileChatOpen, chatOpen, map]);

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
      setDevelopingOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleLayersChange = (next: boolean) => {
    setLayersOpen(next);
    if (next) {
      setOverflowOpen(false);
      setDevelopingOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleDevelopingChange = (next: boolean) => {
    setDevelopingOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleBellChange = (next: boolean) => {
    setBellOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setDevelopingOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleFoodMoreChange = (next: boolean) => {
    setFoodMoreOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setDevelopingOpen(false);
      setBellOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleTravelMoreChange = (next: boolean) => {
    setTravelMoreOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setDevelopingOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setAlertsMoreOpen(false);
    }
  };

  const handleAlertsMoreChange = (next: boolean) => {
    setAlertsMoreOpen(next);
    if (next) {
      setOverflowOpen(false);
      setLayersOpen(false);
      setDevelopingOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
    }
  };

  const handleLensSelect = () => {
    setOverflowOpen(false);
    setLayersOpen(false);
    setDevelopingOpen(false);
    setBellOpen(false);
    setFoodMoreOpen(false);
    setTravelMoreOpen(false);
    setAlertsMoreOpen(false);
  };

  const isDark = theme === 'dark';
  const isMobile = viewport.width < 768;
  const isDesktopWide = viewport.width >= 1024;
  // Not while the keyboard is what took the height (AUD-167)
  const isShortViewport = viewport.isShort;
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
  const isPanelOpen =
    isDistrictOpen ||
    isPlaceOpen ||
    isNewsOpen ||
    isAlertOpen ||
    isDevelopingEventOpen;
  const isAnyDrawerOpen = isPanelOpen;
  const hasFilters = lens === 'food' || lens === 'travel';
  const showAlertsFilters = overlays.alerts && alertsStatus !== 'hidden';
  const showWeatherFilters = Boolean(overlays.weather) && weatherStatus !== 'hidden';
  const gutterPx = isMobile ? 12 : 16;
  // 768–1023px (PRD decision 5): the right panel and drawers start under the first top-bar row, and
  // the filter rows and banners below that row keep to the width beside them.
  const isTablet = !isMobile && !isDesktopWide;
  const isBesideTabletPanel = isTablet && isAnyDrawerOpen;
  const panelColumnWidthPx = isDesktopWide ? 400 : 360;
  const panelTopPx = isTablet ? firstRowBottomPx : topBarBottomPx;
  const filterRowStyle: CSSProperties | undefined = isBesideTabletPanel
    ? { marginRight: `${panelColumnWidthPx + BESIDE_PANEL_GAP}px` }
    : undefined;
  const bannersBesidePanel = isTablet ? isAnyDrawerOpen : !isMobile && isPanelOpen;
  const isTopBarPopoverOverPanel =
    !isSheetFullModal &&
    !isMobileChatOpen &&
    ((searchDropdownOpen && (isAnyDrawerOpen || (!isMobile && chatOpen))) ||
      (!isMobile &&
        (isAnyDrawerOpen || chatOpen) &&
        (foodMoreOpen || travelMoreOpen || alertsMoreOpen)));
  useEffect(() => {
    if (isSheetFullModal || isMobileChatOpen) {
      closeSearchRef.current?.();
    }
  }, [isSheetFullModal, isMobileChatOpen]);

  const handleClosePanel = useCallback(() => {
    requestCloseV2Panel();
  }, []);

  const closeChat = useCallback(() => {
    chatFocusReturnRef.current = 'close';
    setChatOpen(false);
  }, []);

  // Phones: Back closes the top one of these instead of leaving the site
  useOverlayHistory(isMobile, {
    ora: { open: chatOpen, close: closeChat },
    passport: {
      open: passportOpen,
      close: () => useProgressionStore.getState().setPassportOpen(false),
    },
    layers: { open: layersOpen, close: () => setLayersOpen(false) },
    developing: { open: developingOpen, close: () => setDevelopingOpen(false) },
  });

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
    developingOpen ||
    bellOpen ||
    foodMoreOpen ||
    travelMoreOpen ||
    alertsMoreOpen;

  // Single page-level Escape handler for v2: popover → search results → panel/drawer → chat (never changes lens)
  useMapKeyboard({
    enabled: true,
    hasOpenPopover,
    hasOpenSearch: searchDropdownOpen,
    hasOpenPanel: isAnyDrawerOpen || chatOpen,
    onClosePopover: () => {
      setOverflowOpen(false);
      setLayersOpen(false);
      setDevelopingOpen(false);
      setBellOpen(false);
      setFoodMoreOpen(false);
      setTravelMoreOpen(false);
      setAlertsMoreOpen(false);
    },
    onCloseSearch: () => {
      closeSearchRef.current?.();
    },
    // Mobile chat covers the district sheet, so Escape closes the chat and keeps the district
    onClosePanel: isMobileChatOpen ? closeChat : handleCloseActiveDrawer,
  });

  const {
    panelOpen: effectiveDrawerOpen,
    detent: cameraDetent,
    districtOpen: cameraDistrictOpen,
    placeOpen: cameraPlaceOpen,
  } = resolveV2PanelCamera({
    panel: { open: panelOpen, detent: panelDetent, minimized: panelMinimized },
    selectedDistrictCode,
    selectedFoodPinId,
    selectedTravelPinId,
    selectedNewsPinId,
    selectedAlertId,
    activeDevelopingEventId,
  });

  const insets = computeV2PanelInsets({
    panelOpen: effectiveDrawerOpen,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    detent: cameraDetent,
    districtOpen: cameraDistrictOpen,
    placeOpen: cameraPlaceOpen,
  });

  // Keep MapLibre padding on the visible canvas when a panel/drawer opens, closes, changes detent, or
  // resizes. A district fly or fit carries this padding itself: `setPadding` and `easeTo` both end a
  // running camera move in maplibre-gl 6.19.0, so followMapPadding waits for the move to finish.
  const hasOpenedPanelRef = useRef(false);
  const prevPanelOpenRef = useRef(effectiveDrawerOpen);
  const prevDetentRef = useRef(panelDetent);

  useEffect(() => {
    if (!map) return;

    const wasOpen = prevPanelOpenRef.current;
    const prevDetent = prevDetentRef.current;
    prevPanelOpenRef.current = effectiveDrawerOpen;
    prevDetentRef.current = panelDetent;

    // Avoid mutating initial camera padding until a panel first opens
    if (effectiveDrawerOpen) hasOpenedPanelRef.current = true;
    if (!hasOpenedPanelRef.current) return;

    const padding = computeV2MapPadding({
      panelOpen: effectiveDrawerOpen,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      detent: cameraDetent,
      districtOpen: cameraDistrictOpen,
      placeOpen: cameraPlaceOpen,
    });

    const closingOrDetentShift =
      wasOpen && (!effectiveDrawerOpen || prevDetent !== panelDetent);

    return followMapPadding(map, padding, {
      animate: closingOrDetentShift,
      reducedMotion: prefersReducedMotion(),
    });
  }, [
    map,
    effectiveDrawerOpen,
    cameraDetent,
    cameraDistrictOpen,
    cameraPlaceOpen,
    panelDetent,
    viewport.width,
    viewport.height,
  ]);

  const isSheetMinimized = isMobile && isDistrictOpen && panelMinimized;
  const showDock = !(isMobile && isAnyDrawerOpen);
  const isDockFullWidth = isMobile && !isShortViewport;
  // Tablets (768–1023px, non-short) lift the labelled dock above the bottom-right attribution strip.
  // On phones (<768px) the compact attribution sits below the left-side `map-controls` rail, so the dock rests at the bottom gutter.
  const isDockAboveAttribution = !isMobile && !isDesktopWide && !isShortViewport;
  const showWeatherTimeBar = showWeatherFilters && lens === 'map';
  const isRankedListOpen =
    (lens === 'food' && isFoodListOpen) || (lens === 'travel' && isTravelListOpen);
  const showBottomEventStepper = lens === 'news' && isDevelopingEventOpen && !isMobile;
  const showBottomBar =
    (lens === 'news' && !isDevelopingEventOpen) || showBottomEventStepper || showWeatherTimeBar;
  // Beside the tablet panel, the launcher's column would leave a time bar too narrow for two rows,
  // so the bar takes the full width there and sits one launcher row higher. The event stepper
  // scrolls its day chips instead, so it keeps its place 8px above the dock.
  const isBarAboveLauncher =
    isTablet && effectiveDrawerOpen && showBottomBar && !showBottomEventStepper;

  // Publish the bottom stack (ADR 0001): the top edge of the dock, or of the minimized sheet that
  // replaces it on mobile, and the height of the time bar or event stepper.
  useEffect(() => {
    const root = hudRootRef.current;
    const base = isSheetMinimized
      ? panelHostRef.current?.querySelector<HTMLElement>('[data-hud-zone="panel"]')
      : dockRef.current;
    const bar = timeBarRef.current;
    const launcher = root?.querySelector<HTMLElement>('[data-hud-zone="companion"]');
    if (!root || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      // Kept while the launcher is hidden (chat open), so the bar does not drop under the chat
      if (launcher && launcher.offsetHeight > 0) setLauncherHeightPx(launcher.offsetHeight);
      setDockTopPx(
        !base
          ? 0
          : isSheetMinimized
            ? base.offsetHeight
            : Math.ceil(root.getBoundingClientRect().bottom - base.getBoundingClientRect().top)
      );
      if (dockRef.current) {
        const nextDockWidth = Math.ceil(dockRef.current.getBoundingClientRect().width);
        if (nextDockWidth > 0) setDockWidthPx(nextDockWidth);
      }
      setTimeBarHeightPx(bar?.offsetHeight ?? 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (base) ro.observe(base);
    if (bar) ro.observe(bar);
    if (launcher) ro.observe(launcher);
    return () => ro.disconnect();
  }, [
    isMobile,
    isSheetMinimized,
    showDock,
    showBottomBar,
    isBarAboveLauncher,
    isDockAboveAttribution,
    isShortViewport,
  ]);

  // Measured up from the dock: the launcher row the tablet bar clears, then the bar's own bottom.
  // On mobile, News/Weather scrubbers collapse into a compact horizontal pill beside Ora and must not lift the stack.
  const isCollapsibleMobileScrubber = isMobile && showBottomBar && !showBottomEventStepper;
  const isMobileScrubberActive = isCollapsibleMobileScrubber && mobileScrubberOpen;
  useEffect(() => {
    queueMicrotask(() => setMobileScrubberOpen(false));
  }, [isCollapsibleMobileScrubber, lens, showWeatherTimeBar]);
  const barLiftPx = isBarAboveLauncher ? launcherHeightPx + BOTTOM_STACK_GAP : 0;
  const bottomStackTopPx =
    dockTopPx +
    (!isCollapsibleMobileScrubber && timeBarHeightPx > 0
      ? BOTTOM_STACK_GAP + barLiftPx + timeBarHeightPx
      : 0);

  const chatFloor = isShortViewport ? 'var(--hud-dock-top)' : 'var(--hud-bottom-stack-top)';
  // Desktop chat stays below every top-bar row (on tablets the panel starts higher than the
  // filters). On tablets the banner column reaches under the chat, so it stays below that too,
  // unless that would leave it under 320px.
  const chatRoomBelow = (top: string) =>
    `calc(100dvh - ${chatFloor} - ${BOTTOM_STACK_GAP}px - ${top})`;
  // A minimized district bar (z-40) hangs under the top bar: the chat's top edge stays below it
  // so a time bar that lifts the chat never covers the bar or Ora's close button.
  const chatTopClear = (top: string) =>
    isDistrictOpen && panelMinimized
      ? `calc(${top} + ${MINIMIZED_BAR_HEIGHT}px + ${CHAT_MINIMIZED_GAP}px)`
      : top;
  const chatHeight = isTablet
    ? `max(min(600px, ${chatRoomBelow(chatTopClear(`calc(var(--hud-top-column-bottom) + ${BOTTOM_STACK_GAP}px)`))}), min(320px, ${chatRoomBelow(chatTopClear('var(--hud-top-bar-bottom)'))}))`
    : `max(${CHAT_MIN_HEIGHT}px, min(600px, ${chatRoomBelow(chatTopClear('var(--hud-top-bar-bottom)'))}))`;

  const hasDesktopMapKey =
    !isMobile &&
    hasActiveMapKey({
      lens,
      overlays,
      alertsStatus,
      newsStatus: getDataStatus('news'),
    });
  const hasDevelopingEvents = useActiveDevelopingEvents().length > 0;
  const { fullHeightPx: controlsFullHeight, compactHeightPx: controlsCompactHeight } =
    computeLeftRailHeights({ isMobile, hasDevelopingEvents });
  const desktopKeyBottomPx = 16;
  const maxKeyRoomPx =
    viewport.height -
    (topColumnBottomPx + 8) -
    controlsCompactHeight -
    MAP_KEY_CONTROLS_GAP_PX -
    desktopKeyBottomPx;
  const mapKeyMaxHeightPx = computeMapKeyMaxHeightPx(viewport.height, maxKeyRoomPx);
  const desktopTimeBarInsetPx =
    isBarAboveLauncher ||
    (isDesktopWide && !effectiveDrawerOpen && !showBottomEventStepper)
      ? gutterPx
      : 76;
  const canFitBottomLeftKey = canShowBottomLeftMapKey({
    isMobile,
    viewportWidth: viewport.width,
    panelInsetRightPx: insets.panelInsetRightPx,
    gutterPx,
    dockWidthPx,
  });
  const showDesktopMapKey =
    hasDesktopMapKey &&
    canFitBottomLeftKey &&
    maxKeyRoomPx >= MAP_KEY_COMPACT_MIN_HEIGHT_PX &&
    !(isTablet && isAnyDrawerOpen);
  const effectiveMapKeyOpen = showDesktopMapKey && mapKeyOpen;
  const expandedDesktopBarWidthPx =
    showBottomBar && !showBottomEventStepper ? (showWeatherTimeBar ? 356 : 592) : 0;
  const autoFoldDesktopScrubber =
    expandedDesktopBarWidthPx > 0 &&
    shouldAutoFoldDesktopScrubber({
      hasBottomLeftKey: showDesktopMapKey,
      viewportWidth: viewport.width,
      panelInsetRightPx: insets.panelInsetRightPx,
      gutterPx,
      expandedBarWidthPx: expandedDesktopBarWidthPx,
      barHorizontalInsetPx: desktopTimeBarInsetPx,
    });
  useEffect(() => {
    queueMicrotask(() => setDesktopScrubberOverride(null));
  }, [autoFoldDesktopScrubber, lens, showWeatherTimeBar]);
  const desktopScrubberOpen = desktopScrubberOverride ?? !autoFoldDesktopScrubber;
  const handleDesktopScrubberOpenChange = (next: boolean) => {
    setDesktopScrubberOverride(next);
    if (next && autoFoldDesktopScrubber && mapKeyOpen) {
      setMapKeyOpen(false);
    }
  };
  const handleMapKeyOpenChange = (next: boolean) => {
    setMapKeyOpen(next);
    if (next && autoFoldDesktopScrubber && desktopScrubberOpen) {
      setDesktopScrubberOverride(false);
    }
  };

  useEffect(() => {
    const el = mapKeyRef.current;
    if (!showDesktopMapKey || !el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const measure = () => {
      setMapKeyHeightPx(Math.ceil(el.getBoundingClientRect().height));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      setMapKeyHeightPx(0);
    };
  }, [showDesktopMapKey]);

  const leftRailLeftPx = computeLeftRailOffsetPx({
    isMobile,
    hasKey: hasDesktopMapKey,
    drawerExpanded: effectiveMapKeyOpen,
    gutterPx,
  });
  const rankedListLeftPx = computeRankedListLeftPx({
    isMobile,
    hasKey: showDesktopMapKey,
    drawerExpanded: effectiveMapKeyOpen,
    gutterPx,
  });
  const rankedListBottomClearancePx = Math.max(80, dockTopPx + 16);

  const rootStyle = {
    '--panel-inset-right': insets.panelInsetRightCss,
    '--sheet-inset-bottom': insets.sheetInsetBottomCss,
    '--hud-left-rail-left': `${leftRailLeftPx}px`,
    '--hud-ranked-list-left': `${rankedListLeftPx}px`,
    '--hud-ranked-list-bottom-clearance': `${rankedListBottomClearancePx}px`,
    // Where the right panel and drawers start: under the first top-bar row on tablets
    '--panel-top-offset': `${panelTopPx}px`,
    // Where the banner column starts: under every top-bar row, filters included
    '--hud-top-bar-bottom': `${topBarBottomPx}px`,
    '--hud-top-column-bottom': `${topColumnBottomPx}px`,
    // Both measured up from the bottom of the screen, safe area included
    '--hud-dock-top': `${dockTopPx}px`,
    '--hud-bottom-stack-top': `${bottomStackTopPx}px`,
  } as CSSProperties;

  // Map controls stay centred unless the bottom stack or lower-left Map Key needs the space.
  // They then nudge up, and drop zoom buttons only when they would run into the banner column.
  // A phone sheet at peek or half also pushes them up, into the open map above it.
  const effectiveKeyHeightPx =
    showDesktopMapKey && mapKeyHeightPx > 0
      ? mapKeyHeightPx
      : effectiveMapKeyOpen
        ? mapKeyMaxHeightPx
        : MAP_KEY_COLLAPSED_HEIGHT_PX;
  const desktopKeyFloorPx = showDesktopMapKey
    ? viewport.height - desktopKeyBottomPx - effectiveKeyHeightPx - MAP_KEY_CONTROLS_GAP_PX
    : viewport.height;
  const mobileCollapsedBarTopPx =
    isCollapsibleMobileScrubber && timeBarHeightPx > 0
      ? dockTopPx + BOTTOM_STACK_GAP + timeBarHeightPx
      : 0;
  const baseControlsFloorPx =
    viewport.height -
    BOTTOM_STACK_GAP -
    Math.max(
      bottomStackTopPx,
      mobileCollapsedBarTopPx,
      isMobile && isPanelOpen ? insets.sheetInsetBottomPx : 0
    ) -
    (isMobile ? MOBILE_ATTRIB_RAIL_RESERVE_PX : 0);
  const controlsFloorPx = Math.min(baseControlsFloorPx, desktopKeyFloorPx);
  const controlsCentre = (height: number) =>
    Math.min(viewport.height / 2, controlsFloorPx - height / 2);
  const controlsOverlapColumn =
    controlsCentre(controlsFullHeight) - controlsFullHeight / 2 <
    topColumnBottomPx + 8;
  const controlsHeight = controlsOverlapColumn
    ? controlsCompactHeight
    : controlsFullHeight;
  const controlsCentrePx = Math.max(
    controlsCentre(controlsHeight),
    topColumnBottomPx + 8 + controlsHeight / 2
  );
  const centeredControlsTopPx = Math.round(controlsCentrePx - controlsHeight / 2);
  const desktopControlsTopPx = computeDesktopControlsTopPx({
    viewportHeight: viewport.height,
    topClearancePx: topColumnBottomPx + 8,
    keyBottomPx: desktopKeyBottomPx,
    keyHeightPx: effectiveKeyHeightPx,
    controlsHeightPx: controlsHeight,
  });
  const controlsTopPx =
    showDesktopMapKey && effectiveMapKeyOpen ? desktopControlsTopPx : centeredControlsTopPx;
  const showMobileControls = !(
    isMobile &&
    ((isPanelOpen && !isSheetMinimized && panelDetent === 'full') ||
      // No room even for the short rail, as on a half-open sheet in landscape
      (isPanelOpen && controlsFloorPx - topColumnBottomPx - 8 < controlsCompactHeight))
  );

  useEffect(() => {
    const el = mapControlsRef.current;
    if (!isMobile || !showMobileControls || !el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const measure = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) setMeasuredControlsHeightPx(height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMobile, showMobileControls]);

  const hasTopBanners = topColumnBottomPx > topBarBottomPx;
  const mobileRailHeightPx =
    measuredControlsHeightPx > 0 ? measuredControlsHeightPx : controlsHeight;
  const mobileAttribTopPx = showMobileControls
    ? Math.round(controlsTopPx + mobileRailHeightPx + MOBILE_ATTRIB_GAP_PX)
    : hasTopBanners
      ? topColumnBottomPx + 12
      : topBarBottomPx + 4;

  useEffect(() => {
    const container = map?.getContainer();
    if (!container) return;
    container.style.setProperty('--hud-attrib-top', `${mobileAttribTopPx}px`);
    return () => {
      container.style.removeProperty('--hud-attrib-top');
    };
  }, [map, mobileAttribTopPx]);
  // Clear popover state if its trigger unmounts (full-detent sheet, rotation, or empty events)
  useEffect(() => {
    if (!showMobileControls) {
      queueMicrotask(() => {
        setLayersOpen(false);
        setDevelopingOpen(false);
      });
    }
  }, [showMobileControls]);
  useEffect(() => {
    if (!hasDevelopingEvents) {
      queueMicrotask(() => setDevelopingOpen(false));
    }
  }, [hasDevelopingEvents]);
  const selectionKey = isDevelopingEventOpen
    ? `event:${activeDevelopingEventId}`
    : isAlertOpen
      ? `alert:${selectedAlertId}`
      : isNewsOpen
        ? `news:${selectedNewsPinId}`
        : isTravelPlaceOpen
          ? `travel:${selectedTravelPinId}`
          : isFoodPlaceOpen
            ? `place:${selectedFoodPinId}`
            : isDistrictOpen && selectedDistrictCode
              ? `district:${selectedDistrictCode}`
              : null;
  const panelTestId = isDevelopingEventOpen
    ? 'developing-event-drawer'
    : isAlertOpen
      ? 'alert-detail-drawer'
      : isNewsOpen
        ? 'news-pin-drawer'
        : isPlaceOpen
          ? 'place-panel'
          : 'district-drawer';
  const panelAriaLabel = isDevelopingEventOpen
    ? language === 'bn'
      ? 'চলমান ঘটনার সময়রেখা'
      : 'Developing event timeline'
    : isAlertOpen
      ? language === 'bn'
        ? 'সরকারি সতর্কতার বিস্তারিত'
        : 'Official alert details'
      : isNewsOpen
        ? language === 'bn'
          ? 'সংবাদের বিস্তারিত'
          : 'News cluster details'
        : undefined;

  return (
    <div
      ref={hudRootRef}
      data-testid="map-hud-v2"
      style={rootStyle}
      className="pointer-events-none fixed inset-0 z-20 h-[100dvh] w-full overflow-hidden md:[--radius-hud-container:10px] md:[--radius-hud-control:10px]"
    >
      {/* Background HUD layer (inert while the mobile full-height sheet is modal or mobile chat is open) */}
      <div
        ref={backgroundHudRef}
        className={cn(
          'pointer-events-none fixed inset-0',
          // A top-bar popover would open under the right panel, minimized or not: lift this layer (a
          // stacking context of its own) over the panel and drawers while one is open.
          isTopBarPopoverOverPanel && 'z-[41]'
        )}
      >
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
          <div ref={firstRowRef} className="flex w-full items-start gap-2 lg:gap-3">
            {/* Search zone (top-left) */}
            <div
              data-hud-zone="search"
              className="pointer-events-auto min-w-0 flex-1 md:flex-none"
            >
              <SearchComboboxV2
                onDropdownOpenChange={setSearchDropdownOpen}
                registerCloseSearch={registerCloseSearch}
                compact={isMobile}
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
            ref={appRef}
            data-hud-zone="app"
            className="pointer-events-auto shrink-0 ml-auto"
          >
            <div data-testid="app-island" className="hud-island flex items-center md:gap-1 md:pr-1">
              {!isMobile && <PassportPillButton />}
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
                    size="sm"
                    className="md:h-9 md:min-h-9"
                    data-testid="language-toggle"
                    language={language}
                    isDark={isDark}
                    onToggle={toggleLanguage}
                    ariaLabel={`${t('hud.languageButton', language)} — ${t('hud.switchLanguageTitle', language)}`}
                    tooltip={t('hud.switchLanguageTitle', language)}
                    tooltipSide="bottom"
                  />

                  <ThemePillToggle
                    size="sm"
                    className="md:h-9 md:min-h-9"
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
                  portal
                  aria-label={t('hud.moreOptions', language)}
                  trigger={(triggerProps) => (
                    <IconButton
                      {...triggerProps}
                      data-testid="app-overflow-toggle"
                      aria-label={t('hud.moreOptions', language)}
                      tooltipSide="bottom-end"
                      className="hud-island-button"
                    >
                      <MoreHorizontal size={18} />
                    </IconButton>
                  )}
                >
                  <div className="flex min-w-[216px] flex-col gap-1">
                    <PassportMenuItem onSelect={() => setOverflowOpen(false)} />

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
                        <SunMoon size={16} className="text-[var(--hud-text-muted)]" />
                        <span>{t('hud.themeLabel', language)}</span>
                      </span>
                      <ThemeChoiceVisual isDark={isDark} />
                    </button>
                  </div>
                </Popover>
              )}
            </div>
          </div>
        </div>

        {/* Filters zone (<1024px: stacked directly below search; food or travel lens) */}
        {isTablet && hasFilters && (
          <div
            data-testid={
              lens === 'travel' ? 'mobile-travel-filters-row' : 'mobile-food-filters-row'
            }
            data-hud-zone="filters"
            className="pointer-events-auto min-w-0"
            style={filterRowStyle}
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

        {/* Weather filter strip on tablet or desktop alongside Food/Travel */}
        {showWeatherFilters && !isMobile && (isTablet || hasFilters) && (
          <div
            data-testid="weather-filters-row"
            data-hud-zone={hasFilters ? 'weather-filters' : 'filters'}
            className="pointer-events-auto min-w-0"
            style={filterRowStyle}
          >
            <WeatherFilterStripV2 />
          </div>
        )}

        {/* Alerts filter strip when Alerts overlay is active alongside Food/Weather or on <1024px */}
        {showAlertsFilters && !isMobile && (!isDesktopWide || hasFilters || showWeatherFilters) && (
          <div
            data-testid="alerts-filters-row"
            data-hud-zone={hasFilters || showWeatherFilters ? 'alerts-filters' : 'filters'}
            className="pointer-events-auto min-w-0"
            style={filterRowStyle}
          >
            <AlertsFilterStripV2
              moreOpen={alertsMoreOpen}
              onMoreOpenChange={handleAlertsMoreChange}
            />
          </div>
        )}
      </div>

      {/* Top banner column (alert, national news / mobile event stepper) */}
      <div
        ref={topColumnRef}
        data-hud-zone="banners"
        className="pointer-events-none fixed z-[25] flex flex-col items-start gap-2"
        style={{
          top: `${topBarBottomPx}px`,
          left: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
          right: bannersBesidePanel
            ? `calc(${panelColumnWidthPx}px + max(${gutterPx}px, env(safe-area-inset-right, 0px)) + ${BESIDE_PANEL_GAP}px)`
            : `max(${gutterPx}px, env(safe-area-inset-right, 0px))`,
        }}
      >
        {/* Stacked cards from 768px, one row of pills below that. `relative` anchors the national
            pill's list. `empty:hidden` drops the column gap. */}
        <div
          className={cn('relative flex max-w-full gap-2 empty:hidden', !isMobile && 'flex-col')}
        >
          <CriticalAlertBanner
            issues={alertIssues}
            alertsStatus={alertsStatus}
            layout={isMobile ? 'pill' : 'card'}
            touch={!isDesktopWide}
          />
          {lens === 'news' && !isDevelopingEventOpen && (
            <NationalNewsBanner
              layout={isMobile ? 'pill' : 'card'}
              touch={!isDesktopWide}
            />
          )}
        </div>
        {lens === 'news' && isDevelopingEventOpen && isMobile && (
          <DevelopingEventStepper inColumn />
        )}
      </div>

      {/* Lower-left ~1/4-height Map Key drawer (>=768px only; auto-hidden on tablet when a right drawer opens) */}
      {showDesktopMapKey && (
        <div
          ref={mapKeyRef}
          data-testid="map-key-drawer"
          data-hud-zone="map-key"
          className="pointer-events-auto fixed z-20 flex flex-col transition-[bottom] duration-[var(--motion-base)] ease-out"
          style={{
            left: `max(${gutterPx}px, env(safe-area-inset-left, 0px))`,
            bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
            maxHeight: effectiveMapKeyOpen ? `${mapKeyMaxHeightPx}px` : undefined,
          }}
        >
          <MapKeyV2
            variant="drawer"
            open={effectiveMapKeyOpen}
            onOpenChange={handleMapKeyOpenChange}
            maxHeightPx={mapKeyMaxHeightPx}
          />
        </div>
      )}

      {/* Map controls zone (left edge: DevelopingMenu above MapControls; nudges above expanded desktop key) */}
      {showMobileControls && (
        <div
          ref={mapControlsRef}
          data-hud-zone="map-controls"
          className="pointer-events-auto fixed z-20 flex flex-col items-center gap-2 transition-[top,left] duration-[var(--motion-base)] ease-out max-md:gap-1.5"
          style={{
            left: 'max(var(--hud-left-rail-left), env(safe-area-inset-left, 0px))',
            top: `${controlsTopPx}px`,
          }}
        >
          <DevelopingMenu
            open={developingOpen}
            onOpenChange={handleDevelopingChange}
            isMobile={isMobile}
          />
          <MapControls
            layersSlot={
              layersSlot ?? (
                <LayersMenu
                  open={layersOpen}
                  onOpenChange={handleLayersChange}
                  alertsStatus={alertsStatus}
                  isMobile={isMobile}
                  showInlineMapKey={isMobile || !showDesktopMapKey}
                />
              )
            }
            hideZoom={controlsOverlapColumn}
          />
        </div>
      )}

      {/* Dock zone (bottom-centre of visible canvas; hidden on <768px while a panel or drawer is open) */}
      {showDock && (
        <div
          className="@container pointer-events-none fixed z-20 flex justify-center transition-[left,right] duration-[var(--motion-base)] ease-out"
          style={{
            left:
              showBottomEventStepper && showDesktopMapKey && effectiveMapKeyOpen && !isTablet
                ? `${gutterPx + MAP_KEY_DRAWER_WIDTH_PX + MAP_KEY_RAIL_GAP_PX}px`
                : '0px',
            right: isMobile ? '0px' : 'var(--panel-inset-right, 0px)',
            // Tablets clear the 24px bottom-right attribution strip. Phones keep attribution below
            // the left-side `map-controls` rail, so the dock sits tight near the bottom safe area.
            bottom: isDockAboveAttribution
              ? 'calc(30px + env(safe-area-inset-bottom, 0px))'
              : isMobile
                ? 'calc(4px + env(safe-area-inset-bottom, 0px))'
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
          The right inset reserves a column for the companion launcher, except beside the tablet
          panel, where the bar sits above the launcher instead. */}
      {showBottomBar && (
        <div
          ref={timeBarRef}
          className="pointer-events-none fixed z-30 transition-[left,right] duration-[var(--motion-base)] ease-out"
          style={{
            left: isMobile
              ? 'max(12px, env(safe-area-inset-left, 0px))'
              : showBottomEventStepper && showDesktopMapKey && effectiveMapKeyOpen && !isTablet
                ? `max(${gutterPx + MAP_KEY_DRAWER_WIDTH_PX + MAP_KEY_RAIL_GAP_PX}px, env(safe-area-inset-left, 0px))`
                : `max(${desktopTimeBarInsetPx}px, env(safe-area-inset-left, 0px))`,
            right: isMobile
              ? 'max(12px, env(safe-area-inset-right, 0px))'
              : `calc(var(--panel-inset-right, 0px) + ${desktopTimeBarInsetPx}px)`,
            bottom: `calc(var(--hud-dock-top) + ${BOTTOM_STACK_GAP + barLiftPx}px)`,
          }}
        >
          {showWeatherTimeBar ? (
            <WeatherTimeBar
              isMobile={isMobile}
              onMobileOpenChange={setMobileScrubberOpen}
              desktopOpen={desktopScrubberOpen}
              onDesktopOpenChange={handleDesktopScrubberOpenChange}
            />
          ) : showBottomEventStepper ? (
            <DevelopingEventStepper />
          ) : (
            <NewsTimeBar
              isMobile={isMobile}
              onMobileOpenChange={setMobileScrubberOpen}
              desktopOpen={desktopScrubberOpen}
              onDesktopOpenChange={handleDesktopScrubberOpenChange}
            />
          )}
        </div>
      )}

      {/* Ranked food & travel lists (lazy-loaded and mounted only when opened) */}
      {isFoodListOpen && <FoodRankedList />}
      {isTravelListOpen && <TravelRankedList />}

      {/* Aparajeyo Assistant ("Ora") companion launcher & panel (Ticket 0019 + Ora Companion; z-[35] stays below z-[39]/z-40 drawers) */}
      <div
        className="contents"
        style={
          isMobile && !isCollapsibleMobileScrubber && timeBarHeightPx > 0
            ? ({ '--hud-dock-top': `${bottomStackTopPx + ORA_BAR_GAP_EXTRA}px` } as CSSProperties)
            : undefined
        }
      >
      <CompanionDock
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((prev) => !prev)}
        isMobile={isMobile}
        aboveSheet={isMobile && effectiveDrawerOpen}
        hidden={
          (onboardingHydrated &&
            !arrivedViaDeepLink &&
            !overlays.alerts &&
            !passportOpen &&
            !isSheetFullModal &&
            !isAlertOpen &&
            !isDevelopingEventOpen &&
            (onboardingStatus === 'new' || onboardingStatus === 'in_progress')) ||
          (isMobile &&
            (isRankedListOpen ||
              isMobileScrubberActive ||
              (effectiveDrawerOpen && !(isPanelOpen && panelDetent === 'peek'))))
        }
      />
      </div>
      </div>

      {/* Chat sits outside the background layer, so that layer can be inert behind mobile chat.
          z-[35] in the HUD root's stacking context, as before: below the drawers and panel. */}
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
              ? oraKeyboardStyle
              : {
                  right: 'calc(var(--panel-inset-right, 0px) + 16px)',
                  // Above the measured bottom stack (ADR 0001). Very short windows have no room
                  // for it, so there the chat clears the dock only and covers the time bar.
                  bottom: `calc(${chatFloor} + ${BOTTOM_STACK_GAP}px)`,
                  height: chatHeight,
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

      {/* Lazy-loaded 64-District Explorer Passport, Daily Quests & Shareable Card */}
      {(hasMountedPassport || passportOpen) && <ExplorerPassportModal />}

      {/* Responsive Panel / Mobile Sheet Container (Chunk 12). Full-screen mobile chat hides the sheet,
          which sits above it in z-order. It stays mounted, so the district, its tab and its detent
          are unchanged when the chat closes. */}
      <div
        ref={panelHostRef}
        className={cn('contents', isMobileChatOpen && 'invisible')}
      >
        <MapPanel
          open={isPanelOpen}
          selectionKey={selectionKey}
          headingId="map-panel-heading"
          ariaLabel={panelAriaLabel}
          onClose={handleCloseActiveDrawer}
          isMobile={isMobile}
          isDesktopWide={isDesktopWide}
          detent={panelDetent}
          onDetentChange={setPanelDetent}
          topOffsetPx={panelTopPx}
          minimizedWidthPx={appWidthPx}
          onModalChange={setIsSheetFullModal}
          data-testid={panelTestId}
        >
          {isDevelopingEventOpen ? (
            <DevelopingEventDrawer
              key={activeDevelopingEventId}
              headingId="map-panel-heading"
              onRequestClose={handleCloseActiveDrawer}
            />
          ) : isAlertOpen ? (
            <AlertDetailDrawer
              key={selectedAlertId}
              headingId="map-panel-heading"
              onRequestClose={handleCloseActiveDrawer}
            />
          ) : isNewsOpen ? (
            <NewsPinDrawer
              key={selectedNewsPinId}
              headingId="map-panel-heading"
              onRequestClose={handleCloseActiveDrawer}
            />
          ) : isTravelPlaceOpen ? (
            <TravelPlacePanelV2
              key={selectedTravelPinId}
              headingId="map-panel-heading"
              onRequestClose={handleClosePanel}
            />
          ) : isFoodPlaceOpen ? (
            <PlacePanelV2
              key={selectedFoodPinId}
              headingId="map-panel-heading"
              onRequestClose={handleClosePanel}
            />
          ) : (
            <DistrictPanelV2
              headingId="map-panel-heading"
              onRequestClose={handleClosePanel}
              isMobile={isMobile}
              isShortViewport={isShortViewport}
            />
          )}
        </MapPanel>
      </div>

      {/* Flying 60fps Ora Interactive Spotlight Tour — mounted AFTER MapPanel outside backgroundHudRef
          so z-[45] always paints cleanly above open District/Place drawers and below Passport modal (z-50). */}
      <OraSpotlightTour
        onOpenChat={() => setChatOpen(true)}
        paused={
          overlays.alerts ||
          chatOpen ||
          passportOpen ||
          isSheetFullModal ||
          isAlertOpen ||
          isDevelopingEventOpen ||
          isMobileScrubberActive
        }
      />
    </div>
  );
}
