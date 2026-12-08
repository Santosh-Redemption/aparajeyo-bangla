'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Clock,
  ExternalLink,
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
  formatBstDateTime,
  getNewsDeepLink,
  type ArticleSource,
  type NewsPinDetail,
} from '@/features/news';
import { getNewsService, getPortalClusterUrl, isNewsApiError } from '@/services/newsClient';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function stripPinQueryParam() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('pin')) {
    url.searchParams.delete('pin');
    const nextSearch = url.searchParams.toString();
    window.history.replaceState(null, '', nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname);
  }
}

function renderSummaryWithCitations(
  summary: string,
  sources: ArticleSource[],
  isDark: boolean
): React.ReactNode {
  const parts = summary.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']') && part.length > 2) {
      const inner = part.slice(1, -1).trim();
      const needle = inner.toLowerCase();
      const matched = sources.find(
        (s) =>
          s.outlet_name_en.trim().toLowerCase() === needle ||
          s.outlet_name_bn.trim() === inner ||
          s.outlet_id.trim().toLowerCase() === needle
      );
      const href = safeHttpUrl(matched?.url);
      if (href && matched) {
        return (
          <a
            key={`${idx}-${inner}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={matched.title}
            className={cn(
              'inline-flex items-center gap-0.5 mx-0.5 px-1.5 py-0.2 rounded text-[11px] font-semibold underline-offset-2 hover:underline transition-colors',
              isDark
                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25'
                : 'bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100'
            )}
          >
            <span>{inner}</span>
            <ExternalLink size={9} className="shrink-0" />
          </a>
        );
      }
      return (
        <span
          key={`${idx}-${inner}`}
          className={cn(
            'inline-block mx-0.5 px-1.5 py-0.2 rounded text-[11px] font-semibold',
            isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200 text-slate-700'
          )}
        >
          {inner}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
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
  const newsDate = useMapStore((s) => s.newsDate);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const isOpen = selectedNewsPinId !== null;

  const [fetchState, setFetchState] = useState<{
    pinId: string;
    retrySeq: number;
    detail: NewsPinDetail | null;
    error: DetailErrorState | null;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);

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
        if (data.coordinates) {
          setNewsFlyToCoordinates(data.coordinates);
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
    const relative = getNewsDeepLink(detail.id, {
      date: newsDate,
      timeMinute: newsScrubberMinute,
      districtId: detail.district_id,
    });
    const absolute = `${window.location.origin}${relative}`;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      window.history.replaceState(null, '', relative);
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

  const catStyle = detail ? NEWS_CATEGORY_STYLE[detail.category] : null;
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

  const trustTone = detail
    ? detail.trust_score >= 80
      ? 'emerald'
      : detail.trust_score >= 55
      ? 'amber'
      : 'rose'
    : 'emerald';

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className={cn(
          'fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] transition-opacity duration-300 md:hidden',
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        )}
        onClick={handleClose}
        aria-hidden="true"
      />

      <aside
        aria-label={isBangla ? 'সংবাদের বিস্তারিত' : 'News cluster details'}
        className={cn(
          'fixed z-40 flex flex-col overflow-hidden border transition-transform duration-300 ease-in-out',
          isOpen ? 'pointer-events-auto' : 'pointer-events-none',
          isDark
            ? 'bg-slate-950/95 backdrop-blur-xl border-slate-800 text-slate-100 shadow-2xl'
            : 'bg-white/98 backdrop-blur-xl border-slate-200 text-slate-900 shadow-2xl',
          'md:top-[var(--panel-top-offset,68px)] md:right-4 md:bottom-4 md:w-[360px] lg:w-[400px] md:rounded-[var(--radius-hud-container)]',
          isOpen ? 'md:translate-x-0' : 'md:translate-x-full',
          'max-md:bottom-0 max-md:left-0 max-md:right-0 max-md:h-[78vh] max-md:w-full max-md:rounded-t-3xl max-md:border-b-0',
          isOpen ? 'max-md:translate-y-0' : 'max-md:translate-y-full'
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b p-5 border-slate-200 dark:border-slate-800/80">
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
                <div className="flex items-center gap-1.5 flex-wrap mb-2">
                  {catStyle && (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border border-black/10 dark:border-white/15"
                      style={{ backgroundColor: `${catStyle.color}18`, color: catStyle.color }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: catStyle.color }}
                      />
                      <span>{isBangla ? catStyle.label_bn : catStyle.label_en}</span>
                    </span>
                  )}

                  {detail.subcategory && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {detail.subcategory}
                    </span>
                  )}

                  {detail.is_travel_alert && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                      <AlertTriangle size={10} />
                      {isBangla ? 'ভ্রমণ সতর্কতা' : 'Travel Alert'}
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
                    <MapPin size={12} className="shrink-0 text-sky-500" />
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
                  <p className="mt-1 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                    {detail.resolved_landmark}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {detail && (
              <button
                type="button"
                onClick={handleCopyDeepLink}
                title={isBangla ? 'লিংক কপি করুন' : 'Copy share link'}
                aria-label={isBangla ? 'লিংক কপি করুন' : 'Copy share link'}
                className={cn(
                  'flex h-8 px-2.5 items-center gap-1 rounded-lg text-xs font-medium transition-colors cursor-pointer',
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
              onClick={handleClose}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0',
                isDark
                  ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
              )}
              aria-label="Close news drawer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-500 dark:border-slate-700 dark:border-t-sky-400" />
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>{isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
                </button>
              )}
            </div>
          )}

          {detail && (
            <>
              {/* Trust Score & Event Time Strip */}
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
                    <ShieldCheck
                      size={16}
                      className={cn(
                        trustTone === 'emerald'
                          ? 'text-emerald-500'
                          : trustTone === 'amber'
                          ? 'text-amber-500'
                          : 'text-rose-500'
                      )}
                    />
                    <span className="text-xs font-bold tabular-nums">
                      {isBangla ? 'আস্থা স্কোর' : 'Trust Score'}:{' '}
                      <span
                        className={cn(
                          trustTone === 'emerald'
                            ? 'text-emerald-500 dark:text-emerald-400'
                            : trustTone === 'amber'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {Math.round(detail.trust_score)}/100
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <Clock size={12} className="shrink-0" />
                    <span>{formatBstDateTime(detail.event_time, language)} BST</span>
                  </div>
                </div>

                {/* Source Tier Breakdown */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    T1: {detail.source_tier_breakdown.tier1_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300">
                    T2: {detail.source_tier_breakdown.tier2_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-500/15 text-slate-700 dark:text-slate-300">
                    T3: {detail.source_tier_breakdown.tier3_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {detail.source_tier_breakdown.unique_original_count}{' '}
                    {isBangla ? 'মূল প্রতিবেদন' : 'original'}
                  </span>
                  {detail.source_tier_breakdown.syndicated_duplicate_count > 0 && (
                    <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      +{detail.source_tier_breakdown.syndicated_duplicate_count}{' '}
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
                                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors',
                                    isDark
                                      ? 'bg-slate-950 border-slate-700 text-sky-300 hover:border-sky-500'
                                      : 'bg-white border-slate-300 text-sky-700 hover:border-sky-500'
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
                    <Newspaper size={13} className="text-sky-500" />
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
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                T{src.tier}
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
                              {formatBstDateTime(src.published_time, language)}
                            </span>
                          </div>

                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group flex items-start justify-between gap-2 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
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
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-colors"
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
