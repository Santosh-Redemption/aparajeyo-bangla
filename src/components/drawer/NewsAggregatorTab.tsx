'use client';

import React, { useState, useMemo, useRef } from 'react';
import {
  Check,
  ChevronDown,
  ExternalLink,
  Clock,
  Newspaper,
  ChevronRight,
  X,
} from 'lucide-react';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  getNewsTimeWindow,
  getTodayBstDate,
  isEpochInNewsWindow,
  type NewsCategory as ContractNewsCategory,
  type NewsPinFeature,
  type NewsTimeWindow,
} from '@/features/news';
import { resolveNewsCategory } from '@/components/map/newsIcons';
import { DISTRICT_OFFICE_NAMES_BN } from '@/lib/districtOfficeCoords';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { useMapStore } from '@/store/useMapStore';
import {
  formatNumber,
  formatRelativeTime,
  latinCaps,
  newsCategoryLabel,
  t,
} from '@/i18n/map';
import {
  NewsCategoryIcon,
  legacyCategoryToNewsCategory,
} from '@/components/news/NewsCategoryIcon';
import { Popover } from '@/components/hud/primitives';
import { formatStoryTime } from '@/components/map/banglaTime';
import { cn } from '@/lib/utils';
import { NewsDatePicker } from './NewsDatePicker';
import type { NewsCluster, Language, NewsCategory } from '@/types';

interface NewsAggregatorTabProps {
  news: NewsCluster[];
  language: Language;
  districtPcode?: string | null;
}

const CATEGORIES: readonly NewsCategory[] = [
  'All',
  'Disaster',
  'Infrastructure',
  'Politics',
  'Economy',
  'Crime',
  'Local',
];

interface CategoryOption<Id extends string> {
  id: Id;
  label: string;
  iconCategory?: ContractNewsCategory;
  count: number;
}

