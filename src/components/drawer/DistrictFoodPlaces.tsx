'use client';

import React, { memo, useMemo } from 'react';
import { ChevronRight, Play, Star, X } from 'lucide-react';
import { getFoodDisplayName, type FoodPinFeature } from '@/features/food';
import { FOOD_GROUP_SVG_PATHS } from '@/components/map/icons';
import {
  FOOD_GROUP_BY_ID,
  categoryToFoodGroup,
  getDistrictFoodPlaces,
  getTopFoodGroups,
  type FoodGroupId,
} from '@/lib/foodGroups';
import { formatNumber, t } from '@/i18n/map';
import { cn } from '@/lib/utils';
import type { Language } from '@/types';

export interface DistrictFoodPlacesProps {
  /** Every loaded pin of the district. */
  pins: readonly FoodPinFeature[];
  language: Language;
  activeGroupId: FoodGroupId | null;
  onSelectGroup: (groupId: FoodGroupId | null) => void;
  onOpenPlace: (id: string, coordinates: [number, number]) => void;
  cardClassName?: string;
}

const FOCUS =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]';

/**
 * The district card's food list: category rows that filter, then the places to open. It sits under
 * the place count.
 */
function DistrictFoodPlaces({
  pins,
  language,
  activeGroupId,
  onSelectGroup,
  onOpenPlace,
  cardClassName,
}: DistrictFoodPlacesProps) {
  const groups = useMemo(() => getTopFoodGroups(pins, 3), [pins]);
  const places = useMemo(() => getDistrictFoodPlaces(pins, activeGroupId), [pins, activeGroupId]);

  return (
    <>
      <section className={cn(cardClassName, 'space-y-2 p-4')}>
        <div className="flex min-h-7 items-center justify-between gap-2 border-b border-[var(--hud-border)] pb-1.5">
          <h3 className="text-xs font-semibold tracking-[0.01em] text-[var(--hud-text-muted)]">
            {t('panel.food.topCategories', language)}
          </h3>
          {activeGroupId && (
            <button
              type="button"
              data-testid="district-food-clear"
              onClick={() => onSelectGroup(null)}
              className={cn(
                'relative inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold text-[var(--map-brand)]',
                'after:absolute after:-inset-x-2 after:-inset-y-3.5',
                FOCUS
              )}
            >
              <X size={12} aria-hidden="true" />
              {t('panel.food.allCategories', language)}
            </button>
          )}
        </div>
        <div className="space-y-1">
          {groups.map(({ groupId, count }) => {
            const active = groupId === activeGroupId;
            return (
              <button
                key={groupId}
                type="button"
                data-testid="district-food-category"
                aria-pressed={active}
                onClick={() => onSelectGroup(active ? null : groupId)}
                className={cn(
                  '-mx-2 flex min-h-11 w-[calc(100%+16px)] cursor-pointer items-center justify-between gap-2 rounded-lg px-2 text-left text-sm',
                  'transition-colors duration-[var(--motion-fast)]',
                  active
                    ? 'bg-slate-900/8 dark:bg-white/12'
                    : 'hover:bg-slate-900/5 dark:hover:bg-white/8',
                  FOCUS
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white dark:text-slate-950"
                    style={{ backgroundColor: 'var(--lens-food)' }}
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
                      {FOOD_GROUP_SVG_PATHS[groupId].map((d) => (
                        <path key={d} d={d} />
                      ))}
                    </svg>
                  </span>
                  <span className="truncate font-medium text-[var(--hud-text)]">
                    {t(FOOD_GROUP_BY_ID[groupId].labelKey, language)}
                  </span>
                </span>
                <span className="font-semibold tabular-nums text-[var(--hud-text-muted)]">
                  {formatNumber(count, language)}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        aria-label={t('panel.food.places', language)}
        className={cn(cardClassName, 'overflow-hidden')}
      >
        <ul data-testid="district-food-places" className="divide-y divide-[var(--hud-border)]">
          {places.map(({ properties: p, geometry }) => {
            const group = FOOD_GROUP_BY_ID[categoryToFoodGroup(p.category)];
            return (
              <li key={p.id}>
                <button
                  type="button"
                  data-testid="district-food-place"
                  onClick={() => onOpenPlace(p.id, geometry.coordinates)}
                  className={cn(
                    'flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left',
                    'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/5 dark:hover:bg-white/8',
                    FOCUS
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[var(--hud-text)]">
                      {getFoodDisplayName(p, language)}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-[var(--hud-text-muted)]">
                      <span className="truncate">{t(group.labelKey, language)}</span>
                      {p.rating !== null && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
                          <Star size={11} fill="currentColor" aria-hidden="true" />
                          <span className="sr-only">{t('panel.food.rating', language)} </span>
                          {formatNumber(p.rating, language)}
                        </span>
                      )}
                      {p.has_video && (
                        <span className="inline-flex shrink-0 items-center gap-0.5">
                          <Play size={11} fill="currentColor" aria-hidden="true" />
                          {t('panel.food.video', language)}
                        </span>
                      )}
                    </span>
                  </span>
                  <ChevronRight
                    size={16}
                    aria-hidden="true"
                    className="shrink-0 text-[var(--hud-text-muted)]"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

export default memo(DistrictFoodPlaces);
