'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  ExternalLink,
  Info,
  MapPin,
  Newspaper,
  Phone,
  RefreshCw,
  Shield,
  Stamp,
  Utensils,
  X,
} from 'lucide-react';
import { getDataStatus } from '@/config/dataStatus';
import {
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITY_STYLE,
} from '@/features/news';
import {
  MAP_REGISTRY,
  getVisiblePanelSections,
  type MapRegistryEntry,
} from '@/features/map/registry';
import { getDistrictDetails } from '@/services/dataService';
import { getCivicInfo } from '@/data/mockData';
import { getFoodService } from '@/services/foodClient';
import { DistrictFoodCommunity } from '@/features/food/ui';
import { getReviewerToken } from '@/lib/reviewerToken';
import { getTravelService } from '@/services/travelClient';
import { getNewsService, getPortalAlertsUrl } from '@/services/newsClient';
import type { TravelCategory } from '@/features/travel';
import { getDistrictName, slugToPcode } from '@/lib/geo/districtCodes';
import {
  FOOD_GROUP_BY_ID,
  getTopFoodGroups,
  type FoodGroupId,
} from '@/lib/foodGroups';
import {
  categoryToTravelGlyph,
  getTopTravelCategories,
  getTravelCategoryLabel,
} from '@/lib/travelMeta';
import { FOOD_GROUP_SVG_PATHS, TRAVEL_GLYPH_SVG_PATHS } from '@/components/map/icons';
import {
  OFFICIAL_ALERT_SEVERITY_GLYPH,
  SEVERITY_GLYPH,
  alertSeverityToLevel,
  sortAlertsBySeverityAndRecency,
  sortOfficialAlerts,
} from '@/lib/alerts';
import {
  filterPresentAdminFacts,
  isPresentValue,
} from '@/lib/panelHelpers';
import {
  formatCappedCount,
  formatNumber,
  formatRelativeTime,
  localizeDigits,
  severityLabel,
  t,
  type MapCopyKey,
} from '@/i18n/map';
import { useFitDistrictBounds } from '@/components/map/MapContext';
import { useMapStore, type PanelSection } from '@/store/useMapStore';
import { useProgressionStore } from '@/store/useProgressionStore';
import type { DistrictDetail, Language, SeverityLevel } from '@/types';
import { DistrictBannerArt } from './DistrictBannerArt';
import { NewsAggregatorTab } from './NewsAggregatorTab';
import { WeatherTab } from './WeatherTab';
import { cn } from '@/lib/utils';
import { ScrollRail } from '@/components/hud/primitives';

function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {
    return null;
  }
  return null;
}

function severityBadgeStyle(sev: SeverityLevel): React.CSSProperties {
  if (sev === 'Critical') {
    return { borderColor: 'var(--alert-critical)', color: 'var(--alert-critical)' };
  }
  if (sev === 'High') {
    return { borderColor: 'var(--alert-high)', color: 'var(--alert-high)' };
  }
  return { borderColor: 'var(--alert-advisory)', color: 'var(--alert-advisory)' };
}

const CARD_SURFACE_CLASS =
  'rounded-xl border-2 border-[#111827] bg-white shadow-[3px_3px_0px_#111827] dark:border-slate-200/70 dark:bg-[#1A2233] dark:shadow-[3px_3px_0px_#000000]';

const DISPLAY_FONT =
  'font-[family-name:var(--font-display),var(--font-bn-sans),system-ui,sans-serif]';

const BODY_FONT =
  'font-[family-name:var(--font-bn-sans),var(--font-display),system-ui,sans-serif]';

