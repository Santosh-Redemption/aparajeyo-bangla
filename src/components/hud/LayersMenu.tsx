'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CloudRain, Layers, Stamp, X } from 'lucide-react';
import { getDataStatus, type DataSourceStatus } from '@/config/dataStatus';
import {
  MAP_REGISTRY,
  getVisibleOverlays,
  type MapRegistryEntry,
} from '@/features/map/registry';
import { useMapStore, type DevelopingEventMapView } from '@/store/useMapStore';
import { TOTAL_DISTRICTS, useProgressionStore } from '@/store/useProgressionStore';
import { getNationalPriorityIssues } from '@/services/dataService';
import { getNewsService } from '@/services/newsClient';
import {
  IconButton,
  Popover,
  SegmentedControl,
  Switch,
} from '@/components/hud/primitives';
import { formatNumber, t } from '@/i18n/map';
import { cn } from '@/lib/utils';
import DevelopingEventsSection, { useActiveDevelopingEvents } from './DevelopingEventsSection';
import { shouldUseCrisisClusterMode } from '@/components/map/crisisLayout';
import MapKeyV2 from './MapKeyV2';
import { countActiveFilters, resolveLayersButtonIndicator } from './lensFilters';
import { countActiveAlerts, formatAlertCountLabel } from '@/lib/alertCounts';
import type { WeatherUiMetric } from '@/lib/weatherUi';
import FoodFilterStripV2 from './FoodFilterStripV2';
import TravelFilterStripV2 from './TravelFilterStripV2';
import AlertsFilterStripV2 from './AlertsFilterStripV2';

export interface LayersMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeAlertCount?: number | null;
  alertsStatus?: DataSourceStatus;
  entries?: readonly MapRegistryEntry[];
  /** Phones have no filter row under the search: the active lens's filters live in here. */
  isMobile?: boolean;
  /** Forces showing the contextual Map Key inside LayersMenu (defaults to `isMobile`). */
  showInlineMapKey?: boolean;
}

/**
 * Map Layers popover anchored at the top of `map-controls` (SPEC.md §2.3, §2.6).
 * Driven by visible overlay entries in `MAP_REGISTRY` (hidden entries omitted). It also holds the
 * developing events and the contextual map key, so neither covers the map. Portalled above the HUD.
 */
