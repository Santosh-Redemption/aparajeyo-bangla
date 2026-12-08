'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Globe2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ALERT_CATEGORIES,
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITIES,
  ALERT_SEVERITY_STYLE,
  type AlertCategory,
} from '@/features/news';
import { getDataStatus } from '@/config/dataStatus';
import {
  countAlertsByCategory,
  filterAlertsList,
  hasActiveAlertFilters,
} from '@/lib/alerts';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { Chip, HudSurface, Popover, Switch } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';

export interface AlertsFilterStripV2Props {
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
}

const PINNED_CATEGORY_ORDER: readonly AlertCategory[] = [
  'unrest',
  'law_enforcement',
  'transport',
  'weather_cyclone',
  'flood',
  'earthquake',
  'cyber',
  'power',
  'health',
  'agriculture',
  'fact_check',
  'multi_hazard',
];

/**
 * Map UI v2 Official Alerts filter strip:
 * "Alerts · {count} ✕", All reset, High Priority, National pins, category chips,
 * and a Filters ▾ popover with all 12 AlertCategories + 4 AlertSeverities.
 */
export default function AlertsFilterStripV2({
  moreOpen,
  onMoreOpenChange,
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

  const railCategories = useMemo(() => {
    const withData = PINNED_CATEGORY_ORDER.filter(
      (cat) => (categoryCounts[cat] ?? 0) > 0 || alertCategories.includes(cat)
    );
    return withData.length > 0 ? withData : PINNED_CATEGORY_ORDER.slice(0, 6);
  }, [categoryCounts, alertCategories]);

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

  return (
    <div
      data-testid="alerts-filter-bar"
      className="relative flex w-full min-w-0 flex-col gap-2"
    >
      <HudSurface className="flex min-h-[44px] w-full min-w-0 items-center gap-1.5 px-2.5 py-1">
        {/* Horizontally scrollable chip rail with right-edge fade */}
        <div
          className="relative flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 pr-3"
          style={{
            maskImage: 'linear-gradient(to right, black calc(100% - 16px), transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to right, black calc(100% - 16px), transparent 100%)',
          }}
        >
          {/* Alerts · {count} + quick close */}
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
              <Loader2 size={13} className="animate-spin text-[var(--hud-text-muted)]" />
            ) : (
              <span
                data-testid="alerts-filter-count"
                className="tabular-nums text-[var(--hud-text)]"
              >
                {filtersActive && visibleCount !== activeAlerts.length
                  ? `${formatNumber(visibleCount, language)}/${formatNumber(activeAlerts.length, language)}`
                  : formatNumber(visibleCount, language)}
              </span>
            )}
            <button
              type="button"
              data-testid="alerts-overlay-close"
              onClick={() => setOverlay('alerts', false)}
              aria-label={isBn ? 'সতর্কতা স্তর বন্ধ করুন' : 'Turn off Alerts overlay'}
              title={isBn ? 'সতর্কতা বন্ধ করুন' : 'Turn off Alerts'}
              className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--hud-text-muted)] hover:bg-slate-900/10 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>

          {/* All chip */}
          <Chip
            data-testid="alerts-filter-all"
            pressed={!filtersActive}
            onClick={resetAlertFilters}
            className={
              !filtersActive
                ? 'bg-[var(--hud-text)] border-[var(--hud-text)] text-[var(--bg-primary)]'
                : undefined
            }
          >
            <span>{isBn ? 'সব' : 'All'}</span>
          </Chip>

          {/* High Priority toggle */}
          <Chip
            data-testid="alerts-filter-high-priority"
            pressed={alertHighPriorityOnly}
            onClick={() => setAlertHighPriorityOnly(!alertHighPriorityOnly)}
            className={
              alertHighPriorityOnly
                ? 'bg-[var(--alert-critical)] border-[var(--alert-critical)] text-white'
                : undefined
            }
          >
            <ShieldAlert size={13} aria-hidden="true" />
            <span>{isBn ? 'অগ্রাধিকার' : 'High Priority'}</span>
          </Chip>

          {/* National pins toggle */}
          <Chip
            data-testid="alerts-filter-national"
            pressed={alertShowNational}
            onClick={() => setAlertShowNational(!alertShowNational)}
            className={
              !alertShowNational
                ? 'opacity-70 border-dashed'
                : undefined
            }
          >
            <Globe2 size={13} aria-hidden="true" />
            <span>{isBn ? 'জাতীয়' : 'National'}</span>
          </Chip>

          {/* Category toggle chips */}
          {railCategories.map((cat) => {
            const meta = ALERT_CATEGORY_STYLE[cat];
            const active = alertCategories.includes(cat);
            const count = categoryCounts[cat] ?? 0;
            return (
              <Chip
                key={cat}
                data-testid={`alerts-cat-chip-${cat}`}
                pressed={active}
                onClick={() => toggleAlertCategory(cat)}
                className={
                  active
                    ? 'bg-slate-900 border-slate-900 text-white dark:bg-white dark:border-white dark:text-slate-950'
                    : undefined
                }
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{isBn ? meta.label_bn : meta.label_en}</span>
                {count > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[11px] font-bold tabular-nums',
                      active
                        ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-950'
                        : 'bg-slate-900/8 text-[var(--hud-text-muted)] dark:bg-white/10'
                    )}
                  >
                    {formatNumber(count, language)}
                  </span>
                )}
              </Chip>
            );
          })}
        </div>

        {/* Filters ▾ Popover (anchored outside overflow-x-auto so it is never clipped) */}
        <div className="shrink-0">
          <Popover
            open={moreOpen}
            onOpenChange={onMoreOpenChange}
            side="bottom"
            align="end"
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
                    ? 'bg-[var(--alert-high)] border-[var(--alert-high)] text-white'
                    : undefined
                }
              >
                <SlidersHorizontal size={13} aria-hidden="true" />
                <span>{isBn ? 'ফিল্টার' : 'Filters'}</span>
                {activeFilterCount > 0 && (
                  <span
                    data-testid="alerts-more-count"
                    className="rounded-full bg-white/20 px-1.5 text-xs font-bold tabular-nums"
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
            <div data-testid="alerts-more-popover" className="flex flex-col gap-3">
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
                      'inline-flex items-center gap-1 text-xs font-semibold cursor-pointer',
                      !filtersActive
                        ? 'text-[var(--alert-high)]'
                        : 'text-[var(--map-brand)] hover:underline'
                    )}
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    <span>{isBn ? 'রিসেট' : 'Reset'}</span>
                  </button>
                </div>

                <div className="grid max-h-[240px] grid-cols-2 gap-1 overflow-y-auto pr-1">
                  {ALERT_CATEGORIES.map((cat) => {
                    const meta = ALERT_CATEGORY_STYLE[cat];
                    const checked = alertCategories.includes(cat);
                    const count = categoryCounts[cat] ?? 0;
                    return (
                      <label
                        key={cat}
                        className={cn(
                          'flex min-h-[36px] items-center justify-between gap-1.5 rounded-[var(--radius-hud-control)] px-2 py-1 text-xs font-medium cursor-pointer select-none transition-colors',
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
                          'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold cursor-pointer transition-colors',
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
          </Popover>
        </div>
      </HudSurface>
    </div>
  );
}
