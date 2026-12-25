'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ALERT_CATEGORIES,
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITIES,
  ALERT_SEVERITY_STYLE,
} from '@/features/news';
import { getDataStatus } from '@/config/dataStatus';
import {
  countAlertsByCategory,
  filterAlertsList,
  hasActiveAlertFilters,
} from '@/lib/alerts';
import { countActiveAlerts, formatAlertCount } from '@/lib/alertCounts';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { Chip, HudSurface, Popover, ScrollRail, Switch } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';
import LensFiltersHeader from './LensFiltersHeader';
import FilterChip from './FilterChip';

export interface AlertsFilterStripV2Props {
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  /** Stacked layout for the phone Layers popover, with the "more" filters inline. */
  embedded?: boolean;
}

/**
 * Map UI v2 Official Alerts filter strip:
 * Compact "Alerts · {count} ✕" pill and a Filters ▾ popover with all
 * 12 AlertCategories, 4 AlertSeverities, High Priority, and National switches.
 */
export default function AlertsFilterStripV2({
  moreOpen,
  onMoreOpenChange,
  embedded = false,
}: AlertsFilterStripV2Props) {
  const overlays = useMapStore((s) => s.overlays);
  const language = useMapStore((s) => s.language);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStatus = useMapStore((s) => s.alertsStatus);
  const alertCategories = useMapStore((s) => s.alertCategories);
  const alertSeverities = useMapStore((s) => s.alertSeverities);
  const alertHighPriorityOnly = useMapStore((s) => s.alertHighPriorityOnly);
  const alertShowNational = useMapStore((s) => s.alertShowNational);

  const setOverlay = useMapStore((s) => s.setOverlay);
  const toggleAlertCategory = useMapStore((s) => s.toggleAlertCategory);
  const toggleAlertSeverity = useMapStore((s) => s.toggleAlertSeverity);
  const setAlertHighPriorityOnly = useMapStore((s) => s.setAlertHighPriorityOnly);
  const setAlertShowNational = useMapStore((s) => s.setAlertShowNational);
  const resetAlertFilters = useMapStore((s) => s.resetAlertFilters);

  const alertsDataStatus = getDataStatus('alerts');

  const filters = useMemo(
    () => ({
      categories: alertCategories,
      severities: alertSeverities,
      highPriorityOnly: alertHighPriorityOnly,
      showNational: alertShowNational,
    }),
    [alertCategories, alertSeverities, alertHighPriorityOnly, alertShowNational]
  );

  const activeAlerts = useMemo(
    () => alertsList.filter((a) => a.is_active),
    [alertsList]
  );

  const categoryCounts = useMemo(
    () => countAlertsByCategory(activeAlerts),
    [activeAlerts]
  );

  const visibleCount = useMemo(
    () => filterAlertsList(activeAlerts, filters).length,
    [activeAlerts, filters]
  );

  const total = countActiveAlerts(activeAlerts, alertsStatus);
  const totalText = formatAlertCount(total.count, total.capped, language);

  if (!overlays.alerts || alertsDataStatus === 'hidden' || alertsStatus.unsupported) {
    return null;
  }

  const isBn = language === 'bn';
  const filtersActive = hasActiveAlertFilters(filters);
  const activeFilterCount =
    alertCategories.length +
    alertSeverities.length +
    (alertHighPriorityOnly ? 1 : 0) +
    (!alertShowNational ? 1 : 0);

  const moreContent = (
    <div
              data-testid="alerts-more-popover"
              className={cn(
                'flex flex-col gap-3',
                !embedded &&
                  'max-h-[calc(100dvh-19rem)] overflow-y-auto overscroll-contain md:max-h-none md:overflow-visible'
              )}
            >
              {/* All 12 Alert Categories */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--hud-text)]">
                    {isBn ? 'সতর্কতার ধরন' : 'Alert Categories'}
                  </h2>
                  <button
                    type="button"
                    onClick={resetAlertFilters}
                    className={cn(
                      'inline-flex min-w-11 items-center justify-center gap-1 px-1 text-xs font-semibold cursor-pointer md:min-h-0 md:min-w-0',
                      embedded ? 'min-h-9' : 'min-h-11',
                      !filtersActive
                        ? 'text-[var(--alert-high)]'
                        : 'text-[var(--map-brand)] hover:underline'
                    )}
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    <span>{isBn ? 'রিসেট' : 'Reset'}</span>
                  </button>
                </div>

                {embedded ? (
                  <div className="flex flex-wrap gap-1.5">
                    {ALERT_CATEGORIES.map((cat) => {
                      const meta = ALERT_CATEGORY_STYLE[cat];
                      const count = categoryCounts[cat] ?? 0;
                      return (
                        <FilterChip
                          key={cat}
                          testId={`alerts-cat-checkbox-${cat}`}
                          checked={alertCategories.includes(cat)}
                          onChange={() => toggleAlertCategory(cat)}
                          color="var(--alert-high)"
                        >
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          {isBn ? meta.label_bn : meta.label_en}
                          {count > 0 && (
                            <span className="tabular-nums text-[var(--hud-text-muted)]">
                              {formatNumber(count, language)}
                            </span>
                          )}
                        </FilterChip>
                      );
                    })}
                  </div>
                ) : (
                <div className="grid md:max-h-[240px] grid-cols-2 gap-1 overflow-y-auto pr-1">
                  {ALERT_CATEGORIES.map((cat) => {
                    const meta = ALERT_CATEGORY_STYLE[cat];
                    const checked = alertCategories.includes(cat);
                    const count = categoryCounts[cat] ?? 0;
                    return (
                      <label
                        key={cat}
                        className={cn(
                          'flex min-h-11 items-center justify-between gap-1.5 rounded-[var(--radius-hud-control)] px-2 py-1 text-xs font-medium cursor-pointer select-none transition-colors',
                          checked
                            ? 'bg-amber-500/15 text-[var(--hud-text)]'
                            : 'text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <input
                            type="checkbox"
                            data-testid={`alerts-cat-checkbox-${cat}`}
                            checked={checked}
                            onChange={() => toggleAlertCategory(cat)}
                            className="h-4 w-4 shrink-0 rounded accent-[var(--alert-high)] cursor-pointer"
                          />
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span className="truncate">
                            {isBn ? meta.label_bn : meta.label_en}
                          </span>
                        </span>
                        {count > 0 && (
                          <span className="shrink-0 text-[10px] font-semibold tabular-nums text-[var(--hud-text-muted)]">
                            {formatNumber(count, language)}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
                )}
              </div>

              <div
                className="h-px"
                style={{ backgroundColor: 'var(--hud-border)' }}
                aria-hidden="true"
              />

              {/* Severity toggles */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--hud-text-muted)]">
                  {isBn ? 'তীব্রতা' : 'Severity'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ALERT_SEVERITIES.map((sev) => {
                    const meta = ALERT_SEVERITY_STYLE[sev];
                    const active = alertSeverities.includes(sev);
                    return (
                      <button
                        key={sev}
                        type="button"
                        data-testid={`alerts-sev-chip-${sev}`}
                        onClick={() => toggleAlertSeverity(sev)}
                        aria-pressed={active}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-3 md:h-8 md:px-2.5 text-xs font-semibold cursor-pointer transition-colors',
                          embedded ? 'h-9' : 'h-11',
                          active
                            ? 'text-white border-transparent'
                            : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                        )}
                        style={active ? { backgroundColor: meta.color } : undefined}
                      >
                        <span aria-hidden="true">{meta.glyph}</span>
                        <span>{isBn ? meta.label_bn : meta.label_en}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="h-px"
                style={{ backgroundColor: 'var(--hud-border)' }}
                aria-hidden="true"
              />

              {/* Priority & National switches */}
              <div className="flex flex-col gap-1">
                <Switch
                  data-testid="alerts-popover-high-priority"
                  checked={alertHighPriorityOnly}
                  onCheckedChange={setAlertHighPriorityOnly}
                  className="w-full px-1 hover:bg-slate-900/5 dark:hover:bg-white/8"
                  label={
                    <span className="text-xs font-medium text-[var(--hud-text)]">
                      {isBn ? 'শুধু উচ্চ-অগ্রাধিকার সতর্কতা' : 'High-priority alerts only'}
                    </span>
                  }
                />
                <Switch
                  data-testid="alerts-popover-show-national"
                  checked={alertShowNational}
                  onCheckedChange={setAlertShowNational}
                  className="w-full px-1 hover:bg-slate-900/5 dark:hover:bg-white/8"
                  label={
                    <span className="text-xs font-medium text-[var(--hud-text)]">
                      {isBn ? 'জাতীয় (সারা দেশ) পিন দেখান' : 'Show National (nationwide) pins'}
                    </span>
                  }
                />
              </div>
            </div>
  );

  if (embedded) {
    return (
      <div data-testid="alerts-filter-bar" className="flex min-w-0 flex-col gap-2">
        <LensFiltersHeader
          icon={AlertTriangle}
          title={t('overlay.alerts', language)}
          count={
            visibleCount === activeAlerts.length
              ? totalText
              : filtersActive
                ? `${formatNumber(visibleCount, language)}/${totalText}`
                : formatNumber(visibleCount, language)
          }
          countTestId="alerts-filter-count"
          color="var(--alert-high)"
          onTurnOff={() => setOverlay('alerts', false)}
          turnOffLabel={t('hud.turnOffLens', language, { lens: t('overlay.alerts', language) })}
          turnOffTestId="alerts-overlay-close"
        />
        {moreContent}
      </div>
    );
  }

  return (
    <div
      data-testid="alerts-filter-bar"
      className="relative flex w-fit max-w-full min-w-0 flex-col gap-2 max-md:w-full"
    >
      <HudSurface
        className="flex min-h-[44px] w-fit max-w-full min-w-0 items-center gap-1.5 px-2.5 py-0 max-md:w-full md:min-h-10"
        style={{ borderRadius: 'var(--radius-hud-control)' }}
      >
        {/* Alerts · {count} + quick close */}
        <ScrollRail className="-my-px min-h-11 min-w-0 py-1 max-md:flex-1 md:min-h-9 md:py-0.5">
        <div
          className="flex shrink-0 items-center gap-1.5 border-r pr-2 text-sm font-semibold"
          style={{
            borderColor: 'var(--hud-border)',
            color: 'var(--alert-high)',
          }}
        >
          <AlertTriangle size={15} aria-hidden="true" />
          <span>{t('overlay.alerts', language)}</span>
          <span aria-hidden="true" className="text-[var(--hud-text-muted)]">
            ·
          </span>
          {alertsStatus.loading ? (
            <Loader2 size={13} className="animate-spin motion-reduce:animate-none text-[var(--hud-text-muted)]" />
          ) : (
            <span
              data-testid="alerts-filter-count"
              className="tabular-nums text-[var(--hud-text)]"
            >
              {visibleCount === activeAlerts.length
                ? totalText
                : filtersActive
                  ? `${formatNumber(visibleCount, language)}/${totalText}`
                  : formatNumber(visibleCount, language)}
            </span>
          )}
          <button
            type="button"
            data-testid="alerts-overlay-close"
            onClick={() => setOverlay('alerts', false)}
            aria-label={isBn ? 'সতর্কতা স্তর বন্ধ করুন' : 'Turn off Alerts overlay'}
            title={isBn ? 'সতর্কতা বন্ধ করুন' : 'Turn off Alerts'}
            className="relative ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--hud-text-muted)] md:rounded-[4px] hover:bg-slate-900/10 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer before:absolute before:-inset-[10px] before:content-[''] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
        </ScrollRail>

        {/* Filters ▾ Popover */}
        <div className="shrink-0">
          <Popover
            open={moreOpen}
            onOpenChange={onMoreOpenChange}
            side="bottom"
            align="start"
            disableEscapeKey
            aria-label={isBn ? 'সতর্কতা ফিল্টার' : 'Alert filters'}
            className="w-[330px] max-w-[calc(100vw-24px)] p-3"
            trigger={(triggerProps) => (
              <Chip
                {...triggerProps}
                data-testid="alerts-more-toggle"
                pressed={moreOpen || activeFilterCount > 0}
                className={
                  activeFilterCount > 0
                    ? 'bg-[var(--alert-high)] border-[var(--alert-high)] text-white dark:text-slate-950'
                    : undefined
                }
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span>{isBn ? 'ফিল্টার' : 'Filters'}</span>
                {activeFilterCount > 0 && (
                  <span
                    data-testid="alerts-more-count"
                    className="rounded-full bg-white/20 px-1.5 text-xs font-bold tabular-nums dark:bg-slate-950/15"
                  >
                    {formatNumber(activeFilterCount, language)}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className={cn(
                    'transition-transform duration-[var(--motion-fast)]',
                    moreOpen && 'rotate-180'
                  )}
                />
              </Chip>
            )}
          >
            {moreContent}
          </Popover>
        </div>
      </HudSurface>
    </div>
  );
}
