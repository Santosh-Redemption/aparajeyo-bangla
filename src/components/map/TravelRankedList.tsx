'use client';

import React, { useState } from 'react';
import { Eye, Loader2, Star, Video, X } from 'lucide-react';
import { getTravelDisplayName } from '@/features/travel';
import {
  TRAVEL_CATEGORY_COLOR,
  TRAVEL_SORT_META,
  getTravelCategoryLabel,
} from '@/lib/travelMeta';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatCompactNumber, formatDecimal, formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import {
  buildRankedListResetKey,
  filterRankedListPins,
} from './FoodRankedList';

const PAGE_STEP = 50;

/**
 * Ranked list of Travel POIs rendered in the exact rank order returned by `getTravelPins`.
 * Never re-sorts client-side; reads `view_count` and `rating` directly from pin properties.
 */
export function TravelRankedList() {
  const lens = useMapStore((s) => s.lens);
  const isTravelListOpen = useMapStore((s) => s.isTravelListOpen);
  const setIsTravelListOpen = useMapStore((s) => s.setIsTravelListOpen);
  const travelPins = useMapStore((s) => s.travelPins);
  const travelSort = useMapStore((s) => s.travelSort);
  const travelCategories = useMapStore((s) => s.travelCategories);
  const travelSeasons = useMapStore((s) => s.travelSeasons);
  const travelHasVideoOnly = useMapStore((s) => s.travelHasVideoOnly);
  const travelPinsStatus = useMapStore((s) => s.travelPinsStatus);
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const travelDistrictPcode = useMapStore((s) => s.travelDistrictPcode);
  const travelColocatedFilterIds = useMapStore((s) => s.travelColocatedFilterIds);
  const travelColocatedLabel = useMapStore((s) => s.travelColocatedLabel);
  const clearTravelColocatedFilter = useMapStore((s) => s.clearTravelColocatedFilter);
  const openTravelPin = useMapStore((s) => s.openTravelPin);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const resetKey = buildRankedListResetKey({
    sort: travelSort,
    districtPcode: travelDistrictPcode,
    categories: travelCategories,
    hasVideoOnly: travelHasVideoOnly,
    seasons: travelSeasons,
    scopedIds: travelColocatedFilterIds,
  });

  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setVisibleLimit(PAGE_STEP);
  }

  if (lens !== 'travel' || !isTravelListOpen) return null;

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const sortMeta = TRAVEL_SORT_META[travelSort];
  const scopedPins = filterRankedListPins(travelPins, travelColocatedFilterIds);
  const visiblePins = scopedPins.slice(0, visibleLimit);
  const hasMoreInMemory = scopedPins.length > visibleLimit;

  return (
    <section
      data-testid="travel-ranked-list"
      aria-label={t('travel.listAriaLabel', language)}
      className={cn(
        // Under the measured top column (ADR 0001); 112px stands in before the HUD measures it
        'fixed top-[calc(var(--hud-top-column-bottom,112px)+8px)] left-4 sm:left-[var(--hud-ranked-list-left,72px)] transition-[left] duration-[var(--motion-base)] ease-out z-20 pointer-events-auto flex flex-col w-[320px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-var(--hud-top-column-bottom,112px)-var(--hud-ranked-list-bottom-clearance,80px))] rounded-xl border shadow-lg overflow-hidden',
        isDark
          ? 'bg-slate-950/95 border-slate-800 text-slate-100'
          : 'bg-white/98 border-slate-200 text-slate-900'
      )}
    >
      {/* Header */}
      <div
        className={cn(
          'flex items-center justify-between gap-2 px-3.5 py-2.5 border-b shrink-0',
          isDark ? 'border-slate-800' : 'border-slate-200'
        )}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="text-xs font-semibold truncate">
              {isBn ? sortMeta.label_bn : sortMeta.label_en}
            </h3>
            {travelDistrictPcode && (
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded text-[10px] font-semibold',
                  isDark ? 'bg-slate-800 text-violet-300' : 'bg-violet-50 text-violet-700'
                )}
              >
                {getDistrictName(travelDistrictPcode, language) ?? travelDistrictPcode}
              </span>
            )}
            {travelColocatedFilterIds !== null && (
              <span
                data-testid="travel-colocated-chip"
                className={cn(
                  'inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded text-[10px] font-semibold',
                  isDark ? 'bg-violet-500/15 text-violet-300' : 'bg-violet-50 text-violet-700'
                )}
              >
                <span className="truncate">
                  {travelColocatedLabel || (isBn ? 'নির্বাচিত স্থান' : 'This location')}
                </span>
                <button
                  type="button"
                  data-testid="travel-colocated-clear"
                  onClick={clearTravelColocatedFilter}
                  aria-label={isBn ? 'অবস্থান ফিল্টার সরান' : 'Clear location filter'}
                  className="inline-flex items-center justify-center rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {travelPinsStatus.loading
              ? t('panel.loading', language)
              : t('travel.placesCount', language, { n: scopedPins.length })}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsTravelListOpen(false)}
          aria-label={t('travel.closeList', language)}
          className={cn(
            'p-1 rounded-lg transition-colors cursor-pointer shrink-0',
            isDark
              ? 'text-slate-400 hover:text-white hover:bg-slate-800'
              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
          )}
        >
          <X size={15} />
        </button>
      </div>

      {/* Ranked Rows (exact API order, never re-sorted) */}
      <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar divide-y divide-slate-200/70 dark:divide-slate-800/70">
        {travelPinsStatus.loading && travelPins.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />
            <span>{t('travel.loadingPlaces', language)}</span>
          </div>
        ) : scopedPins.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('travel.empty', language)}
          </div>
        ) : (
          <ol className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {visiblePins.map((pin, index) => {
              const { properties, geometry } = pin;
              const categoryColor =
                TRAVEL_CATEGORY_COLOR[properties.category] ?? TRAVEL_CATEGORY_COLOR.other;
              const categoryLabel = getTravelCategoryLabel(properties.category, language);
              const displayName = getTravelDisplayName(properties, language);
              const isSelected = selectedTravelPinId === properties.id;

              return (
                <li key={properties.id}>
                  <button
                    type="button"
                    onClick={() => {
                      openTravelPin(properties.id, geometry.coordinates);
                    }}
                    className={cn(
                      'w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer',
                      isSelected
                        ? isDark
                          ? 'bg-violet-500/15'
                          : 'bg-violet-50/80'
                        : isDark
                          ? 'hover:bg-slate-900'
                          : 'hover:bg-slate-50'
                    )}
                  >
                    <span className="w-6 shrink-0 pt-0.5 text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                      {formatNumber(index + 1, language)}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: categoryColor }}
                        />
                        <span className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">
                          {displayName}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{categoryLabel}</span>

                        {properties.has_video && (
                          <span
                            className="inline-flex items-center gap-1 tabular-nums text-slate-600 dark:text-slate-300"
                            title={`${formatNumber(properties.view_count, language)} ${t('travel.viewsUnit', language)}`}
                          >
                            <Eye size={11} className="shrink-0 text-slate-400" />
                            <span>{formatCompactNumber(properties.view_count, language)}</span>
                            <span className="sr-only">{t('travel.viewsUnit', language)}</span>
                          </span>
                        )}

                        {properties.rating !== null && (
                          <span className="inline-flex items-center gap-0.5 tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                            <Star
                              size={11}
                              className="shrink-0 fill-amber-400 text-amber-400"
                            />
                            <span>{formatDecimal(properties.rating, language, 1)}</span>
                          </span>
                        )}

                        {properties.has_video && (
                          <span className="inline-flex items-center gap-0.5 text-violet-600 dark:text-violet-400 font-medium">
                            <Video size={11} className="shrink-0" />
                            <span>{t('travel.videoBadge', language)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        )}

        {hasMoreInMemory && (
          <div className="p-2.5 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((n) => n + PAGE_STEP)}
              className={cn(
                'w-full py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer',
                isDark
                  ? 'border-slate-800 bg-slate-900 text-slate-200 hover:bg-slate-800'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              )}
            >
              {t('travel.showMoreRemaining', language, {
                n: scopedPins.length - visibleLimit,
              })}
            </button>
          </div>
        )}
      </div>

      {/* Truncated Footer Notice */}
      {travelPinsStatus.truncated && (
        <div
          className={cn(
            'px-3.5 py-2 border-t text-[11px] font-medium shrink-0',
            isDark
              ? 'border-slate-800 bg-slate-900/90 text-amber-300'
              : 'border-amber-200 bg-amber-50/90 text-amber-800'
          )}
        >
          {t('travel.truncated', language, { shown: travelPinsStatus.totalCount })}
        </div>
      )}
    </section>
  );
}
