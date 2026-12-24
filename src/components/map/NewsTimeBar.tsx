'use client';

import React, { useState } from 'react';
import { Calendar, Filter } from 'lucide-react';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
  formatBstMinute,
  getCurrentBstMinute,
  getTodayBstDate,
  isValidBstDate,
} from '@/features/news';
import { toBanglaDigits } from '@/features/weather';
import { isOutsideDhakaTime } from '@/lib/weatherUi';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { BstTimeBar, TIME_BAR_CONTROL_CLASS } from './BstTimeBar';

/** A chosen category, or the filter button while a filter is on. */
const CHIP_ACTIVE_CLASS =
  'bg-[color-mix(in_srgb,var(--bar-accent)_13%,transparent)] text-[var(--bar-accent)] hover:bg-[color-mix(in_srgb,var(--bar-accent)_20%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--bar-accent)_20%,transparent)]';

/** Returns true when `value` is a valid BST date (`YYYY-MM-DD`) on or before `todayBst`. */
export function isSelectableNewsDate(value: string, todayBst: string): boolean {
  return isValidBstDate(value) && isValidBstDate(todayBst) && value <= todayBst;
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
}

/**
 * Compact floating BST Date + 24h Time-Bar Scrubber + 9-category filter strip
 * displayed when the News overlay is active, built on shared `BstTimeBar`.
 */
export function NewsTimeBar({ isMobile = false, onMobileOpenChange }: NewsTimeBarProps) {
  const lens = useMapStore((s) => s.lens);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsStatus = useMapStore((s) => s.newsStatus);
  const panelOpen = useMapStore((s) => s.panel.open);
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

  if (lens !== 'news') return null;

  const isBn = language === 'bn';
  const anyRightDrawerOpen =
    panelOpen ||
    selectedFoodPinId !== null ||
    selectedTravelPinId !== null ||
    selectedNewsPinId !== null ||
    selectedAlertId !== null;
  const isScrubbing = newsScrubberMinute !== null;
  const sliderValue = newsScrubberMinute ?? getCurrentBstMinute();
  const formattedMinute = isBn
    ? toBanglaDigits(formatBstMinute(sliderValue))
    : formatBstMinute(sliderValue);
  const todayBst = getTodayBstDate();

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

  return (
    <BstTimeBar
      accent="var(--lens-news)"
      isMobile={isMobile}
      maxWidthClass="max-w-[460px]"
      anyRightDrawerOpen={anyRightDrawerOpen}
      openLabel={t('time.openScrubber', language)}
      hideLabel={t('time.hideScrubber', language)}
      mobileCollapsedLabel={isScrubbing ? formattedMinute : null}
      mobileBadgeLabel={
        newsCategories.length > 0 ? formatNumber(newsCategories.length, language) : undefined
      }
      onMobileOpenChange={(open) => {
        if (!open) setShowFilters(false);
        onMobileOpenChange?.(open);
      }}
      topSlot={
        showFilters ? (
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--hud-border)] px-1 pb-1">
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
          </div>
        ) : undefined
      }
      leftSlot={
        <label
          className={cn(
            TIME_BAR_CONTROL_CLASS,
            'relative has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-[var(--map-brand)]'
          )}
        >
          <Calendar size={14} className="shrink-0 text-[var(--hud-text-muted)]" aria-hidden="true" />
          <span className="whitespace-nowrap" aria-hidden="true">
            {formatDateLabel(newsDate, todayBst, isBn)}
          </span>
          {renderDateInput('absolute inset-0 h-full w-full cursor-pointer text-base opacity-0')}
        </label>
      }
      resetLabel={isBn ? 'সারাদিন' : 'All Day'}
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
      mobileVerticalActions={
        <div className="flex flex-col items-center border-t border-[var(--hud-border)] pt-0.5">
          <label className="relative inline-flex h-11 min-h-11 w-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-[var(--map-brand)] dark:hover:bg-white/10">
            <Calendar size={16} aria-hidden="true" />
            {renderDateInput('absolute inset-0 h-full w-full cursor-pointer text-base opacity-0')}
          </label>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            aria-label={
              newsCategories.length > 0
                ? `${isBn ? 'ক্যাটাগরি' : 'Topics'} (${formatNumber(newsCategories.length, language)})`
                : isBn
                  ? 'ক্যাটাগরি'
                  : 'Topics'
            }
            className={cn(
              'relative inline-flex h-11 min-h-11 w-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-[var(--hud-text-muted)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10',
              (showFilters || newsCategories.length > 0) && CHIP_ACTIVE_CLASS
            )}
          >
            <Filter size={16} aria-hidden="true" />
            {newsCategories.length > 0 && (
              <span className="absolute top-1.5 right-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--bar-accent)] px-1 text-[9px] leading-none font-bold text-white tabular-nums">
                {formatNumber(newsCategories.length, language)}
              </span>
            )}
          </button>
        </div>
      }
      mobilePopoverSlot={
        showFilters ? (
          <div className="flex w-[220px] max-w-[calc(100vw-88px)] flex-wrap gap-1 rounded-[var(--radius-hud-container)] border border-[var(--hud-border)] bg-[var(--hud-bg)] p-2 text-[var(--hud-text)] shadow-[var(--hud-shadow)] backdrop-blur-[var(--hud-blur)]">
            <button
              type="button"
              onClick={clearNewsCategories}
              aria-pressed={newsCategories.length === 0}
              className={cn(
                'inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-[var(--radius-hud-control)] px-2.5 text-xs font-semibold transition-colors duration-[var(--motion-fast)]',
                newsCategories.length === 0
                  ? CHIP_ACTIVE_CLASS
                  : 'text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10'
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
                  className={cn(
                    'inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-[var(--radius-hud-control)] px-2.5 text-xs font-semibold transition-colors duration-[var(--motion-fast)]',
                    active
                      ? CHIP_ACTIVE_CLASS
                      : 'text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10'
                  )}
                >
                  <NewsCategoryIcon category={cat} size={13} className="shrink-0" />
                  <span>{isBn ? meta.label_bn : meta.label_en}</span>
                </button>
              );
            })}
          </div>
        ) : undefined
      }
      errorText={newsStatus.error}
    />
  );
}
