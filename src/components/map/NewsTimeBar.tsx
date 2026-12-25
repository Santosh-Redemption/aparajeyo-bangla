'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Filter } from 'lucide-react';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
  formatBstMinute,
  getCurrentBstMinute,
  getNewsTimeWindow,
  getTodayBstDate,
  isEpochInNewsWindow,
  isValidBstDate,
  type NewsCategory as ContractNewsCategory,
  type NewsDaySliceFeatureCollection,
  type NewsPinDetail,
} from '@/features/news';
import { toBanglaDigits } from '@/features/weather';
import { isOutsideDhakaTime } from '@/lib/weatherUi';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { formatNumber, latinCaps, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { BstTimeBar, TIME_BAR_CONTROL_CLASS } from './BstTimeBar';
import { resolveNewsCategory } from './newsIcons';

/** A chosen category, or the filter button while a filter is on. */
const CHIP_ACTIVE_CLASS =
  'bg-[color-mix(in_srgb,var(--bar-accent)_13%,transparent)] text-[var(--bar-accent)] hover:bg-[color-mix(in_srgb,var(--bar-accent)_20%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--bar-accent)_20%,transparent)]';

/** Returns true when `value` is a valid BST date (`YYYY-MM-DD`) on or before `todayBst`. */
export function isSelectableNewsDate(value: string, todayBst: string): boolean {
  return isValidBstDate(value) && isValidBstDate(todayBst) && value <= todayBst;
}

export interface NewsDayCountsInput {
  newsDaySlice: NewsDaySliceFeatureCollection | null;
  newsNationalClusters: readonly NewsPinDetail[];
  newsDate: string;
  newsScrubberMinute: number | null;
  newsCategories: readonly ContractNewsCategory[];
}

export interface NewsDayCounts {
  total: number;
  visible: number;
  isFiltered: boolean;
}

/**
 * Counts local (non-National) stories + National stories for the active day,
 * excluding National duplicates from `newsDaySlice`, and applies the active
 * cumulative scrubber window and selected topic filters for `visible`.
 */
export function computeNewsDayCounts({
  newsDaySlice,
  newsNationalClusters,
  newsDate,
  newsScrubberMinute,
  newsCategories,
}: NewsDayCountsInput): NewsDayCounts {
  const allLocalFeatures = (newsDaySlice?.features ?? []).filter(
    (f) => (f.properties.location_precision as string) !== 'National'
  );
  const dayWindow = getNewsTimeWindow(newsDate, null);
  const activeWindow =
    newsScrubberMinute !== null
      ? getNewsTimeWindow(newsDate, newsScrubberMinute)
      : dayWindow;
  const totalWindow = {
    ...dayWindow,
    startEpoch: Math.min(dayWindow.startEpoch, activeWindow.startEpoch),
    endEpoch:
      dayWindow.endEpoch === null || activeWindow.endEpoch === null
        ? null
        : Math.max(dayWindow.endEpoch, activeWindow.endEpoch),
  };

  const totalLocal = allLocalFeatures.filter((f) =>
    isEpochInNewsWindow(f.properties.event_time_epoch, totalWindow)
  ).length;
  const totalNational = newsNationalClusters.filter((item) =>
    isEpochInNewsWindow(item.event_time_epoch, totalWindow)
  ).length;
  const total = totalLocal + totalNational;
  const isFiltered = newsScrubberMinute !== null || newsCategories.length > 0;
  if (!isFiltered) {
    return { total, visible: total, isFiltered: false };
  }

  const categorySet = newsCategories.length > 0 ? new Set(newsCategories) : null;

  const visibleLocal = allLocalFeatures.filter((f) => {
    if (categorySet && !categorySet.has(resolveNewsCategory(f.properties.category))) {
      return false;
    }
    return isEpochInNewsWindow(f.properties.event_time_epoch, activeWindow);
  }).length;

  const visibleNational = newsNationalClusters.filter((item) => {
    if (categorySet && !categorySet.has(resolveNewsCategory(item.category))) {
      return false;
    }
    return isEpochInNewsWindow(item.event_time_epoch, activeWindow);
  }).length;

  return {
    total,
    visible: visibleLocal + visibleNational,
    isFiltered: true,
  };
}

/** Display form of a `YYYY-MM-DD` date: `১৭ ডিসেম্বর` / `17 Dec`, with the year only when it is not this year. */
function formatDateLabel(date: string, today: string, isBn: boolean): string {
  return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
    day: 'numeric',
    month: isBn ? 'long' : 'short',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

export interface NewsTimeBarProps {
  isMobile?: boolean;
  onMobileOpenChange?: (open: boolean) => void;
  desktopOpen?: boolean;
  onDesktopOpenChange?: (open: boolean) => void;
}

/**
 * Compact floating BST Date + LIVE/All-Day indicator + 24h Time-Bar Scrubber + dynamic story count
 * + 9-category filter strip displayed when the News overlay is active, built on shared `BstTimeBar`.
 */
export function NewsTimeBar({
  isMobile = false,
  onMobileOpenChange,
  desktopOpen,
  onDesktopOpenChange,
}: NewsTimeBarProps) {
  const lens = useMapStore((s) => s.lens);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const newsNationalClusters = useMapStore((s) => s.newsNationalClusters);
  const newsStatus = useMapStore((s) => s.newsStatus);
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelMinimized = useMapStore((s) => s.panel.minimized);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const language = useMapStore((s) => s.language);

  const setNewsDate = useMapStore((s) => s.setNewsDate);
  const setNewsScrubberMinute = useMapStore((s) => s.setNewsScrubberMinute);
  const toggleNewsCategory = useMapStore((s) => s.toggleNewsCategory);
  const clearNewsCategories = useMapStore((s) => s.clearNewsCategories);

  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    if (desktopOpen === false) {
      queueMicrotask(() => setShowFilters(false));
    }
  }, [desktopOpen]);

  const counts = useMemo(
    () =>
      computeNewsDayCounts({
        newsDaySlice,
        newsNationalClusters,
        newsDate,
        newsScrubberMinute,
        newsCategories,
      }),
    [newsDaySlice, newsNationalClusters, newsDate, newsScrubberMinute, newsCategories]
  );

  if (lens !== 'news') return null;

  const isBn = language === 'bn';
  const anyRightDrawerOpen =
    (panelOpen && !panelMinimized) ||
    selectedFoodPinId !== null ||
    selectedTravelPinId !== null ||
    selectedNewsPinId !== null ||
    selectedAlertId !== null;
  const isScrubbing = newsScrubberMinute !== null;
  const todayBst = getTodayBstDate();
  const isToday = newsDate === todayBst;
  const isLive = isToday && !isScrubbing;
  const sliderValue = newsScrubberMinute ?? getCurrentBstMinute();
  const formattedMinute = isBn
    ? toBanglaDigits(formatBstMinute(sliderValue))
    : formatBstMinute(sliderValue);

  const hasLoadedCounts =
    newsDaySlice !== null ||
    newsNationalClusters.length > 0 ||
    (!newsStatus.loading && !newsStatus.error);
  const resetLabel = isToday ? t('time.live', language) : isBn ? 'সারাদিন' : 'All Day';
  const countLabel = counts.isFiltered
    ? `${formatNumber(counts.visible, language)}/${formatNumber(counts.total, language)}`
    : isBn
      ? `${formatNumber(counts.total, language)}টি খবর`
      : `${formatNumber(counts.total, language)} ${counts.total === 1 ? 'story' : 'stories'}`;
  const mobileShortCount = counts.isFiltered
    ? `${formatNumber(counts.visible, language)}/${formatNumber(counts.total, language)}`
    : isBn
      ? `${formatNumber(counts.total, language)}টি খবর`
      : `${formatNumber(counts.total, language)} news`;

  const renderDateInput = (className: string) => (
    <input
      type="date"
      value={newsDate}
      max={todayBst}
      onChange={(e) => {
        if (isSelectableNewsDate(e.target.value, todayBst)) {
          setNewsDate(e.target.value);
        }
      }}
      onClick={(e) => {
        // Desktop browsers open the picker only from their own icon, which is invisible here.
        try {
          e.currentTarget.showPicker?.();
        } catch {
          // Already open, or not allowed: the field still takes typed input.
        }
      }}
      aria-label={isBn ? 'সংবাদের তারিখ' : 'News date'}
      className={className}
    />
  );

  const renderTopicChips = () => (
    <>
      <button
        type="button"
        onClick={clearNewsCategories}
        aria-pressed={newsCategories.length === 0}
        className={cn(
          TIME_BAR_CONTROL_CLASS,
          newsCategories.length === 0 && CHIP_ACTIVE_CLASS
        )}
      >
        {isBn ? 'সব ধরন' : 'All'}
      </button>

      {NEWS_CATEGORIES.map((cat) => {
        const meta = NEWS_CATEGORY_STYLE[cat];
        const active = newsCategories.includes(cat);
        return (
          <button
            key={cat}
            type="button"
            onClick={() => toggleNewsCategory(cat)}
            aria-pressed={active}
            className={cn(TIME_BAR_CONTROL_CLASS, active && CHIP_ACTIVE_CLASS)}
          >
            <NewsCategoryIcon category={cat} size={13} className="shrink-0" />
            <span>{isBn ? meta.label_bn : meta.label_en}</span>
          </button>
        );
      })}
    </>
  );

  const countPill = hasLoadedCounts ? (
    <span
      data-testid="news-day-count"
      className="inline-flex shrink-0 items-center rounded-full bg-slate-900/6 px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--hud-text)] tabular-nums md:px-2 dark:bg-white/10"
    >
      {countLabel}
    </span>
  ) : undefined;

  return (
    <BstTimeBar
      accent="var(--lens-news)"
      isMobile={isMobile}
      maxWidthClass="max-w-[592px]"
      anyRightDrawerOpen={anyRightDrawerOpen}
      openLabel={t('time.openScrubber', language)}
      hideLabel={t('time.hideScrubber', language)}
      mobileCollapsedLabel={isScrubbing ? formattedMinute : null}
      mobileCollapsedSummary={
        isScrubbing ? (
          <>
            <span className="truncate text-[var(--bar-accent)]">{formattedMinute}</span>
            {hasLoadedCounts && (
              <span className="truncate text-[var(--hud-text-muted)]">· {mobileShortCount}</span>
            )}
          </>
        ) : (
          <span className="truncate text-[var(--hud-text)]">
            {hasLoadedCounts ? (
              <>
                {mobileShortCount}
                <span className="hidden min-[400px]:inline">
                  {' · '}
                  {formatDateLabel(newsDate, todayBst, isBn)}
                </span>
              </>
            ) : (
              formatDateLabel(newsDate, todayBst, isBn)
            )}
          </span>
        )
      }
      mobileBadgeLabel={
        newsCategories.length > 0 ? formatNumber(newsCategories.length, language) : undefined
      }
      mobileCollapsedNotice={
        newsStatus.error ? (
          <p className="rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] bg-[var(--hud-bg)] px-2.5 py-1.5 text-[11px] text-amber-700 shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)] dark:text-amber-300">
            {newsStatus.error}
          </p>
        ) : undefined
      }
      onMobileOpenChange={(open) => {
        if (!open) setShowFilters(false);
        onMobileOpenChange?.(open);
      }}
      desktopOpen={desktopOpen}
      onDesktopOpenChange={(open) => {
        if (!open) setShowFilters(false);
        onDesktopOpenChange?.(open);
      }}
      topSlot={
        showFilters ? (
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--hud-border)] px-1 pb-1">
            {renderTopicChips()}
          </div>
        ) : undefined
      }
      leftSlot={
        <label
          className={cn(
            TIME_BAR_CONTROL_CLASS,
            'relative max-w-full min-w-0 shrink px-1.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-[var(--map-brand)] md:shrink-0 md:px-2.5'
          )}
        >
          <Calendar size={14} className="shrink-0 text-[var(--hud-text-muted)]" aria-hidden="true" />
          <span className="min-w-0 truncate whitespace-nowrap" aria-hidden="true">
            {formatDateLabel(newsDate, todayBst, isBn)}
          </span>
          {renderDateInput('absolute inset-0 h-full w-full cursor-pointer text-base opacity-0')}
        </label>
      }
      resetLabel={resetLabel}
      resetLabelClassName={isToday ? latinCaps(language, 'uppercase tracking-wide') : undefined}
      showLiveDot={isToday}
      liveTone={isLive}
      isDefaultMode={!isScrubbing}
      onToggleDefaultMode={() =>
        setNewsScrubberMinute(isScrubbing ? null : getCurrentBstMinute())
      }
      min={0}
      max={1439}
      step={5}
      value={sliderValue}
      onChange={setNewsScrubberMinute}
      sliderAriaLabel={isBn ? '২৪ ঘণ্টার সময় স্লাইডার' : '24-hour time slider'}
      note={isOutsideDhakaTime() ? t('time.dhaka', language) : null}
      readoutText={formattedMinute}
      readoutHighlighted={isScrubbing}
      showReadoutWhenDefault={isMobile}
      metaSlot={countPill}
      rightSlot={
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          aria-label={
            newsCategories.length > 0
              ? `${isBn ? 'ক্যাটাগরি' : 'Topics'} (${formatNumber(newsCategories.length, language)})`
              : undefined
          }
          className={cn(
            TIME_BAR_CONTROL_CLASS,
            (showFilters || newsCategories.length > 0) && CHIP_ACTIVE_CLASS
          )}
        >
          <Filter size={14} aria-hidden="true" />
          <span>
            {newsCategories.length > 0
              ? formatNumber(newsCategories.length, language)
              : isBn
                ? 'ক্যাটাগরি'
                : 'Topics'}
          </span>
        </button>
      }
      mobileBottomSlot={
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-[var(--hud-border)] px-1 pt-1">
          {renderTopicChips()}
        </div>
      }
      errorText={newsStatus.error}
    />
  );
}
