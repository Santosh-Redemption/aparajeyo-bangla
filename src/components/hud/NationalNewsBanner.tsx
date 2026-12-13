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
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

const ROTATE_MS = 6000;

/**
 * Compact collapsible HUD strip for non-localized National news stories.
 * Never plots National stories on Dhaka's centroid; clicking any item opens NewsPinDrawer.
 */
export function NationalNewsBanner() {
  const lens = useMapStore((s) => s.lens);
  const alertsOverlayOn = useMapStore((s) => s.overlays.alerts);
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
  const isFoodActive = lens === 'food';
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
      className={cn(
        'pointer-events-auto fixed z-30 transition-all duration-300',
        isFoodActive || alertsOverlayOn ? 'top-[122px]' : 'top-[68px]',
        anyRightDrawerOpen ? 'max-md:hidden right-4 md:right-[424px]' : 'right-4'
      )}
    >
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        className={cn(
          'flex h-10 items-center gap-2 px-3 rounded-xl border shadow-lg transition-all cursor-pointer max-w-[300px] sm:max-w-[340px]',
          isDark
            ? 'bg-slate-950/90 backdrop-blur-md border-sky-500/35 text-slate-100 hover:border-sky-400/60'
            : 'bg-white/95 backdrop-blur-md border-sky-500/30 text-slate-900 hover:border-sky-500/60'
        )}
      >
        <Globe2 size={14} className="shrink-0 text-sky-500" />
        <span className="text-[11px] font-bold text-sky-600 dark:text-sky-400 whitespace-nowrap">
          {newsNationalClusters.length} {isBn ? 'জাতীয়' : 'National'}
        </span>
        <span className={cn('w-px h-3.5 shrink-0', isDark ? 'bg-slate-800' : 'bg-slate-200')} />
        <span className="text-xs font-semibold truncate text-left">
          {isBn
            ? current.headline_bn || current.headline_en
            : current.headline_en || current.headline_bn}
        </span>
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
          className={cn(
            'absolute top-full right-0 mt-2 w-[320px] sm:w-[380px] rounded-xl border shadow-2xl max-h-80 overflow-y-auto custom-scrollbar z-50 p-2 space-y-1',
            isDark
              ? 'bg-slate-950/95 backdrop-blur-xl border-slate-800 text-slate-100'
              : 'bg-white/98 backdrop-blur-xl border-slate-200 text-slate-900'
          )}
        >
          <div className="flex items-center justify-between px-2.5 py-1 border-b pb-1.5 border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
              <Globe2 size={13} />
              {isBn ? 'জাতীয় সংবাদ (অবস্থান-নিরপেক্ষ)' : 'National News Banner'}
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500">
              {newsDate}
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
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span
                      className="inline-flex items-center gap-1 font-bold uppercase tracking-wider"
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
                      {Math.round(item.corroboration_index)}/100
                    </span>
                  </div>
                  <p className="text-xs font-semibold leading-snug line-clamp-2">
                    {isBn
                      ? item.headline_bn || item.headline_en
                      : item.headline_en || item.headline_bn}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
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
