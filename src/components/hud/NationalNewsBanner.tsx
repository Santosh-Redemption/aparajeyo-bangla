'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Globe2, Info, ShieldCheck } from 'lucide-react';
import {
  NEWS_CATEGORY_STYLE,
  getCorroborationMeta,
  getNewsTimeWindow,
  isEpochInNewsWindow,
  type NewsPinDetail,
} from '@/features/news';
import { formatShortBstDate } from '@/components/map/DevelopingEventStepper';
import { formatStoryTime } from '@/components/map/banglaTime';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { formatNumber, latinCaps } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { BANNER_CARD_WIDTH, BannerCard, BannerPill, type BannerLayout } from './CriticalAlertBanner';

export interface NationalNewsBannerProps {
  layout?: BannerLayout;
  /** Below 1024px: 44px rows in the card. */
  touch?: boolean;
}

/**
 * Collapsible banner for non-localized National news stories, drawn with the alert banner's card and
 * pill. Never plots National stories on Dhaka's centroid; clicking any item opens NewsPinDrawer.
 * Sits after the alert banner: under its card, or beside its pill on phones.
 */
export function NationalNewsBanner({ layout = 'card', touch = false }: NationalNewsBannerProps) {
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

  const current = newsNationalClusters[0];
  const title = isBn
    ? current.headline_bn || current.headline_en
    : current.headline_en || current.headline_bn;
  const count = formatNumber(newsNationalClusters.length, language);
  const label = isBn ? 'জাতীয়' : 'National';
  const storiesText = isBn ? `${count}টি খবর` : `${count} ${newsNationalClusters.length === 1 ? 'story' : 'stories'}`;
  const toggle = () => setIsExpanded((prev) => !prev);
  const icon = (
    <Globe2 size={16} aria-hidden="true" className="shrink-0 text-[var(--hud-text)]" />
  );
  const newsTimeWindow = getNewsTimeWindow(newsDate, newsScrubberMinute);

  const isItemActiveAtScrubber = (item: NewsPinDetail): boolean =>
    isEpochInNewsWindow(item.event_time_epoch, newsTimeWindow);

  return (
    <div
      ref={containerRef}
      data-hud-zone="national-news"
      className={cn(
        'pointer-events-auto',
        layout === 'card' ? cn('relative', BANNER_CARD_WIDTH) : 'shrink-0',
        anyRightDrawerOpen && 'max-md:hidden'
      )}
    >
      {layout === 'pill' ? (
        <BannerPill
          icon={icon}
          label={label}
          count={count}
          description={title}
          viewTestId="national-news-toggle"
          onView={toggle}
          expanded={isExpanded}
        />
      ) : (
        <BannerCard
          touch={touch}
          meta={
            <span className="flex min-w-0 items-center gap-1.5 text-[11px] leading-4">
              {icon}
              <span className="shrink-0 font-bold text-[var(--hud-text)]">{label}</span>
              <span className="min-w-0 truncate font-medium text-[var(--hud-text-muted)] tabular-nums">
                {storiesText}
              </span>
            </span>
          }
          title={title}
          viewLabel={`${label}, ${storiesText}: ${title}`}
          viewTestId="national-news-toggle"
          onView={toggle}
          expanded={isExpanded}
        />
      )}

      {isExpanded && (
        <div
          data-testid="national-news-list"
          className={cn(
            'absolute top-full left-0 mt-2 w-[min(380px,calc(100vw-24px))] rounded-[var(--radius-hud-control)] border shadow-[var(--hud-shadow)] overflow-y-auto custom-scrollbar z-50 p-2 space-y-1',
            // Stops above the measured bottom stack (ADR 0001): 8px below the toggle, 8px above the stack
            'max-h-[max(120px,min(20rem,calc(100dvh-var(--hud-top-column-bottom,240px)-var(--hud-bottom-stack-top,200px)-16px)))]',
            isDark
              ? 'bg-slate-950 border-slate-800 text-slate-100'
              : 'bg-white border-slate-200 text-slate-900'
          )}
        >
          <div className="flex items-center justify-between px-2.5 py-1 border-b pb-1.5 border-slate-200 dark:border-slate-800">
            <span
              className={cn(
                'text-xs font-semibold text-[var(--hud-text)] flex items-center gap-1.5',
                latinCaps(language, 'tracking-wider')
              )}
            >
              <Globe2 size={13} aria-hidden="true" />
              {isBn ? 'জাতীয় সংবাদ (অবস্থান-নিরপেক্ষ)' : 'National news'}
            </span>
            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
              {formatShortBstDate(newsDate, language)}
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800/60">
            {newsNationalClusters.map((item) => {
              const catMeta = NEWS_CATEGORY_STYLE[item.category] ?? NEWS_CATEGORY_STYLE.other;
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
                    'w-full text-left p-2.5 rounded-lg transition-colors duration-[var(--motion-fast)] cursor-pointer space-y-1',
                    isDark ? 'hover:bg-slate-800/80' : 'hover:bg-slate-100',
                    !activeInWindow && 'opacity-50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 font-bold text-[var(--hud-text)]',
                        latinCaps(language, 'tracking-wider')
                      )}
                    >
                      <NewsCategoryIcon
                        category={item.category}
                        size={13}
                        className="shrink-0 text-[var(--hud-text)]"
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
                    {formatStoryTime(item.event_time, language)}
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
