'use client';

import React, { useState } from 'react';
import { Eye, Loader2, Star, Video, X } from 'lucide-react';
import {
  SUGGESTED_CATEGORY_STYLE,
  getFoodDisplayName,
} from '@/features/food';
import { FOOD_SORT_META } from '@/lib/foodFormat';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatCappedCount, formatCompactNumber, formatDecimal, formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

const PAGE_STEP = 50;

/**
 * Scope ranked pins to colocated bloom member IDs while preserving the exact API rank order.
 */
export function filterRankedListPins<T extends { id: string }>(
  pins: readonly T[],
  scopedIds: readonly string[] | null
): readonly T[] {
  if (scopedIds === null) return pins;
  const allowed = new Set(scopedIds);
  return pins.filter((pin) => allowed.has(pin.id));
}

/**
 * Build a deterministic key representing all active ranked-list filters/scope so pagination resets cleanly.
 */
export function buildRankedListResetKey(parts: {
  sort: string;
  districtPcode: string | null;
  categories: readonly string[];
  hasVideoOnly: boolean;
  seasons?: readonly string[];
  scopedIds?: readonly string[] | null;
}): string {
  return JSON.stringify([
    parts.sort,
    parts.districtPcode ?? null,
    parts.categories,
    parts.hasVideoOnly,
    parts.seasons ?? [],
    parts.scopedIds ?? null,
  ]);
}

/**
 * Ranked list of Food POIs rendered in the exact rank order returned by `getFoodPins`.
 * Never re-sorts client-side; reads `view_count` and `rating` directly from pin properties.
 */
export function FoodRankedList() {
  const lens = useMapStore((s) => s.lens);
  const isFoodListOpen = useMapStore((s) => s.isFoodListOpen);
  const setIsFoodListOpen = useMapStore((s) => s.setIsFoodListOpen);
  const foodPins = useMapStore((s) => s.foodPins);
  const foodSort = useMapStore((s) => s.foodSort);
  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const foodDistrictPcode = useMapStore((s) => s.foodDistrictPcode);
  const foodColocatedFilterIds = useMapStore((s) => s.foodColocatedFilterIds);
  const foodColocatedLabel = useMapStore((s) => s.foodColocatedLabel);
  const clearFoodColocatedFilter = useMapStore((s) => s.clearFoodColocatedFilter);
  const openFoodPin = useMapStore((s) => s.openFoodPin);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const resetKey = buildRankedListResetKey({
    sort: foodSort,
    districtPcode: foodDistrictPcode,
    categories: foodCategories,
    hasVideoOnly: foodHasVideoOnly,
    scopedIds: foodColocatedFilterIds,
  });

  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setVisibleLimit(PAGE_STEP);
  }

  if (lens !== 'food' || !isFoodListOpen) return null;

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const sortMeta = FOOD_SORT_META[foodSort];
  const scopedPins = filterRankedListPins(foodPins, foodColocatedFilterIds);
  const visiblePins = scopedPins.slice(0, visibleLimit);
  const hasMoreInMemory = scopedPins.length > visibleLimit;

  return (
    <section
      data-testid="food-ranked-list"
      aria-label={t('food.listAriaLabel', language)}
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
            {foodDistrictPcode && (
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded text-[10px] font-semibold',
                  isDark ? 'bg-slate-800 text-sky-300' : 'bg-sky-50 text-sky-700'
                )}
              >
                {getDistrictName(foodDistrictPcode, language) ?? foodDistrictPcode}
              </span>
            )}
            {foodColocatedFilterIds !== null && (
              <span
                data-testid="food-colocated-chip"
                className={cn(
                  'inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded text-[10px] font-semibold',
                  isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
                )}
              >
                <span className="truncate">
                  {foodColocatedLabel || (isBn ? 'নির্বাচিত স্থান' : 'This location')}
                </span>
                <button
                  type="button"
                  data-testid="food-colocated-clear"
                  onClick={clearFoodColocatedFilter}
                  aria-label={isBn ? 'অবস্থান ফিল্টার সরান' : 'Clear location filter'}
                  className="inline-flex items-center justify-center rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {foodPinsStatus.loading
              ? t('panel.loading', language)
              : t(
                  foodPinsStatus.featured && !foodPinsStatus.truncated && foodColocatedFilterIds === null
                    ? 'food.featuredCount'
                    : 'food.placesCount',
                  language,
                  {
                    n: formatCappedCount(
                      scopedPins.length,
                      foodPinsStatus.truncated && foodColocatedFilterIds === null,
                      language
                    ),
                  }
                )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsFoodListOpen(false)}
          aria-label={t('food.closeList', language)}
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
        {foodPinsStatus.loading && foodPins.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />
            <span>{t('food.loadingPlaces', language)}</span>
          </div>
        ) : scopedPins.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('food.empty', language)}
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
                      {formatNumber(index + 1, language)}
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

                        {/* YouTube views of the place's videos, so only where there is a video */}
                        {properties.has_video && (
                          <span
                            className="inline-flex items-center gap-1 tabular-nums text-slate-600 dark:text-slate-300"
                            title={`${formatNumber(properties.view_count, language)} ${t('food.viewsUnit', language)}`}
                          >
                            <Eye size={11} className="shrink-0 text-slate-400" />
                            <span>{formatCompactNumber(properties.view_count, language)}</span>
                            <span className="sr-only">{t('food.viewsUnit', language)}</span>
                          </span>
                        )}

                        {/* Rating badge (shown only when rating !== null) */}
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
                          <span className="inline-flex items-center gap-0.5 text-rose-500 dark:text-rose-400 font-medium">
                            <Video size={11} className="shrink-0" />
                            <span>{t('food.videoBadge', language)}</span>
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
              {t('food.showMoreRemaining', language, { n: scopedPins.length - visibleLimit })}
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
          {t('food.truncated', language, { shown: foodPinsStatus.totalCount })}
        </div>
      )}
    </section>
  );
}