/** True when two district names read the same, whatever their case, spacing or apostrophe style. */
function isSameName(a: string, b: string): boolean {
  const normalize = (name: string) =>
    name.normalize('NFKC').replace(/[‘’ʼ`´]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
  return normalize(a) === normalize(b);
}

/** Names longer than this step down a size in the minimized bar. */
const LONG_NAME_LENGTH = 10;

/** Larger counts show as "999+", so a badge never outgrows its tab. The tab's name has the full count. */
const MAX_BADGE_COUNT = 999;

const HEADER_BUTTON_CLASS =
  'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] shadow-[2px_2px_0px_#111827] transition-transform duration-100 hover:bg-[#D9F93D] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] dark:border-slate-200/80 dark:bg-[#121722] dark:text-slate-100 dark:shadow-[2px_2px_0px_#000000] dark:hover:bg-[#D9F93D] dark:hover:text-[#111827]';
// Minimized desktop bar: 32px buttons that respond over 44px. The two areas meet between the
// buttons, so one reaches left over the title and the other right past the bar.
const MINIMIZED_BUTTON_CLASS =
  'md:h-7 md:w-7 md:rounded-lg md:border-[1.5px] md:shadow-none md:before:absolute md:before:-inset-y-1.5 md:before:content-[""]';

function CardSectionHeader({
  icon: Icon,
  iconClassName,
  title,
}: {
  icon: React.ElementType;
  iconClassName?: string;
  title: string;
}) {
  return (
    <h3
      className={cn(
        'flex items-center gap-2 border-b-2 border-[#111827]/15 dark:border-slate-200/15 pb-2 text-xs font-extrabold tracking-[0.01em] text-[#111827] dark:text-slate-100',
        DISPLAY_FONT
      )}
    >
      <Icon
        size={14}
        className={cn('shrink-0', iconClassName)}
        aria-hidden="true"
      />
      <span>{title}</span>
    </h3>
  );
}

/** How long a load may take before the card says the service is waking up. */
const SLOW_LOAD_MS = 4000;

/** True once the load named by `key` has been running for a while. `null` means nothing is loading. */
function useSlowLoad(key: string | null): boolean {
  const [slowKey, setSlowKey] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    const timer = window.setTimeout(() => setSlowKey(key), SLOW_LOAD_MS);
    return () => window.clearTimeout(timer);
  }, [key]);
  return key !== null && slowKey === key;
}

/** Needs no server, so it stays on the card whatever else failed to load. */
function EmergencyHelplines({
  numbers,
  language,
}: {
  numbers: DistrictDetail['civic']['emergencyNumbers'];
  language: Language;
}) {
  return (
    <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-2')}>
      <CardSectionHeader
        icon={Phone}
        iconClassName="text-[var(--alert-critical)]"
        title={t('overview.emergencyHotlines', language)}
      />
      <div className="divide-y divide-[var(--hud-border)]">
        {numbers
          .filter((entry) => isPresentValue(entry.number))
          .map((entry) => (
            <a
              key={entry.number}
              href={`tel:${entry.number}`}
              className="-mx-2 flex min-h-[44px] items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm transition-colors duration-150 hover:bg-slate-900/5 dark:hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
            >
              <span className="font-medium text-[var(--hud-text)] truncate">
                {language === 'bn' ? entry.labelBn : entry.label}
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-[var(--map-brand)] shrink-0">
                {localizeDigits(entry.number, language)}
              </span>
            </a>
          ))}
      </div>
    </section>
  );
}

/** A failed load, said plainly, with a way to try again. */
function LoadFailed({
  message,
  language,
  onRetry,
  testId,
}: {
  message: string;
  language: Language;
  onRetry: () => void;
  testId: string;
}) {
  return (
    <div role="alert" data-testid={testId} className={cn(CARD_SURFACE_CLASS, 'p-5 text-center space-y-3')}>
      <p className="text-sm font-semibold text-[var(--hud-text)]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-hud-control)] px-4 text-sm font-semibold text-white dark:text-slate-950 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]"
        style={{ backgroundColor: 'var(--map-brand)' }}
      >
        <RefreshCw size={14} aria-hidden="true" />
        <span>{t('drawer.retry', language)}</span>
      </button>
    </div>
  );
}

interface DistrictFoodSummary {
  pcode: string;
  totalCount: number;
  /** The server cut the list short, so `totalCount` is a floor. */
  truncated: boolean;
  topGroups: Array<{ groupId: FoodGroupId; count: number }>;
  failed: boolean;
}

interface DistrictTravelSummary {
  pcode: string;
  totalCount: number;
  truncated: boolean;
  topCategories: Array<{ category: TravelCategory; count: number }>;
  failed: boolean;
}

export interface DistrictPanelV2Props {
  headingId?: string;
  onRequestClose?: () => void;
  entries?: readonly MapRegistryEntry[];
  isMobile?: boolean;
  /** Under 500px tall: a phone held sideways, where the full header leaves no room to read. */
  isShortViewport?: boolean;
}

export function shouldRenderLiveNewsTab({
  hasLiveNewsApi,
  newsDaySlice,
  newsColocatedTravelOnly,
  travelNewsAlertsSlice,
}: {
  hasLiveNewsApi: boolean;
  newsDaySlice: unknown | null;
  newsColocatedTravelOnly: boolean;
  travelNewsAlertsSlice: unknown | null;
}): boolean {
  if (!hasLiveNewsApi) return true;
  if (newsDaySlice !== null) return true;
  return newsColocatedTravelOnly && travelNewsAlertsSlice !== null;
}

/**
 * Map UI v2 District panel content (Chunk 11 / SPEC.md §2.7),
 * rendered inside the responsive `MapPanel` container (Chunk 12).
 */
export function DistrictPanelV2({
  headingId = 'map-panel-heading',
  onRequestClose,
  entries = MAP_REGISTRY,
  isMobile = false,
  isShortViewport = false,
}: DistrictPanelV2Props) {
  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const isPanelOpen = useMapStore(
    (s) =>
      s.panel.open &&
      s.selectedDistrictCode !== null &&
      s.selectedFoodPinId === null &&
      s.selectedTravelPinId === null
  );
  const panelSection = useMapStore((s) => s.panel.section);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  // Only the mobile sheet has detents, so every use of this is paired with a `max-md:` class.
  const isPeek = useMapStore((s) => s.panel.detent === 'peek');
  const setPanelSection = useMapStore((s) => s.setPanelSection);
  const setPanelDetent = useMapStore((s) => s.setPanelDetent);
  const setPanelMinimized = useMapStore((s) => s.setPanelMinimized);
  const isFull = useMapStore((s) => s.panel.detent === 'full');
  const isShortPhone = isMobile && isShortViewport;
  // One row for the name and its buttons: no banner, emblem or division pill
  const compactHeader = isPeek || isShortPhone;
  const closePanel = useMapStore((s) => s.closePanel);
  const setLens = useMapStore((s) => s.setLens);
  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const selectPlace = useMapStore((s) => s.selectPlace);
  const setTravelDistrictPcode = useMapStore((s) => s.setTravelDistrictPcode);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const travelNewsAlertsSlice = useMapStore((s) => s.travelNewsAlertsSlice);
  const newsColocatedTravelOnly = useMapStore((s) => s.newsColocatedTravelOnly);
  const newsDate = useMapStore((s) => s.newsDate);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const isStamped = useProgressionStore((s) =>
    selectedDistrictCode ? Boolean(s.visitedDistricts[selectedDistrictCode.toLowerCase()]) : false
  );
  const setPassportOpen = useProgressionStore((s) => s.setPassportOpen);

  // Ensure heading receives focus when DistrictPanelV2 finishes lazy-mounting
  useEffect(() => {
    if (!isPanelOpen || !selectedDistrictCode) return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(headingId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [headingId, isPanelOpen, selectedDistrictCode]);

  const fitDistrictBounds = useFitDistrictBounds();

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const hasLiveNewsApi = getNewsService() !== null;
  const alertsStatus = getDataStatus('alerts');
  const newsStatus = getDataStatus('news');
  const newsFetchFailed = useMapStore((s) => s.newsStatus.error !== null);
  const foodStatus = getDataStatus('food');
  const travelStatus = getDataStatus('travel');
  const weatherStatus = getDataStatus('weather');

  // Async district details (avoids synchronous setState inside useEffect)
  const [loadedDetail, setLoadedDetail] = useState<{
    code: string;
    data: DistrictDetail | null;
  } | null>(null);
  const [detailSeq, setDetailSeq] = useState(0);

  useEffect(() => {
    if (!selectedDistrictCode) return;
    let cancelled = false;
    getDistrictDetails(selectedDistrictCode)
      .then((data) => {
        if (!cancelled) {
          setLoadedDetail({ code: selectedDistrictCode, data });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedDetail({ code: selectedDistrictCode, data: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDistrictCode, detailSeq]);

  const detail =
    selectedDistrictCode && loadedDetail?.code === selectedDistrictCode
      ? loadedDetail.data
      : null;
  const loading = Boolean(
    selectedDistrictCode && loadedDetail?.code !== selectedDistrictCode
  );
  const detailFailed = Boolean(selectedDistrictCode && !loading && !detail);
  const retryDetail = () => {
    setLoadedDetail(null);
    setDetailSeq((n) => n + 1);
  };

  // Async district food summary via getFoodService()
  const districtPcode = selectedDistrictCode
    ? slugToPcode(selectedDistrictCode)
    : null;

  const [loadedFood, setLoadedFood] = useState<DistrictFoodSummary | null>(null);

  // Fetched with the panel, whatever the section: the tab badge shows the count
  const shouldFetchFoodSummary =
    isPanelOpen && Boolean(districtPcode) && foodStatus !== 'hidden';
  const [foodSeq, setFoodSeq] = useState(0);

  useEffect(() => {
    if (!shouldFetchFoodSummary || !districtPcode) return;
    let cancelled = false;
    getFoodService()
      .getFoodPins({ districtId: districtPcode })
      .then((fc) => {
        if (!cancelled) {
          setLoadedFood({
            pcode: districtPcode,
            totalCount: fc.metadata.total_count,
            truncated: fc.metadata.truncated,
            topGroups: getTopFoodGroups(fc.features, 3),
            failed: false,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedFood({
            pcode: districtPcode,
            totalCount: 0,
            truncated: false,
            topGroups: [],
            failed: true,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetchFoodSummary, districtPcode, foodSeq]);

  const foodSummary =
    districtPcode && loadedFood?.pcode === districtPcode ? loadedFood : null;
  const foodLoading = Boolean(
    shouldFetchFoodSummary &&
      districtPcode &&
      loadedFood?.pcode !== districtPcode
  );

  // Async district travel summary via getTravelService()
  const [loadedTravel, setLoadedTravel] = useState<DistrictTravelSummary | null>(null);

  const shouldFetchTravelSummary =
    isPanelOpen && Boolean(districtPcode) && travelStatus !== 'hidden';
  const [travelSeq, setTravelSeq] = useState(0);

  useEffect(() => {
    if (!shouldFetchTravelSummary || !districtPcode) return;
    let cancelled = false;
    getTravelService()
      .getTravelPins({ districtId: districtPcode })
      .then((fc) => {
        if (!cancelled) {
          setLoadedTravel({
            pcode: districtPcode,
            totalCount: fc.metadata.total_count,
            truncated: fc.metadata.truncated,
            topCategories: getTopTravelCategories(fc.features, 3),
            failed: false,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedTravel({
            pcode: districtPcode,
            totalCount: 0,
            truncated: false,
            topCategories: [],
            failed: true,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetchTravelSummary, districtPcode, travelSeq]);

  const travelSummary =
    districtPcode && loadedTravel?.pcode === districtPcode ? loadedTravel : null;
  const travelLoading = Boolean(
    shouldFetchTravelSummary &&
      districtPcode &&
      loadedTravel?.pcode !== districtPcode
  );

  const foodSlow = useSlowLoad(foodLoading ? `${districtPcode}:${foodSeq}` : null);
  const travelSlow = useSlowLoad(travelLoading ? `${districtPcode}:${travelSeq}` : null);

  // The map loads the day's news only for the News lens or tab. Until then, ask for this district's
  // own count, so the News badge is right whichever section opens first.
  const [loadedNewsCount, setLoadedNewsCount] = useState<{ key: string; count: number } | null>(
    null
  );
  const newsCountKey = `${newsDate}:${districtPcode}`;
  const shouldFetchNewsCount =
    isPanelOpen &&
    Boolean(districtPcode) &&
    hasLiveNewsApi &&
    newsStatus !== 'hidden' &&
    panelSection !== 'news' &&
    newsDaySlice === null;

  useEffect(() => {
    const service = getNewsService();
    if (!shouldFetchNewsCount || !districtPcode || !service) return;
    let cancelled = false;
    service
      .getDaySlice(newsDate, { districtId: districtPcode })
      .then((slice) => {
        if (cancelled) return;
        const target = districtPcode.toUpperCase();
        setLoadedNewsCount({
          key: `${newsDate}:${districtPcode}`,
          count: slice.features.filter((f) => f.properties.district_id.toUpperCase() === target)
            .length,
        });
      })
      .catch(() => {
        // Silent: the tab has no badge until a count is known
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetchNewsCount, districtPcode, newsDate]);

  // Build visible tabs according to MAP_REGISTRY & dataStatus
  const visibleTabs = useMemo<
    Array<{ id: PanelSection; labelKey: MapCopyKey; icon: React.ElementType }>
  >(() => {
    const iconForSection: Record<PanelSection, React.ElementType> = {
      overview: Info,
      weather: CloudRain,
      alerts: AlertTriangle,
      news: Newspaper,
      food: Utensils,
      travel: Compass,
    };
    const labelForSection: Record<PanelSection, MapCopyKey> = {
      overview: 'panel.section.overview',
      weather: 'panel.section.weather',
      alerts: 'panel.section.alerts',
      news: 'panel.section.news',
      food: 'panel.section.food',
      travel: 'panel.section.travel',
    };
    return getVisiblePanelSections(entries, {
      alerts: alertsStatus,
      news: newsStatus,
      food: foodStatus,
      travel: travelStatus,
      weather: weatherStatus,
    })
      .map((entry) => entry.panelSection!)
      .map((section) => ({
        id: section,
        labelKey: labelForSection[section],
        icon: iconForSection[section],
      }));
  }, [entries, alertsStatus, newsStatus, foodStatus, travelStatus, weatherStatus]);

  const activeSection: PanelSection = visibleTabs.some((tab) => tab.id === panelSection)
    ? panelSection
    : 'overview';

  const loadingDistrictName =
    getDistrictName(selectedDistrictCode, language) ?? selectedDistrictCode ?? '';

  const primaryName = detail
    ? language === 'bn'
      ? detail.district.nameBn || detail.district.nameEn
      : detail.district.nameEn || detail.district.nameBn
    : loadingDistrictName;

  const otherName = detail
    ? language === 'bn'
      ? detail.district.nameEn
      : detail.district.nameBn
    : null;
  const secondaryName = otherName && !isSameName(otherName, primaryName) ? otherName : null;

  const divisionName = detail
    ? language === 'bn'
      ? detail.district.divisionBn || detail.district.division
      : detail.district.division || detail.district.divisionBn
    : '';

  const activeAlerts = useMemo(
    () => (detail ? sortAlertsBySeverityAndRecency(detail.priorities) : []),
    [detail]
  );

  const liveDistrictAlerts = useMemo(() => {
    if (!hasLiveNewsApi || alertsStoreStatus.unsupported || !districtPcode) return [];
    const target = districtPcode.toUpperCase();
    return sortOfficialAlerts(
      alertsList.filter(
        (a) =>
          a.is_active &&
          (a.primary_district_id?.toUpperCase() === target ||
            a.affected_district_ids.some((id) => id.toUpperCase() === target))
      )
    );
  }, [hasLiveNewsApi, alertsStoreStatus.unsupported, districtPcode, alertsList]);

  const liveDistrictNewsCount = useMemo(() => {
    if (!hasLiveNewsApi || !newsDaySlice || !districtPcode) return null;
    const target = districtPcode.toUpperCase();
    return newsDaySlice.features.filter(
      (f) => f.properties.district_id.toUpperCase() === target
    ).length;
  }, [hasLiveNewsApi, newsDaySlice, districtPcode]);

  // `null` while a live count is unknown: no badge is better than a wrong one
  const liveAlertsUnknown =
    alertsStoreStatus.unsupported ||
    (alertsList.length === 0 && (alertsStoreStatus.loading || alertsStoreStatus.error !== null));
  const alertsTabCount = !hasLiveNewsApi
    ? activeAlerts.length
    : liveAlertsUnknown
      ? null
      : liveDistrictAlerts.length;
  const newsTabCount = !hasLiveNewsApi
    ? (detail?.news.length ?? 0)
    : (liveDistrictNewsCount ??
      (loadedNewsCount?.key === newsCountKey ? loadedNewsCount.count : null));
  const portalAlertsHref = safeHttpUrl(getPortalAlertsUrl());

  const adminFacts = useMemo(
    () => (detail ? filterPresentAdminFacts(detail.civic.adminInfo, language) : []),
    [detail, language]
  );

  /** Counts for the tab badges, with the copy that names them. A count still loading has no badge. */
  const tabCounts: Partial<
    Record<PanelSection, { n: number; summaryKey: MapCopyKey; truncated?: boolean }>
  > = {};
  if (detail) {
    if (alertsTabCount !== null) {
      tabCounts.alerts = { n: alertsTabCount, summaryKey: 'panel.summary.alerts' };
    }
    if (newsTabCount !== null) {
      tabCounts.news = { n: newsTabCount, summaryKey: 'panel.summary.news' };
    }
  }
  if (foodSummary && !foodSummary.failed) {
    tabCounts.food = {
      n: foodSummary.totalCount,
      truncated: foodSummary.truncated,
      summaryKey: 'panel.summary.food',
    };
  }
  if (travelSummary && !travelSummary.failed) {
    tabCounts.travel = {
      n: travelSummary.totalCount,
      truncated: travelSummary.truncated,
      summaryKey: 'panel.summary.travel',
    };
  }

  // Choosing Food, Travel, News or Alerts also puts that district's pins on the map. Only a tab
  // click gets here, so URL hydration and Back/Forward never re-run it. The panel stays as the
  // user left it: `setLens` would minimise it and drop a mobile sheet to peek.
  const syncMapToSection = (section: PanelSection) => {
    if (!selectedDistrictCode) return;
    const { setOverlay } = useMapStore.getState();
    const { minimized, detent } = useMapStore.getState().panel;
    if (section === 'food') {
      setLens('food');
      setFoodDistrictPcode(districtPcode ?? null);
    } else if (section === 'travel') {
      setLens('travel');
      setTravelDistrictPcode(districtPcode ?? null);
    } else if (section === 'news') {
      setLens('news');
    } else if (section === 'alerts') {
      setOverlay('alerts', true);
    } else {
      return;
    }
    useMapStore.setState((state) => ({
      panel: { ...state.panel, section, minimized, detent },
    }));
    fitDistrictBounds(selectedDistrictCode);
  };

  // At peek the sheet has no body, so choosing a section also opens the sheet to half.
  const selectSection = (section: PanelSection) => {
    setPanelSection(section);
    syncMapToSection(section);
    if (isPeek && window.matchMedia('(max-width: 767px)').matches) {
      setPanelDetent('half');
    }
  };

  const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

  // The header chevron. On phones it steps up one detent (and back down from the tallest); on
  // wider screens it collapses the column to its title bar.
  const stepSheet = () => {
    if (!isPhone()) {
      setPanelMinimized(true);
      return;
    }
    if (isPeek) setPanelDetent('half');
    else setPanelDetent(isFull ? 'half' : 'full');
  };

  const expandFromBar = () => {
    if (isPhone()) setPanelDetent('peek');
    setPanelMinimized(false);
  };

  const stepLabel = t(isFull ? 'panel.sheet.collapse' : 'panel.sheet.expand', language);
  const stepIcon = (size: number) => (
    <>
      {isFull ? (
        <ChevronDown size={size} aria-hidden="true" className="md:hidden" />
      ) : (
        <ChevronUp size={size} aria-hidden="true" className="md:hidden" />
      )}
      <ChevronUp size={size} aria-hidden="true" className="hidden md:block" />
    </>
  );

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', BODY_FONT)}>
      {/* Minimized compact header bar */}
      {panelMinimized ? (
        <div data-sheet-drag className="flex items-center justify-between gap-2 shrink-0 px-4 pb-2 md:h-10 md:gap-1 md:pb-0 md:pr-1 md:pl-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2
            id={headingId}
            tabIndex={-1}
            data-testid="district-panel-title"
            translate="no"
            className={cn(
              'notranslate max-w-full truncate font-extrabold text-[#111827] dark:text-slate-100 focus:outline-none max-md:text-[22px] max-md:leading-tight max-md:tracking-[-0.02em] md:min-w-0 md:flex-1 md:leading-relaxed',
              DISPLAY_FONT,
              primaryName.length > LONG_NAME_LENGTH ? 'md:text-xs' : 'md:text-[13px]'
            )}
          >
            {primaryName}
          </h2>
          {isStamped && (
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-[1.5px] border-[#111827] bg-[#D9F93D] text-[#111827] md:hidden"
            >
              <Check size={12} strokeWidth={3} />
            </span>
          )}
          {secondaryName && (
            <span
              translate="no"
              className="notranslate min-w-0 truncate text-xs font-semibold text-[#4B5563] dark:text-slate-400 md:hidden"
            >
              {secondaryName}
            </span>
          )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 md:gap-1">
            <button
              type="button"
              data-testid="district-panel-minimize"
              onClick={expandFromBar}
              aria-label={t('panel.sheet.expand', language)}
              aria-expanded={false}
              className={cn(
                HEADER_BUTTON_CLASS,
                MINIMIZED_BUTTON_CLASS,
                'md:before:right-0 md:before:-left-3'
              )}
            >
              <ChevronUp size={16} aria-hidden="true" className="md:hidden" />
              <ChevronDown size={16} aria-hidden="true" className="hidden md:block" />
            </button>
            <button
              type="button"
              onClick={onRequestClose ?? closePanel}
              aria-label={t('panel.close', language)}
              className={cn(
                HEADER_BUTTON_CLASS,
                MINIMIZED_BUTTON_CLASS,
                'md:before:left-0 md:before:-right-3'
              )}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        /* Neo-Brutalist Illustrated Hero Header + Overlapping Stamp Emblem */
        <div data-sheet-drag className="shrink-0">
          {/* Pastel-pop illustrated landscape banner (hidden at phone peek and on short phone screens) */}
          <div
            className={cn(
              'relative h-[60px] w-full overflow-hidden border-b-2 border-[#111827] dark:border-slate-200/75',
              compactHeader && 'max-md:hidden'
            )}
          >
            <DistrictBannerArt
              division={detail?.district.division ?? ''}
              isDark={isDark}
            />

            {/* Floating neo-brutalist minimize & close buttons */}
            <div className="absolute right-2.5 top-2 flex items-center gap-1.5">
              {!(isMobile && compactHeader) && (
                <button
                  type="button"
                  data-testid="district-panel-minimize"
                  onClick={stepSheet}
                  aria-label={stepLabel}
                  aria-expanded={true}
                  className={HEADER_BUTTON_CLASS}
                >
                  {stepIcon(17)}
                </button>
              )}
              <button
                type="button"
                onClick={onRequestClose ?? closePanel}
                aria-label={t('panel.close', language)}
                className={HEADER_BUTTON_CLASS}
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* District identity block with overlapping square collector emblem */}
          <div
            className={cn(
              'relative px-4 pt-2.5 pb-2',
              compactHeader && 'max-md:flex max-md:items-center max-md:justify-between max-md:gap-2 max-md:pt-0 max-md:pb-2',
              isShortPhone && !isPeek && 'max-md:pb-1'
            )}
          >
            {/* Overlapping square badge sitting across the banner seam (hidden with the banner) */}
            <div
              className={cn(
                'mb-1.5 -mt-7 flex',
                compactHeader && 'max-md:hidden'
              )}
            >
              <button
                type="button"
                onClick={() => setPassportOpen(true, 'passport')}
                title={t('passport.title', language)}
                className={cn(
                  'relative flex h-11 w-11 items-center justify-center rounded-xl before:absolute before:-inset-0.5 before:content-[""] border-2 border-[#111827] shadow-[3px_3px_0px_#111827] transition-transform duration-100 hover:-translate-y-0.5 cursor-pointer dark:border-slate-100 dark:shadow-[3px_3px_0px_#000000]',
                  isStamped
                    ? 'bg-[#D9F93D] text-[#111827]'
                    : isDark
                      ? 'bg-[#1E293B] text-slate-100'
                      : 'bg-white text-[#111827]'
                )}
              >
                {isStamped ? (
                  <Stamp size={20} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <MapPin size={20} strokeWidth={2.2} aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <h2
                  id={headingId}
                  tabIndex={-1}
                  data-testid="district-panel-title"
                  translate="no"
                  className={cn(
                    'notranslate max-w-full truncate text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-[#111827] dark:text-white focus:outline-none',
                    DISPLAY_FONT
                  )}
                >
                  {primaryName}
                </h2>
                {isStamped && (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-[1.5px] border-[#111827] bg-[#D9F93D] text-[#111827]"
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
                {secondaryName && (
                  <p
                    data-testid="district-panel-secondary-name"
                    translate="no"
                    className="notranslate min-w-0 shrink-[4] truncate text-xs font-semibold text-[#4B5563] dark:text-slate-400"
                  >
                    {secondaryName}
                  </p>
                )}
                {isPresentValue(divisionName) && (
                  <span
                    data-testid="district-panel-division"
                    title={t('panel.divisionLine', language, { division: divisionName })}
                    className={cn(
                      'ml-auto max-w-[46%] shrink-0 truncate rounded-full border-[1.5px] border-[#111827] bg-[#FEF9C3] px-2 py-0.5 text-[10px] font-bold text-[#111827] dark:border-slate-200/70 dark:bg-[#1E293B] dark:text-amber-200',
                      compactHeader && 'max-md:hidden',
                      DISPLAY_FONT
                    )}
                  >
                    {t('panel.divisionLine', language, { division: divisionName })}
                  </span>
                )}
              </div>
            </div>

            {/* Mobile fallback action buttons (the banner that holds them is hidden) */}
            {isMobile && compactHeader && (
              <div className="hidden max-md:flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  data-testid="district-panel-minimize"
                  onClick={stepSheet}
                  aria-label={stepLabel}
                  aria-expanded={true}
                  className={HEADER_BUTTON_CLASS}
                >
                  {stepIcon(16)}
                </button>
                <button
                  type="button"
                  onClick={onRequestClose ?? closePanel}
                  aria-label={t('panel.close', language)}
                  className={HEADER_BUTTON_CLASS}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            )}

          </div>
        </div>
      )}

        {/* Section tabs with electric-lime neo-brutalist highlighter indicator */}
        {!panelMinimized && (
          <div
            data-sheet-drag
            className={cn(
              'shrink-0 border-y-2 border-[#111827]/12 dark:border-slate-200/15 px-3 py-1.5',
              isPeek && 'max-md:border-y-0 max-md:pt-1 max-md:pb-3',
              isShortPhone && !isPeek && 'py-1'
            )}
          >
            <div className="@container">
              <ScrollRail
                role="tablist"
                aria-label={primaryName || t('panel.section.overview', language)}
                activeKey={`${language}:${activeSection}`}
                className="gap-1.5"
              >
                {visibleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const selected = activeSection === tab.id;
                  const isOverview = tab.id === 'overview';
                  const label = t(tab.labelKey, language);
                  const count = tabCounts[tab.id];
                  return (
                    <button
                      key={tab.id}
                      id={`district-tab-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls="district-tabpanel"
                      aria-label={isOverview ? label : undefined}
                      title={isOverview ? label : undefined}
                      tabIndex={selected ? 0 : -1}
                      data-testid={`district-tab-${tab.id}`}
                      onClick={() => selectSection(tab.id)}
                      className={cn(
                        // 38px tall, and responds over 44px
                        "before:absolute before:inset-x-0 before:-inset-y-[5px] before:content-['']",
                        'relative flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[13px] font-bold transition-all cursor-pointer select-none',
                        DISPLAY_FONT,
                        isOverview ? 'w-11 flex-none' : 'flex-auto px-2.5',
                        'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                        selected
                          ? 'border-2 border-[#111827] bg-[#D9F93D] text-[#111827] shadow-[2px_2px_0px_#111827] dark:border-slate-100 dark:shadow-[2px_2px_0px_#000000]'
                          : 'border-2 border-transparent text-[#4B5563] hover:text-[#111827] dark:text-slate-400 dark:hover:text-white'
                      )}
                    >
                      <Icon size={isOverview ? 17 : 14} strokeWidth={selected ? 2.4 : 2} className="shrink-0" aria-hidden="true" />
                      {!isOverview && <span>{label}</span>}
                      {count && (
                        <span className="sr-only">
                          {`, ${t(count.summaryKey, language, {
                            n: formatCappedCount(count.n, Boolean(count.truncated), language),
                          })}`}
                        </span>
                      )}
                      {count && (
                        <span
                          aria-hidden="true"
                          data-testid={`district-tab-${tab.id}-count`}
                          className={cn(
                            'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 text-[10.5px] leading-none font-extrabold tabular-nums',
                            selected
                              ? 'bg-[#111827] text-[#D9F93D]'
                              : 'border border-[#111827]/20 bg-white text-[#111827] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100'
                          )}
                        >
                          {formatNumber(Math.min(count.n, MAX_BADGE_COUNT), language)}
                          {count.n > MAX_BADGE_COUNT && '+'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </ScrollRail>
            </div>
          </div>
        )}

        {/* Scrollable Section Body */}
        {!panelMinimized && (
        <div
          id="district-tabpanel"
          role="tabpanel"
          aria-labelledby={`district-tab-${activeSection}`}
          data-testid="district-panel-body"
          className={cn(
            'flex-1 overflow-y-auto custom-scrollbar scroll-py-4 px-5 py-4',
            isPeek && 'max-md:hidden'
          )}
        >
          {/* Skeleton Loading State (no spinners) */}
          {loading && (
            <div
              role="status"
              data-testid="district-panel-skeleton"
              className="space-y-4"
            >
              <span className="sr-only">
                {loadingDistrictName
                  ? t('panel.loadingDistrict', language, {
                      district: loadingDistrictName,
                    })
                  : t('panel.loading', language)}
              </span>
              <div className="h-24 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
              <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
              <div className="h-14 rounded-xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse motion-reduce:animate-none" />
            </div>
          )}

          {/* The district itself did not load: say so, and keep the helplines, which need no server */}
          {detailFailed && selectedDistrictCode && (
            <div data-testid="district-load-failed" className="space-y-3 pb-4">
              <LoadFailed
                testId="district-load-error"
                message={t('panel.loadFailed', language, { district: loadingDistrictName })}
                language={language}
                onRetry={retryDetail}
              />
              <EmergencyHelplines
                numbers={getCivicInfo(selectedDistrictCode).emergencyNumbers}
                language={language}
              />
            </div>
          )}

          {/* Overview Tab */}
          {!loading && detail && activeSection === 'overview' && (
            <div data-testid="district-section-overview" className="space-y-3 pb-4">
              {detail.civic.emergencyNumbers.length > 0 && (
                <EmergencyHelplines numbers={detail.civic.emergencyNumbers} language={language} />
              )}

              {detail.civic.notices.length > 0 && (
                <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-2')}>
                  <CardSectionHeader
                    icon={AlertCircle}
                    title={t('overview.civicNotices', language)}
                  />
                  <ul className="divide-y divide-[var(--hud-border)]">
                    {detail.civic.notices.map((notice, idx) => (
                      <li key={idx} className="py-2.5 first:pt-1 last:pb-0">
                        <p className="text-sm font-medium leading-snug text-[var(--hud-text)]">
                          {language === 'bn' ? notice.titleBn : notice.titleEn}
                        </p>
                        {isPresentValue(notice.date) && (
                          <span className="mt-1 block text-xs tabular-nums text-[var(--hud-text-muted)]">
                            {notice.date}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {adminFacts.length > 0 && (
                <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-2')}>
                  <CardSectionHeader
                    icon={Shield}
                    title={t('overview.adminDetails', language)}
                  />
                  <dl className="divide-y divide-[var(--hud-border)]">
                    {adminFacts.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-baseline justify-between gap-4 py-2.5 first:pt-1 last:pb-0 text-sm"
                      >
                        <dt className="text-[var(--hud-text-muted)] shrink-0">
                          {item.label}
                        </dt>
                        <dd className="min-w-0 break-words text-right font-semibold tabular-nums text-[var(--hud-text)]">
                          {item.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
            </div>
          )}

          {/* Weather Tab */}
          {!loading && detail && activeSection === 'weather' && (
            <WeatherTab districtPcode={districtPcode} />
          )}

          {/* Alerts Tab */}
          {!loading && detail && activeSection === 'alerts' && (
            <div data-testid="district-section-alerts" className="space-y-3 pb-4">
              {alertsStatus === 'sample' && (
                <span
                  className="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium text-[var(--hud-text-muted)]"
                  style={{ borderColor: 'var(--hud-border)' }}
                >
                  {t('hud.sampleData', language)}
                </span>
              )}

              {hasLiveNewsApi ? (
                <>
                  {alertsStoreStatus.unsupported ||
                  (alertsStoreStatus.error !== null && liveDistrictAlerts.length === 0) ? (
                    <div className={cn(CARD_SURFACE_CLASS, 'p-5 text-center space-y-2')}>
                      <p className="text-sm font-semibold text-[var(--hud-text)]">
                        {t('alerts.unavailable', language)}
                      </p>
                      {portalAlertsHref && (
                        <a
                          href={portalAlertsHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--map-brand)] hover:underline"
                        >
                          <span>{isBangla ? 'সতর্কতা পোর্টাল দেখুন' : 'Open Official Alerts Portal'}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  ) : liveDistrictAlerts.length === 0 ? (
                    <div className={cn(CARD_SURFACE_CLASS, 'p-6 text-center space-y-2')}>
                      <p className="text-sm font-semibold text-[var(--hud-text)]">
                        {t('alertsTab.emptyTitle', language)}
                      </p>
                      <p className="text-xs text-[var(--hud-text-muted)]">
                        {t('alertsTab.emptyBody', language)}
                      </p>
                      {portalAlertsHref && (
                        <a
                          href={portalAlertsHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-[var(--map-brand)] hover:underline"
                        >
                          <span>{isBangla ? 'জাতীয় সতর্কতা দেখুন' : 'View all official alerts'}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  ) : (
                    <>
                      {liveDistrictAlerts.map((alert) => {
                        const sevLevel = alertSeverityToLevel(alert.severity);
                        const sevMeta = ALERT_SEVERITY_STYLE[alert.severity];
                        const catMeta = ALERT_CATEGORY_STYLE[alert.alert_category];
                        return (
                          <button
                            key={alert.id}
                            type="button"
                            onClick={() => openAlertDetail(alert.id, alert.coordinates)}
                            className={cn(
                              CARD_SURFACE_CLASS,
                              'w-full text-left p-4 space-y-2 cursor-pointer transition-colors duration-150 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
                            )}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                                  style={severityBadgeStyle(sevLevel)}
                                >
                                  <span aria-hidden="true">
                                    {OFFICIAL_ALERT_SEVERITY_GLYPH[alert.severity]}
                                  </span>
                                  <span>{isBangla ? sevMeta.label_bn : sevMeta.label_en}</span>
                                </span>
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{ backgroundColor: `${catMeta.color}18`, color: catMeta.color }}
                                >
                                  {isBangla ? catMeta.label_bn : catMeta.label_en}
                                </span>
                              </div>
                              <span className="inline-flex items-center gap-1 text-xs text-[var(--hud-text-muted)] tabular-nums">
                                <Clock size={12} aria-hidden="true" />
                                {formatRelativeTime(alert.issued_at, language)}
                              </span>
                            </div>

                            <h3 className="text-sm font-semibold leading-snug text-[var(--hud-text)]">
                              {isBangla
                                ? alert.headline_bn || alert.headline_en
                                : alert.headline_en || alert.headline_bn}
                            </h3>
                            {(alert.summary_en || alert.summary_bn) && (
                              <p className="text-xs leading-relaxed text-[var(--hud-text-muted)] line-clamp-2">
                                {isBangla
                                  ? alert.summary_bn || alert.summary_en
                                  : alert.summary_en || alert.summary_bn}
                              </p>
                            )}
                            <div className="flex items-center justify-between pt-1 text-xs text-[var(--hud-text-muted)]">
                              <span className="truncate">
                                {isBangla ? alert.agency_bn || alert.agency_en : alert.agency_en || alert.agency_bn}
                              </span>
                              <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--map-brand)] shrink-0">
                                {isBangla ? 'বিস্তারিত' : 'Details'}
                                <ChevronRight size={13} aria-hidden="true" />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                      {portalAlertsHref && (
                        <div className="pt-1 text-center">
                          <a
                            href={portalAlertsHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--map-brand)] hover:underline"
                          >
                            <span>{isBangla ? 'সকল সরকারি সতর্কতা দেখুন' : 'All Official Alerts'}</span>
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : activeAlerts.length === 0 ? (
                <div className={cn(CARD_SURFACE_CLASS, 'p-6 text-center space-y-1.5')}>
                  <p className="text-sm font-semibold text-[var(--hud-text)]">
                    {t('alertsTab.emptyTitle', language)}
                  </p>
                  <p className="text-xs text-[var(--hud-text-muted)]">
                    {t('alertsTab.emptyBody', language)}
                  </p>
                </div>
              ) : (
                activeAlerts.map((issue) => {
                  const sourceHref = safeHttpUrl(issue.sourceUrl);
                  return (
                    <article
                      key={issue.id}
                      className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-2')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                          style={severityBadgeStyle(issue.severity)}
                        >
                          <span aria-hidden="true">{SEVERITY_GLYPH[issue.severity]}</span>
                          <span>{severityLabel(issue.severity, language)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs text-[var(--hud-text-muted)] tabular-nums">
                          <Clock size={12} aria-hidden="true" />
                          {formatRelativeTime(issue.timestamp, language)}
                        </span>
                      </div>

                      <h3 className="text-sm font-semibold leading-snug text-[var(--hud-text)]">
                        {language === 'bn' ? issue.titleBn : issue.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-[var(--hud-text-muted)]">
                        {language === 'bn' ? issue.descriptionBn : issue.description}
                      </p>

                      {isPresentValue(issue.source) && (
                        <div className="pt-1 text-xs text-[var(--hud-text-muted)]">
                          {sourceHref ? (
                            <a
                              href={sourceHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-[var(--map-brand)] hover:underline"
                            >
                              <span>{issue.source}</span>
                              <ExternalLink size={12} aria-hidden="true" />
                            </a>
                          ) : (
                            <span>{issue.source}</span>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          )}

          {/* News Tab */}
          {!loading && detail && activeSection === 'news' && (
            <div data-testid="district-section-news" className="space-y-3 pb-4">
              {newsStatus === 'sample' && (
                <span
                  className="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium text-[var(--hud-text-muted)]"
                  style={{ borderColor: 'var(--hud-border)' }}
                >
                  {t('hud.sampleData', language)}
                </span>
              )}
              {!shouldRenderLiveNewsTab({
                hasLiveNewsApi,
                newsDaySlice,
                newsColocatedTravelOnly,
                travelNewsAlertsSlice,
              }) ? (
                // Never fall back to the built-in stories here: they would pass for live news
                newsFetchFailed ? (
                  <p
                    role="status"
                    data-testid="district-news-error"
                    className="rounded-xl border-2 border-dashed border-[#111827]/20 px-4 py-8 text-center text-sm font-semibold text-[var(--hud-text-muted)] dark:border-slate-200/20"
                  >
                    {t('news.loadFailed', language)}
                  </p>
                ) : (
                  <div role="status" data-testid="district-news-loading" className="space-y-2.5">
                    <span className="sr-only">{t('news.loading', language)}</span>
                    <div className="h-24 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
                    <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                  </div>
                )
              ) : (
                <NewsAggregatorTab news={detail.news} language={language} />
              )}
            </div>
          )}

          {/* Food Tab */}
          {!loading && activeSection === 'food' && (
            <div data-testid="district-section-food" className="space-y-4 pb-4">
              {districtPcode && (
                <DistrictFoodCommunity
                  key={districtPcode}
                  districtId={districtPcode}
                  districtName={primaryName}
                  language={language}
                  service={getFoodService()}
                  authorToken={getReviewerToken()}
                  onOpenPlace={(id, coordinates) => selectPlace(id, 'map', coordinates)}
                >
                  {foodLoading && (
                    <div role="status" className="space-y-2.5">
                      <span className="sr-only">{t('food.loadingPlaces', language)}</span>
                      {foodSlow && (
                        <p className="text-xs font-medium text-[var(--hud-text-muted)]">
                          {t('food.waking', language)}
                        </p>
                      )}
                      <div className="h-12 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
                      <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                    </div>
                  )}

                  {!foodLoading && foodSummary?.failed && (
                    <LoadFailed
                      testId="district-food-error"
                      message={t('food.summaryFailed', language)}
                      language={language}
                      onRetry={() => {
                        setLoadedFood(null);
                        setFoodSeq((n) => n + 1);
                      }}
                    />
                  )}

                  {!foodLoading && foodSummary && !foodSummary.failed && (
                    <>
                      <div className={cn(CARD_SURFACE_CLASS, 'flex items-center justify-between p-4')}>
                        <span className="text-sm font-medium text-[var(--hud-text-muted)]">
                          {t('lens.food', language)}
                        </span>
                        <span className="text-lg font-bold tabular-nums text-[var(--hud-text)]">
                          {t('food.placesCount', language, {
                            n: formatCappedCount(foodSummary.totalCount, foodSummary.truncated, language),
                          })}
                        </span>
                      </div>

                      {foodSummary.topGroups.length > 0 ? (
                        <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-3')}>
                          <h3 className="border-b border-[var(--hud-border)] pb-2.5 text-xs font-semibold tracking-[0.01em] text-[var(--hud-text-muted)]">
                            {t('panel.food.topCategories', language)}
                          </h3>
                          <div className="space-y-2">
                            {foodSummary.topGroups.map(({ groupId, count }) => {
                              const group = FOOD_GROUP_BY_ID[groupId];
                              return (
                                <div
                                  key={groupId}
                                  className="flex items-center justify-between gap-2 text-sm"
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <span
                                      aria-hidden="true"
                                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white dark:text-slate-950"
                                      style={{ backgroundColor: 'var(--lens-food)' }}
                                    >
                                      <svg
                                        viewBox="0 0 24 24"
                                        width="12"
                                        height="12"
                                        fill="currentColor"
                                      >
                                        {FOOD_GROUP_SVG_PATHS[groupId].map((d) => (
                                          <path key={d} d={d} />
                                        ))}
                                      </svg>
                                    </span>
                                    <span className="font-medium text-[var(--hud-text)] truncate">
                                      {t(group.labelKey, language)}
                                    </span>
                                  </span>
                                  <span className="font-semibold tabular-nums text-[var(--hud-text-muted)]">
                                    {formatNumber(count, language)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : (
                        <p className="text-xs text-[var(--hud-text-muted)]">
                          {t('panel.food.empty', language)}
                        </p>
                      )}
                    </>
                  )}
                </DistrictFoodCommunity>
              )}
            </div>
          )}

          {/* Travel Tab */}
          {!loading && activeSection === 'travel' && (
            <div data-testid="district-section-travel" className="space-y-4 pb-4">
              {travelLoading && (
                <div role="status" className="space-y-2.5">
                  <span className="sr-only">{t('travel.loadingPlaces', language)}</span>
                  {travelSlow && (
                    <p className="text-xs font-medium text-[var(--hud-text-muted)]">
                      {t('travel.waking', language)}
                    </p>
                  )}
                  <div className="h-12 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
                  <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                </div>
              )}

              {!travelLoading && travelSummary?.failed && (
                <LoadFailed
                  testId="district-travel-error"
                  message={t('travel.summaryFailed', language)}
                  language={language}
                  onRetry={() => {
                    setLoadedTravel(null);
                    setTravelSeq((n) => n + 1);
                  }}
                />
              )}

              {!travelLoading && travelSummary && !travelSummary.failed && (
                <>
                  <div className={cn(CARD_SURFACE_CLASS, 'flex items-center justify-between p-4')}>
                    <span className="text-sm font-medium text-[var(--hud-text-muted)]">
                      {t('lens.travel', language)}
                    </span>
                    <span className="text-lg font-bold tabular-nums text-[var(--hud-text)]">
                      {t('travel.placesCount', language, {
                        n: formatCappedCount(travelSummary.totalCount, travelSummary.truncated, language),
                      })}
                    </span>
                  </div>

                  {travelSummary.topCategories.length > 0 ? (
                    <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-3')}>
                      <h3 className="border-b border-[var(--hud-border)] pb-2.5 text-xs font-semibold tracking-[0.01em] text-[var(--hud-text-muted)]">
                        {t('panel.travel.topCategories', language)}
                      </h3>
                      <div className="space-y-2">
                        {travelSummary.topCategories.map(({ category, count }) => {
                          const glyphId = categoryToTravelGlyph(category);
                          return (
                            <div
                              key={category}
                              className="flex items-center justify-between gap-2 text-sm"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  aria-hidden="true"
                                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white dark:text-slate-950"
                                  style={{ backgroundColor: 'var(--lens-travel)' }}
                                >
                                  <svg
                                    viewBox="0 0 24 24"
                                    width="12"
                                    height="12"
                                    fill="currentColor"
                                  >
                                    {TRAVEL_GLYPH_SVG_PATHS[glyphId].map((d) => (
                                      <path key={d} d={d} />
                                    ))}
                                  </svg>
                                </span>
                                <span className="font-medium text-[var(--hud-text)] truncate">
                                  {getTravelCategoryLabel(category, language)}
                                </span>
                              </span>
                              <span className="font-semibold tabular-nums text-[var(--hud-text-muted)]">
                                {formatNumber(count, language)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ) : (
                    <p className="text-xs text-[var(--hud-text-muted)]">
                      {t('panel.travel.empty', language)}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        )}
      </div>
  );
}
