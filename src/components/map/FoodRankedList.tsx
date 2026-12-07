'use client';

import React, { useState } from 'react';
import { Eye, Loader2, Star, Video, X } from 'lucide-react';
import {
  SUGGESTED_CATEGORY_STYLE,
  getFoodDeepLink,
  getFoodDisplayName,
} from '@/features/food';
import {
  FOOD_SORT_META,
  formatCompactCount,
  formatRatingScore,
} from '@/lib/foodFormat';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

const PAGE_STEP = 50;

/**
 * Ranked list of Food POIs rendered in the exact rank order returned by `getFoodPins`.
 * Never re-sorts client-side; reads `view_count` and `rating` directly from pin properties.
 */
export function FoodRankedList() {
  const activeLayers = useMapStore((s) => s.activeLayers);
  const isFoodListOpen = useMapStore((s) => s.isFoodListOpen);
  const setIsFoodListOpen = useMapStore((s) => s.setIsFoodListOpen);
  const foodPins = useMapStore((s) => s.foodPins);
  const foodSort = useMapStore((s) => s.foodSort);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedDistrictPcode = useMapStore((s) => s.selectedDistrictPcode);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);

  if (!activeLayers.has('food') || !isFoodListOpen) return null;

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const sortMeta = FOOD_SORT_META[foodSort];
  const visiblePins = foodPins.slice(0, visibleLimit);
  const hasMoreInMemory = foodPins.length > visibleLimit;

  return (
    <section
      aria-label={isBn ? 'খাবারের স্থানের তালিকা' : 'Food places list'}
      className={cn(
        'fixed top-[120px] left-4 sm:left-20 z-30 flex flex-col w-[320px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-12rem)] rounded-xl border shadow-lg overflow-hidden',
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
          <div className="flex items-center gap-1.5">
            <h3 className="text-xs font-semibold truncate">
              {isBn ? sortMeta.label_bn : sortMeta.label_en}
            </h3>
            {selectedDistrictPcode && (
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded text-[10px] font-semibold',
                  isDark ? 'bg-slate-800 text-sky-300' : 'bg-sky-50 text-sky-700'
                )}
              >
                {getDistrictName(selectedDistrictPcode, language) ?? selectedDistrictPcode}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {foodPinsStatus.loading
              ? isBn
                ? 'লোড হচ্ছে…'
                : 'Loading…'
              : isBn
                ? `${foodPins.length}টি স্থান`
                : `${foodPins.length} places`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsFoodListOpen(false)}
          aria-label={isBn ? 'তালিকা বন্ধ করুন' : 'Close list'}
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
      <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-200/70 dark:divide-slate-800/70">
        {foodPinsStatus.loading && foodPins.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 size={14} className="animate-spin" />
            <span>{isBn ? 'খাবারের স্থান লোড হচ্ছে…' : 'Loading food places…'}</span>
          </div>
        ) : foodPins.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {isBn ? 'কোনো খাবারের স্থান পাওয়া যায়নি।' : 'No food places match these filters.'}
          </div>
        ) : (
          <ol className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {visiblePins.map((pin, index) => {
              const { properties, geometry } = pin;
              const style =
                SUGGESTED_CATEGORY_STYLE[properties.category] ??
                SUGGESTED_CATEGORY_STYLE.other;
              const displayName = getFoodDisplayName(properties, language);
              const isSelected = selectedFoodPinId === properties.id;

              return (
                <li key={properties.id}>
                  <button
                    type="button"
                    onClick={() => {
                      openFoodPin(properties.id, geometry.coordinates);
                      if (typeof window !== 'undefined') {
                        window.history.replaceState(
                          null,
                          '',
                          getFoodDeepLink(properties.id, properties.district_id)
                        );
                      }
                    }}
                    className={cn(
                      'w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer',
                      isSelected
                        ? isDark
                          ? 'bg-emerald-500/15'
                          : 'bg-emerald-50/80'
                        : isDark
                          ? 'hover:bg-slate-900'
                          : 'hover:bg-slate-50'
                    )}
                  >
                    <span className="w-6 shrink-0 pt-0.5 text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                      {index + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: style.color }}
                        />
                        <span className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">
                          {displayName}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{isBn ? style.label_bn : style.label_en}</span>

                        {/* View count badge (properties.view_count is always a number) */}
                        <span
                          className="inline-flex items-center gap-1 tabular-nums text-slate-600 dark:text-slate-300"
                          title={
                            isBn
                              ? `${properties.view_count.toLocaleString()} ভিউ`
                              : `${properties.view_count.toLocaleString()} views`
                          }
                        >
                          <Eye size={11} className="shrink-0 text-slate-400" />
                          <span>{formatCompactCount(properties.view_count)}</span>
                        </span>

                        {/* Rating badge (shown only when rating !== null) */}
                        {properties.rating !== null && (
                          <span className="inline-flex items-center gap-0.5 tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                            <Star
                              size={11}
                              className="shrink-0 fill-amber-400 text-amber-400"
                            />
                            <span>{formatRatingScore(properties.rating)}</span>
                          </span>
                        )}

                        {properties.has_video && (
                          <span className="inline-flex items-center gap-0.5 text-rose-500 dark:text-rose-400 font-medium">
                            <Video size={11} className="shrink-0" />
                            <span>{isBn ? 'ভিডিও' : 'Video'}</span>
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
              {isBn
                ? `আরও দেখুন (${foodPins.length - visibleLimit} বাকি)`
                : `Show more (${foodPins.length - visibleLimit} remaining)`}
            </button>
          </div>
        )}
      </div>

      {/* Truncated Footer Notice (metadata.truncated) */}
      {foodPinsStatus.truncated && (
        <div
          className={cn(
            'px-3.5 py-2 border-t text-[11px] font-medium shrink-0',
            isDark
              ? 'border-slate-800 bg-slate-900/90 text-amber-300'
              : 'border-amber-200 bg-amber-50/90 text-amber-800'
          )}
        >
          {isBn
            ? `শীর্ষ ${foodPinsStatus.totalCount}টি স্থান দেখানো হচ্ছে — আরও দেখতে ফিল্টার বা জুম করুন`
            : `Showing top ${foodPinsStatus.totalCount} places — refine filters or zoom in for more`}
        </div>
      )}
    </section>
  );
}
