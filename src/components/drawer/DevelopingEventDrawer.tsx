'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  MapPin,
  Radio,
  X,
} from 'lucide-react';
import {
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  OUTLET_SCOPE_META,
  getCorroborationMeta,
  type ArticleSource,
  type DevelopingEventDevelopmentItem,
  type DevelopingEventSummary,
} from '@/features/news';
import { getPortalClusterUrl, getPortalEventUrl } from '@/services/newsClient';
import { renderSummaryWithCitations, safeHttpUrl } from '@/lib/newsCitations';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { formatNumber, reportedByLabel, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { formatStoryTime } from '@/components/map/banglaTime';
import { cn } from '@/lib/utils';
import { drawerCloseButtonClass, drawerHeaderClass } from './drawerShell';
import {
  formatCompactOutletCount,
  normalizeCorroborationScore,
} from './NewsPinDrawer';
import { EVENT_PAGE_SIZE, paginateEventSteps } from '@/lib/eventPagination';

export interface DevelopingEventDrawerProps {
  headingId?: string;
  onRequestClose?: () => void;
}

function getStatusLabel(status: DevelopingEventSummary['status'], isBn: boolean): string {
  switch (status) {
    case 'developing':
      return isBn ? 'চলমান' : 'Developing';
    case 'monitoring':
      return isBn ? 'নজরদারি' : 'Monitoring';
    case 'resolved':
      return isBn ? 'সমাধান হয়েছে' : 'Resolved';
    case 'archived':
      return isBn ? 'সংরক্ষিত' : 'Archived';
  }
}

function StepInlineEvidence({
  step,
  isBn,
  isDark,
}: {
  step: DevelopingEventDevelopmentItem;
  isBn: boolean;
  isDark: boolean;
}) {
  const { cluster } = step;
  const summary = isBn
    ? cluster.summary_bn || cluster.summary_en
    : cluster.summary_en || cluster.summary_bn;
  const portalUrl =
    safeHttpUrl(cluster.portal_url) ?? safeHttpUrl(getPortalClusterUrl(cluster.id));

  const sourceById = useMemo(() => {
    const map = new Map<string, ArticleSource>();
    for (const s of cluster.sources) {
      map.set(s.outlet_id, s);
    }
    return map;
  }, [cluster.sources]);

  return (
    <div
      data-testid={`event-step-evidence-${cluster.id}`}
      className={cn(
        'mt-2.5 border-t pt-2.5 space-y-3 text-xs',
        isDark ? 'border-slate-800' : 'border-slate-200'
      )}
    >
      {summary && (
        <p
          className={cn(
            'leading-relaxed',
            isDark ? 'text-slate-300' : 'text-slate-700'
          )}
        >
          {renderSummaryWithCitations(summary, cluster.sources, isDark)}
        </p>
      )}

      {cluster.fact_attributions.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-[var(--hud-text-muted)]">
            {isBn ? 'তথ্যসূত্র ও দাবি' : 'Key Claims & Attribution'}
          </p>
          <ul className="space-y-1.5">
            {cluster.fact_attributions.map((fact, idx) => {
              const claim = isBn
                ? fact.claim_bn || fact.claim_en
                : fact.claim_en || fact.claim_bn;
              return (
                <li
                  key={idx}
                  className={cn(
                    'rounded-lg border p-2',
                    isDark
                      ? 'border-slate-800 bg-slate-900/70'
                      : 'border-slate-200 bg-slate-50/80'
                  )}
                >
                  <p className="leading-snug text-[var(--hud-text)]">{claim}</p>
                  {fact.outlet_ids.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {fact.outlet_ids.map((oid) => {
                        const src = sourceById.get(oid);
                        const label = src
                          ? isBn
                            ? src.outlet_name_bn || src.outlet_name_en
                            : src.outlet_name_en || src.outlet_name_bn
                          : oid;
                        const href = safeHttpUrl(src?.url);
                        return href ? (
                          <a
                            key={oid}
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                              'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold underline decoration-slate-400/70 underline-offset-2 hover:decoration-current',
                              isDark
                                ? 'bg-slate-800 text-slate-200'
                                : 'bg-white text-[var(--hud-text)] border border-slate-200'
                            )}
                          >
                            <span>{label}</span>
                            <ExternalLink size={9} aria-hidden="true" />
                          </a>
                        ) : (
                          <span
                            key={oid}
                            className="inline-flex rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {cluster.sources.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-[var(--hud-text-muted)]">
            {isBn
              ? `উৎসসমূহ (${formatNumber(cluster.sources.length, 'bn')})`
              : `Sources (${cluster.sources.length})`}
          </p>
          <ul className="space-y-1">
            {cluster.sources.map((src) => {
              const href = safeHttpUrl(src.url);
              const outlet = isBn
                ? src.outlet_name_bn || src.outlet_name_en
                : src.outlet_name_en || src.outlet_name_bn;
              const scopeMeta = OUTLET_SCOPE_META[src.outlet_scope] ?? OUTLET_SCOPE_META.local;
              return (
                <li
                  key={`${src.outlet_id}-${src.url}`}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5',
                    isDark ? 'border-slate-800 bg-slate-900/50' : 'border-slate-200 bg-white'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.2 text-[10px] font-bold',
                          scopeMeta.badgeClass
                        )}
                      >
                        {isBn ? scopeMeta.short_bn : scopeMeta.short_en}
                      </span>
                      <span className="truncate font-semibold text-[var(--hud-text)]">
                        {outlet}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-[var(--hud-text-muted)]">
                      {src.title}
                    </p>
                  </div>
                  {href && (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={isBn ? `${outlet} প্রতিবেদন` : `${outlet} article`}
                      className="shrink-0 rounded p-1 text-[var(--hud-text-muted)] hover:bg-slate-900/6 hover:text-[var(--hud-text)] dark:hover:bg-white/10"
                    >
                      <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {portalUrl && (
        <a
          href={portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[var(--hud-text)] underline decoration-slate-400/70 underline-offset-2 hover:decoration-current"
        >
          <span>{isBn ? 'পোর্টালে এই আপডেট পড়ুন' : 'Read this update on Portal'}</span>
          <ExternalLink size={11} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

/**
 * Contract v2.5 Event Story Mode chronological timeline drawer.
 * Step inspection happens strictly inline inside this drawer — never opens `NewsPinDrawer`.
 */
export function DevelopingEventDrawer({
  headingId = 'map-panel-heading',
  onRequestClose,
}: DevelopingEventDrawerProps) {
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const detail = useMapStore((s) => s.activeDevelopingEventDetail);
  const developingEvents = useMapStore((s) => s.developingEvents);
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const selectedEventStepId = useMapStore((s) => s.selectedEventStepId);
  const selectedEventStepFocusNonce = useMapStore((s) => s.selectedEventStepFocusNonce);
  const eventLocationFilter = useMapStore((s) => s.eventLocationFilter);
  const eventLocationFilterFocusNonce = useMapStore((s) => s.eventLocationFilterFocusNonce);
  const eventCategoryFilter = useMapStore((s) => s.eventCategoryFilter);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);
  const exitDevelopingEvent = useMapStore((s) => s.exitDevelopingEvent);
  const selectEventStep = useMapStore((s) => s.selectEventStep);
  const setEventLocationFilter = useMapStore((s) => s.setEventLocationFilter);
  const setEventCategoryFilter = useMapStore((s) => s.setEventCategoryFilter);
  const setHoveredEventDistrictSlug = useMapStore((s) => s.setHoveredEventDistrictSlug);

  const isOpen = activeDevelopingEventId !== null;
  const isDark = theme === 'dark';
  const isBn = language === 'bn';

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const stepRowRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const lastHandledFocusNonceRef = useRef(0);
  const stepPulseTimerRef = useRef<number | null>(null);
  const [focusPulseStepId, setFocusPulseStepId] = useState<string | null>(null);
  const timelineSectionRef = useRef<HTMLElement | null>(null);
  const timelineHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const lastHandledFilterFocusNonceRef = useRef(0);
  const timelinePulseTimerRef = useRef<number | null>(null);
  const [focusPulseTimeline, setFocusPulseTimeline] = useState(false);

  // Clear pending focus-pulse timers only when the drawer unmounts
  useEffect(
    () => () => {
      if (stepPulseTimerRef.current !== null) {
        window.clearTimeout(stepPulseTimerRef.current);
        stepPulseTimerRef.current = null;
      }
      if (timelinePulseTimerRef.current !== null) {
        window.clearTimeout(timelinePulseTimerRef.current);
        timelinePulseTimerRef.current = null;
      }
    },
    []
  );

  // Clear bidirectional district hover when drawer unmounts
  useEffect(
    () => () => setHoveredEventDistrictSlug(null),
    [setHoveredEventDistrictSlug]
  );

  // Ensure heading receives focus when DevelopingEventDrawer finishes lazy-mounting
  useEffect(() => {
    if (!activeDevelopingEventId) return;
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(headingId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [headingId, activeDevelopingEventId]);

  const handleClose = useCallback(() => {
    if (onRequestClose) {
      onRequestClose();
      return;
    }
    exitDevelopingEvent();
  }, [onRequestClose, exitDevelopingEvent]);

  const allActiveEvents = useMemo(() => {
    const out: DevelopingEventSummary[] = [];
    if (developingEvents.spotlight) out.push(developingEvents.spotlight);
    for (const ev of developingEvents.others) {
      if (!out.some((item) => item.id === ev.id)) out.push(ev);
    }
    return out;
  }, [developingEvents]);

  const fallbackSummary = useMemo(
    () => allActiveEvents.find((ev) => ev.id === activeDevelopingEventId) ?? null,
    [allActiveEvents, activeDevelopingEventId]
  );

  const headerData = detail ?? fallbackSummary;

  const dayAndLocationSteps = useMemo(() => {
    if (!detail) return [];
    const allowedIds = eventLocationFilter ? new Set(eventLocationFilter.clusterIds) : null;
    return detail.developments
      .filter((d) => {
        if (selectedEventBstDate !== null && d.bst_date !== selectedEventBstDate) return false;
        if (allowedIds && !allowedIds.has(d.cluster.id)) return false;
        return true;
      })
      .slice()
      .sort((a, b) => a.step_no - b.step_no);
  }, [detail, selectedEventBstDate, eventLocationFilter]);

  const categoryChips = useMemo(() => {
    if (dayAndLocationSteps.length <= 5 && eventCategoryFilter === null) return [];
    const counts = new Map<string, number>();
    for (const step of dayAndLocationSteps) {
      counts.set(step.cluster.category, (counts.get(step.cluster.category) ?? 0) + 1);
    }
    if (counts.size <= 1 && eventCategoryFilter === null) return [];
    const top = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    if (eventCategoryFilter && !top.some(([cat]) => cat === eventCategoryFilter)) {
      top.push([eventCategoryFilter, counts.get(eventCategoryFilter) ?? 0]);
    }
    return top;
  }, [dayAndLocationSteps, eventCategoryFilter]);

  const visibleSteps = useMemo(() => {
    if (!eventCategoryFilter) return dayAndLocationSteps;
    return dayAndLocationSteps.filter((d) => d.cluster.category === eventCategoryFilter);
  }, [dayAndLocationSteps, eventCategoryFilter]);

  // How far back the timeline reaches, kept per event and day so switching starts over
  const pageKey = `${activeDevelopingEventId}|${selectedEventBstDate}|${eventLocationFilter?.labelEn ?? ''}|${eventCategoryFilter ?? ''}`;
  const [page, setPage] = useState<{
    key: string;
    anchorId: string | null;
    count: number;
    extraBefore: number;
    extraAfter: number;
  }>({
    key: pageKey,
    anchorId: selectedEventStepId,
    count: EVENT_PAGE_SIZE,
    extraBefore: 0,
    extraAfter: 0,
  });
  const samePage = page.key === pageKey;
  const sameAnchor = samePage && page.anchorId === selectedEventStepId;
  const activeCount = samePage ? page.count : EVENT_PAGE_SIZE;
  const activeExtraBefore = sameAnchor ? page.extraBefore : 0;
  const activeExtraAfter = sameAnchor ? page.extraAfter : 0;
  const {
    shown: shownSteps,
    hiddenCount,
    hiddenNewerCount,
  } = useMemo(
    () =>
      paginateEventSteps(
        visibleSteps,
        activeCount,
        selectedEventStepId,
        activeExtraBefore,
        activeExtraAfter
      ),
    [visibleSteps, activeCount, selectedEventStepId, activeExtraBefore, activeExtraAfter]
  );

  const selectedShownIndex = selectedEventStepId
    ? shownSteps.findIndex((s) => s.cluster.id === selectedEventStepId)
    : -1;

  // Auto-scroll, focus, and highlight expanded evidence when a step is selected from the map
  useEffect(() => {
    if (
      !selectedEventStepId ||
      !detail ||
      selectedEventStepFocusNonce === 0 ||
      selectedEventStepFocusNonce === lastHandledFocusNonceRef.current
    ) {
      return;
    }

    const rowEl = stepRowRefs.current.get(selectedEventStepId);
    const container = scrollBodyRef.current;
    if (!rowEl || !container) return;

    let raf1 = 0;
    let raf2 = 0;
    const nonce = selectedEventStepFocusNonce;
    const stepId = selectedEventStepId;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const c = scrollBodyRef.current;
        const el = stepRowRefs.current.get(stepId);
        if (!c || !el) return;

        lastHandledFocusNonceRef.current = nonce;
        setFocusPulseStepId(stepId);
        if (stepPulseTimerRef.current !== null) {
          window.clearTimeout(stepPulseTimerRef.current);
        }
        stepPulseTimerRef.current = window.setTimeout(() => {
          stepPulseTimerRef.current = null;
          setFocusPulseStepId((curr) => (curr === stepId ? null : curr));
        }, 1400);

        const reducedMotion = Boolean(
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        );
        const targetTop = Math.max(
          0,
          c.scrollTop + (el.getBoundingClientRect().top - c.getBoundingClientRect().top) - 12
        );
        c.scrollTo({ top: targetTop, behavior: reducedMotion ? 'auto' : 'smooth' });
        el.querySelector<HTMLButtonElement>('[data-event-step-toggle]')?.focus({
          preventScroll: true,
        });
      });
    });

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [selectedEventStepId, selectedEventStepFocusNonce, detail, shownSteps]);

  // Auto-scroll, focus, and highlight filtered Timeline when a cluster or district milestone is clicked on the map
  useEffect(() => {
    if (
      !eventLocationFilter ||
      !detail ||
      eventLocationFilterFocusNonce === 0 ||
      eventLocationFilterFocusNonce === lastHandledFilterFocusNonceRef.current
    ) {
      return;
    }

    if (!timelineSectionRef.current || !scrollBodyRef.current) return;

    let raf1 = 0;
    let raf2 = 0;
    const nonce = eventLocationFilterFocusNonce;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const c = scrollBodyRef.current;
        const sec = timelineSectionRef.current;
        if (!c || !sec) return;

        lastHandledFilterFocusNonceRef.current = nonce;
        setFocusPulseTimeline(true);
        if (timelinePulseTimerRef.current !== null) {
          window.clearTimeout(timelinePulseTimerRef.current);
        }
        timelinePulseTimerRef.current = window.setTimeout(() => {
          timelinePulseTimerRef.current = null;
          setFocusPulseTimeline(false);
        }, 1400);

        const reducedMotion = Boolean(
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        );
        const targetTop = Math.max(
          0,
          c.scrollTop + (sec.getBoundingClientRect().top - c.getBoundingClientRect().top) - 12
        );
        c.scrollTo({ top: targetTop, behavior: reducedMotion ? 'auto' : 'smooth' });
        timelineHeadingRef.current?.focus({ preventScroll: true });
      });
    });

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [eventLocationFilter, eventLocationFilterFocusNonce, detail]);

  if (!isOpen) return null;

  const isCrisis = headerData?.sensitivity_tier === 'crisis';
  const accentColor = isCrisis ? '#b91c1c' : '#1d4ed8';
  const title = headerData
    ? isBn
      ? headerData.title_bn || headerData.title_en
      : headerData.title_en || headerData.title_bn
    : isBn
      ? 'চলমান ঘটনার বিবরণ লোড হচ্ছে…'
      : 'Loading event timeline…';
  const situationSummary = headerData
    ? isBn
      ? headerData.situation_summary_bn || headerData.situation_summary_en
      : headerData.situation_summary_en || headerData.situation_summary_bn
    : '';
  const dossierUrl = headerData
    ? safeHttpUrl(headerData.portal_url) ?? safeHttpUrl(getPortalEventUrl(headerData.id))
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <div
        data-sheet-drag
        className={cn('space-y-2.5', drawerHeaderClass(isDark))}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {headerData && (
              <span
                className="inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: accentColor }}
              >
                <Radio size={11} aria-hidden="true" />
                <span>
                  {isCrisis
                    ? isBn
                      ? 'সংকট'
                      : 'Crisis'
                    : isBn
                      ? 'আলোচিত'
                      : 'Trending'}
                  {' · '}
                  {getStatusLabel(headerData.status, isBn)}
                </span>
              </span>
            )}
            {headerData && (
              <span className="text-[11px] font-medium text-[var(--hud-text-muted)] tabular-nums">
                {isBn
                  ? `${formatNumber(headerData.distinct_bst_days, 'bn')} দিন · ${formatNumber(headerData.cluster_count, 'bn')} আপডেট`
                  : `${headerData.distinct_bst_days}d · ${headerData.cluster_count} updates`}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid="developing-event-drawer-close"
            data-drawer-close
            onClick={handleClose}
            aria-label={isBn ? 'ইভেন্ট মোড বন্ধ করুন' : 'Close event timeline'}
            className={cn('-mr-2.5 -my-2.5', drawerCloseButtonClass(isDark))}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <h2
          id={headingId}
          tabIndex={-1}
          className="text-base font-bold leading-snug tracking-tight text-[var(--hud-text)] focus:outline-none"
        >
          {title}
        </h2>

        {allActiveEvents.length > 1 && activeDevelopingEventId && (
          <label className="block">
            <span className="sr-only">
              {isBn ? 'অন্য চলমান ঘটনা বেছে নিন' : 'Switch developing event'}
            </span>
            <select
              data-testid="developing-event-switcher"
              value={activeDevelopingEventId}
              onChange={(e) => enterDevelopingEvent(e.target.value)}
              className={cn(
                'w-full rounded-lg border px-2.5 py-1.5 text-xs font-medium outline-none cursor-pointer',
                isDark
                  ? 'border-slate-800 bg-slate-900 text-slate-200 focus:border-slate-600'
                  : 'border-slate-200 bg-slate-50 text-slate-800 focus:border-slate-400'
              )}
            >
              {allActiveEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {isBn ? ev.title_bn || ev.title_en : ev.title_en || ev.title_bn}
                </option>
              ))}
            </select>
          </label>
        )}

        {dossierUrl && (
          <div>
            <a
              href={dossierUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--hud-text)] underline decoration-slate-400/70 underline-offset-2 hover:decoration-current"
            >
              <span>
                {t('news.readFullStory', isBn ? 'bn' : 'en')}
              </span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        )}

        {eventLocationFilter && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <span
              data-testid="event-location-filter-chip"
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-all duration-300 motion-reduce:transition-none',
                isDark
                  ? 'border-amber-400/50 bg-amber-400/10 text-amber-200'
                  : 'border-amber-500/60 bg-amber-50 text-amber-900',
                focusPulseTimeline &&
                  'ring-2 ring-amber-500/70 dark:ring-amber-400/65 shadow-sm'
              )}
            >
              <span>{isBn ? eventLocationFilter.labelBn : eventLocationFilter.labelEn}</span>
              <button
                type="button"
                aria-label={isBn ? 'অবস্থান ফিল্টার মুছুন' : 'Clear location filter'}
                onClick={() => setEventLocationFilter(null)}
                className="cursor-pointer rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X size={11} aria-hidden="true" />
              </button>
            </span>
          </div>
        )}
      </div>

      {/* Scrollable Body: Situation So Far + Chronological Step List */}
      <div
        ref={scrollBodyRef}
        className="custom-scrollbar flex-1 overflow-y-auto scroll-py-4 px-4 py-3.5 space-y-4"
      >
        {situationSummary && (
          <section
            aria-label={isBn ? 'সর্বশেষ পরিস্থিতি' : 'Situation so far'}
            className={cn(
              'rounded-xl border p-3 space-y-1.5',
              isDark
                ? 'border-slate-800 bg-slate-900/60'
                : 'border-slate-200 bg-slate-50/80'
            )}
          >
            <h3 className="text-xs font-semibold text-[var(--hud-text-muted)]">
              {isBn ? 'সর্বশেষ পরিস্থিতি' : 'Situation So Far'}
            </h3>
            <p className="text-xs leading-relaxed text-[var(--hud-text)]">
              {renderSummaryWithCitations(
                situationSummary,
                headerData?.sources ?? [],
                isDark
              )}
            </p>
          </section>
        )}

        <section
          ref={timelineSectionRef}
          data-testid="event-timeline-section"
          aria-label={isBn ? 'ধারাবাহিক অগ্রগতি' : 'Chronological developments'}
          className={cn(
            'rounded-xl transition-all duration-300 motion-reduce:transition-none',
            focusPulseTimeline &&
              'ring-2 ring-amber-500/55 dark:ring-amber-400/50 ring-offset-4 ring-offset-[var(--hud-surface,#ffffff)] dark:ring-offset-slate-950'
          )}
        >
          <div className="mb-2 flex items-center justify-between">
            <h3
              ref={timelineHeadingRef}
              tabIndex={-1}
              data-testid="event-timeline-heading"
              className="text-xs font-semibold text-[var(--hud-text-muted)] focus:outline-none"
            >
              {isBn ? 'ধারাবাহিক অগ্রগতি' : 'Timeline'}
            </h3>
            {detail && (
              <span className="text-[11px] text-[var(--hud-text-muted)] tabular-nums">
                {isBn
                  ? `${formatNumber(visibleSteps.length, 'bn')}টি ধাপ`
                  : `${visibleSteps.length} steps`}
              </span>
            )}
          </div>

          {categoryChips.length > 0 && (
            <div
              data-testid="event-category-chips"
              className="mb-2.5 flex flex-wrap gap-1.5"
            >
              <button
                type="button"
                onClick={() => setEventCategoryFilter(null)}
                className={cn(
                  'cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums transition-colors',
                  eventCategoryFilter === null
                    ? isDark
                      ? 'border-slate-100 bg-slate-100 text-slate-950'
                      : 'border-slate-900 bg-slate-900 text-white'
                    : isDark
                      ? 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                )}
              >
                {isBn
                  ? `সব (${formatNumber(dayAndLocationSteps.length, 'bn')})`
                  : `All (${dayAndLocationSteps.length})`}
              </button>
              {categoryChips.map(([catKey, count]) => {
                const meta =
                  NEWS_CATEGORY_STYLE[catKey as keyof typeof NEWS_CATEGORY_STYLE] ??
                  NEWS_CATEGORY_STYLE.other;
                const active = eventCategoryFilter === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() =>
                      setEventCategoryFilter(
                        active ? null : (catKey as typeof eventCategoryFilter)
                      )
                    }
                    className={cn(
                      'cursor-pointer rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums transition-colors',
                      active
                        ? isDark
                          ? 'border-slate-100 bg-slate-100 text-slate-950'
                          : 'border-slate-900 bg-slate-900 text-white'
                        : isDark
                          ? 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    {isBn
                      ? `${meta.label_bn} (${formatNumber(count, 'bn')})`
                      : `${meta.label_en} (${count})`}
                  </button>
                );
              })}
            </div>
          )}

          {!detail && (
            <div className="space-y-2">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={cn(
                    'h-20 animate-pulse motion-reduce:animate-none rounded-xl border',
                    isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-100'
                  )}
                />
              ))}
            </div>
          )}

          {detail && visibleSteps.length === 0 && (
            <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-[var(--hud-text-muted)] dark:border-slate-800">
              {selectedEventBstDate !== null
                ? isBn
                  ? 'এই দিনের জন্য কোনো আপডেট নেই।'
                  : 'No developments recorded for this day.'
                : isBn
                  ? 'নির্বাচিত ফিল্টারের সাথে মিলছে এমন কোনো আপডেট নেই।'
                  : 'No developments match the selected filters.'}
            </p>
          )}

          {detail && hiddenCount > 0 && (
            <button
              type="button"
              data-testid="event-show-earlier"
              onClick={() =>
                setPage(
                  hiddenNewerCount > 0
                    ? {
                        key: pageKey,
                        anchorId: selectedEventStepId,
                        count: activeCount,
                        extraBefore: activeExtraBefore + EVENT_PAGE_SIZE,
                        extraAfter: activeExtraAfter,
                      }
                    : {
                        key: pageKey,
                        anchorId: selectedEventStepId,
                        count: shownSteps.length + EVENT_PAGE_SIZE,
                        extraBefore: 0,
                        extraAfter: 0,
                      }
                )
              }
              className={cn(
                'mb-2.5 flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border px-3 text-xs font-semibold text-[var(--hud-text)] tabular-nums focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                isDark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-slate-50'
              )}
            >
              {isBn
                ? `আগের আপডেট দেখুন (${formatNumber(hiddenCount, 'bn')}টি বাকি)`
                : `Show earlier updates (${hiddenCount} left)`}
            </button>
          )}

          {detail && visibleSteps.length > 0 && (
            <ol className="space-y-2.5">
              {shownSteps.map((step, stepIdx) => {
                const { cluster } = step;
                const isSelected = selectedEventStepId === cluster.id;
                const skipContentVisibility =
                  isSelected ||
                  (selectedShownIndex >= 0 &&
                    selectedShownIndex <= 40 &&
                    stepIdx <= selectedShownIndex);
                const isFocusPulsing = focusPulseStepId === cluster.id;
                const isNational = cluster.location_precision === 'National';
                const headline = isBn
                  ? cluster.headline_bn || cluster.headline_en
                  : cluster.headline_en || cluster.headline_bn;
                const catMeta =
                  NEWS_CATEGORY_STYLE[cluster.category] ?? NEWS_CATEGORY_STYLE.other;
                const precMeta =
                  NEWS_LOCATION_PRECISION_META[cluster.location_precision] ??
                  NEWS_LOCATION_PRECISION_META.Exact;
                const locationText = isNational
                  ? isBn
                    ? 'জাতীয়'
                    : 'National'
                  : [
                      isBn
                        ? cluster.upazila_name_bn ?? cluster.upazila_name_en
                        : cluster.upazila_name_en ?? cluster.upazila_name_bn,
                      isBn
                        ? cluster.district_name_bn ?? cluster.district_name_en
                        : cluster.district_name_en ?? cluster.district_name_bn,
                    ]
                      .filter(Boolean)
                      .join(', ') ||
                    (isBn ? precMeta.label_bn : precMeta.label_en);

                return (
                  <li
                    key={cluster.id}
                    ref={(el) => {
                      if (el) stepRowRefs.current.set(cluster.id, el);
                      else stepRowRefs.current.delete(cluster.id);
                    }}
                    data-testid={`event-step-row-${cluster.id}`}
                    onMouseEnter={() =>
                      setHoveredEventDistrictSlug(districtPcodeToSlug(cluster.district_id))
                    }
                    onMouseLeave={() => setHoveredEventDistrictSlug(null)}
                    className={cn(
                      'rounded-xl border p-3 transition-all duration-300 motion-reduce:transition-none',
                      // Rows off screen skip layout and paint; disable for selected row and rows above it in typical paginations
                      !skipContentVisibility &&
                        '[content-visibility:auto] [contain-intrinsic-size:auto_96px]',
                      isSelected
                        ? isDark
                          ? 'border-amber-400/80 bg-slate-900 ring-1 ring-amber-400/35'
                          : 'border-amber-500 bg-amber-50/40 ring-1 ring-amber-500/30'
                        : isDark
                          ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                          : 'border-slate-200 bg-white hover:border-slate-300',
                      isFocusPulsing &&
                        'ring-2 ring-amber-500/75 dark:ring-amber-400/70 shadow-md'
                    )}
                  >
                    <button
                      type="button"
                      data-event-step-toggle=""
                      data-testid={`event-step-toggle-${step.step_no}`}
                      aria-expanded={isSelected}
                      onClick={() => selectEventStep(isSelected ? null : cluster.id)}
                      className="flex w-full items-start gap-2.5 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
                    >
                      <span
                        className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white tabular-nums"
                        style={{ backgroundColor: accentColor }}
                      >
                        {isBn ? formatNumber(step.step_no, 'bn') : step.step_no}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--hud-text-muted)] tabular-nums">
                          <span className="font-semibold text-[var(--hud-text)]">
                            {isBn
                              ? `দিন ${formatNumber(step.day_number, 'bn')}`
                              : `Day ${step.day_number}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock size={11} aria-hidden="true" />
                            {formatStoryTime(cluster.event_time, language, { zone: false })}
                          </span>
                        </div>

                        <p className="text-sm font-semibold leading-snug text-[var(--hud-text)]">
                          {headline}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                          <span
                            data-testid={
                              isNational ? 'event-step-national-badge' : undefined
                            }
                            className={cn(
                              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium',
                              isNational
                                ? 'border border-[var(--hud-border)] bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
                                : isDark
                                  ? 'bg-slate-800 text-slate-300'
                                  : 'bg-slate-100 text-slate-700'
                            )}
                          >
                            <MapPin size={10} aria-hidden="true" />
                            <span>{locationText}</span>
                          </span>

                          <span
                            className="inline-flex items-center gap-1 text-[var(--hud-text-muted)]"
                          >
                            <NewsCategoryIcon
                              category={cluster.category}
                              size={12}
                              className="shrink-0 text-[var(--hud-text-muted)]"
                            />
                            {isBn ? catMeta.label_bn : catMeta.label_en}
                          </span>

                          {(() => {
                            const lang = isBn ? 'bn' : 'en';
                            const roundedScore = normalizeCorroborationScore(
                              cluster.corroboration_index
                            );
                            const corrMeta = getCorroborationMeta(roundedScore);
                            const isHighCorroboration =
                              corrMeta.tone === 'emerald' || corrMeta.tone === 'deep_emerald';
                            const scoreText = `${formatNumber(roundedScore, lang)}/${formatNumber(100, lang)}`;
                            const baseTitle = isBn
                              ? `সহ-প্রতিবেদন সূচক (CI): ${scoreText} (${corrMeta.label_bn})`
                              : `Corroboration Index (CI): ${scoreText} (${corrMeta.label_en})`;
                            const title =
                              cluster.sources.length > 0
                                ? `${baseTitle} — ${reportedByLabel(cluster.sources, lang)}`
                                : baseTitle;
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
                            return (
                              <span
                                title={title}
                                className={cn(
                                  'inline-flex items-stretch rounded-full border overflow-hidden text-[10px] tabular-nums shrink-0',
                                  pillBorderClass
                                )}
                              >
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 px-2 py-0.5 font-bold',
                                    ciSegmentClass
                                  )}
                                >
                                  <span className="sr-only">
                                    {isBn ? 'সহ-প্রতিবেদন সূচক ' : 'Corroboration Index '}
                                  </span>
                                  <span aria-hidden="true" className="font-semibold tracking-wide opacity-80">
                                    CI
                                  </span>
                                  <span>{scoreText}</span>
                                </span>
                                {cluster.sources.length > 0 && (
                                  <span
                                    className={cn(
                                      'inline-flex items-center px-2 py-0.5 font-semibold border-l',
                                      pillBorderClass,
                                      isDark
                                        ? 'bg-slate-900 text-slate-100'
                                        : 'bg-white text-slate-800'
                                    )}
                                  >
                                    <span className="sr-only">, </span>
                                    {formatCompactOutletCount(cluster.sources, lang)}
                                  </span>
                                )}
                              </span>
                            );
                          })()}
                        </div>
                      </div>

                      <span className="mt-1 shrink-0 text-[var(--hud-text-muted)]">
                        {isSelected ? (
                          <ChevronUp size={16} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={16} aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    {isSelected && (
                      <StepInlineEvidence step={step} isBn={isBn} isDark={isDark} />
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {detail && hiddenNewerCount > 0 && (
            <button
              type="button"
              data-testid="event-show-newer"
              onClick={() =>
                setPage({
                  key: pageKey,
                  anchorId: selectedEventStepId,
                  count: activeCount,
                  extraBefore: activeExtraBefore,
                  extraAfter: activeExtraAfter + EVENT_PAGE_SIZE,
                })
              }
              className={cn(
                'mt-2.5 flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border px-3 text-xs font-semibold text-[var(--hud-text)] tabular-nums focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
                isDark ? 'border-slate-800 bg-slate-900/60' : 'border-slate-200 bg-slate-50'
              )}
            >
              {isBn
                ? `পরের আপডেট দেখুন (${formatNumber(hiddenNewerCount, 'bn')}টি বাকি)`
                : `Show newer updates (${hiddenNewerCount} left)`}
            </button>
          )}
        </section>

        {detail && detail.fact_attributions.length > 0 && (
          <section
            aria-label={isBn ? 'মূল তথ্যসূত্র' : 'Event fact attributions'}
            className={cn(
              'rounded-xl border p-3 space-y-2',
              isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50/60'
            )}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hud-text-muted)]">
              <CheckCircle2 size={13} aria-hidden="true" />
              <span>{t('news.agreedFacts', isBn ? 'bn' : 'en')}</span>
            </div>
            <ul className="space-y-1.5 text-xs">
              {detail.fact_attributions.map((fact, idx) => (
                <li key={idx} className="leading-snug text-[var(--hud-text)]">
                  • {isBn ? fact.claim_bn || fact.claim_en : fact.claim_en || fact.claim_bn}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
