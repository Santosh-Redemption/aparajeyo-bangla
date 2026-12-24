import {
  FOOD_CATEGORIES,
  type FoodCategory,
  type FoodPinFeature,
} from '@/features/food';
import type { MapCopyKey } from '@/i18n/map';
import type { FoodPinsStatus } from '@/store/useMapStore';

export type FoodGroupId =
  | 'restaurants'
  | 'street_tea'
  | 'sweets'
  | 'cafe_fast'
  | 'other';

export interface FoodGroupDef {
  readonly id: FoodGroupId;
  readonly labelKey: MapCopyKey;
  readonly categories: readonly FoodCategory[];
  /**
   * Primary chip visibility based on live production share in `docs/map-ui-v2/BASELINE.md §5`:
   * - `restaurants`: 74.5% national / 56.5% Dhaka (>= 3% -> primary)
   * - `cafe_fast`: 20.2% national / 32.3% Dhaka (>= 3% -> primary)
   * - `sweets`: 4.1% national / 8.3% Dhaka (>= 3% -> primary)
   * - `street_tea`: 1.2% national / 2.8% Dhaka (< 3% -> under "More")
   * - `other`: 0% -> under "More"
   */
  readonly primary: boolean;
}

export const FOOD_GROUPS: readonly FoodGroupDef[] = [
  {
    id: 'restaurants',
    labelKey: 'food.group.restaurants',
    categories: ['restaurant', 'food_court'],
    primary: true,
  },
  {
    id: 'street_tea',
    labelKey: 'food.group.streetTea',
    categories: ['street_food', 'tea_stall'],
    primary: false,
  },
  {
    id: 'sweets',
    labelKey: 'food.group.sweets',
    categories: ['sweets_bakery', 'dessert'],
    primary: true,
  },
  {
    id: 'cafe_fast',
    labelKey: 'food.group.cafeFast',
    categories: ['cafe', 'fast_food'],
    primary: true,
  },
  {
    id: 'other',
    labelKey: 'food.group.other',
    categories: ['other'],
    primary: false,
  },
] as const;

export const PRIMARY_FOOD_GROUPS: readonly FoodGroupDef[] = FOOD_GROUPS.filter(
  (g) => g.primary
);

export const FOOD_GROUP_BY_ID: Readonly<Record<FoodGroupId, FoodGroupDef>> =
  Object.fromEntries(FOOD_GROUPS.map((g) => [g.id, g])) as Record<
    FoodGroupId,
    FoodGroupDef
  >;

const CATEGORY_TO_GROUP = new Map<FoodCategory, FoodGroupId>();
for (const group of FOOD_GROUPS) {
  for (const cat of group.categories) {
    CATEGORY_TO_GROUP.set(cat, group.id);
  }
}

/** Maps any of the 9 backend `FoodCategory` values to its v2 `FoodGroupId`. */
export function categoryToFoodGroup(category: FoodCategory): FoodGroupId {
  return CATEGORY_TO_GROUP.get(category) ?? 'other';
}

/** Translates a list of v2 `FoodGroupId`s into deduplicated backend `FoodCategory` params. */
export function groupsToCategories(groups: readonly FoodGroupId[]): FoodCategory[] {
  const seen = new Set<FoodCategory>();
  for (const groupId of groups) {
    const def = FOOD_GROUP_BY_ID[groupId];
    if (!def) continue;
    for (const cat of def.categories) {
      seen.add(cat);
    }
  }
  return FOOD_CATEGORIES.filter((cat) => seen.has(cat));
}

/** True when every backend category in `groupId` is currently active. */
export function isGroupSelected(
  groupId: FoodGroupId,
  selectedCategories: readonly FoodCategory[]
): boolean {
  const def = FOOD_GROUP_BY_ID[groupId];
  if (!def || def.categories.length === 0) return false;
  return def.categories.every((cat) => selectedCategories.includes(cat));
}

/** True when some (but not all) backend categories in `groupId` are active. */
export function isGroupPartiallySelected(
  groupId: FoodGroupId,
  selectedCategories: readonly FoodCategory[]
): boolean {
  const def = FOOD_GROUP_BY_ID[groupId];
  if (!def) return false;
  const hitCount = def.categories.filter((cat) =>
    selectedCategories.includes(cat)
  ).length;
  return hitCount > 0 && hitCount < def.categories.length;
}

/**
 * Toggles a food group against the active backend `FoodCategory[]` (OR across groups).
 * Selecting toggles all categories in the group on; clicking an already-selected group removes them.
 */
export function toggleFoodGroupCategories(
  groupId: FoodGroupId,
  selectedCategories: readonly FoodCategory[]
): FoodCategory[] {
  const def = FOOD_GROUP_BY_ID[groupId];
  if (!def) return [...selectedCategories];

  const next = new Set<FoodCategory>(selectedCategories);
  if (isGroupSelected(groupId, selectedCategories)) {
    for (const cat of def.categories) next.delete(cat);
  } else {
    for (const cat of def.categories) next.add(cat);
  }
  return FOOD_CATEGORIES.filter((cat) => next.has(cat));
}

/**
 * Counts active selections that live under "More" (non-primary groups like `street_tea`/`other`
 * or partial single-category selections within a primary group).
 */
export function countMoreFilterSelections(
  selectedCategories: readonly FoodCategory[]
): number {
  let count = 0;
  for (const cat of selectedCategories) {
    const groupId = categoryToFoodGroup(cat);
    const group = FOOD_GROUP_BY_ID[groupId];
    if (!group.primary || !isGroupSelected(groupId, selectedCategories)) {
      count += 1;
    }
  }
  return count;
}

export type FoodStatusSlotKind = 'error' | 'stale' | 'truncated' | 'empty';

/**
 * Resolves the single food filter status message in strict priority order:
 * `error → stale → truncated → empty` (Chunk 10 / SPEC.md §2.6).
 */
export function resolveFoodStatusSlot(
  status: Pick<FoodPinsStatus, 'loading' | 'totalCount' | 'truncated' | 'staleCode' | 'error'>
): FoodStatusSlotKind | null {
  if (status.error) return 'error';
  if (status.staleCode) return 'stale';
  if (status.truncated) return 'truncated';
  if (!status.loading && status.totalCount === 0) return 'empty';
  return null;
}

/** How many places the district card previews. */
export const DISTRICT_FOOD_PREVIEW = 10;

/**
 * The places to show first for a district: rated ones by rating, then those with a video, then the
 * most viewed. `groupId` narrows them to one category.
 */
export function getDistrictFoodPlaces(
  pins: readonly FoodPinFeature[],
  groupId: FoodGroupId | null,
  limit = DISTRICT_FOOD_PREVIEW
): FoodPinFeature[] {
  const matching = groupId
    ? pins.filter((p) => categoryToFoodGroup(p.properties.category) === groupId)
    : [...pins];
  return matching
    .sort(
      (a, b) =>
        (b.properties.rating ?? 0) - (a.properties.rating ?? 0) ||
        Number(b.properties.has_video) - Number(a.properties.has_video) ||
        (b.properties.view_count ?? 0) - (a.properties.view_count ?? 0)
    )
    .slice(0, limit);
}

/** Computes top food groups ranked by pin count for a set of features (used in DistrictPanel). */
export function getTopFoodGroups(
  pins: readonly Pick<FoodPinFeature, 'properties'>[],
  limit = 3
): Array<{ groupId: FoodGroupId; count: number }> {
  const counts = new Map<FoodGroupId, number>();
  for (const pin of pins) {
    const groupId = categoryToFoodGroup(pin.properties.category);
    counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([groupId, count]) => ({ groupId, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}
