'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  ImageOff,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Share2,
  Video,
  X,
} from 'lucide-react';
import {
  FOOD_CUISINE_META,
  getFoodDisplayName,
  getYouTubeEmbedUrl,
  type FoodClientErrorCode,
  type FoodPhoto,
  type FoodPinDetail,
  type FoodVideo,
} from '@/features/food';
import { PlaceMenu } from '@/features/food/ui';
import { getReviewerToken } from '@/lib/reviewerToken';
import { getFoodService, isFoodApiError, subscribeFoodStale } from '@/services/foodClient';
import { FOOD_GROUP_BY_ID, categoryToFoodGroup } from '@/lib/foodGroups';
import { FOOD_GROUP_SVG_PATHS } from '@/components/map/icons';
import { buildV2PlaceShareUrl } from '@/lib/mapUrlState';
import {
  buildDirectionsUrl,
  formatCoordinates,
  formatPlaceBreadcrumb,
  isPresentValue,
} from '@/lib/panelHelpers';
import { formatCompactNumber, formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { FoodReviewsSection, RatingSummary } from './FoodReviewsSection';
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

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function stripPinQueryParam() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('pin')) {
    url.searchParams.delete('pin');
    const nextSearch = url.searchParams.toString();
    window.history.replaceState(
      null,
      '',
      nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname
    );
  }
}

