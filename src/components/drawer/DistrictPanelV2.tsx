'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  ExternalLink,
  Info,
  Newspaper,
  Phone,
  Shield,
  Utensils,
  X,
} from 'lucide-react';
import { getDataStatus } from '@/config/dataStatus';
import {
  formatRainLevel,
  formatWeatherNumber,
} from '@/features/weather';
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
import type { DistrictDetail, SeverityLevel } from '@/types';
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
  'rounded-xl border border-[var(--hud-border)] bg-slate-50/75 dark:bg-slate-900/55';

/** Names longer than this step down a size in the minimized bar. */
const LONG_NAME_LENGTH = 10;

// 36px pill with a 44px hit area (the rail's 4px padding keeps it from being clipped).
const SUMMARY_CHIP_CLASS =
  'relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold cursor-pointer select-none transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-1 before:content-[""] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--map-brand)]';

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
    <h3 className="flex items-center gap-2 border-b border-[var(--hud-border)] pb-2.5 text-xs font-semibold tracking-[0.01em] text-[var(--hud-text-muted)]">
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
  const lens = useMapStore((s) => s.lens);
  const setLens = useMapStore((s) => s.setLens);
  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const selectPlace = useMapStore((s) => s.selectPlace);
  const setTravelDistrictPcode = useMapStore((s) => s.setTravelDistrictPcode);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const openAlertDetail = useMapStore((s) => s.openAlertDetail);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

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

  const shouldFetchFoodSummary =
    isPanelOpen &&
    Boolean(districtPcode) &&
    foodStatus !== 'hidden' &&
    (panelSection === 'food' || lens === 'food');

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
    isPanelOpen &&
    Boolean(districtPcode) &&
    travelStatus !== 'hidden' &&
    (panelSection === 'travel' || lens === 'travel');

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

  const secondaryName = detail
    ? language === 'bn'
      ? detail.district.nameEn && detail.district.nameEn !== primaryName
        ? detail.district.nameEn
        : null
      : detail.district.nameBn && detail.district.nameBn !== primaryName
        ? detail.district.nameBn
        : null
    : null;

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

  const displayedAlertsCount = hasLiveNewsApi ? liveDistrictAlerts.length : activeAlerts.length;
  const displayedNewsCount = liveDistrictNewsCount ?? detail?.news.length ?? 0;
  const portalAlertsHref = safeHttpUrl(getPortalAlertsUrl());
  const cachedDistrictWeather = useMemo(() => {
    if (!weatherOverlay || !districtPcode) return null;
    const target = districtPcode.toUpperCase();
    return weatherOverlay.districts.find((d) => d.district_id === target) ?? null;
  }, [weatherOverlay, districtPcode]);

  const overviewText = detail
    ? language === 'bn'
      ? detail.civic.overviewBn
      : detail.civic.overviewEn
    : '';

  const adminFacts = useMemo(
    () => (detail ? filterPresentAdminFacts(detail.civic.adminInfo, language) : []),
    [detail, language]
  );

  // At peek the sheet has no body, so choosing a section also opens the sheet to half.
  const selectSection = (section: PanelSection) => {
    setPanelSection(section);
    if (isPeek && window.matchMedia('(max-width: 767px)').matches) {
      setPanelDetent('half');
    }
  };

  const handleShowFoodInDistrict = () => {
    if (!selectedDistrictCode) return;
    setLens('food');
    if (districtPcode) {
      setFoodDistrictPcode(districtPcode);
    }
    fitDistrictBounds(selectedDistrictCode);
    setPanelMinimized(true);
    setPanelDetent('peek');
  };

  const handleShowTravelInDistrict = () => {
    if (!selectedDistrictCode) return;
    setLens('travel');
    if (districtPcode) {
      setTravelDistrictPcode(districtPcode);
    }
    fitDistrictBounds(selectedDistrictCode);
    setPanelMinimized(true);
    setPanelDetent('peek');
  };

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        // Lets the peek rows below drop themselves when the sheet is too short for them.
        isPeek && !panelMinimized && 'max-md:[container-type:size]'
      )}
    >
      {/* Header */}
      <div
        className={cn(
          'flex items-center justify-between gap-3 shrink-0',
          // On the desktop column the 44px buttons set the height of the minimized bar
          panelMinimized ? 'px-4 py-3 md:gap-1 md:py-0 md:pr-0 md:pl-3.5' : 'border-b px-5 py-3',
          isPeek && !panelMinimized && 'max-md:py-1'
        )}
        style={{ borderColor: 'var(--hud-border)' }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2
              id={headingId}
              tabIndex={-1}
              data-testid="district-panel-title"
              className={cn(
                'truncate text-xl font-bold leading-snug text-[var(--hud-text)] focus:outline-none',
                panelMinimized
                  ? cn(
                      'min-w-0 md:leading-relaxed',
                      primaryName.length > LONG_NAME_LENGTH ? 'md:text-[13px]' : 'md:text-[15px]'
                    )
                  : 'max-w-full shrink-0'
              )}
            >
              {primaryName}
            </h2>
            {!panelMinimized && secondaryName && (
              <p className="min-w-0 truncate text-sm font-medium text-[var(--hud-text-muted)]">
                {secondaryName}
              </p>
            )}
          </div>
          {!panelMinimized && isPresentValue(divisionName) && (
            <p
              className={cn(
                'mt-0.5 text-xs font-medium text-[var(--hud-text-muted)]',
                isPeek && 'max-md:hidden'
              )}
            >
              {t('panel.divisionLine', language, { division: divisionName })}
            </p>
          )}
        </div>

          <div className={cn('flex shrink-0 items-center gap-1', panelMinimized && 'md:gap-0')}>
            <button
              type="button"
              data-testid="district-panel-minimize"
              onClick={() => setPanelMinimized(!panelMinimized)}
              aria-label={
                panelMinimized
                  ? t('panel.sheet.expand', language)
                  : t('panel.sheet.collapse', language)
              }
              aria-expanded={!panelMinimized}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-hud-control)] text-[var(--hud-text-muted)] hover:bg-slate-900/8 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
            >
              {panelMinimized ? (
                <ChevronDown size={18} aria-hidden="true" />
              ) : (
                <ChevronUp size={18} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onRequestClose ?? closePanel}
              aria-label={t('panel.close', language)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-hud-control)] text-[var(--hud-text-muted)] hover:bg-slate-900/8 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Summary Chips */}
        {!panelMinimized && !loading && detail && (
          <ScrollRail
            data-testid="district-summary-chips"
            activeKey={`${language}:${activeSection}`}
            className={cn(
              'shrink-0 gap-1.5 border-b border-[var(--hud-border)] px-5 py-2',
              isPeek && 'max-md:py-1 max-md:[@container(max-height:149px)]:hidden'
            )}
          >
            {weatherStatus !== 'hidden' && (
              <button
                type="button"
                data-testid="district-summary-weather"
                data-rail-active={activeSection === 'weather' || undefined}
                onClick={() => selectSection('weather')}
                className={cn(
                  SUMMARY_CHIP_CLASS,
                  activeSection === 'weather'
                    ? 'border-[var(--map-brand)] bg-[var(--map-brand)]/8 text-[var(--map-brand)]'
                    : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                )}
              >
                <CloudRain size={14} aria-hidden="true" />
                <span className="tabular-nums">
                  {cachedDistrictWeather
                    ? `${formatWeatherNumber(cachedDistrictWeather.temperature_c, language, 0)}${
                        isBangla ? '°সে' : '°C'
                      } · ${formatRainLevel(cachedDistrictWeather.rain_level_24h, language)}`
                    : t('panel.section.weather', language)}
                </span>
              </button>
            )}

            {alertsStatus !== 'hidden' && (
              <button
                type="button"
                data-testid="district-summary-alerts"
                data-rail-active={activeSection === 'alerts' || undefined}
                onClick={() => selectSection('alerts')}
                className={cn(
                  SUMMARY_CHIP_CLASS,
                  activeSection === 'alerts'
                    ? 'border-[var(--alert-critical)] bg-[var(--alert-critical)]/8 text-[var(--alert-critical)]'
                    : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                )}
              >
                <span className="tabular-nums">
                  {t('panel.summary.alerts', language, { n: displayedAlertsCount })}
                </span>
                {alertsStatus === 'sample' && (
                  <span className="text-xs font-medium text-[var(--hud-text-muted)]">
                    · {t('hud.sampleData', language)}
                  </span>
                )}
              </button>
            )}

            {newsStatus !== 'hidden' && (
              <button
                type="button"
                data-testid="district-summary-news"
                data-rail-active={activeSection === 'news' || undefined}
                onClick={() => selectSection('news')}
                className={cn(
                  SUMMARY_CHIP_CLASS,
                  activeSection === 'news'
                    ? 'border-[var(--lens-news)] bg-[var(--lens-news)]/8 text-[var(--lens-news)]'
                    : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                )}
              >
                <span className="tabular-nums">
                  {t('panel.summary.news', language, { n: displayedNewsCount })}
                </span>
                {newsStatus === 'sample' && (
                  <span className="text-xs font-medium text-[var(--hud-text-muted)]">
                    · {t('hud.sampleData', language)}
                  </span>
                )}
              </button>
            )}

            {foodStatus !== 'hidden' && (
              <button
                type="button"
                data-testid="district-summary-food"
                data-rail-active={activeSection === 'food' || undefined}
                onClick={() => selectSection('food')}
                className={cn(
                  SUMMARY_CHIP_CLASS,
                  activeSection === 'food'
                    ? 'border-[var(--lens-food)] bg-[var(--lens-food)]/8 text-[var(--lens-food)]'
                    : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                )}
              >
                <span className="tabular-nums">
                  {foodLoading || !foodSummary || foodSummary.failed
                    ? t('panel.section.food', language)
                    : t('panel.summary.food', language, { n: foodSummary.totalCount })}
                </span>
              </button>
            )}

            {travelStatus !== 'hidden' && (
              <button
                type="button"
                data-testid="district-summary-travel"
                data-rail-active={activeSection === 'travel' || undefined}
                onClick={() => selectSection('travel')}
                className={cn(
                  SUMMARY_CHIP_CLASS,
                  activeSection === 'travel'
                    ? 'border-[var(--lens-travel)] bg-[var(--lens-travel)]/8 text-[var(--lens-travel)]'
                    : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                )}
              >
                <span className="tabular-nums">
                  {travelLoading || !travelSummary || travelSummary.failed
                    ? t('panel.section.travel', language)
                    : t('panel.summary.travel', language, { n: travelSummary.totalCount })}
                </span>
              </button>
            )}
          </ScrollRail>
        )}

        {/* Section Tablist: Overview | Alerts | News | Food */}
        {!panelMinimized && (
          <div
            className={cn(
              'shrink-0 border-b px-3 py-2',
              isPeek && 'max-md:py-1 max-md:[@container(max-height:104px)]:hidden'
            )}
            style={{ borderColor: 'var(--hud-border)' }}
          >
            {/* The two spacings keep the first hidden tab peeking before the rail is scrolled */}
            <div
              className="@container rounded-xl"
              style={{
                backgroundColor: isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(241, 245, 249, 0.9)',
              }}
            >
              <ScrollRail
                role="tablist"
                aria-label={primaryName || t('panel.section.overview', language)}
                activeKey={`${language}:${activeSection}`}
                className="gap-1 @min-[350px]:gap-0.5"
              >
                {visibleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const selected = activeSection === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`district-tab-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls="district-tabpanel"
                      tabIndex={selected ? 0 : -1}
                      data-testid={`district-tab-${tab.id}`}
                      onClick={() => selectSection(tab.id)}
                      className={cn(
                        'flex min-h-[44px] flex-auto shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 @min-[350px]:px-2 text-[13px] font-semibold transition-colors cursor-pointer select-none',
                        'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                        selected
                          ? isDark
                            ? 'bg-slate-800 text-white shadow-sm'
                            : 'bg-white text-slate-900 shadow-sm'
                          : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
                      )}
                    >
                      <Icon size={14} className="shrink-0" aria-hidden="true" />
                      <span>{t(tab.labelKey, language)}</span>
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
              {isPresentValue(overviewText) && (
                <section className={cn(CARD_SURFACE_CLASS, 'p-4 space-y-3')}>
                  <CardSectionHeader
                    icon={Building}
                    title={t('overview.districtOverview', language)}
                  />
                  <p
                    className={cn(
                      'text-sm leading-relaxed text-[var(--hud-text)]',
                      isBangla && 'leading-[1.7]'
                    )}
                  >
                    {overviewText}
                  </p>
                </section>
              )}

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
              <NewsAggregatorTab news={detail.news} language={language} />
            </div>
          )}

          {/* Food Tab */}
          {!loading && detail && activeSection === 'food' && (
            <div data-testid="district-section-food" className="space-y-4 pb-4">
              <button
                type="button"
                data-testid="district-show-food-btn"
                onClick={handleShowFoodInDistrict}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-hud-control)] px-4 py-2.5 text-sm font-semibold text-white dark:text-slate-950 transition-opacity hover:opacity-92 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]"
                style={{ backgroundColor: 'var(--map-brand)' }}
              >
                <Utensils size={16} aria-hidden="true" />
                <span>
                  {t('panel.showFoodInDistrict', language, {
                    district: primaryName,
                  })}
                </span>
              </button>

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
              <button
                type="button"
                data-testid="district-show-travel-btn"
                onClick={handleShowTravelInDistrict}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-hud-control)] px-4 py-2.5 text-sm font-semibold text-white dark:text-slate-950 transition-opacity hover:opacity-92 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]"
                style={{ backgroundColor: 'var(--lens-travel)' }}
              >
                <Compass size={16} aria-hidden="true" />
                <span>
                  {t('panel.showTravelInDistrict', language, {
                    district: primaryName,
                  })}
                </span>
              </button>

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
