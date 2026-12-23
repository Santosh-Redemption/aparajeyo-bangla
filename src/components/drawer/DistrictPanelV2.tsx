'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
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
  formatNumber,
  formatRelativeTime,
  severityLabel,
  t,
  type MapCopyKey,
} from '@/i18n/map';
import { useFitDistrictBounds } from '@/components/map/MapContext';
import { useMapStore, type PanelSection } from '@/store/useMapStore';
import { useProgressionStore } from '@/store/useProgressionStore';
import type { DistrictDetail, SeverityLevel } from '@/types';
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

const STAT_BOX_CLASS =
  'flex flex-col items-center justify-center rounded-xl border-2 border-[#111827] bg-white px-2 py-2.5 text-center shadow-[2px_2px_0px_#111827] transition-transform duration-100 hover:-translate-y-0.5 active:translate-x-[1px] active:translate-y-[1px] active:shadow-none cursor-pointer dark:border-slate-200/75 dark:bg-[#1A2233] dark:shadow-[2px_2px_0px_#000000]';

const LIME_CTA_CLASS =
  'inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#111827] bg-[#D9F93D] px-4 py-2.5 text-xs font-extrabold text-[#111827] shadow-[3px_3px_0px_#111827] transition-transform duration-100 hover:bg-[#E2FF54] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none cursor-pointer dark:border-slate-100 dark:shadow-[3px_3px_0px_#000000]';

