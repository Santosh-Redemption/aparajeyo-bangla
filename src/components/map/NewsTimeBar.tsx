'use client';

import React, { useState } from 'react';
import { Calendar, Clock, Filter, Radio } from 'lucide-react';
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
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

/**
 * Compact floating BST Date + 24h Time-Bar Scrubber + 9-category filter strip
 * displayed when the News overlay is active.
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
    <div
      className={cn(
        'pointer-events-none fixed z-30 flex justify-center transition-all duration-300',
        'bottom-[92px] md:bottom-[78px] left-4 right-[70px] md:left-4',
        anyRightDrawerOpen ? 'max-md:hidden md:right-[436px]' : 'md:right-[76px]'
      )}
    >
      <div
        className={cn(
          'pointer-events-auto flex flex-col gap-2 w-full max-w-[660px] rounded-2xl border px-3 py-2 shadow-2xl backdrop-blur-md',
          isDark
            ? 'bg-slate-950/90 border-slate-800 text-slate-100'
            : 'bg-white/95 border-slate-200 text-slate-900'
        )}
      >
        {/* Category chips drawer row (expandable) */}
        {showFilters && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1.5 border-b border-slate-200/70 dark:border-slate-800/80">
            <button
              type="button"
              onClick={clearNewsCategories}
              aria-pressed={newsCategories.length === 0}
              className={cn(
                'shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-semibold border cursor-pointer transition-colors',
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
                    'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-medium border cursor-pointer transition-colors',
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
        )}

        {/* Main Controls Row */}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          {/* Left: SSE Live Status + Pin Count + Date Picker */}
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
                'flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-semibold border',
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
              <Radio size={12} className="shrink-0" />
              <span className="tabular-nums">{totalPins}</span>
            </div>

            <label
              className={cn(
                'flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium',
                isDark
                  ? 'bg-slate-900/80 border-slate-800 text-slate-200'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              )}
            >
              <Calendar size={12} className="text-sky-500 shrink-0" />
              <input
                type="date"
                value={newsDate}
                max={todayBst}
                onChange={(e) => {
                  if (isValidBstDate(e.target.value)) {
                    setNewsDate(e.target.value);
                  }
                }}
                aria-label={isBn ? 'সংবাদের তারিখ (BST)' : 'News date (BST)'}
                className="bg-transparent text-[11px] font-mono outline-none cursor-pointer"
              />
            </label>
          </div>

          {/* Center: Live/All-Day toggle + 24h BST Time-Bar Scrubber */}
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <button
              type="button"
              onClick={() =>
                setNewsScrubberMinute(isScrubbing ? null : getCurrentBstMinute())
              }
              aria-pressed={!isScrubbing}
              className={cn(
                'shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors',
                !isScrubbing
                  ? isDark
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/45'
                    : 'bg-sky-50 text-sky-700 border-sky-300'
                  : isDark
                  ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                  : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
              )}
            >
              {isBn ? 'সারাদিন' : 'All Day'}
            </button>

            <input
              type="range"
              min={0}
              max={1439}
              step={5}
              value={sliderValue}
              onChange={(e) => setNewsScrubberMinute(Number(e.target.value))}
              aria-label={isBn ? '২৪ ঘণ্টার সময় স্লাইডার (BST)' : '24h BST time scrubber'}
              className="flex-1 accent-sky-500 cursor-pointer h-1.5"
            />

            <span
              className={cn(
                'inline-flex items-center gap-1 shrink-0 text-[11px] font-mono font-semibold tabular-nums min-w-[74px] justify-end',
                isScrubbing ? 'text-sky-500 dark:text-sky-400' : 'text-slate-400'
              )}
            >
              <Clock size={11} />
              {isScrubbing ? `${formatBstMinute(sliderValue)} BST` : 'LIVE'}
            </span>
          </div>

          {/* Right: 9-Category Filter Toggle */}
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={cn(
              'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors',
              showFilters || newsCategories.length > 0
                ? isDark
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/45'
                  : 'bg-sky-50 text-sky-700 border-sky-300'
                : isDark
                ? 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            )}
          >
            <Filter size={12} />
            <span>
              {newsCategories.length > 0
                ? `${newsCategories.length}`
                : isBn
                ? 'ক্যাটাগরি'
                : 'Topics'}
            </span>
          </button>
        </div>

        {newsStatus.error && (
          <p className="text-[11px] text-amber-600 dark:text-amber-300 px-1">
            {newsStatus.error}
          </p>
        )}
      </div>
    </div>
  );
}
