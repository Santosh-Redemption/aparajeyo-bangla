'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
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
  Star,
  Ticket,
  Video,
  X,
} from 'lucide-react';
import {
  TRAVEL_SEASON_LABELS,
  getTravelDeepLink,
  getTravelDisplayName,
  getTravelYouTubeEmbedUrl,
  type TravelClientErrorCode,
  type TravelPhoto,
  type TravelPinDetail,
  type TravelVideo,
} from '@/features/travel';
import {
  getTravelService,
  isTravelServiceError,
  subscribeTravelStale,
} from '@/services/travelClient';
import {
  categoryToTravelGlyph,
  getTravelCategoryLabel,
} from '@/lib/travelMeta';
import { TRAVEL_GLYPH_SVG_PATHS } from '@/components/map/icons';
import {
  buildDirectionsUrl,
  formatCoordinates,
  formatPlaceBreadcrumb,
  isPresentValue,
} from '@/lib/panelHelpers';
import {
  formatCompactNumber,
  formatDecimal,
  formatNumber,
  t,
} from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { areTravelCoordsEqual } from '@/components/map/hooks/useTravelPinsSync';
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

function TravelPhotoFigure({
  photo,
  placeName,
  isBangla,
  hero = false,
}: {
  photo: TravelPhoto;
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
          data-testid={hero ? 'travel-photo-toggle' : undefined}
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
              expanded ? 'max-h-[420px]' : hero ? 'h-48' : 'h-40'
            )}
          />
        </button>
      ) : (
        <div className="flex h-28 w-full flex-col items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-900 text-[var(--hud-text-muted)] px-3 text-center">
          <ImageOff size={18} aria-hidden="true" />
          <span className="text-xs font-medium">{t('place.photoUnavailable', lang)}</span>
        </div>
      )}

      {/* Mandatory Wikimedia / Photo Credit (Handoff §4.4) */}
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
            <span className="font-medium text-[var(--hud-text)]">{photo.credit.author}</span>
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

