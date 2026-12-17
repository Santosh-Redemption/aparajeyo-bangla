'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Globe2, Info, ShieldCheck } from 'lucide-react';
import {
  NEWS_CATEGORY_STYLE,
  formatBstDateTime,
  getCorroborationMeta,
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsPinDetail,
} from '@/features/news';
import { formatShortBstDate } from '@/components/map/DevelopingEventStepper';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

const ROTATE_MS = 6000;

/**
 * Compact collapsible HUD strip for non-localized National news stories.
 * Never plots National stories on Dhaka's centroid; clicking any item opens NewsPinDrawer.
 * Sits last in the top banner column; `compact` (below 768px) shows only a count pill.
 */
export function NationalNewsBanner({ compact = false }: { compact?: boolean }) {
  const lens = useMapStore((s) => s.lens);
  const newsNationalClusters = useMapStore((s) => s.newsNationalClusters);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const openNewsPin = useMapStore((s) => s.openNewsPin);
  const panelOpen = useMapStore((s) => s.panel.open);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const [isExpanded, setIsExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const isNewsActive = lens === 'news';
  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const anyRightDrawerOpen =
    panelOpen ||
    selectedFoodPinId !== null ||
    selectedNewsPinId !== null ||
    selectedAlertId !== null;

  useEffect(() => {
    if (newsNationalClusters.length <= 1 || isExpanded) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % newsNationalClusters.length);
    }, ROTATE_MS);
    return () => clearInterval(timer);
  }, [newsNationalClusters.length, isExpanded]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!isNewsActive || newsNationalClusters.length === 0) {
    return null;
  }

  const safeIndex = activeIndex % newsNationalClusters.length;
  const current = newsNationalClusters[safeIndex];
  const newsTimeWindow = getNewsTimeWindow(newsDate, newsScrubberMinute);

  const isItemActiveAtScrubber = (item: NewsPinDetail): boolean =>
    isEpochInNewsWindow(item.event_time_epoch, newsTimeWindow);

  return (
    <div
      ref={containerRef}
      data-hud-zone="national-news"
      className={cn(
        'pointer-events-auto relative max-w-full',
        anyRightDrawerOpen && 'max-md:hidden'
      )}
    >
      <button
        type="button"
        data-testid="national-news-toggle"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded((prev) => !prev)}
        className={cn(
          'flex h-11 max-w-full items-center gap-2 rounded-xl border px-3 shadow-lg transition-colors cursor-pointer md:h-10 md:max-w-[340px]',
          isDark
            ? 'bg-slate-950/90 backdrop-blur-md border-sky-500/35 text-slate-100 hover:border-sky-400/60'
            : 'bg-white/95 backdrop-blur-md border-sky-500/30 text-slate-900 hover:border-sky-500/60'
        )}
      >
        <Globe2 size={14} className="shrink-0 text-sky-500" />
        {compact ? (
          <span className="text-sm font-semibold whitespace-nowrap">
            {formatNumber(newsNationalClusters.length, language)}{' '}
            {isBn ? 'জাতীয় খবর' : 'National news'}
          </span>
        ) : (
          <>
            <span className="text-xs font-bold text-sky-700 dark:text-sky-400 whitespace-nowrap">
              {formatNumber(newsNationalClusters.length, language)}{' '}
              {isBn ? 'জাতীয়' : 'National'}
            </span>
            <span className={cn('w-px h-3.5 shrink-0', isDark ? 'bg-slate-800' : 'bg-slate-200')} />
            <span className="text-xs font-semibold truncate text-left">
              {isBn
                ? current.headline_bn || current.headline_en
                : current.headline_en || current.headline_bn}
            </span>
          </>
        )}
        <ChevronDown
          size={14}
          className={cn(
            'shrink-0 text-slate-400 transition-transform duration-200',
            isExpanded && 'rotate-180'
          )}
        />
      </button>

      {isExpanded && (
        <div
          data-testid="national-news-list"
          className={cn(
            'absolute top-full left-0 mt-2 w-[min(380px,calc(100vw-24px))] rounded-xl border shadow-2xl overflow-y-auto custom-scrollbar z-50 p-2 space-y-1',
            // Stops above the measured bottom stack (ADR 0001): 8px below the toggle, 8px above the stack
            'max-h-[max(120px,min(20rem,calc(100dvh-var(--hud-top-column-bottom,240px)-var(--hud-bottom-stack-top,200px)-16px)))]',
            isDark
              ? 'bg-slate-950/95 backdrop-blur-xl border-slate-800 text-slate-100'
              : 'bg-white/98 backdrop-blur-xl border-slate-200 text-slate-900'
          )}
        >
          <div className="flex items-center justify-between px-2.5 py-1 border-b pb-1.5 border-slate-200 dark:border-slate-800">
            <span
              className={cn(
                'text-xs font-semibold text-sky-700 dark:text-sky-400 flex items-center gap-1.5',
                !isBn && 'uppercase tracking-wider'
              )}
            >
              <Globe2 size={13} />
              {isBn ? 'জাতীয় সংবাদ (অবস্থান-নিরপেক্ষ)' : 'National News Banner'}
            </span>
            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
              {formatShortBstDate(newsDate, language)}
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800/60">
            {newsNationalClusters.map((item) => {
              const catMeta = NEWS_CATEGORY_STYLE[item.category];
              const activeInWindow = isItemActiveAtScrubber(item);
              const corrMeta = getCorroborationMeta(item.corroboration_index);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    openNewsPin(item.id, null);
                    setIsExpanded(false);
                  }}
                  className={cn(
                    'w-full text-left p-2.5 rounded-lg transition-colors cursor-pointer space-y-1',
                    isDark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100',
                    !activeInWindow && 'opacity-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 font-bold',
                        !isBn && 'uppercase tracking-wider'
                      )}
                      style={{ color: catMeta.color }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: catMeta.color }}
                      />
                      {isBn ? catMeta.label_bn : catMeta.label_en}
                    </span>
                    <span
                      title={isBn ? 'সহ-প্রতিবেদন সূচক' : 'Corroboration Index'}
                      className={cn(
                        'inline-flex items-center gap-1 font-semibold tabular-nums',
                        corrMeta.textClass
                      )}
                    >
                      {corrMeta.tone === 'slate' ? (
                        <Info size={11} />
                      ) : (
                        <ShieldCheck size={11} />
                      )}
                      {formatNumber(Math.round(item.corroboration_index), language)}/
                      {formatNumber(100, language)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold leading-snug line-clamp-2">
                    {isBn
                      ? item.headline_bn || item.headline_en
                      : item.headline_en || item.headline_bn}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatBstDateTime(item.event_time, language)} BST
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
