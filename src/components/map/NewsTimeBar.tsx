'use client';

import React, { useState } from 'react';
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
} from '@/features/news';
import { toBanglaDigits } from '@/features/weather';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { resolveNewsCategory } from './newsIcons';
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

/**
 * Compact floating BST Date + 24h Time-Bar Scrubber + 9-category filter strip
 * displayed when the News overlay is active, built on shared `BstTimeBar`.
 */
export function NewsTimeBar() {
  const lens = useMapStore((s) => s.lens);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsCategories = useMapStore((s) => s.newsCategories);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const newsStatus = useMapStore((s) => s.newsStatus);
  const panelOpen = useMapStore((s) => s.panel.open);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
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
    selectedNewsPinId !== null ||
    selectedAlertId !== null;
  const isScrubbing = newsScrubberMinute !== null;
  const sliderValue = newsScrubberMinute ?? getCurrentBstMinute();
  const newsTimeWindow = getNewsTimeWindow(newsDate, newsScrubberMinute);
  const categorySet = newsCategories.length > 0 ? new Set(newsCategories) : null;
  const totalPins = (newsDaySlice?.features ?? []).filter((f) => {
    if ((f.properties.location_precision as string) === 'National') return false;
    if (categorySet && !categorySet.has(resolveNewsCategory(f.properties.category))) {
      return false;
    }
    return isEpochInNewsWindow(f.properties.event_time_epoch, newsTimeWindow);
  }).length;
  const todayBst = getTodayBstDate();

  return (
    <BstTimeBar
      accent="var(--lens-news)"
      anyRightDrawerOpen={anyRightDrawerOpen}
      topSlot={
        showFilters ? (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[var(--hud-border)] px-1 max-md:py-1 md:pb-1">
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
        <div className="flex min-w-0 items-center">
          <div
            title={
              newsStatus.sseConnected
                ? isBn
                  ? 'লাইভ SSE সংযুক্ত'
                  : 'Live SSE connected'
                : isBn
                ? 'স্ট্যাটিক / পুনরায় সংযোগ হচ্ছে'
                : 'Standby / reconnecting'
            }
            className="flex h-11 shrink-0 items-center justify-center gap-1 px-1.5 text-[13px] font-semibold md:h-9 md:min-w-11 md:gap-1.5 md:px-2"
          >
            <span className="relative flex h-2 w-2 shrink-0">
              <span
                className={cn(
                  'relative inline-flex h-2 w-2 rounded-full',
                  newsStatus.sseConnected
                    ? 'bg-emerald-500'
                    : newsStatus.loading
                    ? 'bg-amber-400'
                    : 'bg-slate-400'
                )}
              />
            </span>
            <span className="tabular-nums">{formatNumber(totalPins, language)}</span>
          </div>

          <label
            className={cn(
              TIME_BAR_CONTROL_CLASS,
              'relative has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-[var(--map-brand)]'
            )}
          >
            <Calendar size={14} className="shrink-0 text-[var(--hud-text-muted)]" aria-hidden="true" />
            <span className="whitespace-nowrap max-md:sr-only" aria-hidden="true">
              {formatDateLabel(newsDate, todayBst, isBn)}
            </span>
            {/* The native field covers the localized label, so a tap or Enter still edits the date. */}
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
              aria-label={isBn ? 'সংবাদের তারিখ (BST)' : 'News date (BST)'}
              className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
            />
          </label>
        </div>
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
      sliderAriaLabel={isBn ? '২৪ ঘণ্টার সময় স্লাইডার (BST)' : '24h BST time scrubber'}
      readoutText={
        isScrubbing
          ? `${isBn ? toBanglaDigits(formatBstMinute(sliderValue)) : formatBstMinute(sliderValue)} BST`
          : t('time.live', language)
      }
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
          {/* Icon-only on phones; the number of chosen categories stays visible. */}
          <span className={cn(newsCategories.length === 0 && 'max-md:sr-only')}>
            {newsCategories.length > 0
              ? formatNumber(newsCategories.length, language)
              : isBn
              ? 'ক্যাটাগরি'
              : 'Topics'}
          </span>
        </button>
      }
      errorText={newsStatus.error}
    />
  );
}

