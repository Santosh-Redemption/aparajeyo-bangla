'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Home, Search, X } from 'lucide-react';
import type { TravelSearchItem } from '@/features/travel';
import { useMapStore, type MapLens } from '@/store/useMapStore';
import type { Language } from '@/types';
import { useFitDistrictBounds } from '@/components/map/MapContext';
import { getDataStatus } from '@/config/dataStatus';
import { getSearchableNews } from '@/services/dataService';
import { getTravelService } from '@/services/travelClient';
import { track } from '@/lib/analytics';
import { t, type MapCopyKey } from '@/i18n/map';
import {
  SEARCH_MAX_PER_GROUP,
  buildSearchGroups,
  nextActiveIndex,
  searchOptionId,
  type SearchGroupType,
  type SearchResult,
} from '@/lib/searchIndex';
import { cn } from '@/lib/utils';

export interface SearchComboboxV2Props {
  /** Notifies MapHudV2 whether the results popup is open (for Escape priority). */
  onDropdownOpenChange?: (open: boolean) => void;
  /** Lets useMapKeyboard close the results popup on Escape. */
  registerCloseSearch?: (fn: (() => void) | null) => void;
  /** Phones: a short placeholder that fits the narrow field at 360px. */
  compact?: boolean;
}

/** Whole at 360px. The full hint stays in the `search.placeholder.*` copy from 768px up. */
const COMPACT_PLACEHOLDER: Record<MapLens, Record<Language, string>> = {
  map: { en: 'Search districts…', bn: 'জেলা খুঁজুন…' },
  food: { en: 'Search food…', bn: 'খাবার খুঁজুন…' },
  news: { en: 'Search news…', bn: 'খবর খুঁজুন…' },
  travel: { en: 'Search places…', bn: 'জায়গা খুঁজুন…' },
};

const GROUP_LABEL_KEY: Record<SearchGroupType, MapCopyKey> = {
  districts: 'search.group.districts',
  food: 'search.group.food',
  travel: 'search.group.travel',
  news: 'search.group.news',
};

const ANNOUNCE_DELAY_MS = 400;

/**
 * Map UI v2 unified search (Chunk 13 / SPEC.md §2.8): a WAI-ARIA 1.2 combobox with a
 * grouped listbox of districts, loaded food places and news (max 4 per group, ordered by lens).
 * Escape is handled by the page-level useMapKeyboard (menu → search → panel).
 */
