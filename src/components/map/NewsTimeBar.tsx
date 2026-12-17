'use client';

import React, { useState } from 'react';
import { Calendar, Filter, Radio } from 'lucide-react';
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
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { BstTimeBar } from './BstTimeBar';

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
  const theme = useMapStore((s) => s.theme);

  const setNewsDate = useMapStore((s) => s.setNewsDate);
  const setNewsScrubberMinute = useMapStore((s) => s.setNewsScrubberMinute);
  const toggleNewsCategory = useMapStore((s) => s.toggleNewsCategory);
  const clearNewsCategories = useMapStore((s) => s.clearNewsCategories);

  const [showFilters, setShowFilters] = useState(false);

  if (lens !== 'news') return null;

  const isDark = theme === 'dark';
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
    if (categorySet && !categorySet.has(f.properties.category)) return false;
    return isEpochInNewsWindow(f.properties.event_time_epoch, newsTimeWindow);
  }).length;
  const todayBst = getTodayBstDate();

  return (
    <BstTimeBar
      variant="frosted"
      anyRightDrawerOpen={anyRightDrawerOpen}
      isDark={isDark}
      topSlot={
        showFilters ? (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1.5 border-b border-slate-200/70 dark:border-slate-800/80">
            <button
              type="button"
              onClick={clearNewsCategories}
              aria-pressed={newsCategories.length === 0}
              className={cn(
                'shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-semibold border cursor-pointer transition-colors max-md:min-h-11 max-md:min-w-11 max-md:text-sm',
                newsCategories.length === 0
                  ? isDark
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/45'
                    : 'bg-sky-50 text-sky-700 border-sky-300'
                  : isDark
                  ? 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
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
                    'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-medium border cursor-pointer transition-colors max-md:min-h-11 max-md:text-sm',
                    active
                      ? isDark
                        ? 'bg-slate-800 text-white border-slate-600 ring-1 ring-sky-400/40'
                        : 'bg-slate-900 text-white border-slate-900'
                      : isDark
                      ? 'bg-slate-900/60 text-slate-300 border-slate-800 hover:bg-slate-800'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span>{isBn ? meta.label_bn : meta.label_en}</span>
                </button>
              );
            })}
          </div>
        ) : undefined
      }
      leftSlot={
        <div className="flex items-center gap-2">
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
            className={cn(
              'flex items-center gap-1.5 px-2 py-1 rounded-lg text-sm font-semibold border max-md:!flex-none max-md:justify-center max-md:min-w-11',
              newsStatus.sseConnected
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                : isDark
                ? 'bg-slate-900 text-slate-400 border-slate-800'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            )}
          >
            <span className="relative flex h-2 w-2 shrink-0">
              {newsStatus.sseConnected && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              )}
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
            <Radio size={12} className="shrink-0 max-md:hidden" />
            <span className="tabular-nums">{formatNumber(totalPins, language)}</span>
          </div>

          <label
            className={cn(
              'relative flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-sm font-medium max-md:h-11 max-md:flex-1 max-md:justify-center',
              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-sky-500',
              isDark
                ? 'bg-slate-900/80 border-slate-800 text-slate-200'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            )}
          >
            <Calendar size={14} className="shrink-0 text-sky-500" aria-hidden="true" />
            <span className="whitespace-nowrap" aria-hidden="true">
              {formatDateLabel(newsDate, todayBst, isBn)}
            </span>
            {/* The native field covers the localized label, so a tap or Enter still edits the date. */}
            <input
              type="date"
              value={newsDate}
              max={todayBst}
              onChange={(e) => {
                if (isValidBstDate(e.target.value)) {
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
              className="absolute -inset-px h-[calc(100%+2px)] w-[calc(100%+2px)] cursor-pointer text-base opacity-0"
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
            'flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm font-semibold transition-colors max-md:h-11 max-md:min-w-11',
            showFilters || newsCategories.length > 0
              ? isDark
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/45'
                : 'bg-sky-50 text-sky-700 border-sky-300'
              : isDark
              ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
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

