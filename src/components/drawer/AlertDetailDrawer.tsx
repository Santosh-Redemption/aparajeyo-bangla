'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  Clock,
  ExternalLink,
  MapPin,
  RefreshCw,
  Share2,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ALERT_CATEGORY_STYLE,
  ALERT_SEVERITY_STYLE,
  formatBstDateTime,
  getAlertsDeepLink,
  type AlertCertainty,
  type AlertDetail,
  type AlertUrgency,
} from '@/features/news';
import {
  getNewsService,
  getPortalAlertsUrl,
  isAlertsUnsupportedError,
  isNewsApiError,
} from '@/services/newsClient';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { getDistrictName } from '@/lib/geo/districtCodes';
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

const URGENCY_LABELS: Record<AlertUrgency, { en: string; bn: string }> = {
  immediate: { en: 'Immediate', bn: 'তাৎক্ষণিক' },
  expected: { en: 'Expected', bn: 'প্রত্যাশিত' },
  future: { en: 'Future', bn: 'ভবিষ্যৎ' },
  past: { en: 'Past', bn: 'অতীত' },
  unknown: { en: 'Unknown', bn: 'অজানা' },
};

const CERTAINTY_LABELS: Record<AlertCertainty, { en: string; bn: string }> = {
  observed: { en: 'Observed', bn: 'পর্যবেক্ষিত' },
  likely: { en: 'Likely', bn: 'সম্ভাব্য' },
  possible: { en: 'Possible', bn: 'আশঙ্কাজনক' },
  unlikely: { en: 'Unlikely', bn: 'অসম্ভাব্য' },
  unknown: { en: 'Unknown', bn: 'অজানা' },
};

interface AlertErrorState {
  kind: 'not_found' | 'unsupported' | 'retryable' | 'unconfigured' | 'generic';
  code: string;
  message: string;
}

export interface AlertDetailDrawerProps {
  onRequestClose?: () => void;
}

/**
 * Contract v2.2 Official Public-Safety Alert Detail Drawer.
 * Hydrates `GET /api/v1/alerts/:id` with immediate fallback to the cached `alertsList` item.
 * Escape key handling is delegated to `MapHudV2` -> `useMapKeyboard`.
 */
