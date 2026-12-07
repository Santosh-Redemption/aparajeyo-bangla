'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  ExternalLink,
  Eye,
  ImageOff,
  MapPin,
  Phone,
  RefreshCw,
  Share2,
  Video,
  X,
} from 'lucide-react';
import {
  FOOD_CUISINE_META,
  SUGGESTED_CATEGORY_STYLE,
  getFoodDeepLink,
  getFoodDisplayName,
  getYouTubeEmbedUrl,
  type FoodClientErrorCode,
  type FoodPhoto,
  type FoodPinDetail,
  type FoodVideo,
} from '@/features/food';
import { getFoodService, isFoodApiError } from '@/services/foodClient';
import { useMapStore } from '@/store/useMapStore';
import { formatCompactCount } from '@/lib/foodFormat';
import { cn } from '@/lib/utils';
import { FoodReviewsSection, RatingSummary } from './FoodReviewsSection';

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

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

function PhotoCard({
  photo,
  placeName,
  isBangla,
}: {
  photo: FoodPhoto;
  placeName: string;
  isBangla: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const licenseHref = safeHttpUrl(photo.credit.license_url);
  const sourcePageHref = safeHttpUrl(photo.credit.source_page_url);

  return (
    <figure className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 overflow-hidden">
      {!imgFailed ? (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="block w-full text-left cursor-pointer focus:outline-none"
          title={isBangla ? 'বড় করে দেখুন' : 'Toggle full photo'}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={expanded ? photo.url : photo.thumb_url}
            alt={placeName}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-44 object-cover bg-slate-200 dark:bg-slate-800"
          />
        </button>
      ) : (
        <div className="w-full h-28 flex flex-col items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 px-3 text-center">
          <ImageOff size={18} />
          <span className="text-[11px] font-medium">
            {isBangla ? 'ছবিটি প্রদর্শন করা যাচ্ছে না' : 'Photo unavailable'}
          </span>
        </div>
      )}

      {/* Mandatory Wikimedia / Photo Credit */}
      <figcaption className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800/70">
        <span className="truncate">
          {sourcePageHref ? (
            <a
              href={sourcePageHref}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline font-medium text-slate-800 dark:text-slate-200"
            >
              {photo.credit.author}
            </a>
          ) : (
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {photo.credit.author}
            </span>
          )}
        </span>

        {licenseHref ? (
          <a
            href={licenseHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px] font-semibold hover:underline shrink-0"
          >
            <span>{photo.credit.license}</span>
            <ExternalLink size={9} />
          </a>
        ) : (
          <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px] font-semibold shrink-0">
            {photo.credit.license}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

function VideoCard({
  video,
  isBangla,
}: {
  video: FoodVideo;
  isBangla: boolean;
}) {
  const embedUrl = getYouTubeEmbedUrl(video.video_id, video.start_seconds);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 overflow-hidden">
      <div className="relative w-full aspect-video bg-black">
        <iframe
          src={embedUrl}
          title={video.title}
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 w-full h-full border-0"
        />
      </div>

      <div className="p-3 space-y-1">
        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
          {video.title}
        </p>
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="truncate font-medium">{video.channel_title}</span>
          <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
            {video.start_seconds !== null && video.start_seconds > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                {isBangla ? 'শুরু' : 'Starts'} {formatDuration(video.start_seconds)}
              </span>
            )}
            <span>{formatDuration(video.duration_seconds)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface DetailErrorState {
  kind: 'not_found' | 'retryable' | 'generic';
  code: FoodClientErrorCode;
  message: string;
}

export function FoodPinDrawer() {
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const closeFoodPin = useMapStore((s) => s.closeFoodPin);
  const setFoodFlyToCoordinates = useMapStore((s) => s.setFoodFlyToCoordinates);
  const staleCode = useMapStore((s) => s.foodPinsStatus.staleCode);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const isOpen = selectedFoodPinId !== null;

  const [fetchState, setFetchState] = useState<{
    pinId: string;
    retrySeq: number;
    detail: FoodPinDetail | null;
    error: DetailErrorState | null;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);
  // Guard so recordFoodPinView fires once per card open (safe across React re-renders / StrictMode)
  const lastRecordedViewPinIdRef = useRef<string | null>(null);
  // Aggregates from the latest review submission (fresher than the cached detail)
  const [submittedAggregates, setSubmittedAggregates] = useState<{
    pinId: string;
    rating: number | null;
    reviewCount: number | null;
  } | null>(null);

  const isMatchedFetch =
    selectedFoodPinId !== null &&
    fetchState !== null &&
    fetchState.pinId === selectedFoodPinId &&
    fetchState.retrySeq === retrySeq;
  const loading = selectedFoodPinId !== null && !isMatchedFetch;
  const detail = isMatchedFetch ? fetchState.detail : null;
  const error = isMatchedFetch ? fetchState.error : null;

  const handleClose = useCallback(() => {
    stripPinQueryParam();
    closeFoodPin();
  }, [closeFoodPin]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleClose]);

  useEffect(() => {
    if (!selectedFoodPinId) return;

    let cancelled = false;
    const pinId = selectedFoodPinId;
    const seq = retrySeq;

    getFoodService()
      .getFoodPinDetail(pinId)
      .then((data) => {
        if (cancelled) return;
        setFetchState({ pinId, retrySeq: seq, detail: data, error: null });
        setFoodFlyToCoordinates(data.coordinates);
      })
      .catch((err: unknown) => {
        if (cancelled) return;

        if (isFoodApiError(err)) {
          if (err.code === 'FOOD_PLACE_NOT_FOUND' || err.code === 'INVALID_ID') {
            stripPinQueryParam();
            setFetchState({
              pinId,
              retrySeq: seq,
              detail: null,
              error: {
                kind: 'not_found',
                code: err.code,
                message: err.message,
              },
            });
            return;
          }
          if (err.code === 'UPSTREAM_UNAVAILABLE' || err.code === 'INTERNAL_ERROR') {
            setFetchState({
              pinId,
              retrySeq: seq,
              detail: null,
              error: {
                kind: 'retryable',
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
              kind: 'generic',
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
            message: err instanceof Error ? err.message : 'Unable to load food place.',
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFoodPinId, retrySeq, setFoodFlyToCoordinates]);

  // Fire-and-forget view beacon once per Rich Pin Card open (never awaited, never retried, no error UI)
  useEffect(() => {
    if (!selectedFoodPinId) {
      lastRecordedViewPinIdRef.current = null;
      return;
    }
    if (!detail || detail.id !== selectedFoodPinId) return;
    if (lastRecordedViewPinIdRef.current === detail.id) return;
    lastRecordedViewPinIdRef.current = detail.id;
    void getFoodService().recordFoodPinView(detail.id);
  }, [selectedFoodPinId, detail]);

  const handleCopyDeepLink = async () => {
    if (!detail || typeof window === 'undefined') return;
    const relative = getFoodDeepLink(detail.id, detail.district_id);
    const absolute = `${window.location.origin}${relative}`;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      window.history.replaceState(null, '', relative);
    }
  };

  const primaryName = detail ? getFoodDisplayName(detail, language) : '';
  const secondaryName = detail
    ? isBangla
      ? detail.name_en && detail.name_en !== primaryName
        ? detail.name_en
        : null
      : detail.name_bn && detail.name_bn !== primaryName
      ? detail.name_bn
      : null
    : null;

  const description = detail
    ? isBangla
      ? detail.description_bn ?? detail.description_en
      : detail.description_en ?? detail.description_bn
    : null;

  const address = detail
    ? isBangla
      ? detail.address_bn ?? detail.address_en
      : detail.address_en ?? detail.address_bn
    : null;

  const websiteHref = safeHttpUrl(detail?.website);
  const osmUrl = safeHttpUrl(detail?.osm_attribution.url);
  const catStyle = detail ? SUGGESTED_CATEGORY_STYLE[detail.category] : null;
  const useSubmitted = detail !== null && submittedAggregates?.pinId === detail.id;
  const cardRating = useSubmitted ? submittedAggregates!.rating : detail?.rating ?? null;
  const cardReviewCount = useSubmitted
    ? submittedAggregates!.reviewCount
    : detail?.review_count ?? null;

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
        aria-label={isBangla ? 'খাবারের স্থানের বিস্তারিত' : 'Food place details'}
        className={cn(
          'fixed z-50 flex flex-col transition-transform duration-300 ease-in-out',
          isDark
            ? 'bg-slate-950/95 backdrop-blur-xl border-slate-800 text-slate-100 shadow-2xl'
            : 'bg-white/98 backdrop-blur-xl border-slate-200 text-slate-900 shadow-2xl',
          'md:top-0 md:right-0 md:h-full md:w-[420px] md:border-l',
          isOpen ? 'md:translate-x-0' : 'md:translate-x-full',
          'max-md:bottom-0 max-md:left-0 max-md:right-0 max-md:h-[78vh] max-md:w-full max-md:rounded-t-3xl max-md:border-t',
          isOpen ? 'max-md:translate-y-0' : 'max-md:translate-y-full'
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b p-5 border-slate-200 dark:border-slate-800/80">
          <div className="min-w-0 flex-1">
            {loading && (
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {isBangla ? 'লোড হচ্ছে…' : 'Loading place…'}
              </h2>
            )}

            {!loading && error && (
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {error.kind === 'not_found'
                  ? isBangla
                    ? 'স্থানটি পাওয়া যায়নি'
                    : 'Place not found'
                  : isBangla
                  ? 'ফুড সার্ভিস অনুপলব্ধ'
                  : 'Food service unavailable'}
              </h2>
            )}

            {!loading && detail && (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug">
                    {primaryName}
                  </h2>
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
                </div>

                {secondaryName && (
                  <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {secondaryName}
                  </p>
                )}

                <p className="mt-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1 flex-wrap">
                  <MapPin size={12} className="shrink-0 text-emerald-500" />
                  <span>
                    {detail.upazila_name_en || detail.upazila_name_bn
                      ? `${isBangla ? detail.upazila_name_bn ?? detail.upazila_name_en : detail.upazila_name_en ?? detail.upazila_name_bn}, `
                      : ''}
                    {isBangla ? detail.district_name_bn : detail.district_name_en}
                  </span>
                </p>

                <div className="mt-1.5 flex items-center flex-wrap gap-x-3 gap-y-1">
                  <RatingSummary
                    rating={cardRating}
                    reviewCount={cardReviewCount}
                    isBangla={isBangla}
                  />
                  <span
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums"
                    title={
                      isBangla
                        ? `${detail.view_count.toLocaleString()} ভিউ`
                        : `${detail.view_count.toLocaleString()} views`
                    }
                  >
                    <Eye size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
                    <span>
                      {formatCompactCount(detail.view_count)}{' '}
                      {isBangla ? 'ভিউ' : 'views'}
                    </span>
                  </span>
                </div>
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
              aria-label="Close food drawer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Non-blocking Stale Data Hint */}
        {staleCode && (
          <div className="px-5 py-2 bg-amber-500/10 border-b border-amber-500/20 text-[11px] font-medium text-amber-700 dark:text-amber-300">
            {isBangla
              ? 'সংরক্ষিত তথ্য দেখানো হচ্ছে (সার্ভার সংযোগ সীমিত)'
              : 'Showing saved data (reconnecting to food service)'}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-500 dark:border-slate-700 dark:border-t-emerald-400" />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {isBangla ? 'খাবারের স্থানের তথ্য লোড হচ্ছে…' : 'Loading place details…'}
              </p>
            </div>
          )}

          {!loading && error && (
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
                    ? 'এই স্থানটি আর পাওয়া যাচ্ছে না।'
                    : 'This place is no longer available.'
                  : error.kind === 'retryable'
                  ? isBangla
                    ? 'ফুড সার্ভিসে পৌঁছানো যাচ্ছে না।'
                    : "Can't reach the food service."
                  : error.message}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {error.code}
              </p>

              {error.kind !== 'not_found' && (
                <button
                  type="button"
                  onClick={() => setRetrySeq((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>{isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
                </button>
              )}
            </div>
          )}

          {!loading && detail && (
            <>
              {/* Cuisines */}
              {detail.cuisines.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detail.cuisines.map((c) => {
                    const meta = FOOD_CUISINE_META[c];
                    return (
                      <span
                        key={c}
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-medium border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200"
                      >
                        {isBangla ? meta.label_bn : meta.label_en}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Photos */}
              {detail.photos.length > 0 && (
                <div className="space-y-2.5">
                  {detail.photos.map((photo, idx) => (
                    <PhotoCard
                      key={`${photo.thumb_url}-${idx}`}
                      photo={photo}
                      placeName={primaryName}
                      isBangla={isBangla}
                    />
                  ))}
                </div>
              )}

              {/* Description & Metadata */}
              {(description || address || detail.opening_hours || detail.phone || websiteHref) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 space-y-2.5 text-xs">
                  {description && (
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {description}
                    </p>
                  )}

                  {address && (
                    <div className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
                      <MapPin size={14} className="shrink-0 mt-0.5 text-slate-400" />
                      <span>{address}</span>
                    </div>
                  )}

                  {detail.opening_hours && (
                    <div className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
                      <Clock size={14} className="shrink-0 mt-0.5 text-slate-400" />
                      <span>{detail.opening_hours}</span>
                    </div>
                  )}

                  {detail.phone && (
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <Phone size={14} className="shrink-0 text-slate-400" />
                      <a
                        href={`tel:${detail.phone}`}
                        className="hover:underline text-emerald-600 dark:text-emerald-400 font-medium"
                      >
                        {detail.phone}
                      </a>
                    </div>
                  )}

                  {websiteHref && (
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                      <ExternalLink size={14} className="shrink-0 text-slate-400" />
                      <a
                        href={websiteHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline text-sky-600 dark:text-sky-400 font-medium truncate"
                      >
                        {websiteHref}
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* Videos (youtube-nocookie.com only) */}
              {detail.videos.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <Video size={14} className="text-red-500" />
                    <span>
                      {isBangla
                        ? `সম্পর্কিত ভিডিও (${detail.videos.length})`
                        : `Featured Videos (${detail.videos.length})`}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {detail.videos.map((video) => (
                      <VideoCard key={video.video_id} video={video} isBangla={isBangla} />
                    ))}
                  </div>
                </div>
              )}

              {/* Guest Ratings & Reviews (contract v0.3) */}
              <FoodReviewsSection
                key={detail.id}
                placeId={detail.id}
                isBangla={isBangla}
                onAggregatesChange={(rating, reviewCount) =>
                  setSubmittedAggregates({ pinId: detail.id, rating, reviewCount })
                }
              />

              {/* Mandatory ODbL / Source Attribution on every card (§6.2) */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <span>{isBangla ? 'উৎস: ' : 'Source: '}</span>
                  {osmUrl ? (
                    <a
                      href={osmUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline font-medium text-slate-700 dark:text-slate-200"
                    >
                      {detail.osm_attribution.text}
                    </a>
                  ) : (
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {detail.osm_attribution.text}
                    </span>
                  )}
                </div>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px]">
                  {detail.osm_attribution.license}
                </span>
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