const SQUARE_ICON_BTN_CLASS =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] shadow-[2px_2px_0px_#111827] transition-transform duration-100 hover:bg-[#FEFCE8] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none cursor-pointer dark:border-slate-200/80 dark:bg-[#1A2233] dark:text-slate-100 dark:shadow-[2px_2px_0px_#000000]';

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

interface DistrictFoodSummary {
  pcode: string;
  totalCount: number;
  topGroups: Array<{ groupId: FoodGroupId; count: number }>;
  failed: boolean;
}

interface DistrictTravelSummary {
  pcode: string;
  totalCount: number;
  topCategories: Array<{ category: TravelCategory; count: number }>;
  failed: boolean;
}

export interface DistrictPanelV2Props {
  headingId?: string;
  onRequestClose?: () => void;
  entries?: readonly MapRegistryEntry[];
}

/**
 * Map UI v2 District panel content (Chunk 11 / SPEC.md §2.7),
 * rendered inside the responsive `MapPanel` container (Chunk 12).
 */
export function DistrictPanelV2({
  headingId = 'map-panel-heading',
  onRequestClose,
  entries = MAP_REGISTRY,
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
  const closePanel = useMapStore((s) => s.closePanel);
  const setLens = useMapStore((s) => s.setLens);
  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const selectPlace = useMapStore((s) => s.selectPlace);
  const setTravelDistrictPcode = useMapStore((s) => s.setTravelDistrictPcode);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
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
  }, [selectedDistrictCode]);

  const detail =
    selectedDistrictCode && loadedDetail?.code === selectedDistrictCode
      ? loadedDetail.data
      : null;
  const loading = Boolean(
    selectedDistrictCode && loadedDetail?.code !== selectedDistrictCode
  );

  // Async district food summary via getFoodService()
  const districtPcode = selectedDistrictCode
    ? slugToPcode(selectedDistrictCode)
    : null;

  const [loadedFood, setLoadedFood] = useState<DistrictFoodSummary | null>(null);

  // Fetched with the panel, whatever the section: the tab badge shows the count
  const shouldFetchFoodSummary =
    isPanelOpen && Boolean(districtPcode) && foodStatus !== 'hidden';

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
            topGroups: [],
            failed: true,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetchFoodSummary, districtPcode]);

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
            topCategories: [],
            failed: true,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetchTravelSummary, districtPcode]);

  const travelSummary =
    districtPcode && loadedTravel?.pcode === districtPcode ? loadedTravel : null;
  const travelLoading = Boolean(
    shouldFetchTravelSummary &&
      districtPcode &&
      loadedTravel?.pcode !== districtPcode
  );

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
  const tabCounts: Partial<Record<PanelSection, { n: number; summaryKey: MapCopyKey }>> = {};
  if (detail) {
    if (alertsTabCount !== null) {
      tabCounts.alerts = { n: alertsTabCount, summaryKey: 'panel.summary.alerts' };
    }
    if (newsTabCount !== null) {
      tabCounts.news = { n: newsTabCount, summaryKey: 'panel.summary.news' };
    }
  }
  if (foodSummary && !foodSummary.failed) {
    tabCounts.food = { n: foodSummary.totalCount, summaryKey: 'panel.summary.food' };
  }
  if (travelSummary && !travelSummary.failed) {
    tabCounts.travel = { n: travelSummary.totalCount, summaryKey: 'panel.summary.travel' };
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

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        BODY_FONT,
        // Lets the peek rows below drop themselves when the sheet is too short for them.
        isPeek && !panelMinimized && 'max-md:[container-type:size]'
      )}
    >
      {/* Minimized compact header bar */}
      {panelMinimized ? (
        <div className="flex items-center justify-between gap-2 shrink-0 px-4 py-2.5 md:h-9 md:gap-1 md:py-0 md:pr-1 md:pl-3">
          <h2
            id={headingId}
            tabIndex={-1}
            data-testid="district-panel-title"
            translate="no"
            className={cn(
              'notranslate min-w-0 flex-1 truncate font-extrabold text-[#111827] dark:text-slate-100 focus:outline-none md:leading-relaxed',
              DISPLAY_FONT,
              primaryName.length > LONG_NAME_LENGTH ? 'text-xs' : 'text-[13px]'
            )}
          >
            {primaryName}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="district-panel-minimize"
              onClick={() => setPanelMinimized(false)}
              aria-label={t('panel.sheet.expand', language)}
              aria-expanded={false}
              className={cn(
                HEADER_BUTTON_CLASS,
                MINIMIZED_BUTTON_CLASS,
                'md:before:right-0 md:before:-left-3'
              )}
            >
              <ChevronDown size={16} aria-hidden="true" />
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
        <div className="shrink-0">
          {/* Pastel-pop illustrated landscape banner (hidden at compact mobile peek) */}
          <div
            className={cn(
              'relative h-[86px] w-full overflow-hidden border-b-2 border-[#111827] dark:border-slate-200/75',
              isPeek && 'max-md:hidden'
            )}
          >
            <DistrictBannerArt
              division={detail?.district.division ?? ''}
              isDark={isDark}
            />

            {/* Floating neo-brutalist minimize & close buttons */}
            <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
              <button
                type="button"
                data-testid="district-panel-minimize"
                onClick={() => setPanelMinimized(true)}
                aria-label={t('panel.sheet.collapse', language)}
                aria-expanded={true}
                className={HEADER_BUTTON_CLASS}
              >
                <ChevronUp size={17} aria-hidden="true" />
              </button>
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
              'relative px-4 pt-2.5 pb-3',
              isPeek && 'max-md:flex max-md:items-center max-md:justify-between max-md:gap-2 max-md:py-2'
            )}
          >
            {/* Overlapping square badge sitting across the banner seam (hidden at peek) */}
            <div
              className={cn(
                'mb-2 -mt-9 flex items-end justify-between',
                isPeek && 'max-md:hidden'
              )}
            >
              <button
                type="button"
                onClick={() => setPassportOpen(true, 'passport')}
                title={t('passport.title', language)}
                className={cn(
                  'flex h-[52px] w-[52px] items-center justify-center rounded-2xl border-2 border-[#111827] shadow-[3px_3px_0px_#111827] transition-transform duration-100 hover:-translate-y-0.5 cursor-pointer dark:border-slate-100 dark:shadow-[3px_3px_0px_#000000]',
                  isStamped
                    ? 'bg-[#D9F93D] text-[#111827]'
                    : isDark
                      ? 'bg-[#1E293B] text-slate-100'
                      : 'bg-white text-[#111827]'
                )}
              >
                {isStamped ? (
                  <Stamp size={24} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <MapPin size={24} strokeWidth={2.2} aria-hidden="true" />
                )}
              </button>

              {isPresentValue(divisionName) && (
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border-[1.5px] border-[#111827] bg-[#FEF9C3] px-2.5 py-0.5 text-[11px] font-bold text-[#111827] dark:border-slate-200/70 dark:bg-[#1E293B] dark:text-amber-200',
                    DISPLAY_FONT
                  )}
                >
                  {t('panel.divisionLine', language, { division: divisionName })}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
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
                    className="notranslate min-w-0 truncate text-xs font-semibold text-[#4B5563] dark:text-slate-400"
                  >
                    {secondaryName}
                  </p>
                )}
              </div>
            </div>

            {/* Mobile peek fallback action buttons (since banner is hidden at peek) */}
            {isPeek && (
              <div className="hidden max-md:flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  data-testid="district-panel-minimize"
                  onClick={() => setPanelMinimized(true)}
                  aria-label={t('panel.sheet.collapse', language)}
                  aria-expanded={true}
                  className={HEADER_BUTTON_CLASS}
                >
                  <ChevronUp size={16} aria-hidden="true" />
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

            {/* 3-Column Neo-Brutalist Stat Grid (Food · News · Alerts) */}
            <div
              className={cn(
                'mt-3 grid grid-cols-3 gap-2',
                isPeek && 'max-md:hidden'
              )}
            >
              <button
                type="button"
                onClick={() => selectSection('food')}
                className={STAT_BOX_CLASS}
              >
                <span
                  className={cn(
                    'text-[17px] font-extrabold leading-tight tabular-nums text-[#111827] dark:text-white',
                    DISPLAY_FONT
                  )}
                >
                  {foodSummary && !foodSummary.failed
                    ? formatNumber(foodSummary.totalCount, language)
                    : '—'}
                </span>
                <span className="mt-0.5 text-[11px] font-semibold text-[#4B5563] dark:text-slate-400">
                  {t('lens.food', language)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => selectSection('news')}
                className={STAT_BOX_CLASS}
              >
                <span
                  className={cn(
                    'text-[17px] font-extrabold leading-tight tabular-nums text-[#111827] dark:text-white',
                    DISPLAY_FONT
                  )}
                >
                  {newsTabCount !== null
                    ? formatNumber(newsTabCount, language)
                    : '—'}
                </span>
                <span className="mt-0.5 text-[11px] font-semibold text-[#4B5563] dark:text-slate-400">
                  {t('lens.news', language)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => selectSection('alerts')}
                className={cn(
                  STAT_BOX_CLASS,
                  alertsTabCount !== null &&
                    alertsTabCount > 0 &&
                    'bg-[#FEF2F2] dark:bg-rose-950/40'
                )}
              >
                <span
                  className={cn(
                    'text-[17px] font-extrabold leading-tight tabular-nums',
                    DISPLAY_FONT,
                    alertsTabCount !== null && alertsTabCount > 0
                      ? 'text-[#DC2626] dark:text-rose-400'
                      : 'text-[#111827] dark:text-white'
                  )}
                >
                  {alertsTabCount !== null
                    ? formatNumber(alertsTabCount, language)
                    : '—'}
                </span>
                <span className="mt-0.5 text-[11px] font-semibold text-[#4B5563] dark:text-slate-400">
                  {t('overlay.alerts', language)}
                </span>
              </button>
            </div>

            {/* Bold Electric-Lime Primary Action Row */}
            <div
              className={cn(
                'mt-2.5 flex items-center gap-2',
                isPeek && 'max-md:hidden'
              )}
            >
              <button
                type="button"
                onClick={() =>
                  selectSection(activeSection === 'food' ? 'weather' : 'food')
                }
                className={cn('flex-1', DISPLAY_FONT, LIME_CTA_CLASS)}
              >
                <span>
                  {activeSection === 'food'
                    ? isBangla
                      ? '২৪ ঘণ্টার আবহাওয়া দেখুন'
                      : 'Check 24h Weather'
                    : t('panel.showFoodInDistrict', language, {
                        district: primaryName,
                      })}
                </span>
                <ArrowRight size={15} strokeWidth={2.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setPassportOpen(true, 'passport')}
                aria-label={t('passport.title', language)}
                title={t('passport.title', language)}
                className={SQUARE_ICON_BTN_CLASS}
              >
                <Stamp size={17} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

        {/* Section tabs with electric-lime neo-brutalist highlighter indicator */}
        {!panelMinimized && (
          <div
            className={cn(
              'shrink-0 border-y-2 border-[#111827]/12 dark:border-slate-200/15 px-3 py-1.5',
              isPeek &&
                'max-md:flex max-md:flex-1 max-md:flex-col max-md:justify-center max-md:border-b-0 max-md:py-1 max-md:[@container(max-height:104px)]:hidden'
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
                          {`, ${t(count.summaryKey, language, { n: count.n })}`}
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

          {/* Overview Tab */}
          {!loading && detail && activeSection === 'overview' && (
            <div data-testid="district-section-overview" className="space-y-3 pb-4">
              {detail.civic.emergencyNumbers.length > 0 && (
                <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-2')}>
                  <CardSectionHeader
                    icon={Phone}
                    iconClassName="text-[var(--alert-critical)]"
                    title={t('overview.emergencyHotlines', language)}
                  />
                  <div className="divide-y divide-[var(--hud-border)]">
                    {detail.civic.emergencyNumbers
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
                            {entry.number}
                          </span>
                        </a>
                      ))}
                  </div>
                </section>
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
                  {alertsStoreStatus.unsupported ? (
                    <div className={cn(CARD_SURFACE_CLASS, 'p-5 text-center space-y-2')}>
                      <p className="text-sm font-semibold text-[var(--hud-text)]">
                        {isBangla
                          ? 'এই সার্ভারে সরকারি সতর্কতা এখনো সক্রিয় নয়'
                          : 'Official alerts are not enabled on this server yet'}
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
              {hasLiveNewsApi && newsDaySlice === null ? (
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
          {!loading && detail && activeSection === 'food' && (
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
                      <div className="h-12 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
                      <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                    </div>
                  )}

                  {!foodLoading && foodSummary && !foodSummary.failed && (
                    <>
                      <div className={cn(CARD_SURFACE_CLASS, 'flex items-center justify-between p-4')}>
                        <span className="text-sm font-medium text-[var(--hud-text-muted)]">
                          {t('lens.food', language)}
                        </span>
                        <span className="text-lg font-bold tabular-nums text-[var(--hud-text)]">
                          {t('food.placesCount', language, { n: foodSummary.totalCount })}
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
          {!loading && detail && activeSection === 'travel' && (
            <div data-testid="district-section-travel" className="space-y-4 pb-4">
              {travelLoading && (
                <div role="status" className="space-y-2.5">
                  <span className="sr-only">{t('travel.loadingPlaces', language)}</span>
                  <div className="h-12 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
                  <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                </div>
              )}

              {!travelLoading && travelSummary && !travelSummary.failed && (
                <>
                  <div className={cn(CARD_SURFACE_CLASS, 'flex items-center justify-between p-4')}>
                    <span className="text-sm font-medium text-[var(--hud-text-muted)]">
                      {t('lens.travel', language)}
                    </span>
                    <span className="text-lg font-bold tabular-nums text-[var(--hud-text)]">
                      {t('travel.placesCount', language, { n: travelSummary.totalCount })}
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