function PhotoFigure({
  photo,
  placeName,
  isBangla,
  hero = false,
}: {
  photo: FoodPhoto;
  placeName: string;
  isBangla: boolean;
  hero?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const lang = isBangla ? 'bn' : 'en';
  const licenseHref = safeHttpUrl(photo.credit.license_url);
  const sourcePageHref = safeHttpUrl(photo.credit.source_page_url);

  return (
    <figure
      className="rounded-xl border overflow-hidden"
      style={{ borderColor: 'var(--hud-border)' }}
    >
      {!imgFailed ? (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="block w-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          title={t('place.photoExpand', lang)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={expanded ? photo.url : photo.thumb_url}
            alt={placeName}
            loading={hero ? 'eager' : 'lazy'}
            onError={() => setImgFailed(true)}
            className={cn(
              'w-full object-cover bg-slate-200 dark:bg-slate-800',
              hero ? 'h-48' : 'h-40'
            )}
          />
        </button>
      ) : (
        <div className="flex h-28 w-full flex-col items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-900 text-[var(--hud-text-muted)] px-3 text-center">
          <ImageOff size={18} aria-hidden="true" />
          <span className="text-xs font-medium">{t('place.photoUnavailable', lang)}</span>
        </div>
      )}

      {/* Mandatory Wikimedia / Photo Credit */}
      <figcaption
        className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-[var(--hud-text-muted)]"
        style={{ borderColor: 'var(--hud-border)' }}
      >
        <span className="truncate">
          {sourcePageHref ? (
            <a
              href={sourcePageHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[var(--hud-text)] hover:underline"
            >
              {photo.credit.author}
            </a>
          ) : (
            <span className="font-medium text-[var(--hud-text)]">
              {photo.credit.author}
            </span>
          )}
        </span>
        {licenseHref ? (
          <a
            href={licenseHref}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 font-medium text-[var(--map-brand)] hover:underline"
          >
            {photo.credit.license}
          </a>
        ) : (
          <span className="shrink-0 font-medium">{photo.credit.license}</span>
        )}
      </figcaption>
    </figure>
  );
}

function VideoItem({
  video,
  isBangla,
}: {
  video: FoodVideo;
  isBangla: boolean;
}) {
  const embedUrl = getYouTubeEmbedUrl(video.video_id, video.start_seconds);
  const lang = isBangla ? 'bn' : 'en';

  return (
    <div
      className="overflow-hidden rounded-xl border"
      style={{ borderColor: 'var(--hud-border)' }}
    >
      <div className="relative aspect-video w-full bg-black">
        <iframe
          src={embedUrl}
          title={video.title}
          loading="lazy"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          className="h-full w-full border-0"
        />
      </div>

      <div className="space-y-1 p-3 text-xs">
        <p className="font-semibold leading-snug text-[var(--hud-text)] line-clamp-2">
          {video.title}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--hud-text-muted)]">
          <span className="truncate font-medium">{video.channel_title}</span>
          <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
            {video.start_seconds !== null && video.start_seconds > 0 && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                {t('place.videoStarts', lang)} {formatDuration(video.start_seconds)}
              </span>
            )}
            <span>{formatDuration(video.duration_seconds)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PlaceFetchResult {
  key: string;
  detail: FoodPinDetail | null;
  error: { kind: 'not_found' | 'retryable'; code: FoodClientErrorCode; message: string } | null;
  staleCode: FoodClientErrorCode | null;
}

/**
 * Classifies a Food API error code into a non-retryable `'not_found'` state vs a `'retryable'` failure.
 */
export function classifyFoodPlaceErrorKind(
  code: FoodClientErrorCode
): 'not_found' | 'retryable' {
  return code === 'FOOD_PLACE_NOT_FOUND' || code === 'INVALID_ID' || code === 'NOT_FOUND'
    ? 'not_found'
    : 'retryable';
}

export interface PlacePanelV2Props {
  headingId?: string;
  onRequestClose?: () => void;
}

/**
 * Map UI v2 Place panel content (Chunk 11 / SPEC.md §2.7),
 * rendered inside the responsive `MapPanel` container (Chunk 12).
 */
export function PlacePanelV2({
  headingId = 'map-panel-heading',
  onRequestClose,
}: PlacePanelV2Props) {
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const closeFoodPin = useMapStore((s) => s.closeFoodPin);
  const setLens = useMapStore((s) => s.setLens);
  const setFoodDistrictPcode = useMapStore((s) => s.setFoodDistrictPcode);
  const setFoodFlyToCoordinates = useMapStore((s) => s.setFoodFlyToCoordinates);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);
  const triggerFoodReload = useMapStore((s) => s.triggerFoodReload);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  // Ensure heading receives focus when PlacePanelV2 finishes lazy-mounting
  useEffect(() => {
    if (!selectedFoodPinId) return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(headingId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [headingId, selectedFoodPinId]);

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const isOpen = selectedFoodPinId !== null;

  const [retrySeq, setRetrySeq] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedAction, setCopiedAction] = useState<'share' | 'coords' | null>(null);
  const [submittedAggregates, setSubmittedAggregates] = useState<{
    key: string;
    rating: number | null;
    reviewCount: number | null;
  } | null>(null);

  const requestKey = selectedFoodPinId ? `${selectedFoodPinId}:${retrySeq}` : null;
  const [fetchResult, setFetchResult] = useState<PlaceFetchResult | null>(null);
  const lastRecordedViewPinIdRef = useRef<string | null>(null);
  const languageRef = useRef(language);

  useLayoutEffect(() => {
    languageRef.current = language;
  }, [language]);

  const handleClose = useCallback(() => {
    if (onRequestClose) {
      onRequestClose();
      return;
    }
    closeFoodPin();
    stripPinQueryParam();
  }, [onRequestClose, closeFoodPin]);

  useEffect(() => {
    if (!selectedFoodPinId || !requestKey) return;
    let cancelled = false;
    let observedStale: FoodClientErrorCode | null = null;
    const unsubStale = subscribeFoodStale((evt) => {
      observedStale = evt.code;
    });

    getFoodService()
      .getFoodPinDetail(selectedFoodPinId)
      .then((data) => {
        unsubStale();
        if (cancelled) return;
        setFetchResult({
          key: requestKey,
          detail: data,
          error: null,
          staleCode: observedStale,
        });
        if (
          Array.isArray(data.coordinates) &&
          data.coordinates.length === 2 &&
          retrySeq === 0 &&
          useMapStore.getState().foodFlyToCoordinates === null
        ) {
          setFoodFlyToCoordinates(data.coordinates);
        }
      })
      .catch((err) => {
        unsubStale();
        if (cancelled) return;
        if (isFoodApiError(err)) {
          setFetchResult({
            key: requestKey,
            detail: null,
            error: {
              kind: classifyFoodPlaceErrorKind(err.code),
              code: err.code,
              message: err.message,
            },
            staleCode: observedStale,
          });
        } else {
          setFetchResult({
            key: requestKey,
            detail: null,
            error: {
              kind: 'retryable',
              code: 'UPSTREAM_UNAVAILABLE',
              message: t('place.unavailableBody', languageRef.current),
            },
            staleCode: observedStale,
          });
        }
      });

    return () => {
      cancelled = true;
      unsubStale();
    };
  }, [selectedFoodPinId, requestKey, retrySeq, setFoodFlyToCoordinates]);

  const currentResult =
    requestKey && fetchResult?.key === requestKey ? fetchResult : null;
  const detail = currentResult?.detail ?? null;
  const error = currentResult?.error ?? null;
  const staleCode = currentResult?.staleCode ?? null;
  const loading = Boolean(isOpen && !currentResult);

  // Fire-and-forget view beacon once per PlacePanel open (Food Map v0.4)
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

  const groupId = detail ? categoryToFoodGroup(detail.category) : null;
  const groupDef = groupId ? FOOD_GROUP_BY_ID[groupId] : null;
  const breadcrumb = detail ? formatPlaceBreadcrumb(detail, language) : '';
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

  const hasAccordionDetails = Boolean(
    detail &&
      (detail.coordinates ||
        isPresentValue(address) ||
        isPresentValue(detail.opening_hours) ||
        isPresentValue(detail.phone) ||
        websiteHref)
  );

  const useSubmitted =
    detail !== null && requestKey !== null && submittedAggregates?.key === requestKey;
  const cardRating = useSubmitted ? submittedAggregates!.rating : detail?.rating ?? null;
  const cardReviewCount = useSubmitted
    ? submittedAggregates!.reviewCount
    : detail?.review_count ?? null;

  const lng = detail?.coordinates?.[0];
  const lat = detail?.coordinates?.[1];
  const hasCoords = typeof lat === 'number' && typeof lng === 'number';
  const directionsHref = hasCoords ? buildDirectionsUrl(lat, lng) : null;

  const handleShare = async () => {
    if (!detail || typeof window === 'undefined') return;
    const absolute = buildV2PlaceShareUrl({
      placeId: detail.id,
      origin: window.location.origin,
      currentSearch: window.location.search,
    });
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: primaryName, url: absolute });
        return;
      } catch {
        // User cancelled or Web Share unavailable — fall back to copy
      }
    }
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedAction('share');
      setFoodToastMessage(t('place.linkCopied', language));
      setTimeout(() => setCopiedAction(null), 1800);
    } catch {
      const url = new URL(absolute);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
    }
  };

  const handleCopyCoords = async () => {
    if (!hasCoords) return;
    const text = formatCoordinates(lat, lng);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAction('coords');
      setFoodToastMessage(t('place.coordsCopied', language));
      setTimeout(() => setCopiedAction(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleMoreNearby = () => {
    if (!detail) return;
    setLens('food');
    if (detail.district_id) {
      setFoodDistrictPcode(detail.district_id);
    }
    closeFoodPin();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div
        data-sheet-drag
        className="flex items-start justify-between gap-3 border-b p-5 shrink-0"
        style={{ borderColor: 'var(--hud-border)' }}
      >
        <div className="min-w-0 flex-1">
          {loading && (
            <h2
              id={headingId}
              tabIndex={-1}
              className="text-lg font-bold text-[var(--hud-text)] focus:outline-none"
            >
              {t('place.loadingTitle', language)}
            </h2>
          )}

          {!loading && error && (
            <h2
              id={headingId}
              tabIndex={-1}
              className="text-lg font-bold text-[var(--hud-text)] focus:outline-none"
            >
              {error.kind === 'not_found'
                ? t('place.notFoundTitle', language)
                : t('place.unavailableTitle', language)}
            </h2>
          )}

          {!loading && detail && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={headingId}
                  tabIndex={-1}
                  className="text-xl font-bold leading-snug text-[var(--hud-text)] focus:outline-none"
                >
                  {primaryName}
                </h2>
                  {groupDef && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white dark:text-slate-950"
                      style={{ backgroundColor: 'var(--lens-food)' }}
                    >
                      {t(groupDef.labelKey, language)}
                    </span>
                  )}
                </div>

                {secondaryName && (
                  <p className="mt-0.5 text-xs font-medium text-[var(--hud-text-muted)]">
                    {secondaryName}
                  </p>
                )}

                {breadcrumb && (
                  <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[var(--hud-text-muted)]">
                    <MapPin size={12} className="shrink-0 text-[var(--lens-food)]" aria-hidden="true" />
                    <span>{breadcrumb}</span>
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <RatingSummary
                    rating={cardRating}
                    reviewCount={cardReviewCount}
                    isBangla={isBangla}
                  />
                  <span
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--hud-text-muted)] tabular-nums"
                    title={`${formatNumber(detail.view_count, language)} ${t('food.viewsUnit', language)}`}
                  >
                    <Eye size={13} className="shrink-0" aria-hidden="true" />
                    <span>
                      {formatCompactNumber(detail.view_count, language)}{' '}
                      {t('food.viewsUnit', language)}
                    </span>
                  </span>
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={t('place.close', language)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-hud-control)] text-[var(--hud-text-muted)] hover:bg-slate-900/8 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Non-blocking Stale Data Hint */}
        {staleCode && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/20 bg-amber-500/10 px-5 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
            <span>{t('food.stale', language)}</span>
            <button
              type="button"
              onClick={() => {
                triggerFoodReload();
                setRetrySeq((n) => n + 1);
              }}
              className="font-semibold underline cursor-pointer"
            >
              {t('food.retry', language)}
            </button>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar scroll-py-4 px-5 py-4 space-y-4">
          {loading && (
            <div role="status" className="space-y-4">
              <span className="sr-only">{t('place.loadingBody', language)}</span>
              <div className="grid grid-cols-3 gap-2">
                <div className="h-11 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                <div className="h-11 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
                <div className="h-11 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
              </div>
              <div className="h-44 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
              <div className="h-24 rounded-xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse motion-reduce:animate-none" />
            </div>
          )}

          {!loading && error && (
            <div
              className="rounded-xl border p-5 text-center space-y-3"
              style={{ borderColor: 'var(--hud-border)' }}
            >
              <AlertCircle
                size={28}
                className={cn(
                  'mx-auto',
                  error.kind === 'not_found'
                    ? 'text-[var(--alert-high)]'
                    : 'text-[var(--alert-critical)]'
                )}
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-[var(--hud-text)]">
                {error.kind === 'not_found'
                  ? t('place.notFoundBody', language)
                  : t('place.unavailableBody', language)}
              </p>
              {error.kind !== 'not_found' && (
                <button
                  type="button"
                  onClick={() => setRetrySeq((n) => n + 1)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-hud-control)] px-4 text-sm font-semibold text-white dark:text-slate-950 cursor-pointer"
                  style={{ backgroundColor: 'var(--map-brand)' }}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{t('food.retry', language)}</span>
                </button>
              )}
            </div>
          )}

          {!loading && detail && (
            <>
              {/* Action Row: Share | Directions | More nearby */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  data-testid="place-action-share"
                  onClick={handleShare}
                  className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-[var(--radius-hud-control)] border px-2 py-2 text-xs font-semibold text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
                  style={{ borderColor: 'var(--hud-border)' }}
                >
                  {copiedAction === 'share' ? (
                    <Check size={16} className="text-[var(--lens-food)]" aria-hidden="true" />
                  ) : (
                    <Share2 size={16} aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {copiedAction === 'share'
                      ? t('place.action.copied', language)
                      : t('place.action.share', language)}
                  </span>
                </button>

                {directionsHref ? (
                  <a
                    href={directionsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="place-action-directions"
                    className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-[var(--radius-hud-control)] border px-2 py-2 text-xs font-semibold text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
                    style={{ borderColor: 'var(--hud-border)' }}
                  >
                    <Navigation size={16} aria-hidden="true" />
                    <span className="truncate">{t('place.action.directions', language)}</span>
                  </a>
                ) : (
                  <span
                    aria-disabled="true"
                    data-testid="place-action-directions"
                    className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-[var(--radius-hud-control)] border px-2 py-2 text-xs font-semibold text-[var(--hud-text)] opacity-40"
                    style={{ borderColor: 'var(--hud-border)' }}
                  >
                    <Navigation size={16} aria-hidden="true" />
                    <span className="truncate">{t('place.action.directions', language)}</span>
                  </span>
                )}

                <button
                  type="button"
                  data-testid="place-action-more-nearby"
                  onClick={handleMoreNearby}
                  className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-[var(--radius-hud-control)] border px-2 py-2 text-xs font-semibold text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
                  style={{ borderColor: 'var(--hud-border)' }}
                >
                  <Compass size={16} aria-hidden="true" />
                  <span className="truncate">{t('place.action.moreNearby', language)}</span>
                </button>
              </div>

              {/* Hero Photo or Group Placeholder */}
              {detail.photos.length > 0 ? (
                <PhotoFigure
                  photo={detail.photos[0]}
                  placeName={primaryName}
                  isBangla={isBangla}
                  hero
                />
              ) : (
                groupId &&
                groupDef && (
                  <div
                    data-testid="place-hero-placeholder"
                    className="flex h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border"
                    style={{
                      borderColor: 'var(--hud-border)',
                      backgroundColor: isDark
                        ? 'rgba(52, 211, 153, 0.1)'
                        : 'rgba(4, 120, 87, 0.08)',
                    }}
                  >
                    <span
                      className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white dark:text-slate-950"
                      style={{ backgroundColor: 'var(--lens-food)' }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="22"
                        height="22"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        {FOOD_GROUP_SVG_PATHS[groupId].map((d) => (
                          <path key={d} d={d} />
                        ))}
                      </svg>
                    </span>
                    <span className="text-xs font-semibold text-[var(--hud-text-muted)]">
                      {t(groupDef.labelKey, language)}
                    </span>
                  </div>
                )
              )}

              {/* Description */}
              {isPresentValue(description) && (
                <p className="text-sm leading-relaxed text-[var(--hud-text)]">
                  {description}
                </p>
              )}

              {/* Cuisines */}
              {detail.cuisines.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detail.cuisines.map((c) => {
                    const meta = FOOD_CUISINE_META[c];
                    return (
                      <span
                        key={c}
                        className="rounded-full border px-2.5 py-0.5 text-xs font-medium text-[var(--hud-text)]"
                        style={{ borderColor: 'var(--hud-border)' }}
                      >
                        {isBangla ? meta.label_bn : meta.label_en}
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Details Accordion (hours, phone as tel:, website via safeHttpUrl) */}
              {hasAccordionDetails && (
                <div
                  data-testid="place-details-accordion"
                  className="overflow-hidden rounded-xl border"
                  style={{ borderColor: 'var(--hud-border)' }}
                >
                  <button
                    type="button"
                    aria-expanded={detailsOpen}
                    onClick={() => setDetailsOpen((o) => !o)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--map-brand)]"
                  >
                    <span>{t('place.detailsAccordion', language)}</span>
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className={cn(
                        'text-[var(--hud-text-muted)] transition-transform duration-[var(--motion-fast)]',
                        detailsOpen && 'rotate-180'
                      )}
                    />
                  </button>

                  {detailsOpen && (
                    <div
                      className="space-y-2.5 border-t px-4 py-3 text-sm"
                      style={{ borderColor: 'var(--hud-border)' }}
                    >
                      {isPresentValue(address) && (
                        <div className="flex items-start gap-2 text-[var(--hud-text)]">
                          <MapPin
                            size={15}
                            className="mt-0.5 shrink-0 text-[var(--hud-text-muted)]"
                            aria-hidden="true"
                          />
                          <span>{address}</span>
                        </div>
                      )}
                      {isPresentValue(detail.opening_hours) && (
                        <div className="flex items-start gap-2 text-[var(--hud-text)]">
                          <Clock
                            size={15}
                            className="mt-0.5 shrink-0 text-[var(--hud-text-muted)]"
                            aria-hidden="true"
                          />
                          <span>{detail.opening_hours}</span>
                        </div>
                      )}
                      {isPresentValue(detail.phone) && (
                        <div className="flex items-center gap-2">
                          <Phone
                            size={15}
                            className="shrink-0 text-[var(--hud-text-muted)]"
                            aria-hidden="true"
                          />
                          <a
                            href={`tel:${detail.phone}`}
                            className="font-medium text-[var(--map-brand)] hover:underline"
                          >
                            {detail.phone}
                          </a>
                        </div>
                      )}
                      {websiteHref && (
                        <div className="flex items-center gap-2 min-w-0">
                          <ExternalLink
                            size={15}
                            className="shrink-0 text-[var(--hud-text-muted)]"
                            aria-hidden="true"
                          />
                          <a
                            href={websiteHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate font-medium text-[var(--map-brand)] hover:underline"
                          >
                            {websiteHref}
                          </a>
                        </div>
                      )}
                      {hasCoords && (
                        <button
                          type="button"
                          data-testid="place-action-copy-coords"
                          onClick={handleCopyCoords}
                          className="flex min-h-[44px] items-center gap-2 font-medium text-[var(--map-brand)] cursor-pointer hover:underline focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
                        >
                          {copiedAction === 'coords' ? (
                            <Check size={15} className="shrink-0" aria-hidden="true" />
                          ) : (
                            <Copy size={15} className="shrink-0" aria-hidden="true" />
                          )}
                          <span>
                            {copiedAction === 'coords'
                              ? t('place.action.copied', language)
                              : t('place.action.copyCoords', language)}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Additional Photos (if > 1) */}
              {detail.photos.length > 1 && (
                <div className="space-y-2.5">
                  {detail.photos.slice(1).map((photo, idx) => (
                    <PhotoFigure
                      key={`${photo.thumb_url}-${idx}`}
                      photo={photo}
                      placeName={primaryName}
                      isBangla={isBangla}
                    />
                  ))}
                </div>
              )}

              {/* Video Reviews (youtube-nocookie.com only) */}
              {detail.videos.length > 0 && (
                <div className="space-y-3">
                  <h3 className="flex items-center gap-2 text-xs font-bold text-[var(--hud-text-muted)]">
                    <Video size={14} className="text-[var(--alert-critical)]" aria-hidden="true" />
                    <span>
                      {t('place.videosHeading', language, { n: detail.videos.length })}
                    </span>
                  </h3>
                  <div className="space-y-3">
                    {detail.videos.map((video) => (
                      <VideoItem key={video.video_id} video={video} isBangla={isBangla} />
                    ))}
                  </div>
                </div>
              )}

              {/* Place menu and community prices (v0.9): loads its own data; absent when it has nothing to show */}
              <PlaceMenu
                placeId={detail.id}
                language={language}
                service={getFoodService()}
                authorToken={getReviewerToken()}
              />

              {/* Guest Ratings & Reviews (v0.3) */}
              <FoodReviewsSection
                key={requestKey ?? detail.id}
                placeId={detail.id}
                isBangla={isBangla}
                onAggregatesChange={(rating, reviewCount) => {
                  if (requestKey) {
                    setSubmittedAggregates({ key: requestKey, rating, reviewCount });
                  }
                }}
              />

              {/* Mandatory ODbL / Source Attribution */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-[var(--hud-text-muted)]"
                style={{ borderColor: 'var(--hud-border)' }}
              >
                <div>
                  <span>{t('place.sourceLabel', language)}</span>
                  {osmUrl ? (
                    <a
                      href={osmUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[var(--hud-text)] hover:underline"
                    >
                      {detail.osm_attribution.text}
                    </a>
                  ) : (
                    <span className="font-medium text-[var(--hud-text)]">
                      {detail.osm_attribution.text}
                    </span>
                  )}
                </div>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                  {detail.osm_attribution.license}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
  );
}
