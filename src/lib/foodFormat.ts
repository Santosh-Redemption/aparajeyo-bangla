import { FOOD_PIN_SORTS, type FoodPinSort } from '@/features/food';

export interface FoodSortMeta {
  label_en: string;
  label_bn: string;
}

export const FOOD_SORT_META: Record<FoodPinSort, FoodSortMeta> = {
  default: { label_en: 'Default', label_bn: 'ডিফল্ট' },
  most_popular: { label_en: 'Most Popular', label_bn: 'জনপ্রিয়' },
  most_viewed: { label_en: 'Most Viewed', label_bn: 'সর্বাধিক দেখা' },
  top_rated: { label_en: 'Top Rated', label_bn: 'শীর্ষ রেটেড' },
};

/** Non-default sort options derived directly from the contract enum. */
export const FOOD_SORT_CHIPS: readonly Exclude<FoodPinSort, 'default'>[] =
  FOOD_PIN_SORTS.filter(
    (sort): sort is Exclude<FoodPinSort, 'default'> => sort !== 'default'
  );

export function isFoodPinSort(value: string): value is FoodPinSort {
  return (FOOD_PIN_SORTS as readonly string[]).includes(value);
}

/**
 * Formats a non-negative view count compactly (e.g. 0 -> "0", 1200 -> "1.2K", 3800000 -> "3.8M").
 */
export function formatCompactCount(count: number): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (safe < 1_000) return String(safe);

  const units: readonly [number, string][] = [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'K'],
  ];

  for (let i = 0; i < units.length; i++) {
    const [threshold, suffix] = units[i];
    if (safe >= threshold) {
      const scaled = Math.round((safe / threshold) * 10) / 10;
      if (scaled >= 1000 && i > 0) {
        const [, nextSuffix] = units[i - 1];
        return `1${nextSuffix}`;
      }
      const formatted = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(1);
      return `${formatted}${suffix}`;
    }
  }

  return String(safe);
}

/** Formats a numeric rating to 1 decimal place (caller checks `rating !== null`). */
export function formatRatingScore(rating: number): string {
  return rating.toFixed(1);
}