function TravelVideoItem({
  video,
  isBangla,
}: {
  video: TravelVideo;
  isBangla: boolean;
}) {
  let embedUrl: string | null = null;
  try {
    embedUrl = getTravelYouTubeEmbedUrl(video.video_id, video.start_seconds);
  } catch {
    embedUrl = null;
  }
  if (!embedUrl) return null;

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
              <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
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

interface TravelPlaceFetchResult {
  key: string;
  detail: TravelPinDetail | null;
  error: {
    kind: 'not_found' | 'retryable';
    code: TravelClientErrorCode;
    message: string;
  } | null;
  staleCode: TravelClientErrorCode | null;
}

export interface TravelPlacePanelV2Props {
  headingId?: string;
  onRequestClose?: () => void;
}

/**
 * Map UI v2 Travel Rich Pin Card rendered inside `MapPanel` (Contract v0.1):
 * Hydrates `TravelPinDetail`, fires `recordTravelPinView` once per open, displays
 * signed imgproxy photos + Wikimedia Commons attribution, best visiting seasons,
 * entry fee note, privacy-enhanced `youtube-nocookie.com` vlogs, and ODbL / CDLA attribution.
 */
export function TravelPlacePanelV2({
  headingId = 'map-panel-heading',
  onRequestClose,
}: TravelPlacePanelV2Props) {
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const closeTravelPin = useMapStore((s) => s.closeTravelPin);
  const setLens = useMapStore((s) => s.setLens);
  const setTravelDistrictPcode = useMapStore((s) => s.setTravelDistrictPcode);
  const setTravelFlyToCoordinates = useMapStore((s) => s.setTravelFlyToCoordinates);
  const setFoodToastMessage = useMapStore((s) => s.setFoodToastMessage);
  const triggerTravelReload = useMapStore((s) => s.triggerTravelReload);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  useEffect(() => {
    if (!selectedTravelPinId) return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(headingId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [headingId, selectedTravelPinId]);

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const isOpen = selectedTravelPinId !== null;

  const [retrySeq, setRetrySeq] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copiedAction, setCopiedAction] = useState<'share' | 'coords' | null>(null);

  const requestKey = selectedTravelPinId ? `${selectedTravelPinId}:${retrySeq}` : null;
  const [fetchResult, setFetchResult] = useState<TravelPlaceFetchResult | null>(null);
  const lastRecordedViewPinIdRef = useRef<string | null>(null);
  const languageRef = useRef(language);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const scheduleCopiedReset = useCallback(() => {
    if (copiedTimerRef.current !== null) {
      clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = setTimeout(() => {
      copiedTimerRef.current = null;
      setCopiedAction(null);
    }, 1800);
  }, []);

  const handleClose = useCallback(() => {
    if (onRequestClose) {
      onRequestClose();
      return;
    }
    closeTravelPin();
  }, [onRequestClose, closeTravelPin]);

  useEffect(() => {
    if (!selectedTravelPinId || !requestKey) return;
    let cancelled = false;
    let observedStale: TravelClientErrorCode | null = null;
    const unsubStale = subscribeTravelStale((evt) => {
      observedStale = evt.code;
    });

    getTravelService()
      .getTravelPinDetail(selectedTravelPinId)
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
          !areTravelCoordsEqual(
            useMapStore.getState().travelFlyToCoordinates,
            data.coordinates
          )
        ) {
          setTravelFlyToCoordinates(data.coordinates);
        }
      })
      .catch((err) => {
        unsubStale();
        if (cancelled) return;
        if (isTravelServiceError(err)) {
          const isNotFound =
            err.code === 'TRAVEL_PLACE_NOT_FOUND' ||
            err.code === 'NOT_FOUND' ||
            err.code === 'INVALID_ID';
          setFetchResult({
            key: requestKey,
            detail: null,
            error: {
              kind: isNotFound ? 'not_found' : 'retryable',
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
              message: t('travel.place.unavailableBody', languageRef.current),
            },
            staleCode: observedStale,
          });
        }
      });

    return () => {
      cancelled = true;
      unsubStale();
    };
  }, [selectedTravelPinId, requestKey, setTravelFlyToCoordinates]);

  const currentResult =
    requestKey && fetchResult?.key === requestKey ? fetchResult : null;
  const detail = currentResult?.detail ?? null;
  const error = currentResult?.error ?? null;
  const staleCode = currentResult?.staleCode ?? null;
  const loading = Boolean(isOpen && !currentResult);

  // Fire-and-forget view beacon once per Travel place open (Handoff §2.1 & §3.3)
  useEffect(() => {
    if (!selectedTravelPinId) {
      lastRecordedViewPinIdRef.current = null;
      return;
    }
    if (!detail || detail.id !== selectedTravelPinId) return;
    if (lastRecordedViewPinIdRef.current === detail.id) return;
    lastRecordedViewPinIdRef.current = detail.id;
    void getTravelService().recordTravelPinView(detail.id);
  }, [selectedTravelPinId, detail]);

  const primaryName = detail ? getTravelDisplayName(detail, language) : '';
  const secondaryName = detail
    ? isBangla
      ? detail.name_en && detail.name_en !== primaryName
        ? detail.name_en
        : null
      : detail.name_bn && detail.name_bn !== primaryName
        ? detail.name_bn
        : null
    : null;

  const glyphId = detail ? categoryToTravelGlyph(detail.category) : null;
  const categoryLabel = detail ? getTravelCategoryLabel(detail.category, language) : '';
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

  const lng = detail?.coordinates?.[0];
  const lat = detail?.coordinates?.[1];
  const hasCoords = typeof lat === 'number' && typeof lng === 'number';
  const directionsHref = hasCoords ? buildDirectionsUrl(lat, lng) : null;

  const handleShare = async () => {
    if (!detail || typeof window === 'undefined') return;
    const relative = getTravelDeepLink({
      districtId: detail.district_id,
      pinId: detail.id,
    });
    const absolute = `${window.location.origin}${relative}`;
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
      scheduleCopiedReset();
    } catch {
      window.history.replaceState(window.history.state, '', relative);
    }
  };

  const handleCopyCoords = async () => {
    if (!hasCoords) return;
    const text = formatCoordinates(lat, lng);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAction('coords');
      setFoodToastMessage(t('place.coordsCopied', language));
      scheduleCopiedReset();
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleMoreNearby = () => {
    if (!detail) return;
    setLens('travel');
    if (detail.district_id) {
      setTravelDistrictPcode(detail.district_id);
    }
    closeTravelPin();
  };

  return (
    <div data-testid="travel-place-panel-body" className="flex min-h-0 flex-1 flex-col">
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
              {t('travel.place.loadingTitle', language)}
            </h2>
          )}

          {!loading && error && (
            <h2
              id={headingId}
              tabIndex={-1}
              className="text-lg font-bold text-[var(--hud-text)] focus:outline-none"
            >
              {error.kind === 'not_found'
                ? t('travel.place.notFoundTitle', language)
                : t('travel.place.unavailableTitle', language)}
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
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white dark:text-slate-950"
                  style={{ backgroundColor: 'var(--lens-travel)' }}
                >
                  {categoryLabel}
                </span>
              </div>

              {secondaryName && (
                <p className="mt-0.5 text-xs font-medium text-[var(--hud-text-muted)]">
                  {secondaryName}
                </p>
              )}

              {breadcrumb && (
                <p className="mt-1 flex items-center gap-1 text-xs font-medium text-[var(--hud-text-muted)]">
                  <MapPin
                    size={12}
                    className="shrink-0 text-[var(--lens-travel)]"
                    aria-hidden="true"
                  />
                  <span>{breadcrumb}</span>
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                {detail.rating !== null && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    <Star
                      size={13}
                      className="shrink-0 fill-amber-400 text-amber-400"
                      aria-hidden="true"
                    />
                    <span>{formatDecimal(detail.rating, language, 1)}</span>
                    {detail.review_count !== null && (
                      <span className="text-[var(--hud-text-muted)] font-normal">
                        ({formatNumber(detail.review_count, language)})
                      </span>
                    )}
                  </span>
                )}
                <span
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--hud-text-muted)] tabular-nums"
                  title={`${formatNumber(detail.view_count, language)} ${t('travel.viewsUnit', language)}`}
                >
                  <Eye size={13} className="shrink-0" aria-hidden="true" />
                  <span>
                    {formatCompactNumber(detail.view_count, language)}{' '}
                    {t('travel.viewsUnit', language)}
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
          <span>{t('travel.stale', language)}</span>
          <button
            type="button"
            onClick={() => {
              triggerTravelReload();
              setRetrySeq((n) => n + 1);
            }}
            className="font-semibold underline cursor-pointer"
          >
            {t('travel.retry', language)}
          </button>
        </div>
      )}

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto custom-scrollbar scroll-py-4 px-5 py-4 space-y-4">
        {loading && (
          <div role="status" className="space-y-4">
            <span className="sr-only">{t('travel.place.loadingBody', language)}</span>
            <div className="h-44 rounded-xl bg-slate-200/80 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
            <div className="grid grid-cols-3 gap-2">
              <div className="h-11 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
              <div className="h-11 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
              <div className="h-11 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
            </div>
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
                ? t('travel.place.notFoundBody', language)
                : t('travel.place.unavailableBody', language)}
            </p>
            {error.kind !== 'not_found' && (
              <button
                type="button"
                onClick={() => setRetrySeq((n) => n + 1)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-hud-control)] px-4 text-sm font-semibold text-white dark:text-slate-950 cursor-pointer"
                style={{ backgroundColor: 'var(--map-brand)' }}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{t('travel.retry', language)}</span>
              </button>
            )}
          </div>
        )}

        {!loading && detail && (
          <>
            {/* Hero Photo or Category Glyph Placeholder */}
            {detail.photos.length > 0 ? (
              <TravelPhotoFigure
                photo={detail.photos[0]}
                placeName={primaryName}
                isBangla={isBangla}
                hero
              />
            ) : (
              glyphId && (
                <div
                  data-testid="travel-place-hero-placeholder"
                  className="flex h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border"
                  style={{
                    borderColor: 'var(--hud-border)',
                    backgroundColor: isDark
                      ? 'rgba(167, 139, 250, 0.12)'
                      : 'rgba(124, 58, 237, 0.08)',
                  }}
                >
                  <span
                    className="inline-flex h-12 w-12 items-center justify-center rounded-full text-white dark:text-slate-950"
                    style={{ backgroundColor: 'var(--lens-travel)' }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="22"
                      height="22"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      {TRAVEL_GLYPH_SVG_PATHS[glyphId].map((d) => (
                        <path key={d} d={d} />
                      ))}
                    </svg>
                  </span>
                  <span className="text-xs font-semibold text-[var(--hud-text-muted)]">
                    {categoryLabel}
                  </span>
                </div>
              )
            )}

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
                  <Check size={16} className="text-[var(--lens-travel)]" aria-hidden="true" />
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

            {/* Description */}
            {isPresentValue(description) && (
              <p className="text-sm leading-relaxed text-[var(--hud-text)]">{description}</p>
            )}

            {/* Recommended Visiting Seasons */}
            {detail.best_seasons.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hud-text-muted)]">
                  <Calendar size={13} className="text-[var(--lens-travel)]" aria-hidden="true" />
                  <span>{t('travel.place.bestSeasons', language)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {detail.best_seasons.map((season) => (
                    <span
                      key={season}
                      className="rounded-full border px-2.5 py-0.5 text-xs font-medium text-[var(--hud-text)]"
                      style={{ borderColor: 'var(--hud-border)' }}
                    >
                      {TRAVEL_SEASON_LABELS[season][language]}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Entry Fee / Ticket Note */}
            {isPresentValue(detail.entry_fee_note) && (
              <div
                className="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs"
                style={{ borderColor: 'var(--hud-border)' }}
              >
                <Ticket
                  size={15}
                  className="mt-0.5 shrink-0 text-[var(--lens-travel)]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <span className="font-semibold text-[var(--hud-text-muted)]">
                    {t('travel.place.entryFee', language)}:{' '}
                  </span>
                  <span className="font-medium text-[var(--hud-text)]">
                    {detail.entry_fee_note}
                  </span>
                </div>
              </div>
            )}

            {/* Details Accordion (address, opening_hours, phone, website) */}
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
                  <TravelPhotoFigure
                    key={`${photo.thumb_url}-${idx}`}
                    photo={photo}
                    placeName={primaryName}
                    isBangla={isBangla}
                  />
                ))}
              </div>
            )}

            {/* Privacy-Enhanced YouTube Vlogs (youtube-nocookie.com via getTravelYouTubeEmbedUrl) */}
            {detail.videos.length > 0 && (
              <div className="space-y-3">
                <h3 className="flex items-center gap-2 text-xs font-bold text-[var(--hud-text-muted)]">
                  <Video
                    size={14}
                    className="text-[var(--lens-travel)]"
                    aria-hidden="true"
                  />
                  <span>
                    {t('travel.place.videosHeading', language, {
                      n: detail.videos.length,
                    })}
                  </span>
                </h3>
                <div className="space-y-3">
                  {detail.videos.map((video) => (
                    <TravelVideoItem
                      key={`${video.video_id}-${video.start_seconds ?? 0}`}
                      video={video}
                      isBangla={isBangla}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Mandatory ODbL / CDLA-Permissive-2.0 Source Attribution (Handoff §4.4) */}
            <div
              data-testid="travel-osm-attribution"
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