export default function SearchComboboxV2({
  onDropdownOpenChange,
  registerCloseSearch,
  compact = false,
}: SearchComboboxV2Props) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const lens = useMapStore((s) => s.lens);
  const foodPins = useMapStore((s) => s.foodPins);
  const foodError = useMapStore((s) => s.foodPinsStatus.error);
  const travelPins = useMapStore((s) => s.travelPins);
  const travelError = useMapStore((s) => s.travelPinsStatus.error);
  const travelAttribution = useMapStore((s) => s.travelPinsStatus.attributionText);
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const selectPlace = useMapStore((s) => s.selectPlace);
  const selectTravelPlace = useMapStore((s) => s.selectTravelPlace);
  const selectStory = useMapStore((s) => s.selectStory);
  const fitDistrictBounds = useFitDistrictBounds();
  const isDark = theme === 'dark';

  const baseId = useId().replace(/:/g, '');
  const listboxId = `map-search-listbox-${baseId}`;

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [announcement, setAnnouncement] = useState('');
  const [remoteTravelSearch, setRemoteTravelSearch] = useState<{
    query: string;
    items: TravelSearchItem[];
    attributionText: string | null;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const newsStatus = getDataStatus('news');
  const foodStatus = getDataStatus('food');
  const travelStatus = getDataStatus('travel');
  const trimmed = query.trim();

  // Live bilingual/Banglish Travel API search (`GET /api/v1/travel/search`)
  useEffect(() => {
    if (!trimmed || trimmed.length < 2 || travelStatus === 'hidden') {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      getTravelService()
        .searchTravelPlaces({
          q: trimmed.slice(0, 100),
          sort: 'relevance',
          limit: SEARCH_MAX_PER_GROUP,
        })
        .then((res) => {
          if (cancelled) return;
          setRemoteTravelSearch({
            query: trimmed,
            items: res.items,
            attributionText: res.attribution_text,
          });
        })
        .catch(() => {
          // Silently fall back to loaded travelPins matching
        });
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, travelStatus]);

  const activeTravelApiItems = useMemo(
    () => (remoteTravelSearch?.query === trimmed ? remoteTravelSearch.items : []),
    [remoteTravelSearch, trimmed]
  );
  const activeTravelAttribution =
    (remoteTravelSearch?.query === trimmed ? remoteTravelSearch.attributionText : null) ??
    travelAttribution ??
    t('food.attributionFallback', language);

  const groups = useMemo(
    () =>
      trimmed
        ? buildSearchGroups({
            query: trimmed,
            lens,
            language,
            foodPins,
            travelPins,
            travelApiItems: activeTravelApiItems,
            news: getSearchableNews(),
            includeFood: foodStatus !== 'hidden',
            includeTravel: travelStatus !== 'hidden',
            includeNews: newsStatus !== 'hidden',
          })
        : [],
    [
      trimmed,
      lens,
      language,
      foodPins,
      travelPins,
      activeTravelApiItems,
      foodStatus,
      travelStatus,
      newsStatus,
    ]
  );

  const flatResults = useMemo(() => groups.flatMap((g) => g.results), [groups]);
  const resultCount = flatResults.length;
  const effectiveActive = activeIndex < resultCount ? activeIndex : -1;
  const activeResult = effectiveActive >= 0 ? flatResults[effectiveActive] : null;

  const isOpen = open && trimmed.length > 0;
  const hasListbox = isOpen && resultCount > 0;
  const showFoodError = Boolean(foodError) && foodStatus !== 'hidden';
  const showTravelError =
    lens === 'travel' && Boolean(travelError) && travelStatus !== 'hidden';

  const placeholderKey: MapCopyKey =
    lens === 'food'
      ? 'search.placeholder.food'
      : lens === 'travel'
        ? 'search.placeholder.travel'
        : lens === 'news'
          ? 'search.placeholder.news'
          : 'search.placeholder.map';

  const closeResults = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  useEffect(() => {
    onDropdownOpenChange?.(isOpen);
  }, [isOpen, onDropdownOpenChange]);

  useEffect(() => {
    if (!registerCloseSearch) return;
    registerCloseSearch(closeResults);
    return () => registerCloseSearch(null);
  }, [registerCloseSearch, closeResults]);

  // Close on outside pointer down
  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closeResults();
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [closeResults]);

  // Polite, debounced result-count announcement
  useEffect(() => {
    const message = !isOpen
      ? ''
      : resultCount === 0
        ? t('search.noResults', language, { query: trimmed })
        : resultCount === 1
          ? t('search.resultsOne', language)
          : t('search.resultsMany', language, { count: resultCount });
    const timer = setTimeout(() => setAnnouncement(message), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isOpen, resultCount, trimmed, language]);

  // Keep the active option visible inside the scrolling popup
  useEffect(() => {
    if (!activeResult) return;
    document.getElementById(searchOptionId(activeResult))?.scrollIntoView({ block: 'nearest' });
  }, [activeResult]);

  const handleSelect = useCallback(
    (result: SearchResult) => {
      track('search_selected', { type: result.type });
      switch (result.type) {
        case 'districts':
          selectDistrict(result.slug, 'search');
          fitDistrictBounds(result.slug);
          break;
        case 'food':
          selectPlace(result.id, 'search', result.coords);
          break;
        case 'travel':
          selectTravelPlace(result.id, 'search', result.coords);
          break;
        case 'news':
          selectStory(result.id, 'search', result.districtSlug);
          fitDistrictBounds(result.districtSlug);
          break;
      }
      setQuery('');
      closeResults();
    },
    [
      selectDistrict,
      selectPlace,
      selectTravelPlace,
      selectStory,
      fitDistrictBounds,
      closeResults,
    ]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!trimmed) return;
        e.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(e.key === 'ArrowDown' ? 0 : resultCount - 1);
          return;
        }
        setActiveIndex(nextActiveIndex(e.key, effectiveActive, resultCount));
        return;
      }
      case 'Home':
      case 'End': {
        if (!hasListbox) return;
        e.preventDefault();
        setActiveIndex(nextActiveIndex(e.key, effectiveActive, resultCount));
        return;
      }
      case 'Enter': {
        if (!hasListbox) return;
        e.preventDefault();
        handleSelect(flatResults[effectiveActive >= 0 ? effectiveActive : 0]);
        return;
      }
      case 'Tab':
        closeResults();
        return;
      default:
        return;
    }
  };

  const groupOffsets = groups.map((_, gi) =>
    groups.slice(0, gi).reduce((sum, g) => sum + g.results.length, 0)
  );

  return (
    <div ref={containerRef} className="relative flex w-full min-w-0 items-center gap-2">
      <Link
        href="/home"
        data-testid="home-island"
        title={t('hud.homeLink', language)}
        aria-label={t('hud.homeLink', language)}
        className={cn(
          'hud-island flex w-11 shrink-0 md:w-10 cursor-pointer items-center justify-center transition-colors duration-[var(--motion-fast)]',
          'hover:text-[var(--map-brand)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
        )}
      >
        <Home size={18} className="stroke-[2.2] md:size-4" />
      </Link>

      <div className="relative min-w-0 flex-1 md:flex-none">
        <div
          data-testid="search-island"
          className="hud-island flex w-full items-center gap-2 px-3 focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-[var(--map-brand)] md:w-[260px] xl:w-[300px]"
        >
          <Search
            size={16}
            aria-hidden="true"
            className={cn('shrink-0 md:size-3.5', isDark ? 'text-slate-400' : 'text-slate-500')}
          />
          <input
            ref={inputRef}
            data-testid="search-input"
            type="text"
            role="combobox"
            aria-label={t('search.inputLabel', language)}
            aria-autocomplete="list"
            aria-expanded={hasListbox}
            aria-controls={listboxId}
            aria-activedescendant={hasListbox && activeResult ? searchOptionId(activeResult) : undefined}
            autoComplete="off"
            enterKeyHint="search"
            spellCheck={false}
            value={query}
            placeholder={compact ? COMPACT_PLACEHOLDER[lens][language] : t(placeholderKey, language)}
            onFocus={(e) => {
              if (e.currentTarget.dataset.suppressSearchOpen) return;
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(-1);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            className={cn(
              'h-11 min-w-0 flex-1 bg-transparent text-base outline-none md:h-[38px] md:text-sm',
              isDark
                ? 'text-slate-100 placeholder:text-slate-400'
                : 'text-slate-900 placeholder:text-slate-500'
            )}
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                closeResults();
                inputRef.current?.focus();
              }}
              className={cn(
                'relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors before:absolute before:-inset-2 before:content-[\'\']',
                isDark
                  ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-500 hover:bg-slate-200 hover:text-slate-900'
              )}
              aria-label={t('search.clear', language)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {isOpen && (
          <div
            data-testid="search-results-dropdown"
            className={cn(
              'custom-scrollbar absolute left-0 right-0 top-full z-50 mt-2 max-h-[min(calc(100dvh-81px),26rem)] overflow-y-auto overscroll-contain rounded-[var(--radius-hud-control)] border shadow-[var(--hud-shadow)] md:w-[340px]',
              isDark
                ? 'border-slate-800 bg-slate-950 text-slate-100'
                : 'border-slate-200 bg-white text-slate-900'
            )}
          >
            {resultCount > 0 ? (
              <div
                role="listbox"
                id={listboxId}
                aria-label={t('search.listLabel', language)}
                className={cn('divide-y', isDark ? 'divide-slate-800/70' : 'divide-slate-100')}
              >
                {groups.map((group, groupIndex) => {
                  const labelId = `${listboxId}-${group.type}-label`;
                  const isSample = group.type === 'news' && newsStatus === 'sample';
                  return (
                    <div
                      key={group.type}
                      role="group"
                      aria-labelledby={labelId}
                      data-testid={`search-group-${group.type}`}
                      className="p-1.5"
                    >
                      <div
                        id={labelId}
                        role="presentation"
                        className={cn(
                          'flex items-center gap-2 px-2.5 pb-1 pt-1.5 text-xs font-semibold',
                          isDark ? 'text-slate-400' : 'text-slate-600'
                        )}
                      >
                        <span>{t(GROUP_LABEL_KEY[group.type], language)}</span>
                        {isSample && (
                          <span
                            className={cn(
                              'rounded-full border px-1.5 py-px text-[10px] font-medium',
                              isDark ? 'border-slate-700 text-slate-400' : 'border-slate-300 text-slate-600'
                            )}
                          >
                            {t('hud.sampleData', language)}
                          </span>
                        )}
                      </div>
                      {group.results.map((result, resultIndex) => {
                        const index = groupOffsets[groupIndex] + resultIndex;
                        const isActive = index === effectiveActive;
                        return (
                          <div
                            key={result.id}
                            id={searchOptionId(result)}
                            role="option"
                            aria-selected={isActive}
                            data-testid={`search-option-${result.type}`}
                            data-result-id={result.id}
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseMove={() => {
                              if (!isActive) setActiveIndex(index);
                            }}
                            onClick={() => handleSelect(result)}
                            className={cn(
                              'flex min-h-11 cursor-pointer flex-col justify-center rounded-lg px-2.5 py-1.5 text-sm',
                              isActive
                                ? isDark
                                  ? 'bg-slate-800 text-white'
                                  : 'bg-slate-100 text-slate-950'
                                : isDark
                                  ? 'text-slate-100'
                                  : 'text-slate-900'
                            )}
                          >
                            <span className="line-clamp-1 font-medium">{result.primary}</span>
                            {result.secondary && (
                              <span
                                className={cn(
                                  'line-clamp-1 text-xs',
                                  isDark ? 'text-slate-400' : 'text-slate-600'
                                )}
                              >
                                {result.secondary}
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {group.type === 'travel' && (
                        <p
                          data-testid="search-travel-attribution"
                          className={cn(
                            'px-2.5 pt-1 pb-0.5 text-[10px] leading-snug',
                            isDark ? 'text-slate-500' : 'text-slate-500'
                          )}
                        >
                          {activeTravelAttribution}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p
                data-testid="search-empty"
                className={cn('px-4 py-3 text-sm', isDark ? 'text-slate-300' : 'text-slate-700')}
              >
                {t('search.noResults', language, { query: trimmed })}
              </p>
            )}
            {showFoodError && (
              <p
                data-testid="search-food-error"
                className={cn(
                  'border-t px-4 py-2.5 text-xs',
                  isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-600'
                )}
              >
                {t('search.foodUnavailable', language)}
              </p>
            )}
            {showTravelError && (
              <p
                data-testid="search-travel-error"
                className={cn(
                  'border-t px-4 py-2.5 text-xs',
                  isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-600'
                )}
              >
                {t('search.travelUnavailable', language)}
              </p>
            )}
          </div>
        )}

        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="search-live-region">
          {announcement}
        </div>
      </div>
    </div>
  );
}