/** One-row category filter: a trigger naming the active category, its list, and a reset button. */
function NewsCategoryFilter<Id extends string>({
  options,
  value,
  resetId,
  language,
  onChange,
}: {
  options: CategoryOption<Id>[];
  value: Id;
  /** The "All" option: always first in the list, and what the reset button selects. */
  resetId: Id;
  language: Language;
  onChange: (id: Id) => void;
}) {
  const [open, setOpen] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const isBn = language === 'bn';
  const active = options.find((o) => o.id === value) ?? options[0];
  // "All", then categories with news, then empty ones (the sort is stable)
  const rank = (o: CategoryOption<Id>) => (o.id === resetId ? 0 : o.count > 0 ? 1 : 2);
  const sorted = [...options].sort((a, b) => rank(a) - rank(b));

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')
    );
    const current = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      e.key === 'ArrowDown'
        ? Math.min(current + 1, last)
        : e.key === 'ArrowUp'
          ? Math.max(current - 1, 0)
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    items[next].focus();
  };

  const icon = (iconCategory: ContractNewsCategory) => (
    <NewsCategoryIcon
      category={iconCategory}
      size={14}
      className="shrink-0 text-[var(--hud-text)]"
    />
  );

  return (
    <div ref={rowRef} data-testid="news-category-filter" className="flex min-w-0 items-center gap-1">
      <Popover
        open={open}
        onOpenChange={setOpen}
        align="start"
        aria-label={isBn ? 'সংবাদের বিভাগ' : 'News category'}
        className="w-[248px] !bg-white p-1 !backdrop-blur-none dark:!bg-slate-900"
        trigger={(triggerProps) => (
          <button
            {...triggerProps}
            type="button"
            data-testid="news-category-trigger"
            className={cn(
              'inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border border-[var(--hud-border)] px-3 text-[13px] whitespace-nowrap lg:min-h-9',
              'cursor-pointer text-[var(--hud-text)] transition-colors duration-[var(--motion-fast)] select-none',
              'hover:bg-slate-900/5 dark:hover:bg-white/8',
              'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <span className="shrink-0 text-[var(--hud-text-muted)]">{isBn ? 'বিভাগ:' : 'Category:'}</span>
            {active.iconCategory && icon(active.iconCategory)}
            <span className="min-w-0 truncate font-semibold tabular-nums">
              {active.label} ({formatNumber(active.count, language)})
            </span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={cn(
                'shrink-0 text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)]',
                open && 'rotate-180'
              )}
            />
          </button>
        )}
      >
        <div
          role="listbox"
          aria-label={isBn ? 'সংবাদের বিভাগ' : 'News category'}
          data-testid="news-category-list"
          onKeyDown={handleListKeyDown}
        >
          {sorted.map((option) => {
            const selected = option.id === active.id;
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={selected}
                // Only the selected option is a tab stop, so the popover focuses it on open
                tabIndex={selected ? 0 : -1}
                data-testid={`news-category-option-${option.id}`}
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
                className={cn(
                  'flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-[13px] lg:min-h-9',
                  'transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 dark:hover:bg-white/10',
                  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--map-brand)]',
                  option.count > 0 || option.id === resetId
                    ? 'font-medium text-[var(--hud-text)]'
                    : 'text-[var(--hud-text-muted)]',
                  selected && 'bg-slate-900/6 font-semibold dark:bg-white/10'
                )}
              >
                {option.iconCategory && icon(option.iconCategory)}
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                <span className="text-xs tabular-nums">
                  {formatNumber(option.count, language)}
                </span>
                <Check
                  size={14}
                  aria-hidden="true"
                  className={cn('shrink-0', !selected && 'invisible')}
                />
              </button>
            );
          })}
        </div>
      </Popover>

      {active.id !== resetId && (
        <button
          type="button"
          data-testid="news-category-reset"
          aria-label={isBn ? 'সব বিভাগ দেখান' : 'Show all categories'}
          onClick={() => {
            onChange(resetId);
            // This button unmounts, so keep keyboard focus in the row
            rowRef.current?.querySelector('button')?.focus();
          }}
          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--hud-text-muted)] transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] lg:h-9 lg:w-9 dark:hover:bg-white/10"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export interface FilterDistrictLiveNewsParams {
  features: NewsPinFeature[];
  targetPcode: string | null;
  timeWindow: NewsTimeWindow | null;
  colocatedIds: string[] | null;
  travelOnly: boolean;
}

export function filterDistrictLiveNews({
  features,
  targetPcode,
  timeWindow,
  colocatedIds,
  travelOnly,
}: FilterDistrictLiveNewsParams): NewsPinFeature[] {
  const target = targetPcode ? targetPcode.toUpperCase() : null;
  const colocatedSet = colocatedIds ? new Set(colocatedIds) : null;

  return features.filter((f) => {
    const props = f.properties;
    if ((props.location_precision as string) === 'National') return false;

    const districtId =
      typeof props.district_id === 'string' ? props.district_id.toUpperCase() : null;
    if (!districtId) return false;

    if (colocatedSet !== null) {
      const featureId = f.id !== undefined && f.id !== null ? String(f.id) : '';
      const propId = props.id !== undefined && props.id !== null ? String(props.id) : '';
      if (
        (!featureId || !colocatedSet.has(featureId)) &&
        (!propId || !colocatedSet.has(propId))
      ) {
        return false;
      }
      if (target && districtId !== target) return false;
    } else if (!target || districtId !== target) {
      return false;
    }

    if (travelOnly) {
      return Boolean(props.is_travel_alert);
    }

    if (timeWindow && !isEpochInNewsWindow(props.event_time_epoch, timeWindow)) {
      return false;
    }

    return true;
  });
}

export function normalizeNewsCategoryCounts(
  features: readonly NewsPinFeature[]
): Record<ContractNewsCategory, number> {
  const counts = Object.fromEntries(
    NEWS_CATEGORIES.map((cat) => [cat, 0])
  ) as Record<ContractNewsCategory, number>;
  for (const f of features) {
    const resolved = resolveNewsCategory(f.properties.category);
    counts[resolved] = (counts[resolved] ?? 0) + 1;
  }
  return counts;
}

