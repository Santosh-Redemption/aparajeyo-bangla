'use client';

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  Compass,
  ListOrdered,
  Loader2,
  MapPin,
  RotateCcw,
  Video,
  X,
} from 'lucide-react';
import {
  TRAVEL_CATEGORIES,
  TRAVEL_CATEGORY_LABELS,
  TRAVEL_SEASONS,
  TRAVEL_SEASON_LABELS,
  type TravelPinSort,
} from '@/features/travel';
import {
  TRAVEL_SORT_CHIPS,
  TRAVEL_SORT_META,
  resolveTravelStatusSlot,
} from '@/lib/travelMeta';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatCappedCount, formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { Chip, HudSurface, Popover, ScrollRail } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';
import LensFiltersHeader from './LensFiltersHeader';
import FilterChip from './FilterChip';

export interface TravelFilterStripV2Props {
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  /** Stacked layout for the phone Layers popover, with the "more" filters inline. */
  embedded?: boolean;
}

/**
 * Map UI v2 Travel filter strip (Contract v0.1):
 * "Travel · {count}", Travel vlogs toggle, Live travel alerts chip toggle (default ON),
 * "{district} ✕", and Filters ▾ popover (10 TravelCategory checkboxes, 4 TravelSeason
 * chips, and sort / ranked list controls), plus one prioritized status slot.
 */