export function AlertDetailDrawer({ onRequestClose }: AlertDetailDrawerProps) {
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);
  const alertsList = useMapStore((s) => s.alertsList);
  const closeAlertDetail = useMapStore((s) => s.closeAlertDetail);
  const setAlertFlyToCoordinates = useMapStore((s) => s.setAlertFlyToCoordinates);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const isDark = theme === 'dark';
  const isBangla = language === 'bn';
  const isOpen = selectedAlertId !== null;

  const [fetchState, setFetchState] = useState<{
    alertId: string;
    retrySeq: number;
    detail: AlertDetail | null;
    error: AlertErrorState | null;
  } | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  const cachedItem = useMemo(
    () =>
      selectedAlertId
        ? alertsList.find((item) => item.id === selectedAlertId) ?? null
        : null,
    [alertsList, selectedAlertId]
  );

  const isMatchedFetch =
    selectedAlertId !== null &&
    fetchState !== null &&
    fetchState.alertId === selectedAlertId &&
    fetchState.retrySeq === retrySeq;

  const detail = isMatchedFetch ? fetchState.detail ?? cachedItem : cachedItem;
  const error = isMatchedFetch ? fetchState.error : null;
  const loading = selectedAlertId !== null && !isMatchedFetch && cachedItem === null;

  const handleClose = useCallback(() => {
    if (onRequestClose) {
      onRequestClose();
      return;
    }
    closeAlertDetail();
  }, [onRequestClose, closeAlertDetail]);

  useEffect(() => {
    if (!selectedAlertId) return;

    const newsService = getNewsService();
    const alertId = selectedAlertId;
    const seq = retrySeq;

    if (!newsService) {
      queueMicrotask(() => {
        setFetchState({
          alertId,
          retrySeq: seq,
          detail: cachedItem,
          error: cachedItem
            ? null
            : {
                kind: 'unconfigured',
                code: 'UNCONFIGURED',
                message: isBangla
                  ? 'সরকারি সতর্কতা API সংযুক্ত নয়।'
                  : 'Official alerts API is not configured.',
              },
        });
      });
      return;
    }

    let cancelled = false;
    newsService
      .getAlertDetail(alertId)
      .then((data) => {
        if (cancelled) return;
        setFetchState({ alertId, retrySeq: seq, detail: data, error: null });
        if (data.location_precision !== 'National' && data.coordinates) {
          setAlertFlyToCoordinates(data.coordinates);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (cachedItem) {
          setFetchState({ alertId, retrySeq: seq, detail: cachedItem, error: null });
          return;
        }
        if (isAlertsUnsupportedError(err)) {
          setFetchState({
            alertId,
            retrySeq: seq,
            detail: null,
            error: {
              kind: 'unsupported',
              code: isNewsApiError(err) ? err.code : 'UNSUPPORTED',
              message: isBangla
                ? 'এই সার্ভারে এখনো সরকারি সতর্কতা সেবা চালু হয়নি।'
                : 'Official alerts are not enabled on this server yet.',
            },
          });
          return;
        }
        if (isNewsApiError(err)) {
          if (err.code === 'ALERT_NOT_FOUND' || err.code === 'INVALID_ID') {
            setFetchState({
              alertId,
              retrySeq: seq,
              detail: null,
              error: { kind: 'not_found', code: err.code, message: err.message },
            });
            return;
          }
          setFetchState({
            alertId,
            retrySeq: seq,
            detail: null,
            error: {
              kind:
                err.code === 'UPSTREAM_UNAVAILABLE' || err.code === 'INTERNAL_ERROR'
                  ? 'retryable'
                  : 'generic',
              code: err.code,
              message: err.message,
            },
          });
          return;
        }
        setFetchState({
          alertId,
          retrySeq: seq,
          detail: null,
          error: {
            kind: 'retryable',
            code: 'UPSTREAM_UNAVAILABLE',
            message: err instanceof Error ? err.message : 'Unable to load alert detail.',
          },
        });
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAlertId, retrySeq, cachedItem, isBangla, setAlertFlyToCoordinates]);

  const handleCopyDeepLink = async () => {
    if (!detail || typeof window === 'undefined') return;
    const relative = getAlertsDeepLink({ districtId: detail.primary_district_id });
    const absolute = `${window.location.origin}${relative}`;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      window.history.replaceState(null, '', relative);
    }
  };

  if (!isOpen) return null;

  const sevMeta = detail ? ALERT_SEVERITY_STYLE[detail.severity] : null;
  const catMeta = detail ? ALERT_CATEGORY_STYLE[detail.alert_category] : null;
  const urgencyLabel = detail ? URGENCY_LABELS[detail.urgency] : null;
  const certaintyLabel = detail ? CERTAINTY_LABELS[detail.certainty] : null;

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
    : null;
  const instruction = detail
    ? isBangla
      ? detail.instruction_bn || detail.instruction_en
      : detail.instruction_en || detail.instruction_bn
    : null;
  const agency = detail
    ? isBangla
      ? detail.agency_bn || detail.agency_en
      : detail.agency_en || detail.agency_bn
    : '';

  const sourceHref = safeHttpUrl(detail?.source_url);
  const portalAlertsHref = safeHttpUrl(getPortalAlertsUrl());

  const affectedDistrictNames = detail
    ? Array.from(
        new Set(
          [detail.primary_district_id, ...detail.affected_district_ids].filter(
            (id): id is string => Boolean(id)
          )
        )
      ).map((pcode) => {
        const slug = districtPcodeToSlug(pcode);
        return {
          pcode,
          label: (slug ? getDistrictName(slug, language) : null) ?? pcode,
        };
      })
    : [];

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className="pointer-events-auto fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] md:hidden"
        onClick={handleClose}
        aria-hidden="true"
      />

      <aside
        data-testid="alert-detail-drawer"
        aria-label={isBangla ? 'সরকারি সতর্কতার বিস্তারিত' : 'Official alert details'}
        className={cn(
          'pointer-events-auto fixed z-40 flex flex-col overflow-hidden border transition-transform duration-300 ease-in-out',
          isDark
            ? 'bg-slate-950/95 backdrop-blur-xl border-slate-800 text-slate-100 shadow-2xl'
            : 'bg-white/98 backdrop-blur-xl border-slate-200 text-slate-900 shadow-2xl',
          'md:top-[var(--panel-top-offset,68px)] md:right-4 md:bottom-4 md:w-[360px] lg:w-[400px] md:rounded-[var(--radius-hud-container)]',
          'max-md:bottom-0 max-md:left-0 max-md:right-0 max-md:h-[78vh] max-md:w-full max-md:rounded-t-3xl max-md:border-b-0'
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b p-5 border-slate-200 dark:border-slate-800/80">
          <div className="min-w-0 flex-1">
            {loading && (
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {isBangla ? 'সতর্কতার তথ্য লোড হচ্ছে…' : 'Loading alert details…'}
              </h2>
            )}

            {!loading && error && !detail && (
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {error.kind === 'not_found'
                  ? isBangla
                    ? 'সতর্কতাটি পাওয়া যায়নি'
                    : 'Alert not found'
                  : isBangla
                    ? 'সরকারি সতর্কতা অনুপলব্ধ'
                    : 'Official alert unavailable'}
              </h2>
            )}

            {detail && (
              <>
                <div className="flex items-center gap-1.5 flex-wrap mb-2">
                  {sevMeta && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                      style={{ backgroundColor: sevMeta.color }}
                    >
                      <span aria-hidden="true">{sevMeta.glyph}</span>
                      <span>{isBangla ? sevMeta.label_bn : sevMeta.label_en}</span>
                    </span>
                  )}

                  {catMeta && (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border border-black/10 dark:border-white/15"
                      style={{ backgroundColor: `${catMeta.color}18`, color: catMeta.color }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: catMeta.color }}
                      />
                      <span>{isBangla ? catMeta.label_bn : catMeta.label_en}</span>
                    </span>
                  )}

                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[10px] font-semibold border',
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-300'
                        : 'bg-slate-100 border-slate-200 text-slate-700'
                    )}
                  >
                    {detail.location_precision === 'National'
                      ? isBangla
                        ? 'জাতীয়'
                        : 'National'
                      : detail.location_precision === 'Exact'
                        ? isBangla
                          ? 'সুনির্দিষ্ট স্থান'
                          : 'Exact'
                        : isBangla
                          ? 'জেলা-ব্যাপী'
                          : 'District-wide'}
                  </span>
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
                    <Building2 size={12} className="shrink-0 text-amber-500" />
                    <span>{agency}</span>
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
                title={isBangla ? 'লিংক কপি করুন' : 'Copy alert link'}
                aria-label={isBangla ? 'লিংক কপি করুন' : 'Copy alert link'}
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
              aria-label={isBangla ? 'সতর্কতা ড্রয়ার বন্ধ করুন' : 'Close alert drawer'}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-amber-500 dark:border-slate-700 dark:border-t-amber-400" />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {isBangla ? 'সরকারি সতর্কতা লোড হচ্ছে…' : 'Loading official alert…'}
              </p>
            </div>
          )}

          {!loading && error && !detail && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-5 text-center space-y-3">
              <AlertCircle
                size={28}
                className={cn(
                  'mx-auto',
                  error.kind === 'not_found' || error.kind === 'unsupported'
                    ? 'text-amber-500'
                    : 'text-red-500'
                )}
              />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {error.kind === 'not_found'
                  ? isBangla
                    ? 'এই সতর্কতাটি আর সক্রিয় নেই বা পাওয়া যায়নি।'
                    : 'This alert is no longer active or could not be found.'
                  : error.message}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{error.code}</p>
              {error.kind === 'retryable' && (
                <button
                  type="button"
                  onClick={() => setRetrySeq((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-colors cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>{isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
                </button>
              )}
              {portalAlertsHref && (
                <div className="pt-2">
                  <a
                    href={portalAlertsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    <span>{isBangla ? 'পোর্টালে সকল সতর্কতা দেখুন' : 'View Official Alerts Portal'}</span>
                    <ExternalLink size={12} />
                  </a>
                </div>
              )}
            </div>
          )}

          {detail && (
            <>
              {/* Urgency / Certainty / Issued & Expiry Metadata */}
              <div
                className={cn(
                  'rounded-xl border p-3.5 space-y-2.5',
                  isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'
                )}
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {urgencyLabel && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                      {isBangla ? 'জরুরিতা:' : 'Urgency:'}{' '}
                      {isBangla ? urgencyLabel.bn : urgencyLabel.en}
                    </span>
                  )}
                  {certaintyLabel && (
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold">
                      {isBangla ? 'নিশ্চয়তা:' : 'Certainty:'}{' '}
                      {isBangla ? certaintyLabel.bn : certaintyLabel.en}
                    </span>
                  )}
                </div>

                <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} className="shrink-0" />
                      <span>{isBangla ? 'প্রকাশিত:' : 'Issued:'}</span>
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                      {formatBstDateTime(detail.issued_at, language)} BST
                    </span>
                  </div>
                  {detail.expires_at && (
                    <div className="flex items-center justify-between gap-2">
                      <span>{isBangla ? 'মেয়াদ:' : 'Expires:'}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200 tabular-nums">
                        {formatBstDateTime(detail.expires_at, language)} BST
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Affected Districts */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <MapPin size={12} className="text-amber-500" />
                  <span>{isBangla ? 'আওতাভুক্ত এলাকা' : 'Affected Areas'}</span>
                </h3>
                {affectedDistrictNames.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {affectedDistrictNames.map((d) => (
                      <span
                        key={d.pcode}
                        className={cn(
                          'px-2.5 py-1 rounded-full text-xs font-semibold border',
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-slate-200'
                            : 'bg-slate-100 border-slate-200 text-slate-800'
                        )}
                      >
                        {d.label}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {isBangla
                      ? 'সারা দেশ (জাতীয় পর্যায়ের সতর্কতা)'
                      : 'Nationwide (all districts)'}
                  </p>
                )}
              </div>

              {/* Summary */}
              {summary && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {isBangla ? 'সতর্কবার্তা সারসংক্ষেপ' : 'Summary'}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line">
                    {summary}
                  </p>
                </div>
              )}

              {/* Safety Instructions */}
              {instruction && (
                <div
                  className={cn(
                    'rounded-xl border p-4 space-y-1.5',
                    isDark
                      ? 'bg-amber-950/30 border-amber-500/35 text-amber-100'
                      : 'bg-amber-50 border-amber-300 text-amber-950'
                  )}
                >
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    <ShieldAlert size={14} />
                    <span>{isBangla ? 'নিরাপত্তা নির্দেশনা' : 'Recommended Instructions'}</span>
                  </h3>
                  <p className="text-sm leading-relaxed whitespace-pre-line">{instruction}</p>
                </div>
              )}

              {/* Outbound Agency Source & News Portal Alerts Links */}
              <div className="space-y-2.5 pt-2">
                {sourceHref && (
                  <a
                    href={sourceHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      'flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition-colors',
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800'
                        : 'bg-slate-100 border-slate-300 text-slate-900 hover:bg-slate-200'
                    )}
                  >
                    <AlertTriangle size={14} className="text-amber-500" />
                    <span>
                      {isBangla ? 'মূল সরকারি বিজ্ঞপ্তি দেখুন' : 'Official Agency Source'}
                    </span>
                    <ExternalLink size={13} />
                  </a>
                )}

                {portalAlertsHref && (
                  <a
                    href={portalAlertsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-colors"
                  >
                    <ShieldAlert size={14} />
                    <span>{isBangla ? 'সকল সরকারি সতর্কতা দেখুন' : 'All Official Alerts'}</span>
                    <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