export function filterNewsByNormalizedCategory(
  features: readonly NewsPinFeature[],
  selectedCategory: ContractNewsCategory | 'all'
): NewsPinFeature[] {
  if (selectedCategory === 'all') return [...features];
  return features.filter(
    (f) => resolveNewsCategory(f.properties.category) === selectedCategory
  );
}

function mergeUniqueNewsFeatures(
  primary: NewsPinFeature[],
  overrides: NewsPinFeature[]
): NewsPinFeature[] {
  const byId = new Map<string, NewsPinFeature>();
  for (const f of primary) {
    const key = String(f.id ?? f.properties.id ?? '');
    if (key) byId.set(key, f);
  }
  for (const f of overrides) {
    const key = String(f.id ?? f.properties.id ?? '');
    if (key) byId.set(key, f);
  }
  return Array.from(byId.values());
}

export function formatColocatedBannerText(
  count: number,
  language: Language,
  scopeLabel?: string | null
): string {
  const formattedCount = formatNumber(count, language);
  const isBn = language === 'bn';
  if (scopeLabel) {
    return isBn
      ? `${scopeLabel} · ${formattedCount}টি সংবাদ`
      : `${scopeLabel} · ${formattedCount} ${count === 1 ? 'story' : 'stories'}`;
  }
  return isBn
    ? `এই স্থানের ${formattedCount}টি সংবাদ`
    : `Showing ${formattedCount} ${count === 1 ? 'story' : 'stories'} at this location`;
}

export function buildNewsColocatedScopeKey(
  effectivePcode: string | null,
  category: ContractNewsCategory | 'all',
  filterIds: readonly string[] | null
): string {
  return `${effectivePcode ?? ''}:${category}:${filterIds ? filterIds.join(',') : ''}`;
}

export function resolveEffectiveNewsCategory(
  isColocated: boolean,
  colocatedCategory: ContractNewsCategory | 'all',
  localCategory: ContractNewsCategory | 'all'
): ContractNewsCategory | 'all' {
  return isColocated ? colocatedCategory : localCategory;
}

function deriveColocatedBannerLabel({
  effectivePcode,
  scopeKind,
  selectedCategory,
  language,
  fallbackLabel,
}: {
  effectivePcode: string | null;
  scopeKind: 'dc_office' | 'mini_orbit' | 'street_stack' | null;
  selectedCategory: ContractNewsCategory | 'all';
  language: Language;
  fallbackLabel: string | null;
}): string | null {
  const isBn = language === 'bn';
  const slug = effectivePcode ? districtPcodeToSlug(effectivePcode) : null;
  const districtName =
    slug && Object.prototype.hasOwnProperty.call(DISTRICT_OFFICE_NAMES_BN, slug)
      ? isBn
        ? DISTRICT_OFFICE_NAMES_BN[slug].bn
        : DISTRICT_OFFICE_NAMES_BN[slug].en
      : '';
  const catLabel =
    selectedCategory !== 'all'
      ? (() => {
          const meta = NEWS_CATEGORY_STYLE[selectedCategory] ?? NEWS_CATEGORY_STYLE.other;
          return isBn ? meta.label_bn : meta.label_en;
        })()
      : null;

  if (scopeKind === 'dc_office') {
    const prefix = isBn ? 'জেলা প্রশাসকের কার্যালয়' : 'DC Office';
    return [prefix, districtName, catLabel].filter(Boolean).join(' · ');
  }

  if (scopeKind === 'mini_orbit' || scopeKind === 'street_stack') {
    const joined = [districtName, catLabel].filter(Boolean).join(' · ');
    return joined || null;
  }

  if (catLabel) {
    return [districtName, catLabel].filter(Boolean).join(' · ');
  }

  return fallbackLabel;
}

