import { getFoodDisplayName, type FoodPinFeature, type FoodSearchItem } from '@/features/food';
import {
  getTravelDisplayName,
  type TravelPinFeature,
  type TravelSearchItem,
} from '@/features/travel';
import { DISTRICT_CODES } from '@/lib/geo/districtCodes';
import type { MapLens } from '@/store/useMapStore';
import type { Language, NewsCluster } from '@/types';

/** Maximum options rendered per search section (SPEC.md §2.8). */
export const SEARCH_MAX_PER_GROUP = 4;
/** Food has one more row, so a server result can show under a full set of loaded pins. */
export const FOOD_SEARCH_MAX_RESULTS = 5;

export type SearchGroupType = 'districts' | 'food' | 'travel' | 'news';

export interface DistrictSearchResult {
  type: 'districts';
  id: string;
  slug: string;
  primary: string;
  secondary: string;
}

export interface FoodSearchResult {
  type: 'food';
  id: string;
  primary: string;
  secondary: string | null;
  coords: [number, number] | null;
}

export interface TravelSearchResult {
  type: 'travel';
  id: string;
  primary: string;
  secondary: string | null;
  coords: [number, number] | null;
}

export interface NewsSearchResult {
  type: 'news';
  id: string;
  districtSlug: string;
  primary: string;
  secondary: string | null;
}

export type SearchResult =
  | DistrictSearchResult
  | FoodSearchResult
  | TravelSearchResult
  | NewsSearchResult;

export interface SearchGroup {
  type: SearchGroupType;
  results: SearchResult[];
}

/**
 * Normalises text for matching: Unicode NFC, strips ZWJ/ZWNJ (and other zero-width
 * joiners), case-folds Latin and collapses whitespace. Bangla is matched on its NFC form.
 */
export function normalizeSearchText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Match score for a candidate (lower is better), or `null` for no match.
 * 0 exact · 1 prefix · 2 word prefix · 3 substring.
 */
