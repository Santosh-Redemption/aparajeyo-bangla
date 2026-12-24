'use client';

import React from 'react';
import {
  AlertCircle,
  ChevronDown,
  ListOrdered,
  Loader2,
  MapPin,
  RotateCcw,
  Utensils,
  Video,
  X,
} from 'lucide-react';
import {
  SUGGESTED_CATEGORY_STYLE,
  type FoodPinSort,
} from '@/features/food';
import {
  FOOD_GROUPS,
  isGroupSelected,
  resolveFoodStatusSlot,
  toggleFoodGroupCategories,
} from '@/lib/foodGroups';
import { FOOD_SORT_CHIPS, FOOD_SORT_META } from '@/lib/foodFormat';
import { getDistrictName } from '@/lib/geo/districtCodes';
import { formatCappedCount, formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { Chip, HudSurface, Popover, ScrollRail } from '@/components/hud/primitives';
import { cn } from '@/lib/utils';
import LensFiltersHeader from './LensFiltersHeader';
import FilterChip, { COMPACT_CHIP_CLASS } from './FilterChip';

export interface FoodFilterStripV2Props {
  moreOpen: boolean;
  onMoreOpenChange: (open: boolean) => void;
  /** Stacked layout for the phone Layers popover, with the "more" filters inline. */
  embedded?: boolean;
}

/**
 * Map UI v2 Food filter strip (Chunk 10 / SPEC.md §2.6):
 * "Food · {count}", All, primary group chips, More ▾ popover (all 9 backend categories
 * as synced checkboxes + v0.4 sort/list controls), Video reviews, and "{district} ✕".
 * Strictly one status slot below with priority: error → stale → truncated → empty.
 */
export default function FoodFilterStripV2({
  moreOpen,
  onMoreOpenChange,
  embedded = false,
}: FoodFilterStripV2Props) {
  const lens = useMapStore((s) => s.lens);
  const language = useMapStore((s) => s.language);
  const foodCategories = useMapStore((s) => s.foodCategories);
  const foodHasVideoOnly = useMapStore((s) => s.foodHasVideoOnly);
  const foodDistrictPcode = useMapStore((s) => s.foodDistrictPcode);
  const foodSort = useMapStore((s) => s.foodSort);
  const isFoodListOpen = useMapStore((s) => s.isFoodListOpen);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);

  const toggleFoodCategory = useMapStore((s) => s.toggleFoodCategory);
  const setFoodCategories = useMapStore((s) => s.setFoodCategories);
  const clearFoodCategories = useMapStore((s) => s.clearFoodCategories);
  const setFoodHasVideoOnly = useMapStore((s) => s.setFoodHasVideoOnly);
  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const setFoodSort = useMapStore((s) => s.setFoodSort);
  const setIsFoodListOpen = useMapStore((s) => s.setIsFoodListOpen);
  const setLens = useMapStore((s) => s.setLens);
  const triggerFoodReload = useMapStore((s) => s.triggerFoodReload);

  if (lens !== 'food') return null;

  const isBn = language === 'bn';
  const moreCount = foodCategories.length;
  const statusKind = resolveFoodStatusSlot(foodPinsStatus);
  const districtLabel = foodDistrictPcode
    ? getDistrictName(foodDistrictPcode, language) ?? foodDistrictPcode
    : null;

  const handleSortClick = (sort: FoodPinSort) => {
    if (foodSort === sort) {
      setFoodSort('default');
    } else {
      setFoodSort(sort);
      setIsFoodListOpen(true);
      onMoreOpenChange(false);
    }
  };

  const moreContent = (
    <div
              data-testid="food-more-popover"
              className={cn(
                'flex flex-col gap-3',
                !embedded &&
                  'max-h-[calc(100dvh-19rem)] overflow-y-auto overscroll-contain md:max-h-[calc(100dvh-9rem)] md:overflow-y-auto md:overscroll-contain'
              )}
            >
              {/* All 9 backend categories grouped cleanly, synced live with chips */}
              {embedded ? (
                // Phones: one flat wrap of chips, without the five group sub-headings
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid="food-group-all"
                    aria-pressed={foodCategories.length === 0}
                    onClick={clearFoodCategories}
                    className={cn(
                      COMPACT_CHIP_CLASS,
                      foodCategories.length === 0
                        ? 'border-[var(--lens-food)] text-[var(--lens-food)]'
                        : 'border-[var(--hud-border)] text-[var(--hud-text)]'
                    )}
                  >
                    {t('food.group.all', language)}
                  </button>
                  {FOOD_GROUPS.flatMap((group) => group.categories).map((cat) => (
                    <FilterChip
                      key={cat}
                      testId={`food-cat-checkbox-${cat}`}
                      checked={foodCategories.includes(cat)}
                      onChange={() => toggleFoodCategory(cat)}
                      color="var(--lens-food)"
                    >
                      {isBn
                        ? SUGGESTED_CATEGORY_STYLE[cat].label_bn
                        : SUGGESTED_CATEGORY_STYLE[cat].label_en}
                    </FilterChip>
                  ))}
                </div>
              ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[var(--hud-text)]">
                    {t('food.moreCategoriesHeading', language)}
                  </h2>
                  <button
                    type="button"
                    data-testid="food-group-all"
                    onClick={clearFoodCategories}
                    className={cn(
                      'inline-flex min-h-11 min-w-11 items-center justify-center px-1 text-xs font-semibold cursor-pointer md:min-h-0 md:min-w-0',
                      foodCategories.length === 0
                        ? 'text-[var(--lens-food)]'
                        : 'text-[var(--map-brand)] hover:underline'
                    )}
                  >
                    {t('food.group.all', language)}
                  </button>
                </div>

                <div className="flex flex-col gap-2 pr-1">
                  {FOOD_GROUPS.map((group) => {
                    const groupSelected = isGroupSelected(group.id, foodCategories);
                    return (
                      <div key={group.id} className="flex shrink-0 flex-col gap-1">
                        <button
                          type="button"
                          data-testid={`food-more-group-${group.id}`}
                          onClick={() =>
                            setFoodCategories(
                              toggleFoodGroupCategories(group.id, foodCategories)
                            )
                          }
                          className="flex min-h-11 items-center justify-between px-1 text-xs font-semibold text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] cursor-pointer md:min-h-0"
                        >
                          <span>{t(group.labelKey, language)}</span>
                          {groupSelected && (
                            <span className="text-[var(--lens-food)]">✓</span>
                          )}
                        </button>
                        <div className="grid grid-cols-2 gap-1">
                          {group.categories.map((cat) => {
                            const style = SUGGESTED_CATEGORY_STYLE[cat];
                            const checked = foodCategories.includes(cat);
                            return (
                              <label
                                key={cat}
                                className={cn(
                                  'flex min-h-11 md:min-h-8 items-center gap-2 rounded-[var(--radius-hud-control)] px-2 py-1 text-xs font-medium cursor-pointer select-none transition-colors',
                                  checked
                                    ? 'bg-emerald-500/12 text-[var(--hud-text)]'
                                    : 'text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                                )}
                              >
                                <input
                                  type="checkbox"
                                  data-testid={`food-cat-checkbox-${cat}`}
                                  checked={checked}
                                  onChange={() => toggleFoodCategory(cat)}
                                  className="h-4 w-4 rounded accent-[var(--lens-food)] cursor-pointer"
                                />
                                <span className="truncate">
                                  {isBn ? style.label_bn : style.label_en}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              )}

              <div
                className="h-px"
                style={{ backgroundColor: 'var(--hud-border)' }}
                aria-hidden="true"
              />

              {/* v0.4 Sort & Ranked List controls */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--hud-text-muted)]">
                    {t('food.sortGroupLabel', language)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFoodListOpen(!isFoodListOpen);
                      onMoreOpenChange(false);
                    }}
                    aria-pressed={isFoodListOpen}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 md:h-8 md:px-2.5 text-xs font-semibold cursor-pointer',
                      embedded ? 'h-9' : 'h-11',
                      isFoodListOpen
                        ? 'bg-[var(--lens-food)] border-[var(--lens-food)] text-white dark:text-slate-950'
                        : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                    )}
                  >
                    <ListOrdered size={13} aria-hidden="true" />
                    <span>{t('food.listToggle', language)}</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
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
                          'rounded-full border px-3 md:h-8 md:px-2.5 text-xs font-semibold cursor-pointer transition-colors',
                          embedded ? 'h-9' : 'h-11',
                          active
                            ? 'bg-[var(--hud-text)] border-[var(--hud-text)] text-[var(--bg-primary)]'
                            : 'border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8'
                        )}
                      >
                        {isBn ? meta.label_bn : meta.label_en}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
  );

  const toggleChips = (
    <Chip
            data-testid="food-video-filter"
            pressed={foodHasVideoOnly}
            onClick={() => setFoodHasVideoOnly(!foodHasVideoOnly)}
            className={
              foodHasVideoOnly
                ? 'bg-[var(--hud-text)] border-[var(--hud-text)] text-[var(--bg-primary)]'
                : undefined
            }
          >
            <Video size={14} aria-hidden="true" />
            <span>{t('food.videoFilter', language)}</span>
          </Chip>
  );

  const districtChip = (
    districtLabel && (
            <div
              data-testid="food-district-chip"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border pl-3 pr-1.5 md:h-8 md:rounded-md text-sm font-medium text-[var(--hud-text)]"
              style={{
                backgroundColor: 'var(--hud-bg)',
                borderColor: 'var(--map-brand)',
              }}
            >
              <MapPin size={13} className="text-[var(--map-brand)]" aria-hidden="true" />
              <span>{districtLabel}</span>
              <button
                type="button"
                data-testid="food-district-clear"
                onClick={() => setFoodDistrictPcode(null)}
                aria-label={t('food.clearDistrict', language)}
                className="relative inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--hud-text-muted)] md:h-6 md:w-6 md:rounded-[4px] hover:bg-slate-900/10 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer before:absolute before:-inset-2 before:content-[''] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )
  );

  const statusSlot = (
    statusKind && (
        <div
          data-testid="food-status-slot"
          data-status-kind={statusKind}
          role="status"
          aria-live="polite"
          className="self-start"
        >
          <HudSurface className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[var(--hud-text)]">
            {statusKind === 'error' && (
              <>
                <AlertCircle
                  size={14}
                  className="shrink-0 text-[var(--alert-critical)]"
                  aria-hidden="true"
                />
                <span>
                  {foodPinsStatus.error?.message || t('food.error.unavailable', language)}
                </span>
                <button
                  type="button"
                  onClick={triggerFoodReload}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--map-brand)] hover:underline cursor-pointer"
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t('food.retry', language)}</span>
                </button>
              </>
            )}

            {statusKind === 'stale' && (
              <>
                <span>{t('food.stale', language)}</span>
                <span aria-hidden="true" className="text-[var(--hud-text-muted)]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={triggerFoodReload}
                  className="font-semibold text-[var(--map-brand)] hover:underline cursor-pointer"
                >
                  {t('food.retry', language)}
                </button>
              </>
            )}

            {statusKind === 'truncated' && (
              <span>
                {t('food.truncated', language, { shown: foodPinsStatus.totalCount })}
              </span>
            )}

            {statusKind === 'empty' && <span>{t('food.empty', language)}</span>}
          </HudSurface>
        </div>
      )
  );

  if (embedded) {
    return (
      <div data-testid="food-filter-bar" className="flex min-w-0 flex-col gap-2">
        <LensFiltersHeader
          icon={Utensils}
          title={t('lens.food', language)}
          count={formatCappedCount(foodPinsStatus.totalCount, foodPinsStatus.truncated, language)}
          countTestId="food-filter-count"
          color="var(--lens-food)"
          onClear={() => {
            clearFoodCategories();
            setFoodHasVideoOnly(false);
            setFoodDistrictPcode(null);
            setFoodSort('default');
          }}
          clearTestId="food-filters-clear"
          onTurnOff={() => setLens('map')}
          turnOffLabel={t('hud.turnOffLens', language, { lens: t('lens.food', language) })}
          turnOffTestId="food-lens-off"
        />
        <div className="flex flex-wrap items-center gap-1.5 [&>button]:h-9 [&>button]:min-h-9 [&>button]:px-3 [&>button]:text-xs [&>div]:text-xs">
          {toggleChips}
          {districtChip}
        </div>
        <div className="empty:hidden [&_button]:min-h-9">{statusSlot}</div>
        {moreContent}
      </div>
    );
  }

  return (
    <div data-testid="food-filter-bar" className="relative flex w-full min-w-0 flex-col gap-2">
      <HudSurface
        className="relative z-10 flex min-h-[44px] w-fit max-w-full min-w-0 items-center gap-1.5 px-2.5 py-0 max-md:w-full md:min-h-10"
        style={{ borderRadius: 'var(--radius-hud-control)' }}
      >
        {/* Shared ScrollRail: 24px fade only on sides with hidden chips */}
        <ScrollRail className="-my-px min-w-0 gap-1.5 py-1 max-md:flex-1 md:py-0.5">
          {/* Food · {count} */}
          <div
            className="flex shrink-0 items-center gap-1.5 border-r pr-2.5 text-sm font-semibold"
            style={{
              borderColor: 'var(--hud-border)',
              color: 'var(--lens-food)',
            }}
          >
            <Utensils size={15} aria-hidden="true" />
            <span>{t('lens.food', language)}</span>
            <span aria-hidden="true" className="text-[var(--hud-text-muted)]">
              ·
            </span>
            {foodPinsStatus.loading ? (
              <Loader2 size={13} className="animate-spin motion-reduce:animate-none text-[var(--hud-text-muted)]" />
            ) : (
              <span
                data-testid="food-filter-count"
                className="tabular-nums text-[var(--hud-text)]"
              >
                {formatCappedCount(foodPinsStatus.totalCount, foodPinsStatus.truncated, language)}
              </span>
            )}
          </div>

          {toggleChips}
          {/* Active district filter chip ("Dhaka ✕" / "ঢাকা ✕") */}
          {districtChip}
        </ScrollRail>

        {/* More ▾ Popover (anchored outside overflow-x-auto so it is never clipped) */}
        <div className="shrink-0">
          <Popover
            open={moreOpen}
            onOpenChange={onMoreOpenChange}
            side="bottom"
            align="end"
            disableEscapeKey
            aria-label={t('food.moreCategoriesHeading', language)}
            className="w-[300px] max-w-[calc(100vw-24px)] p-3"
            trigger={(triggerProps) => (
              <Chip
                {...triggerProps}
                data-testid="food-more-toggle"
                pressed={moreOpen || moreCount > 0}
                className={
                  moreCount > 0
                    ? 'bg-[var(--lens-food)] border-[var(--lens-food)] text-white dark:text-slate-950'
                    : undefined
                }
              >
                <span>{t('food.group.more', language)}</span>
                {moreCount > 0 && (
                  <span
                    data-testid="food-more-count"
                    className="rounded-full bg-white/20 px-1.5 text-xs font-bold tabular-nums"
                  >
                    {formatNumber(moreCount, language)}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className={cn(
                    'transition-transform duration-[var(--motion-fast)]',
                    moreOpen && 'rotate-180'
                  )}
                />
              </Chip>
            )}
          >
            {moreContent}
          </Popover>
        </div>
      </HudSurface>

      {/* Single status slot: strict priority error → stale → truncated → empty */}
      {statusSlot}
    </div>
  );
}