function LiveNewsDistrictView({
  features,
  language,
  isDark,
  onSelectPin,
  isColocated,
  effectivePcode,
  colocatedScopeKind,
  colocatedLabel,
  colocatedCategory = 'all',
  onCategoryChange,
  onClearColocated,
}: {
  features: NewsPinFeature[];
  language: Language;
  isDark: boolean;
  onSelectPin: (feature: NewsPinFeature) => void;
  isColocated: boolean;
  effectivePcode: string | null;
  colocatedScopeKind: 'dc_office' | 'mini_orbit' | 'street_stack' | null;
  colocatedLabel?: string | null;
  colocatedCategory?: ContractNewsCategory | 'all';
  onCategoryChange?: (next: ContractNewsCategory | 'all') => void;
  onClearColocated?: () => void;
}) {
  const [localCategory, setLocalCategory] = useState<ContractNewsCategory | 'all'>('all');
  const selectedCategory = resolveEffectiveNewsCategory(
    isColocated,
    colocatedCategory,
    localCategory
  );
  const isBn = language === 'bn';

  const options = useMemo<CategoryOption<ContractNewsCategory | 'all'>[]>(() => {
    const counts = normalizeNewsCategoryCounts(features);
    return [
      { id: 'all', label: isBn ? 'সব' : 'All', count: features.length },
      ...NEWS_CATEGORIES.map((cat) => ({
        id: cat,
        label: isBn ? NEWS_CATEGORY_STYLE[cat].label_bn : NEWS_CATEGORY_STYLE[cat].label_en,
        iconCategory: cat,
        count: counts[cat] ?? 0,
      })),
    ];
  }, [features, isBn]);

  const filtered = useMemo(() => {
    const list = filterNewsByNormalizedCategory(features, selectedCategory);
    return [...list].sort(
      (a, b) => b.properties.event_time_epoch - a.properties.event_time_epoch
    );
  }, [features, selectedCategory]);

  const activeBannerLabel = useMemo(
    () =>
      deriveColocatedBannerLabel({
        effectivePcode,
        scopeKind: colocatedScopeKind,
        selectedCategory,
        language,
        fallbackLabel: colocatedLabel ?? null,
      }),
    [effectivePcode, colocatedScopeKind, selectedCategory, language, colocatedLabel]
  );

  const handleCategoryChange = (next: ContractNewsCategory | 'all') => {
    if (isColocated) {
      onCategoryChange?.(next);
      return;
    }
    setLocalCategory(next);
  };

  // An empty list says why, and offers the one control that would change it
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const setNewsDate = useMapStore((s) => s.setNewsDate);
  const setNewsScrubberMinute = useMapStore((s) => s.setNewsScrubberMinute);
  const today = getTodayBstDate();
  const slug = effectivePcode ? districtPcodeToSlug(effectivePcode) : null;
  const district = slug ? DISTRICT_OFFICE_NAMES_BN[slug]?.[language] : undefined;
  const emptyWhen =
    newsScrubberMinute !== null
      ? {
          messageKey: 'news.districtEmptyTime' as const,
          labelKey: 'news.seeAllDay' as const,
          run: () => setNewsScrubberMinute(null),
        }
      : newsDate !== today
        ? {
            messageKey: 'news.districtEmptyDay' as const,
            labelKey: 'news.seeToday' as const,
            run: () => setNewsDate(today),
          }
        : {
            messageKey: 'news.districtEmptyToday' as const,
            labelKey: 'news.seeDayBefore' as const,
            run: () =>
              setNewsDate(new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)),
          };
  // Stories are there, but the chosen topic hides them
  const emptyAction =
    features.length > 0
      ? { labelKey: 'news.seeAllTopics' as const, run: () => handleCategoryChange('all') }
      : emptyWhen;
  const emptyMessage =
    features.length > 0
      ? t('news.emptyBody', language)
      : district
        ? t(emptyWhen.messageKey, language, { district })
        : t('news.emptyTitle', language);

  return (
    <div className="space-y-3 pb-4">
      {isColocated && onClearColocated && (
        <div
          data-testid="news-colocated-banner"
          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--hud-border)] bg-slate-900/[0.04] px-3 py-2 text-xs text-[var(--hud-text)] dark:bg-white/[0.05]"
        >
          <span className="min-w-0 truncate font-medium tabular-nums">
            {formatColocatedBannerText(filtered.length, language, activeBannerLabel)}
          </span>
          <button
            type="button"
            data-testid="news-colocated-show-all"
            onClick={onClearColocated}
            className="shrink-0 cursor-pointer rounded px-2 py-1 text-xs font-semibold text-[var(--hud-text)] underline underline-offset-2 transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/6 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] dark:hover:bg-white/10"
          >
            {isBn ? 'সব দেখান' : 'Show all'}
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <NewsCategoryFilter
          options={options}
          value={selectedCategory}
          resetId="all"
          language={language}
          onChange={handleCategoryChange}
        />
        <NewsDatePicker language={language} />
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-400">
            <Newspaper className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 max-w-[260px]">
            {emptyMessage}
          </p>
          <button
            type="button"
            data-testid="news-empty-action"
            onClick={emptyAction.run}
            className="inline-flex min-h-11 items-center rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] px-4 text-sm font-semibold text-[var(--hud-text)] cursor-pointer hover:bg-slate-900/5 dark:hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          >
            {t(emptyAction.labelKey, language)}
          </button>
        </div>
      ) : (
        <div
          className={cn(
            'divide-y divide-[var(--hud-border)] border-y border-[var(--hud-border)]',
            isDark ? 'bg-transparent' : 'bg-transparent'
          )}
        >
          {filtered.map((feature) => {
            const props = feature.properties;
            const resolvedCategory = resolveNewsCategory(props.category);
            const catMeta = NEWS_CATEGORY_STYLE[resolvedCategory] ?? NEWS_CATEGORY_STYLE.other;
            const precMeta =
              NEWS_LOCATION_PRECISION_META[props.location_precision] ??
              NEWS_LOCATION_PRECISION_META.Exact;
            return (
              <button
                key={feature.id}
                type="button"
                onClick={() => onSelectPin(feature)}
                className={cn(
                  'w-full text-left py-3.5 px-1 transition-colors duration-[var(--motion-fast)] space-y-1.5 cursor-pointer group',
                  'hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--hud-text-muted)]">
                      <NewsCategoryIcon
                        category={props.category}
                        size={13}
                        className="shrink-0 text-[var(--hud-text)]"
                      />
                      <span
                        className={cn(
                          'font-bold text-[var(--hud-text)]',
                          latinCaps(language, 'tracking-wider')
                        )}
                      >
                        {isBn ? catMeta.label_bn : catMeta.label_en}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{isBn ? precMeta.label_bn : precMeta.label_en}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {formatStoryTime(props.event_time, language)}
                      </span>
                      {props.is_travel_alert && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#b43222] dark:text-[#f87171]">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-[#b43222] dark:bg-[#f87171]"
                          />
                          {isBn ? 'সতর্কতা' : 'Alert'}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-bold text-[var(--hud-text)] leading-snug">
                      {isBn
                        ? props.headline_bn || props.headline_en
                        : props.headline_en || props.headline_bn}
                    </h3>

                    <div className="pt-0.5 text-[11px] font-semibold text-[var(--hud-text-muted)] group-hover:text-[var(--hud-text)] inline-flex items-center gap-0.5 transition-colors duration-[var(--motion-fast)]">
                      <span>{isBn ? 'বিস্তারিত' : 'Open briefing'}</span>
                      <ChevronRight size={13} aria-hidden="true" />
                    </div>
                  </div>

                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NewsAggregatorTab({ news, language, districtPcode }: NewsAggregatorTabProps) {
  const activeCategory = useMapStore((s) => s.activeNewsCategory);
  const setActiveCategory = useMapStore((s) => s.setActiveNewsCategory);
  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const travelNewsAlertsSlice = useMapStore((s) => s.travelNewsAlertsSlice);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsColocatedFilterIds = useMapStore((s) => s.newsColocatedFilterIds);
  const newsColocatedTravelOnly = useMapStore((s) => s.newsColocatedTravelOnly);
  const newsColocatedCategory = useMapStore((s) => s.newsColocatedCategory);
  const newsColocatedLabel = useMapStore((s) => s.newsColocatedLabel);
  const newsColocatedScopeKind = useMapStore((s) => s.newsColocatedScopeKind);
  const setNewsColocatedCategory = useMapStore((s) => s.setNewsColocatedCategory);
  const clearNewsColocatedFilter = useMapStore((s) => s.clearNewsColocatedFilter);
  const storeDistrictPcode = useMapStore((s) => s.selectedDistrictPcode);
  const openNewsPin = useMapStore((s) => s.openNewsPin);
  const openCoRenderedTravelAlertPin = useMapStore(
    (s) => s.openCoRenderedTravelAlertPin
  );
  const theme = useMapStore((s) => s.theme);
  const isDark = theme === 'dark';

  const [selectedOutlet, setSelectedOutlet] = useState<string>('All');

  const effectivePcode = districtPcode ?? storeDistrictPcode;

  const liveDistrictFeatures = useMemo(() => {
    const hasColocatedScope = newsColocatedFilterIds !== null;
    if (!effectivePcode && !hasColocatedScope) return null;

    if (newsColocatedTravelOnly) {
      if (!travelNewsAlertsSlice && !newsDaySlice) return null;
      const pool = mergeUniqueNewsFeatures(
        travelNewsAlertsSlice?.features ?? [],
        newsDaySlice?.features ?? []
      );
      return filterDistrictLiveNews({
        features: pool,
        targetPcode: effectivePcode ?? null,
        timeWindow: null,
        colocatedIds: newsColocatedFilterIds,
        travelOnly: true,
      });
    }

    if (!newsDaySlice) return null;
    const timeWindow = getNewsTimeWindow(newsDate, newsScrubberMinute);
    return filterDistrictLiveNews({
      features: newsDaySlice.features,
      targetPcode: effectivePcode ?? null,
      timeWindow,
      colocatedIds: newsColocatedFilterIds,
      travelOnly: false,
    });
  }, [
    newsDaySlice,
    travelNewsAlertsSlice,
    effectivePcode,
    newsDate,
    newsScrubberMinute,
    newsColocatedFilterIds,
    newsColocatedTravelOnly,
  ]);

  // Legacy fallback computations (used when NEXT_PUBLIC_NEWS_API_BASE_URL is unset)
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: news.length };
    for (const item of news) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [news]);

  const availableOutlets = useMemo(() => {
    const map = new Map<string, { name: string; nameBn: string; color: string }>();
    for (const cluster of news) {
      for (const outlet of cluster.outlets) {
        if (!map.has(outlet.name)) {
          map.set(outlet.name, {
            name: outlet.name,
            nameBn: outlet.nameBn,
            color: outlet.logoColor,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [news]);

  const filtered = useMemo(() => {
    return news.filter((cluster) => {
      const matchesCategory =
        activeCategory === 'All' || cluster.category === activeCategory;
      const matchesOutlet =
        selectedOutlet === 'All' ||
        cluster.outlets.some((o) => o.name === selectedOutlet);
      return matchesCategory && matchesOutlet;
    });
  }, [news, activeCategory, selectedOutlet]);

  if (liveDistrictFeatures !== null) {
    const colocatedScopeKey = buildNewsColocatedScopeKey(
      effectivePcode ?? null,
      'all',
      newsColocatedFilterIds
    );
    return (
      <LiveNewsDistrictView
        key={colocatedScopeKey}
        features={liveDistrictFeatures}
        language={language}
        isDark={isDark}
        colocatedCategory={newsColocatedCategory}
        isColocated={newsColocatedFilterIds !== null}
        effectivePcode={effectivePcode ?? null}
        colocatedScopeKind={newsColocatedScopeKind}
        colocatedLabel={newsColocatedLabel}
        onCategoryChange={setNewsColocatedCategory}
        onClearColocated={clearNewsColocatedFilter}
        onSelectPin={(feature) =>
          newsColocatedTravelOnly
            ? openCoRenderedTravelAlertPin(feature.id, feature.geometry.coordinates)
            : openNewsPin(feature.id, feature.geometry.coordinates)
        }
      />
    );
  }

  return (
    <div className="space-y-3 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <NewsCategoryFilter
          options={CATEGORIES.map((cat) => ({
            id: cat,
            label: newsCategoryLabel(cat, language),
            iconCategory: cat === 'All' ? undefined : legacyCategoryToNewsCategory(cat),
            count: categoryCounts[cat] || 0,
          }))}
          value={activeCategory}
          resetId="All"
          language={language}
          onChange={setActiveCategory}
        />
        <NewsDatePicker language={language} />

        {availableOutlets.length > 1 && (
          <select
            aria-label={t('news.filterOutlet', language).replace(/:$/, '')}
            value={selectedOutlet}
            onChange={(e) => setSelectedOutlet(e.target.value)}
            className={cn(
              'min-h-11 min-w-0 max-w-full rounded-lg border px-2.5 text-xs font-medium cursor-pointer transition-colors lg:min-h-9',
              'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
              isDark
                ? 'bg-slate-900 border-slate-800 text-slate-200 hover:border-slate-700'
                : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300'
            )}
          >
            <option value="All">
              {t('news.allOutlets', language)}
            </option>
            {availableOutlets.map((outlet) => (
              <option key={outlet.name} value={outlet.name}>
                {language === 'bn' ? outlet.nameBn : outlet.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Clustered News Cards */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-400">
            <Newspaper className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('news.emptyTitle', language)}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-[240px]">
              {t('news.emptyBody', language)}
            </p>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[var(--hud-border)] border-y border-[var(--hud-border)]">
          {filtered.map((cluster) => (
            <div
              key={cluster.id}
              className="py-3.5 px-1 space-y-2 transition-colors duration-[var(--motion-fast)] hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]"
            >
              {/* Broadsheet Dateline Kicker */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--hud-text-muted)]">
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 font-bold text-[var(--hud-text)]',
                    latinCaps(language, 'tracking-wider')
                  )}
                >
                  <NewsCategoryIcon
                    category={legacyCategoryToNewsCategory(cluster.category)}
                    size={13}
                    className="shrink-0 text-[var(--hud-text)]"
                  />
                  {newsCategoryLabel(cluster.category, language)}
                </span>
                <span className="flex items-center gap-1 tabular-nums">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formatRelativeTime(cluster.timestamp, language)}
                </span>
              </div>

              {/* Headline */}
              <h3 className="text-sm font-bold text-[var(--hud-text)] leading-snug">
                {language === 'bn' ? cluster.headlineBn : cluster.headline}
              </h3>

              {/* Summary */}
              <p className="text-xs text-[var(--hud-text-muted)] line-clamp-3 leading-relaxed">
                {language === 'bn' ? cluster.summaryBn : cluster.summary}
              </p>

              {/* Coverage Summary Pill */}
              <div className="flex items-center justify-between pt-0.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-[var(--hud-border)] text-[var(--hud-text-muted)] tabular-nums">
                  <Newspaper className="h-3 w-3" aria-hidden="true" />
                  {t(
                    cluster.outlets.length === 1
                      ? 'news.coveredByOne'
                      : 'news.coveredByMany',
                    language,
                    { n: cluster.outlets.length }
                  )}
                </span>
                {cluster.outlets[0]?.url && (
                  <a
                    href={cluster.outlets[0].url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--hud-text)] underline-offset-2 hover:underline"
                  >
                    <span>{t('news.readOutlets', language)}</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>

              {/* Attribution-First Outlet Outbound Links */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {cluster.outlets.map((outlet) => (
                  <a
                    key={outlet.name}
                    href={outlet.url || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors duration-[var(--motion-fast)] select-none cursor-pointer',
                      isDark
                        ? 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400 hover:text-slate-950'
                    )}
                    title={t('news.outletTitle', language, {
                      outlet: language === 'bn' ? outlet.nameBn : outlet.name,
                    })}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: outlet.logoColor }}
                    />
                    <span>{language === 'bn' ? outlet.nameBn : outlet.name}</span>
                    <ExternalLink className="h-2.5 w-2.5 opacity-50 shrink-0" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