export function matchScore(candidate: string, query: string): number | null {
  if (!query || !candidate) return null;
  if (candidate === query) return 0;
  if (candidate.startsWith(query)) return 1;
  if (candidate.split(/[\s\-'’,·]+/).some((w) => w.startsWith(query))) return 2;
  if (candidate.includes(query)) return 3;
  return null;
}

function bestScore(candidates: Array<string | null | undefined>, query: string): number | null {
  let best: number | null = null;
  for (const c of candidates) {
    const s = matchScore(normalizeSearchText(c), query);
    if (s !== null && (best === null || s < best)) best = s;
  }
  return best;
}

function rankAndLimit<T>(scored: Array<{ score: number; label: string; item: T }>, limit: number): T[] {
  return scored
    .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map((s) => s.item);
}

/** Districts match English and Bangla names (and slug) regardless of UI language. */
export function searchDistricts(
  query: string,
  language: Language,
  limit = SEARCH_MAX_PER_GROUP
): DistrictSearchResult[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const scored: Array<{ score: number; label: string; item: DistrictSearchResult }> = [];
  for (const d of DISTRICT_CODES) {
    const score = bestScore([d.nameEn, d.nameBn, d.slug.replace(/_/g, ' ')], q);
    if (score === null) continue;
    const primary = language === 'bn' ? d.nameBn : d.nameEn;
    const secondary = language === 'bn' ? d.nameEn : d.nameBn;
    scored.push({
      score,
      label: d.nameEn,
      item: { type: 'districts', id: d.slug, slug: d.slug, primary, secondary },
    });
  }
  return rankAndLimit(scored, limit);
}

/** Food places match either name against the pins currently loaded on the map. */
export function searchFoodPins(
  pins: readonly FoodPinFeature[],
  query: string,
  language: Language,
  limit = SEARCH_MAX_PER_GROUP
): FoodSearchResult[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const seen = new Set<string>();
  const scored: Array<{ score: number; label: string; item: FoodSearchResult }> = [];
  for (const pin of pins) {
    const p = pin.properties;
    if (!p || seen.has(p.id)) continue;
    const score = bestScore([p.name_en, p.name_bn], q);
    if (score === null) continue;
    seen.add(p.id);
    const primary = getFoodDisplayName(p, language);
    const other = language === 'bn' ? p.name_en : p.name_bn;
    const coords =
      pin.geometry && Array.isArray(pin.geometry.coordinates)
        ? ([pin.geometry.coordinates[0], pin.geometry.coordinates[1]] as [number, number])
        : null;
    scored.push({
      score,
      label: primary,
      item: {
        type: 'food',
        id: p.id,
        primary,
        secondary: other && other !== primary ? other : null,
        coords,
      },
    });
  }
  return rankAndLimit(scored, limit);
}

/**
 * Loaded pins that match come first; the server's results (any district, Banglish too) fill the
 * rest in the server's order. A place shows once.
 */
export function searchFood(
  pins: readonly FoodPinFeature[],
  query: string,
  language: Language,
  apiItems: readonly FoodSearchItem[] = []
): FoodSearchResult[] {
  if (!normalizeSearchText(query)) return [];
  const loaded = searchFoodPins(pins, query, language);
  const seen = new Set(loaded.map((r) => r.id));
  const remote: FoodSearchResult[] = [];
  for (const item of apiItems) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const primary = getFoodDisplayName(item, language);
    const other = language === 'bn' ? item.name_en : item.name_bn;
    remote.push({
      type: 'food',
      id: item.id,
      primary,
      secondary: other && other !== primary ? other : null,
      coords: Array.isArray(item.coordinates)
        ? [item.coordinates[0], item.coordinates[1]]
        : null,
    });
  }
  return [...loaded, ...remote].slice(0, FOOD_SEARCH_MAX_RESULTS);
}

/** Travel destinations match loaded map pins and optional API search items. */
export function searchTravelPins(
  pins: readonly TravelPinFeature[],
  query: string,
  language: Language,
  limit = SEARCH_MAX_PER_GROUP,
  apiItems: readonly TravelSearchItem[] = []
): TravelSearchResult[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const seen = new Set<string>();
  const out: TravelSearchResult[] = [];

  for (const item of apiItems) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const primary = getTravelDisplayName(item, language);
    const other = language === 'bn' ? item.name_en : item.name_bn;
    const coords = Array.isArray(item.coordinates)
      ? ([item.coordinates[0], item.coordinates[1]] as [number, number])
      : null;
    out.push({
      type: 'travel',
      id: item.id,
      primary,
      secondary: other && other !== primary ? other : null,
      coords,
    });
    if (out.length >= limit) return out;
  }

  const scored: Array<{ score: number; label: string; item: TravelSearchResult }> = [];
  for (const pin of pins) {
    const p = pin.properties;
    if (!p || seen.has(p.id)) continue;
    const score = bestScore([p.name_en, p.name_bn], q);
    if (score === null) continue;
    seen.add(p.id);
    const primary = getTravelDisplayName(p, language);
    const other = language === 'bn' ? p.name_en : p.name_bn;
    const coords =
      pin.geometry && Array.isArray(pin.geometry.coordinates)
        ? ([pin.geometry.coordinates[0], pin.geometry.coordinates[1]] as [number, number])
        : null;
    scored.push({
      score,
      label: primary,
      item: {
        type: 'travel',
        id: p.id,
        primary,
        secondary: other && other !== primary ? other : null,
        coords,
      },
    });
  }

  return [...out, ...rankAndLimit(scored, Math.max(0, limit - out.length))];
}

/** News headlines match either language's headline. */
export function searchNews(
  stories: readonly NewsCluster[],
  query: string,
  language: Language,
  limit = SEARCH_MAX_PER_GROUP
): NewsSearchResult[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const scored: Array<{ score: number; label: string; item: NewsSearchResult }> = [];
  for (const n of stories) {
    const score = bestScore([n.headline, n.headlineBn], q);
    if (score === null) continue;
    const district = DISTRICT_CODES.find((d) => d.slug === n.districtCode);
    scored.push({
      score,
      label: n.headline,
      item: {
        type: 'news',
        id: n.id,
        districtSlug: n.districtCode,
        primary: language === 'bn' ? n.headlineBn : n.headline,
        secondary: district ? (language === 'bn' ? district.nameBn : district.nameEn) : null,
      },
    });
  }
  return rankAndLimit(scored, limit);
}

/** Section order follows the active lens (SPEC.md §2.8). */
export function searchGroupOrder(lens: MapLens): SearchGroupType[] {
  switch (lens) {
    case 'food':
      return ['food', 'districts', 'travel', 'news'];
    case 'travel':
      return ['travel', 'districts', 'food', 'news'];
    case 'news':
      return ['news', 'districts', 'food', 'travel'];
    case 'map':
    default:
      return ['districts', 'food', 'travel', 'news'];
  }
}

export interface BuildSearchGroupsInput {
  query: string;
  lens: MapLens;
  language: Language;
  foodPins: readonly FoodPinFeature[];
  foodApiItems?: readonly FoodSearchItem[];
  travelPins?: readonly TravelPinFeature[];
  travelApiItems?: readonly TravelSearchItem[];
  news: readonly NewsCluster[];
  includeFood?: boolean;
  includeTravel?: boolean;
  includeNews?: boolean;
}

/** Builds non-empty, lens-ordered result groups (max 4 per group, 5 for food). */
export function buildSearchGroups({
  query,
  lens,
  language,
  foodPins,
  foodApiItems = [],
  travelPins = [],
  travelApiItems = [],
  news,
  includeFood = true,
  includeTravel = true,
  includeNews = true,
}: BuildSearchGroupsInput): SearchGroup[] {
  const byType: Record<SearchGroupType, SearchResult[]> = {
    districts: searchDistricts(query, language),
    food: includeFood ? searchFood(foodPins, query, language, foodApiItems) : [],
    travel: includeTravel
      ? searchTravelPins(travelPins, query, language, SEARCH_MAX_PER_GROUP, travelApiItems)
      : [],
    news: includeNews ? searchNews(news, query, language) : [],
  };
  return searchGroupOrder(lens)
    .map((type) => ({ type, results: byType[type] }))
    .filter((g) => g.results.length > 0);
}

/** Stable DOM id for an option (used by `aria-activedescendant`). */
export function searchOptionId(result: SearchResult): string {
  const safe = result.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `map-search-opt-${result.type}-${safe}`;
}

/** Next active option index for combobox keys; `-1` means no active option. */
export function nextActiveIndex(
  key: 'ArrowDown' | 'ArrowUp' | 'Home' | 'End',
  current: number,
  count: number
): number {
  if (count <= 0) return -1;
  switch (key) {
    case 'ArrowDown':
      return current < 0 || current >= count - 1 ? 0 : current + 1;
    case 'ArrowUp':
      return current <= 0 ? count - 1 : current - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return current;
  }
}
