'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  ExternalLink,
  MapPin,
  Newspaper,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import {
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  OUTLET_SCOPE_META,
  getCorroborationMeta,
  type ArticleSource,
  type CoverageBreakdown,
  type EventTimeConfidence,
  type NewsPinDetail,
} from '@/features/news';
import { getNewsService, getPortalClusterUrl, isNewsApiError } from '@/services/newsClient';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { serializeV2UrlSearch } from '@/lib/mapUrlState';
import { renderSummaryWithCitations, safeHttpUrl } from '@/lib/newsCitations';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { formatNumber, latinCaps, reportedByLabel, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { formatStoryTime } from '@/components/map/banglaTime';
import { cn } from '@/lib/utils';
import type { Language } from '@/types';
import {
  DRAWER_HEADER_ACTIONS_CLASS,
  drawerCloseButtonClass,
  drawerHeaderClass,
} from './drawerShell';

export function stripStoryQueryParams(href: string): string | null {
  const url = new URL(href);
  const hadStory = url.searchParams.has('story');
  const hadPin = url.searchParams.has('pin');
  if (!hadStory && !hadPin) return null;
  url.searchParams.delete('story');
  url.searchParams.delete('pin');
  const nextSearch = url.searchParams.toString();
  return nextSearch
    ? `${url.pathname}?${nextSearch}${url.hash}`
    : `${url.pathname}${url.hash}`;
}

export function shouldFlyToNewsDetailCoords(
  detail: Pick<NewsPinDetail, 'coordinates' | 'location_precision'>
): boolean {
  return detail.location_precision !== 'National' && detail.coordinates !== null;
}

export function normalizeCorroborationScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function formatCompactOutletCount(
  sources: readonly { outlet_id: string }[],
  language: Language
): string {
  const count = new Set(sources.map((s) => s.outlet_id)).size;
  if (language === 'bn') {
    return `${formatNumber(count, 'bn')} সূত্র`;
  }
  return `${count} ${count === 1 ? 'outlet' : 'outlets'}`;
}

export function formatCoverageSummary(
  breakdown: CoverageBreakdown,
  language: Language
): string {
  const isBangla = language === 'bn';
  const parts: string[] = [];
  if (breakdown.international_count > 0) {
    const label = isBangla
      ? OUTLET_SCOPE_META.international.short_bn
      : OUTLET_SCOPE_META.international.short_en;
    parts.push(`${label}: ${formatNumber(breakdown.international_count, language)}`);
  }
  if (breakdown.national_count > 0) {
    const label = isBangla
      ? OUTLET_SCOPE_META.national.short_bn
      : OUTLET_SCOPE_META.national.short_en;
    parts.push(`${label}: ${formatNumber(breakdown.national_count, language)}`);
  }
  if (breakdown.local_count > 0) {
    const label = isBangla
      ? OUTLET_SCOPE_META.local.short_bn
      : OUTLET_SCOPE_META.local.short_en;
    parts.push(`${label}: ${formatNumber(breakdown.local_count, language)}`);
  }
  parts.push(
    `${formatNumber(breakdown.unique_original_count, language)} ${isBangla ? 'মূল' : 'original'}`
  );
  if (breakdown.syndicated_duplicate_count > 0) {
    parts.push(
      `+${formatNumber(breakdown.syndicated_duplicate_count, language)} ${isBangla ? 'সিন্ডিকেটেড' : 'syndicated'}`
    );
  }
  return parts.join(' · ');
}

export function getEventTimeConfidenceMeta(
  confidence: EventTimeConfidence,
  language: Language
): { label: string; hint: string; isUncertain: boolean } {
  const isBangla = language === 'bn';
  if (confidence === 'high') {
    return {
      label: isBangla ? 'উচ্চ' : 'High',
      hint: isBangla
        ? 'প্রতিবেদনে ঘটনার নির্দিষ্ট সময় উল্লেখ রয়েছে।'
        : 'Event time stated in source reporting.',
      isUncertain: false,
    };
  }
  if (confidence === 'medium') {
    return {
      label: isBangla ? 'মাঝারি' : 'Medium',
      hint: isBangla
        ? 'প্রতিবেদনে আনুমানিক সময়ের উল্লেখ রয়েছে।'
        : 'Approximate event time mentioned in reporting.',
      isUncertain: true,
    };
  }
  return {
    label: isBangla ? 'আনুমানিক' : 'Fallback',
    hint: isBangla
      ? 'ঘটনার নির্দিষ্ট সময় না থাকায় প্রকাশের সময় দেখানো হয়েছে।'
      : 'Exact event time not stated; using publish time.',
    isUncertain: true,
  };
}

export function buildNewsPinShareUrl(
  origin: string,
  params: {
    pinId: string;
    lens: 'news' | 'travel';
    date: string;
    timeMinute: number | null;
    districtId: string | null;
  }
): string {
  const districtSlug = params.districtId
    ? districtPcodeToSlug(params.districtId)
    : null;
  const search = serializeV2UrlSearch(
    {
      lens: params.lens,
      selection: { kind: 'story', id: params.pinId },
      panel: { open: false, section: 'news' },
      selectedDistrictCode: districtSlug,
      foodCategories: [],
      foodHasVideoOnly: false,
      foodDistrictPcode: null,
      selectedNewsPinId: params.pinId,
      newsDate: params.date,
      newsScrubberMinute: params.timeMinute,
    },
    ''
  );
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/${search}`;
}

function stripPinQueryParam() {
  if (typeof window === 'undefined') return;
  const next = stripStoryQueryParams(window.location.href);
  if (next !== null) {
    window.history.replaceState(window.history.state, '', next);
  }
}

interface DetailErrorState {
  kind: 'not_found' | 'retryable' | 'unconfigured' | 'generic';
  code: string;
  message: string;
}

export interface NewsPinDrawerProps {
  headingId?: string;
  onRequestClose?: () => void;
}

export function NewsPinDrawer({
  headingId = 'map-panel-heading',
  onRequestClose,
}: NewsPinDrawerProps = {}) {
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const closeNewsPin = useMapStore((s) => s.closeNewsPin);
  const setNewsFlyToCoordinates = useMapStore((s) => s.setNewsFlyToCoordinates);
  const newsNationalClusters = useMapStore((s) => s.newsNationalClusters);
  const lens = useMapStore((s) => s.lens);
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const isOpen = selectedNewsPinId !== null;

  // Ensure heading receives focus when NewsPinDrawer finishes lazy-mounting
  useEffect(() => {
    if (!selectedNewsPinId) return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(headingId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [headingId, selectedNewsPinId]);

  const [fetchState, setFetchState] = useState<{
    pinId: string;
    retrySeq: number;
    detail: NewsPinDetail | null;
    error: DetailErrorState | null;
  } | null>(null);
  const [copiedLinkPinId, setCopiedLinkPinId] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [expandedTimePinId, setExpandedTimePinId] = useState<string | null>(null);
  const [highlightedSourcesPinId, setHighlightedSourcesPinId] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourcesSectionRef = useRef<HTMLDivElement | null>(null);
  const sourcesHeadingRef = useRef<HTMLDivElement | null>(null);
  const activePinIdRef = useRef<string | null>(selectedNewsPinId);

  useEffect(() => {
    activePinIdRef.current = selectedNewsPinId;
    return () => {
      activePinIdRef.current = null;
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      setCopiedLinkPinId(null);
      setHighlightedSourcesPinId(null);
    };
  }, [selectedNewsPinId]);

  const handleJumpToSources = useCallback(() => {
    const el = sourcesSectionRef.current;
    if (!el || !selectedNewsPinId) return;
    const pinId = selectedNewsPinId;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    el.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
    sourcesHeadingRef.current?.focus({ preventScroll: true });
    setHighlightedSourcesPinId(pinId);
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedSourcesPinId((cur) => (cur === pinId ? null : cur));
    }, 900);
  }, [selectedNewsPinId]);

  const cachedNationalDetail = useMemo(
    () =>
      selectedNewsPinId
        ? newsNationalClusters.find((item) => item.id === selectedNewsPinId) ?? null
        : null,
    [newsNationalClusters, selectedNewsPinId]
  );
  const cachedNationalDetailRef = useRef(cachedNationalDetail);
  useLayoutEffect(() => {
    cachedNationalDetailRef.current = cachedNationalDetail;
  }, [cachedNationalDetail]);

  const isMatchedFetch =
    selectedNewsPinId !== null &&
    fetchState !== null &&
    fetchState.pinId === selectedNewsPinId &&
    fetchState.retrySeq === retrySeq;

  const detail = isMatchedFetch ? fetchState.detail ?? cachedNationalDetail : cachedNationalDetail;
  const error = isMatchedFetch ? fetchState.error : null;
  const loading = selectedNewsPinId !== null && !isMatchedFetch && cachedNationalDetail === null;

  const handleClose = useCallback(() => {
    if (onRequestClose) {
      onRequestClose();
      return;
    }
    stripPinQueryParam();
    closeNewsPin();
  }, [onRequestClose, closeNewsPin]);

  useEffect(() => {
    if (!selectedNewsPinId) return;

    const newsService = getNewsService();
    const pinId = selectedNewsPinId;
    const seq = retrySeq;

    if (!newsService) {
      queueMicrotask(() => {
        const cached = cachedNationalDetailRef.current;
        setFetchState({
          pinId,
          retrySeq: seq,
          detail: cached,
          error: cached
            ? null
            : {
                kind: 'unconfigured',
                code: 'UNCONFIGURED',
                message: 'News API base URL is not configured.',
              },
        });
      });
      return;
    }

    let cancelled = false;
    newsService
      .getPinDetail(pinId)
      .then((data) => {
        if (cancelled) return;
        setFetchState({ pinId, retrySeq: seq, detail: data, error: null });
        if (shouldFlyToNewsDetailCoords(data) && data.coordinates) {
          const prev = useMapStore.getState().newsFlyToCoordinates;
          const isSame =
            prev !== null &&
            Math.abs(prev[0] - data.coordinates[0]) < 1e-6 &&
            Math.abs(prev[1] - data.coordinates[1]) < 1e-6;
          if (!isSame) {
            setNewsFlyToCoordinates(data.coordinates);
          }
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Codes and server messages are for us; the drawer says it in the visitor's words
        console.warn('[news] story failed to load', isNewsApiError(err) ? err.code : err);
        const cached = cachedNationalDetailRef.current;
        if (cached) {
          setFetchState({ pinId, retrySeq: seq, detail: cached, error: null });
          return;
        }
        if (isNewsApiError(err)) {
          if (err.code === 'CLUSTER_NOT_FOUND' || err.code === 'INVALID_ID') {
            stripPinQueryParam();
            setFetchState({
              pinId,
              retrySeq: seq,
              detail: null,
              error: { kind: 'not_found', code: err.code, message: err.message },
            });
            return;
          }
          setFetchState({
            pinId,
            retrySeq: seq,
            detail: null,
            error: {
              kind: err.code === 'UPSTREAM_UNAVAILABLE' || err.code === 'INTERNAL_ERROR' ? 'retryable' : 'generic',
              code: err.code,
              message: err.message,
            },
          });
          return;
        }
        setFetchState({
          pinId,
          retrySeq: seq,
          detail: null,
          error: {
            kind: 'retryable',
            code: 'UPSTREAM_UNAVAILABLE',
            message: err instanceof Error ? err.message : 'Unable to load news cluster.',
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedNewsPinId, retrySeq, setNewsFlyToCoordinates]);

  const handleCopyDeepLink = async () => {
    if (!detail || typeof window === 'undefined') return;
    const pinId = detail.id;
    const requestedPinId = selectedNewsPinId;
    const shareLens: 'news' | 'travel' = lens === 'travel' ? 'travel' : 'news';
    const absolute = buildNewsPinShareUrl(window.location.origin, {
      pinId,
      lens: shareLens,
      date: newsDate,
      timeMinute: newsScrubberMinute,
      districtId: detail.district_id,
    });
    try {
      await navigator.clipboard.writeText(absolute);
      if (activePinIdRef.current !== requestedPinId) return;
      setCopiedLinkPinId(pinId);
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = null;
        if (activePinIdRef.current !== requestedPinId) return;
        setCopiedLinkPinId((cur) => (cur === pinId ? null : cur));
      }, 1800);
    } catch {
      if (activePinIdRef.current !== requestedPinId) return;
      const parsedUrl = new URL(absolute);
      window.history.replaceState(
        window.history.state,
        '',
        `${parsedUrl.pathname}${parsedUrl.search}`
      );
    }
  };

  const primaryHeadline = detail
    ? isBangla
      ? detail.headline_bn || detail.headline_en
      : detail.headline_en || detail.headline_bn
    : '';

  const secondaryHeadline = detail
    ? isBangla
      ? detail.headline_en && detail.headline_en !== primaryHeadline
        ? detail.headline_en
        : null
      : detail.headline_bn && detail.headline_bn !== primaryHeadline
      ? detail.headline_bn
      : null
    : null;

  const summary = detail
    ? isBangla
      ? detail.summary_bn || detail.summary_en
      : detail.summary_en || detail.summary_bn
    : '';

  const catStyle = detail
    ? NEWS_CATEGORY_STYLE[detail.category] ?? NEWS_CATEGORY_STYLE.other
    : null;
  const precMeta = detail ? NEWS_LOCATION_PRECISION_META[detail.location_precision] : null;
  const roundedCorrScore = detail
    ? normalizeCorroborationScore(detail.corroboration_index)
    : 0;
  const corrMeta = detail ? getCorroborationMeta(roundedCorrScore) : null;
  const isHighCorroboration =
    corrMeta?.tone === 'emerald' || corrMeta?.tone === 'deep_emerald';
  const timeConfMeta = detail
    ? getEventTimeConfidenceMeta(detail.event_time_confidence, language)
    : null;
  const copiedLink = Boolean(detail && copiedLinkPinId === detail.id);
  const sourcesHighlighted = Boolean(detail && highlightedSourcesPinId === detail.id);
  const timeNoteOpen = Boolean(detail && expandedTimePinId === detail.id);
  const corrScoreText = detail
    ? `${formatNumber(roundedCorrScore, language)}/${formatNumber(100, language)}`
    : '';
  const coverageSummary = detail
    ? formatCoverageSummary(detail.coverage_breakdown, language)
    : '';
  const portalHref =
    safeHttpUrl(detail?.portal_url) ?? (detail ? safeHttpUrl(getPortalClusterUrl(detail.id)) : null);

  const sourceById = useMemo(() => {
    const map = new Map<string, ArticleSource>();
    if (!detail) return map;
    for (const s of detail.sources) {
      map.set(s.outlet_id, s);
    }
    return map;
  }, [detail]);

  const locationLabel = useMemo(() => {
    if (!detail) return '';
    if (detail.location_precision === 'National') {
      return isBangla ? 'জাতীয় (সারা দেশ)' : 'National (Nationwide)';
    }
    const parts: string[] = [];
    const locality = isBangla
      ? detail.locality_name_bn ?? detail.locality_name_en
      : detail.locality_name_en ?? detail.locality_name_bn;
    const upazila = isBangla
      ? detail.upazila_name_bn ?? detail.upazila_name_en
      : detail.upazila_name_en ?? detail.upazila_name_bn;
    const district = isBangla
      ? detail.district_name_bn ?? detail.district_name_en
      : detail.district_name_en ?? detail.district_name_bn;

    if (locality) parts.push(locality);
    if (upazila && upazila !== locality) parts.push(upazila);
    if (district) parts.push(district);
    return parts.join(', ');
  }, [detail, isBangla]);

  if (!isOpen) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div data-sheet-drag className={drawerHeaderClass(isDark)}>
        {!detail ? (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {loading && (
                <h2
                  id={headingId}
                  tabIndex={-1}
                  className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 focus:outline-none"
                >
                  {t('news.loadingStory', language)}
                </h2>
              )}

              {!loading && error && (
                <h2
                  id={headingId}
                  tabIndex={-1}
                  className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 focus:outline-none"
                >
                  {error.kind === 'not_found'
                    ? isBangla
                      ? 'সংবাদটি পাওয়া যায়নি'
                      : 'Story not found'
                    : isBangla
                    ? 'সংবাদ সার্ভিস অনুপলব্ধ'
                    : 'News service unavailable'}
                </h2>
              )}
            </div>

            <div className={DRAWER_HEADER_ACTIONS_CLASS}>
              <button
                type="button"
                data-drawer-close
                onClick={handleClose}
                className={drawerCloseButtonClass(isDark)}
                aria-label={t('drawer.close', language)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Row 1: Eyebrow + Actions */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-x-2 gap-y-1 flex-wrap min-w-0 text-[11px]">
                {catStyle && (
                  <span className="inline-flex items-center gap-1.5 font-bold text-[var(--hud-text)]">
                    <NewsCategoryIcon
                      category={detail.category}
                      size={14}
                      className="shrink-0 text-[var(--hud-text)]"
                    />
                    <span className={latinCaps(language, 'tracking-wider')}>
                      {isBangla ? catStyle.label_bn : catStyle.label_en}
                    </span>
                  </span>
                )}

                {detail.subcategory && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--hud-text-muted)]">
                    <span aria-hidden="true">·</span>
                    <span className={latinCaps(language, 'tracking-wider')}>
                      {detail.subcategory}
                    </span>
                  </span>
                )}

                {detail.is_travel_alert && (
                  <span className="inline-flex items-center gap-1 font-bold text-[#b43222] dark:text-[#f87171]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[#b43222] dark:bg-[#f87171]"
                    />
                    <span className={latinCaps(language, 'tracking-wider')}>
                      {isBangla ? 'ভ্রমণ সতর্কতা' : 'Travel Alert'}
                    </span>
                  </span>
                )}

                {timeConfMeta && (
                  <>
                    <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTimePinId((cur) => (cur === detail.id ? null : detail.id))
                      }
                      aria-expanded={timeNoteOpen}
                      aria-controls={timeNoteOpen ? 'news-time-confidence-note' : undefined}
                      title={`${formatStoryTime(detail.event_time, language)} — ${isBangla ? 'সময়ের নিশ্চয়তা' : 'Time confidence'}: ${timeConfMeta.label}. ${timeConfMeta.hint}`}
                      className={cn(
                        'relative inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors duration-[var(--motion-fast)] cursor-pointer rounded after:absolute after:-inset-x-1 after:-inset-y-2 max-md:after:-inset-y-3 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                        timeConfMeta.isUncertain && 'underline decoration-dotted underline-offset-2'
                      )}
                    >
                      <Clock size={11} className="shrink-0" aria-hidden="true" />
                      <span>{formatStoryTime(detail.event_time, language, { zone: false })}</span>
                    </button>
                  </>
                )}
              </div>

              <div className={DRAWER_HEADER_ACTIONS_CLASS}>
                <button
                  type="button"
                  onClick={handleCopyDeepLink}
                  title={isBangla ? 'লিংক কপি করুন' : 'Copy share link'}
                  aria-label={isBangla ? 'লিংক কপি করুন' : 'Copy share link'}
                  className={cn(
                    'flex h-11 min-w-11 px-3 items-center justify-center gap-1 rounded-xl text-xs font-medium transition-colors duration-[var(--motion-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                    isDark
                      ? 'text-slate-300 hover:text-white hover:bg-slate-800'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  )}
                >
                  {copiedLink ? <Check size={14} className="text-emerald-500" /> : <Share2 size={14} />}
                  <span>{copiedLink ? (isBangla ? 'কপি হয়েছে' : 'Copied') : ''}</span>
                </button>

                <button
                  type="button"
                  data-drawer-close
                  onClick={handleClose}
                  className={drawerCloseButtonClass(isDark)}
                  aria-label={t('drawer.close', language)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            {timeNoteOpen && timeConfMeta && (
              <div
                id="news-time-confidence-note"
                className={cn(
                  'mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300',
                  isDark
                    ? 'bg-slate-900/70 border-slate-800'
                    : 'bg-slate-50 border-slate-200'
                )}
              >
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {isBangla ? 'সময়ের নিশ্চয়তা:' : 'Time confidence:'} {timeConfMeta.label}
                </span>
                <span aria-hidden="true"> · </span>
                {detail.event_time_evidence?.trim() ? (
                  <span className="italic">&ldquo;{detail.event_time_evidence.trim()}&rdquo;</span>
                ) : (
                  <span>{timeConfMeta.hint}</span>
                )}
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  {formatStoryTime(detail.event_time, language)}
                </span>
              </div>
            )}

            {/* Row 2: Full-width headline & secondary headline */}
            <h2
              id={headingId}
              tabIndex={-1}
              className="mt-2 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug focus:outline-none"
            >
              {primaryHeadline}
            </h2>

            {secondaryHeadline && (
              <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
                {secondaryHeadline}
              </p>
            )}

            {/* Row 3: Single-row Location + Variant 3 CI Pill */}
            <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <MapPin size={12} className="shrink-0 text-[var(--hud-text-muted)]" />
                <span
                  className="truncate font-medium"
                  title={locationLabel || (isBangla ? 'বাংলাদেশ' : 'Bangladesh')}
                >
                  {locationLabel || (isBangla ? 'বাংলাদেশ' : 'Bangladesh')}
                </span>
                {precMeta && (
                  <span
                    title={isBangla ? precMeta.hint_bn : precMeta.hint_en}
                    className={cn(
                      'px-1.5 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 whitespace-nowrap',
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-300'
                        : 'bg-slate-100 border-slate-200 text-slate-700'
                    )}
                  >
                    {isBangla ? precMeta.label_bn : precMeta.label_en}
                  </span>
                )}
              </div>

              {corrMeta &&
                (() => {
                  const pillBorderClass = isHighCorroboration
                    ? isDark
                      ? 'border-emerald-400/35'
                      : 'border-emerald-500/35'
                    : isDark
                    ? 'border-slate-700'
                    : 'border-slate-300';
                  const ciSegmentClass = isHighCorroboration
                    ? isDark
                      ? 'bg-emerald-500/18 text-emerald-300'
                      : 'bg-emerald-500/12 text-emerald-700'
                    : isDark
                    ? 'bg-slate-800 text-slate-300'
                    : 'bg-slate-100 text-slate-700';
                  const rightSurfaceClass = isDark
                    ? 'bg-slate-900 text-slate-100'
                    : 'bg-white text-slate-800';

                  if (detail.sources.length > 0) {
                    return (
                      <button
                        type="button"
                        onClick={handleJumpToSources}
                        title={
                          isBangla
                            ? `সহ-প্রতিবেদন সূচক (CI): ${corrScoreText} (${corrMeta.label_bn}) — ${reportedByLabel(detail.sources, language)}। সংবাদ সূত্রসমূহে যান`
                            : `Corroboration Index (CI): ${corrScoreText} (${corrMeta.label_en}) — ${reportedByLabel(detail.sources, language)}. Jump to Publisher Sources`
                        }
                        aria-label={
                          isBangla
                            ? `সহ-প্রতিবেদন সূচক (CI) ${corrScoreText} (${corrMeta.label_bn}), ${reportedByLabel(detail.sources, language)}। সংবাদ সূত্রসমূহে যান`
                            : `Corroboration Index (CI) ${corrScoreText} (${corrMeta.label_en}), ${reportedByLabel(detail.sources, language)}. Jump to Publisher Sources`
                        }
                        className={cn(
                          'group relative inline-flex items-stretch rounded-full border overflow-visible text-[10px] tabular-nums transition-colors duration-[var(--motion-fast)] cursor-pointer shrink-0 whitespace-nowrap after:absolute after:-inset-x-1 after:-inset-y-2 max-md:after:-inset-y-3 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                          pillBorderClass
                        )}
                      >
                        <span className={cn('inline-flex items-center gap-1 rounded-l-full px-2 py-0.5 font-bold', ciSegmentClass)}>
                          <span className="font-semibold tracking-wide opacity-80">CI</span>
                          <span>{corrScoreText}</span>
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-r-full px-2 py-0.5 font-semibold border-l transition-colors duration-[var(--motion-fast)] group-hover:underline underline-offset-2',
                            pillBorderClass,
                            rightSurfaceClass,
                            isDark ? 'group-hover:bg-slate-800' : 'group-hover:bg-slate-100'
                          )}
                        >
                          {formatCompactOutletCount(detail.sources, language)}
                        </span>
                      </button>
                    );
                  }

                  return (
                    <span
                      title={
                        isBangla
                          ? `সহ-প্রতিবেদন সূচক (CI): ${corrScoreText} (${corrMeta.label_bn})`
                          : `Corroboration Index (CI): ${corrScoreText} (${corrMeta.label_en})`
                      }
                      className={cn(
                        'inline-flex items-stretch rounded-full border overflow-hidden text-[10px] tabular-nums shrink-0 whitespace-nowrap',
                        pillBorderClass
                      )}
                    >
                      <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 font-bold', ciSegmentClass)}>
                        <span className="sr-only">
                          {isBangla ? 'সহ-প্রতিবেদন সূচক ' : 'Corroboration Index '}
                        </span>
                        <span aria-hidden="true" className="font-semibold tracking-wide opacity-80">
                          CI
                        </span>
                        <span>{corrScoreText}</span>
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center px-2 py-0.5 font-semibold border-l',
                          pillBorderClass,
                          rightSurfaceClass
                        )}
                      >
                        <span className="sr-only">, </span>
                        {isBangla ? corrMeta.label_bn : corrMeta.label_en}
                      </span>
                    </span>
                  );
                })()}
            </div>

            {detail.resolved_landmark && (
              <p className="mt-1 text-[11px] font-medium text-[var(--hud-text-muted)]">
                {detail.resolved_landmark}
              </p>
            )}
          </>
        )}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto scroll-py-4 custom-scrollbar px-5 py-4 space-y-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
              <div className="h-8 w-8 animate-spin motion-reduce:animate-none rounded-full border-2 border-slate-300 border-t-[var(--lens-news)] dark:border-slate-700 dark:border-t-[var(--lens-news)]" />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {t('news.loadingStory', language)}
              </p>
            </div>
          )}

          {!loading && error && !detail && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-5 text-center space-y-3">
              <AlertCircle
                size={28}
                className={cn(
                  'mx-auto',
                  error.kind === 'not_found' ? 'text-amber-500' : 'text-red-500'
                )}
              />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t(error.kind === 'not_found' ? 'news.storyGone' : 'news.storyFailed', language)}
              </p>
              {(error.kind === 'retryable' || error.kind === 'generic') && (
                <button
                  type="button"
                  onClick={() => setRetrySeq((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--lens-news)] hover:opacity-90 text-white dark:text-slate-950 transition-opacity duration-[var(--motion-fast)] cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>{t('drawer.retry', language)}</span>
                </button>
              )}
            </div>
          )}

          {detail && (
            <>
              {/* Bilingual Summary with Clickable [Outlet] Citations */}
              {summary && (
                <div className="space-y-1.5">
                  <h3 className={cn('text-xs font-bold text-slate-500 dark:text-slate-400', latinCaps(language))}>
                    {isBangla ? 'সারসংক্ষেপ' : 'Summary'}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {renderSummaryWithCitations(summary, detail.sources, isDark)}
                  </p>
                </div>
              )}

              {/* Fact Attributions linked via outlet_ids */}
              {detail.fact_attributions.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className={cn('text-xs font-bold text-slate-500 dark:text-slate-400', latinCaps(language))}>
                    {t('news.agreedFacts', language)}
                  </h3>
                  <div className="space-y-2">
                    {detail.fact_attributions.map((fact, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          'rounded-xl border p-3 space-y-2 text-xs',
                          isDark
                            ? 'bg-slate-900/50 border-slate-800'
                            : 'bg-slate-50 border-slate-200'
                        )}
                      >
                        <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                          {isBangla ? fact.claim_bn || fact.claim_en : fact.claim_en || fact.claim_bn}
                        </p>
                        {fact.outlet_ids.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {fact.outlet_ids.map((outletId) => {
                              const src = sourceById.get(outletId);
                              const label = src
                                ? isBangla
                                  ? src.outlet_name_bn
                                  : src.outlet_name_en
                                : outletId;
                              const href = safeHttpUrl(src?.url);
                              return href ? (
                                <a
                                  key={outletId}
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={cn(
                                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors duration-[var(--motion-fast)] underline decoration-slate-400/70 underline-offset-2 hover:decoration-current',
                                    isDark
                                      ? 'bg-slate-950 border-slate-700 text-slate-200 hover:border-slate-500'
                                      : 'bg-white border-slate-300 text-[var(--hud-text)] hover:border-slate-500'
                                  )}
                                >
                                  <span>{label}</span>
                                  <ExternalLink size={9} />
                                </a>
                              ) : (
                                <span
                                  key={outletId}
                                  className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                                >
                                  {label}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Outbound Publisher Sources */}
              {detail.sources.length > 0 && (
                <div
                  ref={sourcesSectionRef}
                  className={cn(
                    'space-y-2.5 transition-shadow duration-300 motion-reduce:transition-none',
                    sourcesHighlighted && 'ring-2 ring-[var(--map-brand)]/40 rounded-xl p-1.5 -m-1.5'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div
                      ref={sourcesHeadingRef}
                      tabIndex={-1}
                      className={cn(
                        'flex items-center gap-2 rounded text-xs font-bold text-slate-500 dark:text-slate-400 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                        latinCaps(language)
                      )}
                    >
                      <Newspaper size={13} className="text-[var(--hud-text-muted)]" />
                      <span>
                        {isBangla
                          ? `সংবাদ সূত্রসমূহ (${formatNumber(detail.sources.length, 'bn')})`
                          : `Publisher Sources (${detail.sources.length})`}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                      {coverageSummary}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {detail.sources.map((src, idx) => {
                      const href = safeHttpUrl(src.url);
                      const outletName = isBangla ? src.outlet_name_bn : src.outlet_name_en;
                      const scopeMeta =
                        OUTLET_SCOPE_META[src.outlet_scope] ?? OUTLET_SCOPE_META.local;
                      return (
                        <div
                          key={`${src.outlet_id}-${idx}`}
                          className={cn(
                            'rounded-xl border p-3 space-y-1.5',
                            isDark
                              ? 'bg-slate-900/60 border-slate-800'
                              : 'bg-slate-50 border-slate-200'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {outletName}
                              </span>
                              <span
                                className={cn(
                                  'px-1.5 py-0.2 rounded text-[10px] font-semibold',
                                  scopeMeta.badgeClass
                                )}
                              >
                                {isBangla ? scopeMeta.short_bn : scopeMeta.short_en}
                              </span>
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono uppercase bg-slate-200/60 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400">
                                {src.language}
                              </span>
                              {src.is_wire_duplicate && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-300">
                                  {isBangla ? 'ওয়্যার' : 'Wire'}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                              {formatStoryTime(src.published_time, language, { zone: false })}
                            </span>
                          </div>

                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group flex items-start justify-between gap-2 text-xs font-medium text-[var(--hud-text)] underline decoration-slate-400/70 underline-offset-2 hover:decoration-current"
                            >
                              <span className="leading-snug">{src.title}</span>
                              <ExternalLink size={12} className="shrink-0 mt-0.5 opacity-70 group-hover:opacity-100" />
                            </a>
                          ) : (
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 leading-snug">
                              {src.title}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Full Coverage Button -> Standalone News Portal */}
              {portalHref && (
                <div className="pt-2">
                  <a
                    href={portalHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--lens-news)] hover:opacity-90 px-4 py-2.5 text-xs font-bold text-white dark:text-slate-950 shadow-sm transition-opacity duration-[var(--motion-fast)]"
                  >
                    <Newspaper size={14} />
                    <span>{isBangla ? 'পূর্ণাঙ্গ প্রতিবেদন দেখুন' : 'Full Coverage'}</span>
                    <ExternalLink size={13} />
                  </a>
                </div>
              )}
            </>
          )}
      </div>
    </div>
  );
}