export default function LayersMenu({
  open,
  onOpenChange,
  activeAlertCount: providedAlertCount,
  alertsStatus: providedAlertsStatus,
  entries = MAP_REGISTRY,
  isMobile = false,
  showInlineMapKey,
}: LayersMenuProps) {
  const inlineMapKey = showInlineMapKey ?? isMobile;
  const lens = useMapStore((s) => s.lens);
  const weatherMetric = useMapStore((s) => s.weatherMetric);
  const setWeatherMetric = useMapStore((s) => s.setWeatherMetric);
  const filterCount = useMapStore(countActiveFilters);
  const lensFailed = useMapStore(
    (s) =>
      (s.lens === 'food' && s.foodPinsStatus.error !== null) ||
      (s.lens === 'travel' && s.travelPinsStatus.error !== null)
  );
  const overlays = useMapStore((s) => s.overlays);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const language = useMapStore((s) => s.language);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);
  const showExploredLayer = useProgressionStore((s) => s.showExploredLayer);
  const setShowExploredLayer = useProgressionStore((s) => s.setShowExploredLayer);
  const exploredCount = useProgressionStore(
    (s) => Object.keys(s.visitedDistricts).length
  );
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const activeDevelopingEventDetail = useMapStore((s) => s.activeDevelopingEventDetail);
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const eventMapView = useMapStore((s) => s.eventMapView);
  const eventShowFlowArcs = useMapStore((s) => s.eventShowFlowArcs);
  const eventShowDistrictHeat = useMapStore((s) => s.eventShowDistrictHeat);
  const eventShowMilestones = useMapStore((s) => s.eventShowMilestones);
  const eventAutoDissolveHeatmap = useMapStore((s) => s.eventAutoDissolveHeatmap);
  const setEventMapView = useMapStore((s) => s.setEventMapView);
  const setEventShowFlowArcs = useMapStore((s) => s.setEventShowFlowArcs);
  const setEventShowDistrictHeat = useMapStore((s) => s.setEventShowDistrictHeat);
  const setEventShowMilestones = useMapStore((s) => s.setEventShowMilestones);
  const setEventAutoDissolveHeatmap = useMapStore((s) => s.setEventAutoDissolveHeatmap);

  const hasLiveNewsApi = getNewsService() !== null;
  const alertsStatus = providedAlertsStatus ?? getDataStatus('alerts');
  const visibleOverlays = useMemo(
    () =>
      getVisibleOverlays(
        entries,
        providedAlertsStatus ? { alerts: providedAlertsStatus } : undefined
      ),
    [entries, providedAlertsStatus]
  );
  const showAlertsOverlay = visibleOverlays.some((e) => e.id === 'alerts');
  const showWeatherOverlay = visibleOverlays.some((e) => e.id === 'weather');
  const [fetchedAlertCount, setFetchedAlertCount] = useState<number | null>(null);
  const liveAlerts = countActiveAlerts(alertsList, alertsStoreStatus);
  const activeAlertCount = hasLiveNewsApi
    ? liveAlerts.count
    : providedAlertCount !== undefined
      ? providedAlertCount
      : fetchedAlertCount;

  useEffect(() => {
    if (hasLiveNewsApi || providedAlertCount !== undefined || alertsStatus === 'hidden') return;
    let cancelled = false;
    getNationalPriorityIssues()
      .then((issues) => {
        if (!cancelled) {
          setFetchedAlertCount(issues.length);
        }
      })
      .catch(() => {
        // Leave count omitted on failure
      });
    return () => {
      cancelled = true;
    };
  }, [hasLiveNewsApi, providedAlertCount, alertsStatus]);

  const hasDevelopingEvents = useActiveDevelopingEvents().length > 0;
  const indicator = resolveLayersButtonIndicator({
    isMobile,
    lens,
    overlays,
    hasDevelopingEvents,
    lensFailed,
    filterCount,
  });
  const layersLabel = t('hud.layers', language);
  const showAlertsFilters =
    isMobile && overlays.alerts && alertsStatus !== 'hidden' && !alertsStoreStatus.unsupported;
  const hasLensFilters =
    isMobile && (lens === 'food' || lens === 'travel' || showAlertsFilters);
  const buttonName = [
    layersLabel,
    hasDevelopingEvents
      ? language === 'bn'
        ? 'চলমান ঘটনা আছে'
        : 'developing events active'
      : null,
    indicator.badgeCount > 0 ? t('hud.filtersActive', language, { n: indicator.badgeCount }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      side="right"
      align="start"
      disableEscapeKey
      portal
      centered={isMobile}
      aria-label={layersLabel}
      className={
        isMobile
          ? 'w-[calc(100vw-24px)] max-w-[340px] max-h-[min(68dvh,520px)] overscroll-contain p-0'
          : 'w-[300px] max-w-[calc(100vw-88px)] p-3'
      }
      trigger={(triggerProps) => (
        <IconButton
          {...triggerProps}
          data-testid="layers-menu-toggle"
          aria-label={buttonName}
          tooltip={layersLabel}
          tooltipSide="right"
          active={open || indicator.active}
          className="relative"
        >
          <Layers size={18} aria-hidden="true" />
          {/* One dot: a developing event first, else a failed lens or the active overlay/mobile lens filter */}
          {indicator.showDot && (
            <span
              aria-hidden="true"
              data-testid={hasDevelopingEvents ? 'layers-developing-dot' : undefined}
              className="absolute top-2 right-2 h-2 w-2 rounded-full ring-2 ring-[var(--hud-solid)]"
              style={{
                backgroundColor: indicator.dotColor ?? 'var(--map-brand)',
              }}
            />
          )}
          {/* Phone filter count, in its own corner so the dot never hides it */}
          {indicator.badgeCount > 0 && (
            <span
              aria-hidden="true"
              data-testid="layers-filter-badge"
              className="absolute bottom-0.5 right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--hud-text)] px-1 text-[10px] font-bold leading-none tabular-nums text-[var(--bg-primary)]"
            >
              {formatNumber(indicator.badgeCount, language)}
            </span>
          )}
        </IconButton>
      )}
    >
      <div
        data-testid="layers-menu-popover"
        className={cn('flex flex-col gap-2', isMobile && 'px-3 pb-3')}
      >
        <div
          className={cn(
            'flex items-center justify-between px-1',
            isMobile &&
              'sticky top-0 z-10 -mx-3 border-b border-[var(--hud-border)] bg-[var(--hud-solid)] pr-1 pl-4'
          )}
        >
          <h2 className="text-sm font-semibold text-[var(--hud-text)]">
            {t('hud.layers', language)}
          </h2>
          {isMobile && (
            <button
              type="button"
              data-testid="layers-menu-close"
              onClick={() => onOpenChange(false)}
              aria-label={t('panel.close', language)}
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--map-brand)]"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {hasLensFilters && (
          <div
            data-testid="layers-lens-filters"
            className="flex min-w-0 flex-col gap-2 border-b border-[var(--hud-border)] pb-2"
          >
            {lens === 'food' && (
              <FoodFilterStripV2 embedded moreOpen onMoreOpenChange={onOpenChange} />
            )}
            {lens === 'travel' && (
              <TravelFilterStripV2 embedded moreOpen onMoreOpenChange={onOpenChange} />
            )}
            {showAlertsFilters && (
              <AlertsFilterStripV2 embedded moreOpen onMoreOpenChange={onOpenChange} />
            )}
          </div>
        )}

        {/* Alerts overlay toggle with live active count (omitted if alerts source is hidden) */}
        {showAlertsOverlay && (
          <>
            <div className="flex flex-col gap-0.5">
              <Switch
                data-testid="layers-alerts-switch"
                checked={overlays.alerts}
                onCheckedChange={(checked) => setOverlay('alerts', checked)}
                className="w-full px-1 hover:bg-slate-900/5 dark:hover:bg-white/8"
                label={
                  <>
                    <AlertTriangle
                      size={16}
                      className="shrink-0 text-[var(--alert-high)]"
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium text-[var(--hud-text)]">
                      {t('overlay.alerts', language)}
                    </span>
                    {activeAlertCount !== null && (
                      <span
                        data-testid="layers-alerts-count"
                        className={cn(
                          'inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
                          'bg-slate-900/8 text-[var(--hud-text-muted)] dark:bg-white/10'
                        )}
                      >
                        {formatAlertCountLabel(
                          activeAlertCount,
                          hasLiveNewsApi && liveAlerts.capped,
                          language
                        )}
                      </span>
                    )}
                  </>
                }
              />
              {alertsStatus === 'sample' && (
                <span className="px-7 text-[11px] font-medium text-[var(--hud-text-muted)]">
                  {t('hud.sampleData', language)}
                </span>
              )}
            </div>

          </>
        )}

        {/* Weather overlay toggle */}
        {showWeatherOverlay && (
          <>
            <Switch
              data-testid="layers-weather-switch"
              checked={Boolean(overlays.weather)}
              onCheckedChange={(checked) => setOverlay('weather', checked)}
              className="w-full px-1 hover:bg-slate-900/5 dark:hover:bg-white/8"
              label={
                <>
                  <CloudRain
                    size={16}
                    className="shrink-0 text-[var(--map-brand)]"
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-[var(--hud-text)]">
                    {t('lens.weather', language)}
                  </span>
                </>
              }
            />

            {isMobile && overlays.weather && (
              <SegmentedControl<WeatherUiMetric>
                data-testid="layers-weather-metric"
                aria-label={t('weather.metricGroupLabel', language)}
                options={[
                  {
                    value: 'rain',
                    label: t('weather.metric.rain', language),
                    testId: 'weather-metric-rain',
                  },
                  {
                    value: 'temp',
                    label: t('weather.metric.temp', language),
                    testId: 'weather-metric-temp',
                  },
                ]}
                value={weatherMetric}
                onChange={setWeatherMetric}
                fullWidth
                className="shadow-none"
              />
            )}
          </>
        )}

        {/* Explored districts illumination toggle (opt-in GPU vector layer) */}
        <Switch
          data-testid="layers-explored-switch"
          checked={showExploredLayer}
          onCheckedChange={setShowExploredLayer}
          className="w-full px-1 hover:bg-slate-900/5 dark:hover:bg-white/8"
          label={
            <>
              <Stamp
                size={16}
                className="shrink-0 text-[var(--map-brand)]"
                aria-hidden="true"
              />
              <span className="truncate font-medium text-[var(--hud-text)]">
                {t('overlay.explored', language)}
              </span>
              <span
                className={cn(
                  'inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
                  'bg-slate-900/8 text-[var(--hud-text-muted)] dark:bg-white/10'
                )}
              >
                {formatNumber(exploredCount, language)}/{formatNumber(TOTAL_DISTRICTS, language)}
              </span>
            </>
          }
        />

        {hasDevelopingEvents && (
          <>
            <div className="h-px shrink-0 bg-[var(--hud-border)]" aria-hidden="true" />
            <DevelopingEventsSection
              onOpenEvent={() => {
                // The chosen row unmounts with the menu. Focusing the Layers button first makes it
                // the opener that the event drawer returns focus to when it closes.
                document
                  .querySelector<HTMLElement>('[data-testid="layers-menu-toggle"]')
                  ?.focus({ preventScroll: true });
                onOpenChange(false);
              }}
            />
          </>
        )}

        {activeDevelopingEventId !== null &&
          shouldUseCrisisClusterMode(
            activeDevelopingEventDetail,
            selectedEventBstDate,
            eventMapView
          ) && (
          <div
            data-testid="layers-crisis-controls"
            className="flex flex-col gap-1.5 rounded-xl border border-[var(--hud-border)] bg-slate-900/4 p-2 dark:bg-white/5"
          >
            <span className="px-1 text-[11px] font-semibold text-[var(--hud-text-muted)]">
              {language === 'bn' ? 'সংকট মানচিত্র ভিউ' : 'Crisis Map View'}
            </span>
            <SegmentedControl<DevelopingEventMapView>
              data-testid="layers-crisis-view"
              aria-label={language === 'bn' ? 'সংকট মানচিত্র ভিউ' : 'Crisis Map View'}
              options={[
                {
                  value: 'heatmap',
                  label: language === 'bn' ? 'হিটম্যাপ' : 'Heatmap',
                  testId: 'crisis-view-heatmap',
                },
                {
                  value: 'editorial',
                  label: language === 'bn' ? 'এডিটোরিয়াল' : 'Editorial',
                  testId: 'crisis-view-editorial',
                },
              ]}
              value={eventMapView}
              onChange={setEventMapView}
              fullWidth
              className="shadow-none"
            />
            <p className="px-1 text-[11px] leading-snug text-[var(--hud-text-muted)]">
              {eventMapView === 'editorial'
                ? language === 'bn'
                  ? 'ওভারল্যাপ-মুক্ত ক্যাপসুল, লাইভ স্প্রেড ফ্লো ও ট্রেন্ড বার।'
                  : 'Zero-overlap capsules with live spread flow and trend bars.'
                : language === 'bn'
                  ? 'হিটম্যাপ ও মূল মাইলস্টোন। জুম করলে ক্যাপসুল খুলবে।'
                  : 'Density heatmap with key milestones. Zoom in to inspect pills.'}
            </p>
            {eventMapView === 'editorial' ? (
              <>
                <Switch
                  data-testid="crisis-opt-flow"
                  checked={eventShowFlowArcs}
                  onCheckedChange={setEventShowFlowArcs}
                  className="w-full px-1 text-xs"
                  label={
                    <span className="truncate font-medium text-[var(--hud-text)]">
                      {language === 'bn' ? 'লাইভ স্প্রেড ফ্লো' : 'Live spread flow'}
                    </span>
                  }
                />
                <Switch
                  data-testid="crisis-opt-district-heat"
                  checked={eventShowDistrictHeat}
                  onCheckedChange={setEventShowDistrictHeat}
                  className="w-full px-1 text-xs"
                  label={
                    <span className="truncate font-medium text-[var(--hud-text)]">
                      {language === 'bn' ? 'জেলা ঘনত্ব রঙ' : 'District density tint'}
                    </span>
                  }
                />
              </>
            ) : (
              <>
                <Switch
                  data-testid="crisis-opt-milestones"
                  checked={eventShowMilestones}
                  onCheckedChange={setEventShowMilestones}
                  className="w-full px-1 text-xs"
                  label={
                    <span className="truncate font-medium text-[var(--hud-text)]">
                      {language === 'bn' ? 'মূল মাইলস্টোন' : 'Key milestones'}
                    </span>
                  }
                />
                <Switch
                  data-testid="crisis-opt-dissolve"
                  checked={eventAutoDissolveHeatmap}
                  onCheckedChange={setEventAutoDissolveHeatmap}
                  className="w-full px-1 text-xs"
                  label={
                    <span className="truncate font-medium text-[var(--hud-text)]">
                      {language === 'bn' ? 'জুম করলে এডিটোরিয়াল পিল' : 'Zoom to Editorial pills'}
                    </span>
                  }
                />
              </>
            )}
          </div>
        )}

        {/* Contextual: renders nothing, divider included, when no active layer needs a key */}
        <div className="border-t border-[var(--hud-border)] pt-2.5 empty:hidden">
          {inlineMapKey && <MapKeyV2 />}
        </div>
      </div>
    </Popover>
  );
}
