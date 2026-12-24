'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  ExternalLink,
  Info,
  MapPin,
  Newspaper,
  RefreshCw,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  OUTLET_SCOPE_META,
  getCorroborationMeta,
  type ArticleSource,
  type NewsPinDetail,
} from '@/features/news';
import { getNewsService, getPortalClusterUrl, isNewsApiError } from '@/services/newsClient';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { serializeV2UrlSearch } from '@/lib/mapUrlState';
import { renderSummaryWithCitations, safeHttpUrl } from '@/lib/newsCitations';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { latinCaps } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { formatStoryTime } from '@/components/map/banglaTime';
import { cn } from '@/lib/utils';
import {
  DRAWER_BACKDROP_CLASS,
  DRAWER_HEADER_ACTIONS_CLASS,
  drawerCloseButtonClass,
  drawerHeaderClass,
  drawerShellClass,
  useDrawerLifecycle,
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
  onRequestClose?: () => void;
}

export function NewsPinDrawer({ onRequestClose }: NewsPinDrawerProps = {}) {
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
  const drawerRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useDrawerLifecycle('news', drawerRef, backdropRef, isOpen);

  const [fetchState, setFetchState] = useState<{
    pinId: string;
    retrySeq: number;
    detail: NewsPinDetail | null;
    error: DetailErrorState | null;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, [selectedNewsPinId]);

  const cachedNationalDetail = useMemo(
    () =>
      selectedNewsPinId
        ? newsNationalClusters.find((item) => item.id === selectedNewsPinId) ?? null
        : null,
    [newsNationalClusters, selectedNewsPinId]
  );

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
        setFetchState({
          pinId,
          retrySeq: seq,
          detail: cachedNationalDetail,
          error: cachedNationalDetail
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
        if (cachedNationalDetail) {
          setFetchState({ pinId, retrySeq: seq, detail: cachedNationalDetail, error: null });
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
  }, [selectedNewsPinId, retrySeq, cachedNationalDetail, setNewsFlyToCoordinates]);

  const handleCopyDeepLink = async () => {
    if (!detail || typeof window === 'undefined') return;
    const shareLens: 'news' | 'travel' = lens === 'travel' ? 'travel' : 'news';
    const absolute = buildNewsPinShareUrl(window.location.origin, {
      pinId: detail.id,
      lens: shareLens,
      date: newsDate,
      timeMinute: newsScrubberMinute,
      districtId: detail.district_id,
    });
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedLink(true);
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedLink(false);
      }, 1800);
    } catch {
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

  const corroborationMeta = detail
    ? getCorroborationMeta(detail.corroboration_index)
    : null;

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        ref={backdropRef}
        data-exit-backdrop=""
        data-testid="drawer-backdrop"
        className={cn(
          DRAWER_BACKDROP_CLASS,
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        )}
        onClick={handleClose}
        aria-hidden="true"
      />

      <aside
        ref={drawerRef}
        tabIndex={-1}
        aria-label={isBangla ? 'সংবাদের বিস্তারিত' : 'News cluster details'}
        className={cn(
          drawerShellClass({ isDark, mobileHeight: 'tall' }),
          isOpen ? 'pointer-events-auto' : 'pointer-events-none',
          isOpen ? 'md:translate-x-0' : 'md:translate-x-[calc(100%+1rem)]',
          isOpen ? 'max-md:translate-y-0' : 'max-md:translate-y-full'
        )}
      >
        {/* Header */}
        <div className={cn('flex items-start justify-between gap-3', drawerHeaderClass(isDark))}>
          <div className="min-w-0 flex-1">
            {loading && (
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {isBangla ? 'সংবাদ লোড হচ্ছে…' : 'Loading news cluster…'}
              </h2>
            )}

            {!loading && error && !detail && (
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {error.kind === 'not_found'
                  ? isBangla
                    ? 'সংবাদটি পাওয়া যায়নি'
                    : 'Story not found'
                  : isBangla
                  ? 'সংবাদ সার্ভিস অনুপলব্ধ'
                  : 'News service unavailable'}
              </h2>
            )}

            {detail && (
              <>
                <div className="flex items-center gap-2 flex-wrap mb-2 text-[11px]">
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
                </div>

                <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug">
                  {primaryHeadline}
                </h2>

                {secondaryHeadline && (
                  <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">
                    {secondaryHeadline}
                  </p>
                )}

                <div className="mt-2.5 flex items-center gap-2 flex-wrap text-xs text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <MapPin size={12} className="shrink-0 text-[var(--hud-text-muted)]" />
                    <span>{locationLabel || (isBangla ? 'বাংলাদেশ' : 'Bangladesh')}</span>
                  </span>
                  {precMeta && (
                    <span
                      title={isBangla ? precMeta.hint_bn : precMeta.hint_en}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[10px] font-semibold border',
                        isDark
                          ? 'bg-slate-900 border-slate-700 text-slate-300'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      )}
                    >
                      {isBangla ? precMeta.label_bn : precMeta.label_en}
                    </span>
                  )}
                </div>

                {detail.resolved_landmark && (
                  <p className="mt-1 text-[11px] font-medium text-[var(--hud-text-muted)]">
                    {detail.resolved_landmark}
                  </p>
                )}
              </>
            )}
          </div>

          <div className={DRAWER_HEADER_ACTIONS_CLASS}>
            {detail && (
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
            )}

            <button
              type="button"
              data-drawer-close
              onClick={handleClose}
              className={drawerCloseButtonClass(isDark)}
              aria-label="Close news drawer"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
              <div className="h-8 w-8 animate-spin motion-reduce:animate-none rounded-full border-2 border-slate-300 border-t-[var(--lens-news)] dark:border-slate-700 dark:border-t-[var(--lens-news)]" />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {isBangla ? 'সংবাদের তথ্য লোড হচ্ছে…' : 'Loading news intelligence…'}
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
                {error.kind === 'not_found'
                  ? isBangla
                    ? 'এই সংবাদটি আর পাওয়া যাচ্ছে না।'
                    : 'This news cluster is no longer available.'
                  : error.kind === 'unconfigured'
                  ? isBangla
                    ? 'সংবাদ API সংযুক্ত নয়।'
                    : 'News API endpoint is not configured.'
                  : error.message}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{error.code}</p>
              {error.kind === 'retryable' && (
                <button
                  type="button"
                  onClick={() => setRetrySeq((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--lens-news)] hover:opacity-90 text-white dark:text-slate-950 transition-opacity duration-[var(--motion-fast)] cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>{isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
                </button>
              )}
            </div>
          )}

          {detail && (
            <>
              {/* Corroboration Index & Event Time Strip */}
              <div
                className={cn(
                  'rounded-xl border p-3.5 space-y-2.5',
                  isDark
                    ? 'bg-slate-900/70 border-slate-800'
                    : 'bg-slate-50 border-slate-200'
                )}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    {corroborationMeta?.tone === 'slate' ? (
                      <Info size={16} className={corroborationMeta.iconClass} />
                    ) : (
                      <ShieldCheck
                        size={16}
                        className={corroborationMeta?.iconClass ?? 'text-emerald-600'}
                      />
                    )}
                    <span className="text-xs font-bold tabular-nums">
                      {isBangla ? 'সহ-প্রতিবেদন সূচক' : 'Corroboration Index'}:{' '}
                      <span className={corroborationMeta?.textClass ?? 'text-slate-700'}>
                        {Math.round(detail.corroboration_index)}/100
                      </span>
                    </span>
                    {corroborationMeta && (
                      <span className={cn('text-[10px] font-semibold', corroborationMeta.textClass)}>
                        ({isBangla ? corroborationMeta.label_bn : corroborationMeta.label_en})
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <Clock size={12} className="shrink-0" />
                    <span>{formatStoryTime(detail.event_time, language)}</span>
                  </div>
                </div>

                {/* Coverage Breakdown */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  {detail.coverage_breakdown.international_count > 0 && (
                    <span className={cn('px-2 py-0.5 rounded', OUTLET_SCOPE_META.international.badgeClass)}>
                      {isBangla
                        ? OUTLET_SCOPE_META.international.short_bn
                        : OUTLET_SCOPE_META.international.short_en}
                      : {detail.coverage_breakdown.international_count}
                    </span>
                  )}
                  {detail.coverage_breakdown.national_count > 0 && (
                    <span className={cn('px-2 py-0.5 rounded', OUTLET_SCOPE_META.national.badgeClass)}>
                      {isBangla
                        ? OUTLET_SCOPE_META.national.short_bn
                        : OUTLET_SCOPE_META.national.short_en}
                      : {detail.coverage_breakdown.national_count}
                    </span>
                  )}
                  {detail.coverage_breakdown.local_count > 0 && (
                    <span className={cn('px-2 py-0.5 rounded', OUTLET_SCOPE_META.local.badgeClass)}>
                      {isBangla
                        ? OUTLET_SCOPE_META.local.short_bn
                        : OUTLET_SCOPE_META.local.short_en}
                      : {detail.coverage_breakdown.local_count}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {detail.coverage_breakdown.unique_original_count}{' '}
                    {isBangla ? 'মূল প্রতিবেদন' : 'original'}
                  </span>
                  {detail.coverage_breakdown.syndicated_duplicate_count > 0 && (
                    <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      +{detail.coverage_breakdown.syndicated_duplicate_count}{' '}
                      {isBangla ? 'সিন্ডিকেটেড' : 'syndicated'}
                    </span>
                  )}
                </div>

                {/* Event Time Confidence & v2.1 Verbatim Evidence */}
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5 border-t border-slate-200/70 dark:border-slate-800/70">
                  <span>
                    {isBangla ? 'সময়ের নিশ্চয়তা:' : 'Time confidence:'}{' '}
                    <strong className="text-slate-700 dark:text-slate-200 capitalize">
                      {detail.event_time_confidence}
                    </strong>
                  </span>
                  {detail.event_time_evidence && (
                    <span className="italic truncate max-w-[200px]" title={detail.event_time_evidence}>
                      &ldquo;{detail.event_time_evidence}&rdquo;
                    </span>
                  )}
                </div>
              </div>

              {/* Bilingual Summary with Clickable [Outlet] Citations */}
              {summary && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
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
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {isBangla ? 'তথ্য যাচাই ও সূত্র' : 'Verified Claims & Attribution'}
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
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Newspaper size={13} className="text-[var(--hud-text-muted)]" />
                    <span>
                      {isBangla
                        ? `সংবাদ সূত্রসমূহ (${detail.sources.length})`
                        : `Publisher Sources (${detail.sources.length})`}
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
      </aside>
    </>
  );
}