export default function TravelFilterStripV2({
  moreOpen,
  onMoreOpenChange,
  embedded = false,
}: TravelFilterStripV2Props) {
  const lens = useMapStore((s) => s.lens);
  const language = useMapStore((s) => s.language);
  const travelCategories = useMapStore((s) => s.travelCategories);
  const travelSeasons = useMapStore((s) => s.travelSeasons);
  const travelHasVideoOnly = useMapStore((s) => s.travelHasVideoOnly);
  const travelShowNewsAlerts = useMapStore((s) => s.travelShowNewsAlerts);
  const travelDistrictPcode = useMapStore((s) => s.travelDistrictPcode);
  const travelSort = useMapStore((s) => s.travelSort);
  const isTravelListOpen = useMapStore((s) => s.isTravelListOpen);
  const travelPinsStatus = useMapStore((s) => s.travelPinsStatus);

  const toggleTravelCategory = useMapStore((s) => s.toggleTravelCategory);
  const clearTravelCategories = useMapStore((s) => s.clearTravelCategories);
  const toggleTravelSeason = useMapStore((s) => s.toggleTravelSeason);
  const clearTravelSeasons = useMapStore((s) => s.clearTravelSeasons);
  const setTravelHasVideoOnly = useMapStore((s) => s.setTravelHasVideoOnly);
  const setTravelShowNewsAlerts = useMapStore((s) => s.setTravelShowNewsAlerts);
  const setTravelDistrictPcode = useMapStore((s) => s.setTravelDistrictPcode);
  const setTravelSort = useMapStore((s) => s.setTravelSort);
  const setIsTravelListOpen = useMapStore((s) => s.setIsTravelListOpen);
  const setLens = useMapStore((s) => s.setLens);
  const triggerTravelReload = useMapStore((s) => s.triggerTravelReload);

  if (lens !== 'travel') return null;

  const isBn = language === 'bn';
  const moreCount = travelCategories.length + travelSeasons.length;
  const statusKind = resolveTravelStatusSlot(travelPinsStatus);
  const districtLabel = travelDistrictPcode
    ? getDistrictName(travelDistrictPcode, language) ?? travelDistrictPcode
    : null;

  const handleSortClick = (sort: TravelPinSort) => {
    if (travelSort === sort) {
      setTravelSort('default');
    } else {
      setTravelSort(sort);
      setIsTravelListOpen(true);
      onMoreOpenChange(false);
    }
  };

  const moreContent = (
    <div
              data-testid="travel-more-popover"
              className={cn(
                'flex flex-col gap-3',
                !embedded &&
                  'max-h-[calc(100dvh-19rem)] overflow-y-auto overscroll-contain md:max-h-none md:overflow-visible'
              )}
            >
              {/* All 10 TravelCategory checkboxes */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--hud-text)]">
                    {t('travel.categoriesHeading', language)}
                  </h2>
                  <button
                    type="button"
                    data-testid="travel-cat-all"
                    onClick={clearTravelCategories}
                    className={cn(
                      'inline-flex min-w-11 items-center justify-center px-1 text-xs font-semibold cursor-pointer md:min-h-0 md:min-w-0',
                      embedded ? 'min-h-9' : 'min-h-11',
                      travelCategories.length === 0
                        ? 'text-[var(--lens-travel)]'
                        : 'text-[var(--map-brand)] hover:underline'
                    )}
                  >
                    {t('travel.group.all', language)}
                  </button>
                </div>

                {embedded ? (
                  <div className="flex flex-wrap gap-1.5">
                    {TRAVEL_CATEGORIES.map((cat) => (
                      <FilterChip
                        key={cat}
                        testId={`travel-cat-checkbox-${cat}`}
                        checked={travelCategories.includes(cat)}
                        onChange={() => toggleTravelCategory(cat)}
                        color="var(--lens-travel)"
                      >
                        {TRAVEL_CATEGORY_LABELS[cat][language]}
                      </FilterChip>
                    ))}
                  </div>
                ) : (
                <div className="grid md:max-h-[210px] grid-cols-2 gap-1 overflow-y-auto pr-1">
                  {TRAVEL_CATEGORIES.map((cat) => {
                    const label = TRAVEL_CATEGORY_LABELS[cat];
                    const checked = travelCategories.includes(cat);
                    return (
                      <label
                        key={cat}
                        className={cn(
                          'flex min-h-11 items-center gap-2 rounded-[var(--radius-hud-control)] px-2 py-1 text-xs font-medium cursor-pointer select-none transition-colors',
                          checked
                            ? 'bg-violet-500/12 text-[var(--hud-text)]'
                            : 'text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                        )}
                      >
                        <input
                          type="checkbox"
                          data-testid={`travel-cat-checkbox-${cat}`}
                          checked={checked}
                          onChange={() => toggleTravelCategory(cat)}
                          className="h-4 w-4 rounded accent-[var(--lens-travel)] cursor-pointer"
                        />
                        <span className="truncate">{label[language]}</span>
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

              {/* All 4 TravelSeason chips */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--hud-text-muted)]">
                    {t('travel.seasonsHeading', language)}
                  </span>
                  <button
                    type="button"
                    data-testid="travel-season-all"
                    onClick={clearTravelSeasons}
                    className={cn(
                      'inline-flex min-w-11 items-center justify-center px-1 text-xs font-semibold cursor-pointer md:min-h-0 md:min-w-0',
                      embedded ? 'min-h-9' : 'min-h-11',
                      travelSeasons.length === 0
                        ? 'text-[var(--lens-travel)]'
                        : 'text-[var(--map-brand)] hover:underline'
                    )}
                  >
                    {t('travel.group.all', language)}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {TRAVEL_SEASONS.map((season) => {
                    const label = TRAVEL_SEASON_LABELS[season];
                    const active = travelSeasons.includes(season);
                    return (
                      <button
                        key={season}
                        type="button"
                        data-testid={`travel-season-chip-${season}`}
                        aria-pressed={active}
                        onClick={() => toggleTravelSeason(season)}
                        className={cn(
                          'rounded-full border px-3 md:h-8 md:px-2.5 text-xs font-semibold cursor-pointer transition-colors',
                          embedded ? 'h-9' : 'h-11',
                          active
                            ? 'bg-[var(--lens-travel)] border-[var(--lens-travel)] text-white dark:text-slate-950'
                            : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                        )}
                      >
                        {label[language]}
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

              {/* Sort & Ranked List controls */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--hud-text-muted)]">
                    {t('travel.sortGroupLabel', language)}
                  </span>
                  <button
                    type="button"
                    data-testid="travel-list-toggle"
                    onClick={() => {
                      setIsTravelListOpen(!isTravelListOpen);
                      onMoreOpenChange(false);
                    }}
                    aria-pressed={isTravelListOpen}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 md:h-8 md:px-2.5 text-xs font-semibold cursor-pointer',
                      embedded ? 'h-9' : 'h-11',
                      isTravelListOpen
                        ? 'bg-[var(--lens-travel)] border-[var(--lens-travel)] text-white dark:text-slate-950'
                        : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                    )}
                  >
                    <ListOrdered size={13} aria-hidden="true" />
                    <span>{t('travel.listToggle', language)}</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TRAVEL_SORT_CHIPS.map((sort) => {
                    const meta = TRAVEL_SORT_META[sort];
                    const active = travelSort === sort;
                    return (
                      <button
                        key={sort}
                        type="button"
                        data-testid={`travel-sort-chip-${sort}`}
                        onClick={() => handleSortClick(sort)}
                        aria-pressed={active}
                        className={cn(
                          'rounded-full border px-3 md:h-8 md:px-2.5 text-xs font-semibold cursor-pointer transition-colors',
                          embedded ? 'h-9' : 'h-11',
                          active
                            ? 'bg-[var(--hud-text)] border-[var(--hud-text)] text-[var(--bg-primary)]'
                            : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                        )}
                      >
                        {isBn ? meta.label_bn : meta.label_en}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
  );

  const toggleChips = (
    <>
    <Chip
            data-testid="travel-video-filter"
            pressed={travelHasVideoOnly}
            onClick={() => setTravelHasVideoOnly(!travelHasVideoOnly)}
            className={
              travelHasVideoOnly
                ? 'bg-[var(--hud-text)] border-[var(--hud-text)] text-[var(--bg-primary)]'
                : undefined
            }
          >
            <Video size={14} aria-hidden="true" />
            <span>{t('travel.videoFilter', language)}</span>
          </Chip>

          {/* Co-rendered News travel disruptions toggle (default ON) */}
          <Chip
            data-testid="travel-news-alerts-toggle"
            pressed={travelShowNewsAlerts}
            onClick={() => setTravelShowNewsAlerts(!travelShowNewsAlerts)}
            className={
              travelShowNewsAlerts
                ? 'bg-[var(--lens-travel)] border-[var(--lens-travel)] text-white dark:text-slate-950'
                : undefined
            }
          >
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{t('travel.newsAlertsToggle', language)}</span>
          </Chip>
    </>
  );

  const districtChip = (
    districtLabel && (
            <div
              data-testid="travel-district-chip"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border pl-3 pr-1.5 md:h-8 md:rounded-md text-sm font-medium text-[var(--hud-text)]"
              style={{
                backgroundColor: 'var(--hud-bg)',
                borderColor: 'var(--lens-travel)',
              }}
            >
              <MapPin size={13} className="text-[var(--lens-travel)]" aria-hidden="true" />
              <span>{districtLabel}</span>
              <button
                type="button"
                data-testid="travel-district-clear"
                onClick={() => setTravelDistrictPcode(null)}
                aria-label={t('travel.clearDistrict', language)}
                className="relative inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--hud-text-muted)] md:h-6 md:w-6 md:rounded-[4px] hover:bg-slate-900/10 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer before:absolute before:-inset-2 before:content-[''] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )
  );

  const statusSlot = (
    statusKind && (
        <div
          data-testid="travel-status-slot"
          data-status-kind={statusKind}
          role="status"
          aria-live="polite"
          className="self-start"
        >
          <HudSurface className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[var(--hud-text)]">
            {statusKind === 'error' && (
              <>
                <AlertCircle
                  size={14}
                  className="shrink-0 text-[var(--alert-critical)]"
                  aria-hidden="true"
                />
                <span>
                  {travelPinsStatus.error?.message || t('travel.error.unavailable', language)}
                </span>
                <button
                  type="button"
                  onClick={triggerTravelReload}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--map-brand)] hover:underline cursor-pointer"
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t('travel.retry', language)}</span>
                </button>
              </>
            )}

            {statusKind === 'stale' && (
              <>
                <span>{t('travel.stale', language)}</span>
                <span aria-hidden="true" className="text-[var(--hud-text-muted)]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={triggerTravelReload}
                  className="font-semibold text-[var(--map-brand)] hover:underline cursor-pointer"
                >
                  {t('travel.retry', language)}
                </button>
              </>
            )}

            {statusKind === 'truncated' && (
              <span>
                {t('travel.truncated', language, { shown: travelPinsStatus.totalCount })}
              </span>
            )}

            {statusKind === 'empty' && <span>{t('travel.empty', language)}</span>}
          </HudSurface>
        </div>
      )
  );

  if (embedded) {
    return (
      <div data-testid="travel-filter-bar" className="flex min-w-0 flex-col gap-2">
        <LensFiltersHeader
          icon={Compass}
          title={t('lens.travel', language)}
          count={formatCappedCount(travelPinsStatus.totalCount, travelPinsStatus.truncated, language)}
          countTestId="travel-filter-count"
          color="var(--lens-travel)"
          onClear={() => {
            clearTravelCategories();
            clearTravelSeasons();
            setTravelHasVideoOnly(false);
            setTravelShowNewsAlerts(true);
            setTravelDistrictPcode(null);
            setTravelSort('default');
          }}
          clearTestId="travel-filters-clear"
          onTurnOff={() => setLens('map')}
          turnOffLabel={t('hud.turnOffLens', language, { lens: t('lens.travel', language) })}
          turnOffTestId="travel-lens-off"
        />
        <div className="flex flex-wrap items-center gap-1.5 [&>button]:h-9 [&>button]:min-h-9 [&>button]:px-3 [&>button]:text-xs [&>div]:text-xs">
          {toggleChips}
          {districtChip}
        </div>
        <div className="empty:hidden [&_button]:min-h-9">{statusSlot}</div>
        {moreContent}
      </div>
    );
  }

  return (
    <div data-testid="travel-filter-bar" className="relative flex w-full min-w-0 flex-col gap-2">
      <HudSurface
        className="relative z-10 flex min-h-[44px] w-fit max-w-full min-w-0 items-center gap-1.5 px-2.5 py-0 max-md:w-full md:min-h-10"
        style={{ borderRadius: 'var(--radius-hud-control)' }}
      >
        {/* Shared ScrollRail: 24px fade only on sides with hidden chips */}
        <ScrollRail className="-my-px min-w-0 gap-1.5 py-1 max-md:flex-1 md:py-0.5">
          {/* Travel · {count} */}
          <div
            className="flex shrink-0 items-center gap-1.5 border-r pr-2.5 text-sm font-semibold"
            style={{
              borderColor: 'var(--hud-border)',
              color: 'var(--lens-travel)',
            }}
          >
            <Compass size={15} aria-hidden="true" />
            <span>{t('lens.travel', language)}</span>
            <span aria-hidden="true" className="text-[var(--hud-text-muted)]">
              ·
            </span>
            {travelPinsStatus.loading ? (
              <Loader2 size={13} className="animate-spin motion-reduce:animate-none text-[var(--hud-text-muted)]" />
            ) : (
              <span
                data-testid="travel-filter-count"
                className="tabular-nums text-[var(--hud-text)]"
              >
                {formatCappedCount(travelPinsStatus.totalCount, travelPinsStatus.truncated, language)}
              </span>
            )}
          </div>

          {toggleChips}
          {/* Active district filter chip ("Cox's Bazar ✕") */}
          {districtChip}
        </ScrollRail>

        {/* Filters ▾ Popover (categories, seasons, sort & list) */}
        <div className="shrink-0">
          <Popover
            open={moreOpen}
            onOpenChange={onMoreOpenChange}
            side="bottom"
            align="end"
            disableEscapeKey
            aria-label={t('travel.categoriesHeading', language)}
            className="w-[316px] max-w-[calc(100vw-24px)] p-3"
            trigger={(triggerProps) => (
              <Chip
                {...triggerProps}
                data-testid="travel-more-toggle"
                pressed={moreOpen || moreCount > 0}
                className={
                  moreCount > 0
                    ? 'bg-[var(--lens-travel)] border-[var(--lens-travel)] text-white dark:text-slate-950'
                    : undefined
                }
              >
                <span>{t('travel.group.more', language)}</span>
                {moreCount > 0 && (
                  <span
                    data-testid="travel-more-count"
                    className="rounded-full bg-white/20 px-1.5 text-xs font-bold tabular-nums"
                  >
                    {formatNumber(moreCount, language)}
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

      {/* Single status slot: strict priority error -> stale -> truncated -> empty */}
      {statusSlot}
    </div>
  );
}
