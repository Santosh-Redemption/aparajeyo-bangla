'use client';

import React, { useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Info,
  MapPin,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  NEWS_CATEGORY_STYLE,
  NEWS_LOCATION_PRECISION_META,
  OUTLET_SCOPE_META,
  formatBstDateTime,
  getCorroborationMeta,
  type ArticleSource,
  type DevelopingEventDevelopmentItem,
  type DevelopingEventSummary,
} from '@/features/news';
import { getPortalClusterUrl, getPortalEventUrl } from '@/services/newsClient';
import { renderSummaryWithCitations, safeHttpUrl } from '@/lib/newsCitations';
import { formatNumber } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

export interface DevelopingEventDrawerProps {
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
                              'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold hover:underline',
                              isDark
                                ? 'bg-slate-800 text-sky-300'
                                : 'bg-white text-sky-700 border border-slate-200'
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
                      aria-label={`${outlet} article`}
                      className="shrink-0 rounded p-1 text-sky-600 hover:bg-sky-500/10 dark:text-sky-400"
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
          className={cn(
            'inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline',
            isDark ? 'text-sky-300' : 'text-sky-700'
          )}
        >
          <span>{isBn ? 'পোর্টালে এই আপডেট পড়ুন' : 'Read this cluster on Portal'}</span>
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
export function DevelopingEventDrawer({ onRequestClose }: DevelopingEventDrawerProps) {
  const activeDevelopingEventId = useMapStore((s) => s.activeDevelopingEventId);
  const detail = useMapStore((s) => s.activeDevelopingEventDetail);
  const developingEvents = useMapStore((s) => s.developingEvents);
  const selectedEventBstDate = useMapStore((s) => s.selectedEventBstDate);
  const selectedEventStepId = useMapStore((s) => s.selectedEventStepId);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);

  const enterDevelopingEvent = useMapStore((s) => s.enterDevelopingEvent);
  const exitDevelopingEvent = useMapStore((s) => s.exitDevelopingEvent);
  const selectEventStep = useMapStore((s) => s.selectEventStep);

  const isOpen = activeDevelopingEventId !== null;
  const isDark = theme === 'dark';
  const isBn = language === 'bn';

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

  const visibleSteps = useMemo(() => {
    if (!detail) return [];
    return detail.developments
      .filter((d) => selectedEventBstDate === null || d.bst_date === selectedEventBstDate)
      .slice()
      .sort((a, b) => a.step_no - b.step_no);
  }, [detail, selectedEventBstDate]);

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
    <aside
      data-testid="developing-event-drawer"
      aria-label={isBn ? 'চলমান ঘটনার সময়রেখা' : 'Developing event timeline'}
      className={cn(
        'pointer-events-auto fixed z-40 flex flex-col overflow-hidden border transition-transform duration-200 ease-out',
        isDark
          ? 'bg-slate-950/96 border-slate-800 text-slate-100 shadow-lg'
          : 'bg-white/98 border-slate-200 text-slate-900 shadow-lg',
        'md:top-[var(--panel-top-offset,68px)] md:right-4 md:bottom-4 md:w-[360px] lg:w-[400px] md:rounded-[var(--radius-hud-container)]',
        'max-md:bottom-0 max-md:left-0 max-md:right-0 max-md:h-[68dvh] max-md:w-full max-md:rounded-t-2xl max-md:border-b-0'
      )}
    >
      {/* Header */}
      <div
        className={cn(
          'shrink-0 border-b px-4 py-3.5 space-y-2.5',
          isDark ? 'border-slate-800' : 'border-slate-200'
        )}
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
            onClick={handleClose}
            aria-label={isBn ? 'ইভেন্ট মোড বন্ধ করুন' : 'Close event timeline'}
            className={cn(
              'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer',
              isDark
                ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900',
              'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]'
            )}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <h2 className="text-base font-bold leading-snug tracking-tight text-[var(--hud-text)]">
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
              className={cn(
                'inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline',
                isDark ? 'text-sky-300' : 'text-sky-700'
              )}
            >
              <span>
                {isBn ? 'পোর্টালে পূর্ণ বিবরণ দেখুন' : 'Open Full Dossier on Portal'}
              </span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        )}
      </div>

      {/* Scrollable Body: Situation So Far + Chronological Step List */}
      <div className="custom-scrollbar flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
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

        <section aria-label={isBn ? 'ধারাবাহিক অগ্রগতি' : 'Chronological developments'}>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--hud-text-muted)]">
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

          {!detail && (
            <div className="space-y-2">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={cn(
                    'h-20 animate-pulse rounded-xl border',
                    isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-slate-100'
                  )}
                />
              ))}
            </div>
          )}

          {detail && visibleSteps.length === 0 && (
            <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-[var(--hud-text-muted)] dark:border-slate-800">
              {isBn
                ? 'এই দিনের জন্য কোনো আপডেট নেই।'
                : 'No developments recorded for this day.'}
            </p>
          )}

          {detail && visibleSteps.length > 0 && (
            <ol className="space-y-2.5">
              {visibleSteps.map((step) => {
                const { cluster } = step;
                const isSelected = selectedEventStepId === cluster.id;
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
                    data-testid={`event-step-row-${cluster.id}`}
                    className={cn(
                      'rounded-xl border p-3 transition-colors duration-[var(--motion-fast)]',
                      isSelected
                        ? isDark
                          ? 'border-amber-400/70 bg-slate-900'
                          : 'border-amber-500 bg-amber-50/30'
                        : isDark
                          ? 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                    )}
                  >
                    <button
                      type="button"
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
                            {formatBstDateTime(cluster.event_time, language)}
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
                                ? isDark
                                  ? 'bg-indigo-500/20 text-indigo-300'
                                  : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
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
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: catMeta.color }}
                              aria-hidden="true"
                            />
                            {isBn ? catMeta.label_bn : catMeta.label_en}
                          </span>

                          {(() => {
                            const corrMeta = getCorroborationMeta(cluster.corroboration_index);
                            const ScoreIcon = corrMeta.tone === 'slate' ? Info : ShieldCheck;
                            return (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-0.5 font-medium tabular-nums',
                                  corrMeta.textClass
                                )}
                              >
                                <ScoreIcon
                                  size={11}
                                  className={corrMeta.iconClass}
                                  aria-hidden="true"
                                />
                                {isBn
                                  ? formatNumber(Math.round(cluster.corroboration_index), 'bn')
                                  : Math.round(cluster.corroboration_index)}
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
              <span>{isBn ? 'যাচাইকৃত মূল তথ্য' : 'Verified Event Claims'}</span>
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
    </aside>
  );
}
