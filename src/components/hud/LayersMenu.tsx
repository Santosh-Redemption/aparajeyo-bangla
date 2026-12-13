'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CloudRain, Layers, MapPin } from 'lucide-react';
import { getDataStatus, type DataSourceStatus } from '@/config/dataStatus';
import {
  MAP_REGISTRY,
  getVisibleOverlays,
  type MapRegistryEntry,
} from '@/features/map/registry';
import { useMapStore } from '@/store/useMapStore';
import { getNationalPriorityIssues } from '@/services/dataService';
import { getNewsService } from '@/services/newsClient';
import {
  IconButton,
  Popover,
  SegmentedControl,
  Switch,
  type SegmentedOption,
} from '@/components/hud/primitives';
import { formatNumber, t } from '@/i18n/map';
import { cn } from '@/lib/utils';

export interface LayersMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeAlertCount?: number | null;
  alertsStatus?: DataSourceStatus;
  entries?: readonly MapRegistryEntry[];
}

/**
 * Map Layers popover anchored at the top of `map-controls` (SPEC.md §2.3, §2.6).
 * Driven by visible overlay entries in `MAP_REGISTRY` (hidden entries omitted).
 */
export default function LayersMenu({
  open,
  onOpenChange,
  activeAlertCount: providedAlertCount,
  alertsStatus: providedAlertsStatus,
  entries = MAP_REGISTRY,
}: LayersMenuProps) {
  const overlays = useMapStore((s) => s.overlays);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const language = useMapStore((s) => s.language);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStoreStatus = useMapStore((s) => s.alertsStatus);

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
  const showLabelsOverlay = visibleOverlays.some((e) => e.id === 'labels');
  const [fetchedAlertCount, setFetchedAlertCount] = useState<number | null>(null);
  const liveAlertCount = alertsStoreStatus.unsupported
    ? 0
    : alertsList.filter((a) => a.is_active).length;
  const activeAlertCount = hasLiveNewsApi
    ? liveAlertCount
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

  const labelOptions = useMemo<readonly SegmentedOption<'auto' | 'off'>[]>(
    () => [
      {
        value: 'auto',
        label: t('hud.auto', language),
        testId: 'layers-labels-auto',
      },
      {
        value: 'off',
        label: t('hud.off', language),
        testId: 'layers-labels-off',
      },
    ],
    [language]
  );

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      side="right"
      align="start"
      disableEscapeKey
      aria-label={t('hud.layers', language)}
      className="w-[248px] max-w-[calc(100vw-88px)] p-3"
      trigger={(triggerProps) => (
        <IconButton
          {...triggerProps}
          data-testid="layers-menu-toggle"
          aria-label={t('hud.layers', language)}
          tooltipSide="right"
          active={open || overlays.alerts || Boolean(overlays.weather)}
          className="relative"
        >
          <Layers size={18} aria-hidden="true" />
          {(overlays.alerts || Boolean(overlays.weather)) && (
            <span
              aria-hidden="true"
              className="absolute top-2 right-2 h-2 w-2 rounded-full"
              style={{
                backgroundColor: overlays.alerts
                  ? 'var(--alert-critical)'
                  : 'var(--map-brand)',
              }}
            />
          )}
        </IconButton>
      )}
    >
      <div data-testid="layers-menu-popover" className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-[var(--hud-text)]">
            {t('hud.layers', language)}
          </h2>
        </div>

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
                        {formatNumber(activeAlertCount, language)}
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

            {(showWeatherOverlay || showLabelsOverlay) && (
              <div
                className="h-px"
                style={{ backgroundColor: 'var(--hud-border)' }}
                aria-hidden="true"
              />
            )}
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

            {showLabelsOverlay && (
              <div
                className="h-px"
                style={{ backgroundColor: 'var(--hud-border)' }}
                aria-hidden="true"
              />
            )}
          </>
        )}

        {/* Place names overlay (Auto / Off) */}
        {showLabelsOverlay && (
          <div className="flex flex-col gap-1.5 px-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--hud-text)]">
              <MapPin
                size={16}
                className="shrink-0 text-[var(--hud-text-muted)]"
                aria-hidden="true"
              />
              <span>{t('overlay.labels', language)}</span>
            </div>

            <SegmentedControl<'auto' | 'off'>
              data-testid="layers-labels-control"
              aria-label={t('overlay.labels', language)}
              options={labelOptions}
              value={overlays.labels}
              onChange={(next) => setOverlay('labels', next)}
              fullWidth
              className="shadow-none"
            />
          </div>
        )}
      </div>
    </Popover>
  );
}
