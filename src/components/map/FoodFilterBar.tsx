'use client';

import React from 'react';
import {
  Utensils,
  Video,
  X,
  RotateCcw,
  AlertCircle,
  Loader2,
  MapPin,
  ArrowUpDown,
  ListOrdered,
} from 'lucide-react';
import {
  FOOD_CATEGORIES,
  SUGGESTED_CATEGORY_STYLE,
  type FoodPinSort,
} from '@/features/food';
import { FOOD_SORT_CHIPS, FOOD_SORT_META } from '@/lib/foodFormat';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

/**
 * Floating filter & status bar shown when the Food overlay is active.
 * Keeps `hasVideo` (`true` or omitted), multi-select category chips,
 * optional ADM2 district scope pill, stale hint, and non-blocking Retry banner.
 */
export interface FoodFilterBarProps {
  layout?: 'v1' | 'v2';
}

export function FoodFilterBar({ layout = 'v1' }: FoodFilterBarProps) {
  const isV2 = layout === 'v2';
  const activeLayers = useMapStore((s) => s.activeLayers);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const isDrawerOpen = useMapStore((s) => s.isDrawerOpen);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);

  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodSort = useMapStore((s) => s.foodSort);
  const isFoodListOpen = useMapStore((s) => s.isFoodListOpen);
  const selectedDistrictPcode = useMapStore((s) => s.selectedDistrictPcode);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);

  const toggleFoodCategory = useMapStore((s) => s.toggleFoodCategory);
  const clearFoodCategories = useMapStore((s) => s.clearFoodCategories);
  const setFoodHasVideoOnly = useMapStore((s) => s.setFoodHasVideoOnly);
  const setFoodSort = useMapStore((s) => s.setFoodSort);
  const setIsFoodListOpen = useMapStore((s) => s.setIsFoodListOpen);
  const clearSelectedDistrict = useMapStore((s) => s.closeDrawer);
  const triggerFoodReload = useMapStore((s) => s.triggerFoodReload);

  if (!activeLayers.has('food')) return null;

  const isDark = theme === 'dark';
  const isBn = language === 'bn';
  const anyRightDrawerOpen =
    isDrawerOpen || selectedFoodPinId !== null || selectedNewsPinId !== null;
  const hasActiveCategories = foodCategories.length > 0;

  const handleSortClick = (sort: FoodPinSort) => {
    if (foodSort === sort) {
      setFoodSort('default');
    } else {
      setFoodSort(sort);
      setIsFoodListOpen(true);
    }
  };

  return (
    <div
      data-testid="food-filter-bar"
      className={cn(
        'flex flex-col gap-2',
        isV2
          ? 'relative w-full min-w-0'
          : cn(
              'fixed top-[68px] left-4 sm:left-20 z-30 max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-6.5rem)] transition-all duration-300',
              anyRightDrawerOpen ? 'md:right-[436px]' : 'right-4 sm:right-auto'
            )
      )}
    >
      {/* Main glass filter bar */}
      <div
        className={cn(
          'flex items-center gap-1.5 overflow-x-auto no-scrollbar px-2.5 py-1.5 rounded-2xl border shadow-lg',
          isDark
            ? 'bg-slate-950/88 backdrop-blur-md border-slate-800 text-slate-100'
            : 'bg-white/92 backdrop-blur-md border-slate-200/90 text-slate-900'
        )}
      >
        {/* Overlay Pill + Live Count */}
        <div
          className={cn(
            'flex items-center gap-1.5 shrink-0 pr-2 mr-0.5 border-r text-xs font-semibold',
            isDark ? 'border-slate-800 text-emerald-300' : 'border-slate-200 text-emerald-700'
          )}
        >
          <Utensils size={14} />
          <span>{t('lens.food', language)}</span>
          {foodPinsStatus.loading ? (
            <Loader2 size={12} className="animate-spin text-slate-400" />
          ) : (
            <span
              className={cn(
                'px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums',
                isDark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'
              )}
            >
              {formatNumber(foodPinsStatus.totalCount, language)}
            </span>
          )}
        </div>

        {/* Has Video Toggle (sends has_video=true when on; omitted when off) */}
        <button
          type="button"
          onClick={() => setFoodHasVideoOnly(!foodHasVideoOnly)}
          aria-pressed={foodHasVideoOnly}
          className={cn(
            'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer border',
            foodHasVideoOnly
              ? isDark
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/45 shadow-sm'
                : 'bg-rose-50 text-rose-700 border-rose-300 shadow-sm'
              : isDark
                ? 'bg-slate-900/70 text-slate-300 border-slate-800 hover:bg-slate-800'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
          )}
        >
          <Video size={13} />
          <span>{t('food.videoFilter', language)}</span>
        </button>

        {/* Ranked List Toggle */}
        <button
          type="button"
          onClick={() => setIsFoodListOpen(!isFoodListOpen)}
          aria-pressed={isFoodListOpen}
          className={cn(
            'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer border',
            isFoodListOpen
              ? isDark
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45'
                : 'bg-emerald-50 text-emerald-700 border-emerald-300'
              : isDark
                ? 'bg-slate-900/70 text-slate-300 border-slate-800 hover:bg-slate-800'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
          )}
        >
          <ListOrdered size={13} />
          <span>{t('food.listToggle', language)}</span>
        </button>

        {/* v0.4 Sort Chips (built from FOOD_PIN_SORTS excluding "default") */}
        <div
          role="group"
          aria-label={t('food.sortGroupLabel', language)}
          className={cn(
            'flex items-center gap-1 shrink-0 pl-1.5 ml-0.5 border-l',
            isDark ? 'border-slate-800' : 'border-slate-200'
          )}
        >
          <ArrowUpDown
            size={12}
            className={cn('shrink-0 mr-0.5', isDark ? 'text-slate-500' : 'text-slate-400')}
            aria-hidden="true"
          />
          {FOOD_SORT_CHIPS.map((sort) => {
            const meta = FOOD_SORT_META[sort];
            const active = foodSort === sort;
            return (
              <button
                key={sort}
                type="button"
                onClick={() => handleSortClick(sort)}
                aria-pressed={active}
                className={cn(
                  'shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold transition-colors cursor-pointer border',
                  active
                    ? isDark
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                      : 'bg-amber-50 text-amber-800 border-amber-300'
                    : isDark
                      ? 'bg-slate-900/60 text-slate-300 border-slate-800 hover:bg-slate-800'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                )}
              >
                {isBn ? meta.label_bn : meta.label_en}
              </button>
            );
          })}
        </div>

        {/* All Categories Reset */}
        <button
          type="button"
          onClick={clearFoodCategories}
          aria-pressed={!hasActiveCategories}
          className={cn(
            'shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer border',
            !hasActiveCategories
              ? isDark
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45'
                : 'bg-emerald-50 text-emerald-700 border-emerald-300'
              : isDark
                ? 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-800'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
          )}
        >
          {t('food.group.all', language)}
        </button>

        {/* Multi-select Food Categories */}
        {FOOD_CATEGORIES.map((category) => {
          const style = SUGGESTED_CATEGORY_STYLE[category];
          const active = foodCategories.includes(category);
          return (
            <button
              key={category}
              type="button"
              onClick={() => toggleFoodCategory(category)}
              aria-pressed={active}
              className={cn(
                'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer border',
                active
                  ? isDark
                    ? 'bg-slate-800 text-white border-slate-600 ring-1 ring-emerald-400/40'
                    : 'bg-slate-900 text-white border-slate-900'
                  : isDark
                    ? 'bg-slate-900/60 text-slate-300 border-slate-800/80 hover:bg-slate-800'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              )}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: style.color }}
              />
              <span>{isBn ? style.label_bn : style.label_en}</span>
            </button>
          );
        })}

        {/* Active ADM2 District Scope Chip (mirrors the selected map district) */}
        {selectedDistrictPcode && (
          <div
            className={cn(
              'flex items-center gap-1 shrink-0 pl-2 pr-1.5 py-1 rounded-xl text-xs font-semibold border',
              isDark
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                : 'bg-sky-50 text-sky-700 border-sky-200'
            )}
          >
            <MapPin size={12} />
            <span>{getDistrictName(selectedDistrictPcode, language) ?? selectedDistrictPcode}</span>
            <button
              type="button"
              onClick={clearSelectedDistrict}
              aria-label={t('food.clearDistrict', language)}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Secondary status pills: Truncated / Stale / Upstream Error */}
      {(foodPinsStatus.truncated || foodPinsStatus.staleCode || foodPinsStatus.error) && (
        <div className="flex flex-wrap items-center gap-2">
          {foodPinsStatus.truncated && (
            <div
              className={cn(
                'px-2.5 py-1 rounded-xl text-[11px] font-medium border shadow-sm',
                isDark
                  ? 'bg-slate-950/90 border-slate-800 text-amber-300'
                  : 'bg-white/95 border-amber-200 text-amber-800'
              )}
            >
              {t('food.truncated', language, { shown: foodPinsStatus.totalCount })}
            </div>
          )}

          {foodPinsStatus.staleCode && !foodPinsStatus.error && (
            <div
              className={cn(
                'flex items-center gap-2 px-2.5 py-1 rounded-xl text-[11px] font-medium border shadow-sm',
                isDark
                  ? 'bg-slate-950/90 border-amber-500/30 text-amber-300'
                  : 'bg-amber-50/95 border-amber-200 text-amber-800'
              )}
            >
              <span>{t('food.stale', language)}</span>
              <button
                type="button"
                onClick={triggerFoodReload}
                className="underline font-semibold cursor-pointer"
              >
                {t('food.retry', language)}
              </button>
            </div>
          )}

          {foodPinsStatus.error && (
            <div
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border shadow-md',
                isDark
                  ? 'bg-rose-950/90 border-rose-500/40 text-rose-200'
                  : 'bg-rose-50/95 border-rose-200 text-rose-800'
              )}
            >
              <AlertCircle size={13} className="shrink-0" />
              <span>{foodPinsStatus.error.message}</span>
              <button
                type="button"
                onClick={triggerFoodReload}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors',
                  isDark
                    ? 'bg-rose-500/25 hover:bg-rose-500/35 text-white'
                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                )}
              >
                <RotateCcw size={11} />
                <span>{t('food.retry', language)}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
