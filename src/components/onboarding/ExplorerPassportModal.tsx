'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Flame,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Stamp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { districts as ALL_DISTRICTS } from '@/data/mockData';
import { districtPcodeToSlug } from '@/lib/districtPcodes';
import { track } from '@/lib/analytics';
import { trapTabKey } from '@/lib/focusTrap';
import { formatNumber, t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import {
  PASSPORT_DIVISIONS,
  TOTAL_DISTRICTS,
  getCompletedDivisions,
  resolveExplorerRank,
  useProgressionStore,
} from '@/store/useProgressionStore';
import { cn } from '@/lib/utils';

interface LivePulseQuiz {
  prompt: string;
  options: { id: string; label: string; slug?: string }[];
  correctId: string;
  correctLabel: string;
  targetSlug: string;
}

/** Deterministic daily index from a YYYY-MM-DD string. */
function hashDateSeed(dateStr: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateStr.length; i++) {
    h ^= dateStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generates a 1-question Daily Live Pulse challenge from live weather overlay data
 * when available, falling back to a Bangladesh division geography question so it
 * always works offline and never touches alerts/crises.
 */
function buildDailyLivePulse(
  dateStr: string,
  lang: 'en' | 'bn',
  weatherDistricts: Record<string, { rain_prob?: number | null; feels_like_c?: number | null }> | null
): LivePulseQuiz {
  const seed = hashDateSeed(dateStr);

  if (weatherDistricts) {
    const entries = Object.entries(weatherDistricts)
      .map(([pcode, val]) => {
        const slug = districtPcodeToSlug(pcode);
        const meta = slug ? ALL_DISTRICTS.find((d) => d.districtCode === slug) : null;
        if (!slug || !meta) return null;
        return {
          slug,
          label: lang === 'bn' ? meta.nameBn : meta.nameEn,
          rain: typeof val.rain_prob === 'number' ? val.rain_prob : null,
          temp: typeof val.feels_like_c === 'number' ? val.feels_like_c : null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const rainCandidates = entries
      .filter((e) => e.rain !== null)
      .sort((a, b) => (b.rain ?? 0) - (a.rain ?? 0));

    if (
      rainCandidates.length >= 6 &&
      (rainCandidates[0].rain ?? 0) >= 20 &&
      (rainCandidates[0].rain ?? 0) > (rainCandidates[rainCandidates.length - 1].rain ?? 0) + 10
    ) {
      const top = rainCandidates[0];
      const mid = rainCandidates[Math.floor(rainCandidates.length / 2)];
      const low = rainCandidates[rainCandidates.length - 1];
      const choices = [top, mid, low].sort((a, b) =>
        a.slug.localeCompare(b.slug)
      );
      return {
        prompt: t('pulse.rainQuestion', lang),
        options: choices.map((c) => ({ id: c.slug, label: c.label, slug: c.slug })),
        correctId: top.slug,
        correctLabel: top.label,
        targetSlug: top.slug,
      };
    }

    const tempCandidates = entries
      .filter((e) => e.temp !== null)
      .sort((a, b) => (b.temp ?? 0) - (a.temp ?? 0));

    if (
      tempCandidates.length >= 6 &&
      (tempCandidates[0].temp ?? 0) > (tempCandidates[tempCandidates.length - 1].temp ?? 0) + 1.5
    ) {
      const hottest = tempCandidates[0];
      const mid = tempCandidates[Math.floor(tempCandidates.length / 2)];
      const coolest = tempCandidates[tempCandidates.length - 1];
      const choices = [hottest, mid, coolest].sort((a, b) =>
        a.slug.localeCompare(b.slug)
      );
      return {
        prompt: t('pulse.tempQuestion', lang),
        options: choices.map((c) => ({ id: c.slug, label: c.label, slug: c.slug })),
        correctId: hottest.slug,
        correctLabel: hottest.label,
        targetSlug: hottest.slug,
      };
    }
  }

  // Fallback: crisp Bangladesh geography question (which division is X in?)
  const target = ALL_DISTRICTS[seed % ALL_DISTRICTS.length];
  const otherDivs = PASSPORT_DIVISIONS.filter(
    (div) => div.id.toLowerCase() !== target.division.toLowerCase()
  );
  const d1 = otherDivs[seed % otherDivs.length];
  const d2 = otherDivs[(seed + 3) % otherDivs.length];
  const correctDiv = PASSPORT_DIVISIONS.find(
    (div) => div.id.toLowerCase() === target.division.toLowerCase()
  )!;
  const choices = [correctDiv, d1, d2].sort((a, b) => a.id.localeCompare(b.id));

  return {
    prompt: t('pulse.geoQuestion', lang, {
      district: lang === 'bn' ? target.nameBn : target.nameEn,
    }),
    options: choices.map((c) => ({
      id: c.id,
      label: lang === 'bn' ? c.nameBn : c.nameEn,
    })),
    correctId: correctDiv.id,
    correctLabel: lang === 'bn' ? correctDiv.nameBn : correctDiv.nameEn,
    targetSlug: target.districtCode,
  };
}

/** Renders a shareable PNG card of the user's stamped Bangladesh districts via Canvas 2D. */
function downloadShareCardPng(opts: {
  visitedSlugs: Set<string>;
  rankTitle: string;
  streakDays: number;
  lang: 'en' | 'bn';
}) {
  const width = 1080;
  const height = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Crisp editorial paper-dark background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // Subtle emerald border frame
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, width - 72, height - 72);

  // Header
  ctx.fillStyle = '#10b981';
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    opts.lang === 'bn' ? 'অপরাজেয় বাংলা · ৬৪ জেলার পাসপোর্ট' : 'APARAJEYO BANGLA · 64-DISTRICT PASSPORT',
    80,
    112
  );

  const count = opts.visitedSlugs.size;
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 64px system-ui, -apple-system, sans-serif';
  const countStr = `${formatNumber(count, opts.lang)} / ${formatNumber(TOTAL_DISTRICTS, opts.lang)}`;
  ctx.fillText(countStr, 80, 198);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 30px system-ui, -apple-system, sans-serif';
  const sub =
    opts.lang === 'bn'
      ? `${opts.rankTitle}${opts.streakDays >= 2 ? ` · ${formatNumber(opts.streakDays, 'bn')} দিনের ধারাবাহিকতা` : ''}`
      : `${opts.rankTitle}${opts.streakDays >= 2 ? ` · ${opts.streakDays}-day streak` : ''}`;
  ctx.fillText(sub, 80, 246);

  // Plot all 64 districts by real lat/lng bounds
  const minLng = 88.0;
  const maxLng = 92.7;
  const minLat = 20.6;
  const maxLat = 26.65;
  const mapX = 210;
  const mapY = 290;
  const mapW = 660;
  const mapH = 630;

  for (const d of ALL_DISTRICTS) {
    const nx = (d.lng - minLng) / (maxLng - minLng);
    const ny = 1 - (d.lat - minLat) / (maxLat - minLat);
    const cx = mapX + nx * mapW;
    const cy = mapY + ny * mapH;
    const stamped = opts.visitedSlugs.has(d.districtCode);

    ctx.beginPath();
    ctx.arc(cx, cy, stamped ? 13 : 8, 0, Math.PI * 2);
    ctx.fillStyle = stamped ? '#10b981' : 'rgba(148, 163, 184, 0.25)';
    ctx.fill();
    if (stamped) {
      ctx.strokeStyle = '#ecfdf5';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }

  // Footer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('aparajeyobangla.live', 80, height - 76);

  const link = document.createElement('a');
  link.download = `aparajeyo-bangla-passport-${count}-of-64.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/** Returns focus to what opened the Passport, or to the control that opens it now. */
function restoreFocus(opener: HTMLElement | null) {
  const target = [
    opener,
    document.querySelector<HTMLElement>('[data-testid="passport-pill"]'),
    document.querySelector<HTMLElement>('[data-testid="app-overflow-toggle"]'),
  ].find((el) => el?.isConnected && el.getClientRects().length > 0);
  target?.focus({ preventScroll: true });
}

export function ExplorerPassportModal() {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const weatherOverlay = useMapStore((s) => s.weatherOverlay);

  const open = useProgressionStore((s) => s.passportOpen);
  const tab = useProgressionStore((s) => s.passportInitialTab);
  const setPassportOpen = useProgressionStore((s) => s.setPassportOpen);
  const setTab = useProgressionStore((s) => s.setPassportTab);
  const visitedDistricts = useProgressionStore((s) => s.visitedDistricts);
  const homeDistrictSlug = useProgressionStore((s) => s.homeDistrictSlug);
  const dailyQuests = useProgressionStore((s) => s.dailyQuests);
  const streak = useProgressionStore((s) => s.streak);
  const totalReviewsSubmitted = useProgressionStore((s) => s.totalReviewsSubmitted);
  const soundEnabled = useProgressionStore((s) => s.soundEnabled);
  const setSoundEnabled = useProgressionStore((s) => s.setSoundEnabled);
  const recordLivePulseAnswer = useProgressionStore((s) => s.recordLivePulseAnswer);
  const startGuidedTour = useProgressionStore((s) => s.startGuidedTour);
  const exportPassportCode = useProgressionStore((s) => s.exportPassportCode);
  const importPassportCode = useProgressionStore((s) => s.importPassportCode);

  const [pulseSelectedId, setPulseSelectedId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [cardSaved, setCardSaved] = useState(false);
  const [restoreInput, setRestoreInput] = useState('');
  const [restoreFeedback, setRestoreFeedback] = useState<'ok' | 'err' | null>(null);

  const prefersReduced = useReducedMotion() ?? false;
  const isDark = theme === 'dark';
  const cardRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Focus moves in, stays in, and goes back when the dialog closes
  useEffect(() => {
    if (!open) return;
    let opener: HTMLElement | null = null;
    // A frame later, so a menu that opened the Passport has handed focus to its trigger
    const raf = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      opener = active instanceof HTMLElement && active !== document.body ? active : null;
      closeRef.current?.focus({ preventScroll: true });
    });
    const onTab = (e: KeyboardEvent) => {
      if (cardRef.current) trapTabKey(e, cardRef.current, document.activeElement);
    };
    window.addEventListener('keydown', onTab, true);
    const card = cardRef.current;
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onTab, true);
      const now = document.activeElement;
      // Leave focus alone if something else has already taken it
      if (now && now !== document.body && !card?.contains(now)) return;
      restoreFocus(opener);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPassportOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, setPassportOpen]);

  const visitedSet = useMemo(
    () => new Set(Object.keys(visitedDistricts)),
    [visitedDistricts]
  );
  const stampedCount = visitedSet.size;
  const { current: currentRank, next: nextRank } = resolveExplorerRank(stampedCount);
  const completedDivisions = useMemo(
    () => new Set(getCompletedDivisions(visitedDistricts).map((d) => d.id)),
    [visitedDistricts]
  );

  const weatherMap = useMemo(() => {
    if (!weatherOverlay?.districts || !Array.isArray(weatherOverlay.districts)) return null;
    const out: Record<string, { rain_prob?: number | null; feels_like_c?: number | null }> = {};
    for (const entry of weatherOverlay.districts) {
      out[entry.district_id] = {
        rain_prob: entry.max_rain_prob_24h ?? null,
        feels_like_c: entry.apparent_temperature_c ?? null,
      };
    }
    return out;
  }, [weatherOverlay]);

  const livePulse = useMemo(
    () => buildDailyLivePulse(dailyQuests.date, language, weatherMap),
    [dailyQuests.date, language, weatherMap]
  );

  const handleDistrictClick = (slug: string) => {
    setPassportOpen(false);
    selectDistrict(slug, 'map');
  };

  const handlePulseChoice = (optionId: string) => {
    if (dailyQuests.livePulseAnswered) return;
    setPulseSelectedId(optionId);
    const isCorrect = optionId === livePulse.correctId;
    recordLivePulseAnswer(isCorrect);
  };

  const handleCopyCode = async () => {
    const code = exportPassportCode();
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      setRestoreInput(code);
    }
  };

  const handleRestore = (e: React.FormEvent) => {
    e.preventDefault();
    const res = importPassportCode(restoreInput);
    setRestoreFeedback(res.ok ? 'ok' : 'err');
    if (res.ok) setRestoreInput('');
    window.setTimeout(() => setRestoreFeedback(null), 3000);
  };

  const handleDownloadCard = () => {
    track('passport_shared', { stampedCount });
    downloadShareCardPng({
      visitedSlugs: visitedSet,
      rankTitle: language === 'bn' ? currentRank.titleBn : currentRank.titleEn,
      streakDays: streak.current,
      lang: language,
    });
    setCardSaved(true);
    window.setTimeout(() => setCardSaved(false), 2200);
  };

  const questItems = [
    {
      id: 'explore',
      label: t('quests.exploreOutside', language),
      done: dailyQuests.exploreOutsideHome,
    },
    {
      id: 'weather',
      label: t('quests.weatherCheck', language),
      done: dailyQuests.weatherForecastChecked,
    },
    {
      id: 'spots',
      label: t('quests.spotDiscovery', language),
      done: dailyQuests.spotsViewed >= 2 || dailyQuests.reviewsToday >= 1,
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-testid="explorer-passport-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="passport-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setPassportOpen(false)}
          className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-4"
        >
          <motion.div
            ref={cardRef}
            onClick={(e) => e.stopPropagation()}
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.98 }}
            animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.98 }}
            transition={
              prefersReduced
                ? { duration: 0.14 }
                : { type: 'spring', stiffness: 420, damping: 32, mass: 0.9 }
            }
            className={cn(
              'flex max-h-[88dvh] w-full max-w-[540px] flex-col overflow-hidden rounded-t-2xl border shadow-xl sm:rounded-xl',
              isDark
                ? 'border-slate-800 bg-slate-950 text-slate-100'
                : 'border-slate-200 bg-white text-slate-900'
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--hud-border)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600/12 text-[var(--map-brand)]">
                  <Stamp size={18} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="passport-modal-title"
                    className="truncate text-sm font-semibold text-[var(--hud-text)]"
                  >
                    {t('passport.title', language)}
                  </h2>
                  <p className="text-xs text-[var(--hud-text-muted)] tabular-nums">
                    {t('passport.progressLine', language, {
                      n: stampedCount,
                      total: TOTAL_DISTRICTS,
                    })}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="passport-sound-toggle"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  aria-label={
                    soundEnabled
                      ? t('passport.soundOn', language)
                      : t('passport.soundOff', language)
                  }
                  title={
                    soundEnabled
                      ? t('passport.soundOn', language)
                      : t('passport.soundOff', language)
                  }
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--hud-text-muted)] hover:bg-slate-500/12 hover:text-[var(--hud-text)] cursor-pointer"
                >
                  {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
                <button
                  ref={closeRef}
                  type="button"
                  data-testid="passport-close"
                  onClick={() => setPassportOpen(false)}
                  aria-label={t('passport.close', language)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--hud-text-muted)] hover:bg-slate-500/12 hover:text-[var(--hud-text)] cursor-pointer"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* Summary Strip (Rank + Streak + GPU progress bar) */}
            <div className="border-b border-[var(--hud-border)] px-4 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--hud-text)]">
                  <Award size={15} className="text-amber-500" aria-hidden="true" />
                  <span>{language === 'bn' ? currentRank.titleBn : currentRank.titleEn}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--hud-text-muted)]">
                  <Flame
                    size={14}
                    className={streak.current > 0 ? 'text-amber-500' : 'text-slate-400'}
                    aria-hidden="true"
                  />
                  <span>
                    {streak.current > 0
                      ? t('passport.streakDays', language, { n: streak.current })
                      : t('passport.streakStart', language)}
                  </span>
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <motion.div
                  className="h-full w-full origin-left rounded-full bg-[var(--map-brand)]"
                  initial={false}
                  animate={{ scaleX: Math.max(0.02, stampedCount / TOTAL_DISTRICTS) }}
                  transition={
                    prefersReduced
                      ? { duration: 0.1 }
                      : { type: 'spring', stiffness: 320, damping: 28 }
                  }
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--hud-text-muted)]">
                {nextRank
                  ? t('passport.nextRank', language, {
                      n: Math.max(1, nextRank.minDistricts - stampedCount),
                      rank: language === 'bn' ? nextRank.titleBn : nextRank.titleEn,
                    })
                  : t('passport.maxRank', language)}
              </p>
            </div>

            {/* 3 Tabs */}
            <div
              role="tablist"
              aria-label={t('passport.title', language)}
              className="grid grid-cols-3 border-b border-[var(--hud-border)] px-3 pt-2"
            >
              {(
                [
                  { id: 'passport', key: 'passport.tab.passport' },
                  { id: 'quests', key: 'passport.tab.quests' },
                  { id: 'card', key: 'passport.tab.card' },
                ] as const
              ).map((item, idx, items) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    id={`passport-tab-btn-${item.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls={`passport-tabpanel-${item.id}`}
                    tabIndex={active ? 0 : -1}
                    data-testid={`passport-tab-${item.id}`}
                    onClick={() => setTab(item.id)}
                    onKeyDown={(e) => {
                      let nextIdx = -1;
                      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % items.length;
                      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + items.length) % items.length;
                      else if (e.key === 'Home') nextIdx = 0;
                      else if (e.key === 'End') nextIdx = items.length - 1;
                      if (nextIdx >= 0) {
                        e.preventDefault();
                        const nextId = items[nextIdx].id;
                        setTab(nextId);
                        document.getElementById(`passport-tab-btn-${nextId}`)?.focus();
                      }
                    }}
                    className={cn(
                      'relative pb-2.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--map-brand)]',
                      active
                        ? 'text-[var(--map-brand)]'
                        : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
                    )}
                  >
                    {t(item.key, language)}
                    {active && (
                      <motion.span
                        layoutId="passport-tab-underline"
                        className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[var(--map-brand)]"
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 460, damping: 32 }
                        }
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Body */}
            <div
              id={`passport-tabpanel-${tab}`}
              role="tabpanel"
              aria-labelledby={`passport-tab-btn-${tab}`}
              className="flex-1 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-[max(16px,env(safe-area-inset-bottom))]"
            >
              {tab === 'passport' && (
                <div className="flex flex-col gap-3.5">
                  <p className="text-xs text-[var(--hud-text-muted)]">
                    {t('passport.tapToFly', language)}
                  </p>
                  {PASSPORT_DIVISIONS.map((div) => {
                    const divStamped = div.districts.filter((d) =>
                      visitedSet.has(d.slug)
                    ).length;
                    const isComplete = completedDivisions.has(div.id);
                    return (
                      <section
                        key={div.id}
                        className={cn(
                          'rounded-lg border p-3',
                          isComplete
                            ? isDark
                              ? 'border-emerald-500/40 bg-emerald-950/20'
                              : 'border-emerald-600/30 bg-emerald-50/40'
                            : 'border-[var(--hud-border)]'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="text-xs font-semibold text-[var(--hud-text)]">
                              {language === 'bn' ? div.nameBn : div.nameEn}
                            </h3>
                            <span className="text-[11px] font-medium text-[var(--hud-text-muted)] tabular-nums">
                              {formatNumber(divStamped, language)}/
                              {formatNumber(div.districts.length, language)}
                            </span>
                          </div>
                          {isComplete && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <Sparkles size={11} aria-hidden="true" />
                              <span>{language === 'bn' ? div.stampBn : div.stampEn}</span>
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {div.districts.map((dist) => {
                            const stamped = visitedSet.has(dist.slug);
                            const isHome = homeDistrictSlug === dist.slug;
                            return (
                              <button
                                key={dist.slug}
                                type="button"
                                onClick={() => handleDistrictClick(dist.slug)}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                                  stamped
                                    ? isDark
                                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                      : 'border-emerald-700/30 bg-emerald-50 text-emerald-900 hover:bg-emerald-100/80'
                                    : isDark
                                      ? 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                                )}
                              >
                                {stamped ? (
                                  <Check size={12} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <MapPin size={11} className="shrink-0 opacity-55" />
                                )}
                                <span>{language === 'bn' ? dist.nameBn : dist.nameEn}</span>
                                {isHome && (
                                  <span className="ml-0.5 rounded bg-amber-500/20 px-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                    {t('passport.homeBadge', language)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              )}

              {tab === 'quests' && (
                <div className="flex flex-col gap-4">
                  {/* Daily 3 Missions */}
                  <section>
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-[var(--hud-text)]">
                        {t('quests.heading', language)}
                      </h3>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--hud-text-muted)]">
                        <ShieldCheck size={13} className="text-sky-500" aria-hidden="true" />
                        <span>
                          {t('passport.freezesLeft', language, { n: streak.freezesLeft })}
                        </span>
                      </span>
                    </div>

                    <ul className="mt-2 flex flex-col gap-2">
                      {questItems.map((q) => (
                        <li
                          key={q.id}
                          className={cn(
                            'flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 text-xs',
                            q.done
                              ? isDark
                                ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
                                : 'border-emerald-700/25 bg-emerald-50/50 text-emerald-950'
                              : 'border-[var(--hud-border)] text-[var(--hud-text)]'
                          )}
                        >
                          <span className="flex items-center gap-2">
                            <CheckCircle2
                              size={16}
                              className={
                                q.done
                                  ? 'shrink-0 text-emerald-600 dark:text-emerald-400'
                                  : 'shrink-0 text-slate-400'
                              }
                            />
                            <span className={q.done ? 'line-through opacity-80' : 'font-medium'}>
                              {q.label}
                            </span>
                          </span>
                          {q.done && (
                            <span className="shrink-0 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              {t('quests.done', language)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>

                    {totalReviewsSubmitted > 0 && (
                      <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                        {t('quests.foodScoutCount', language, { n: totalReviewsSubmitted })}
                      </p>
                    )}
                  </section>

                  {/* Daily Live Pulse 1-Question Micro-Quiz */}
                  <section className="rounded-lg border border-[var(--hud-border)] p-3">
                    <div className="flex items-center gap-1.5">
                      <Sparkles size={14} className="text-amber-500" aria-hidden="true" />
                      <h3 className="text-xs font-semibold text-[var(--hud-text)]">
                        {t('pulse.heading', language)}
                      </h3>
                    </div>

                    <p className="mt-1.5 text-xs font-medium leading-relaxed text-[var(--hud-text)]">
                      {livePulse.prompt}
                    </p>

                    <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      {livePulse.options.map((opt) => {
                        const answered = dailyQuests.livePulseAnswered;
                        const isCorrectOpt = opt.id === livePulse.correctId;
                        const isPicked = pulseSelectedId === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={answered}
                            onClick={() => handlePulseChoice(opt.id)}
                            className={cn(
                              'rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors',
                              !answered &&
                                'cursor-pointer border-[var(--hud-border)] hover:border-[var(--map-brand)] hover:bg-emerald-500/8',
                              answered &&
                                isCorrectOpt &&
                                'border-emerald-600 bg-emerald-600/15 text-emerald-700 dark:text-emerald-300',
                              answered &&
                                !isCorrectOpt &&
                                isPicked &&
                                'border-amber-500/60 bg-amber-500/10 text-amber-700 dark:text-amber-300',
                              answered &&
                                !isCorrectOpt &&
                                !isPicked &&
                                'border-[var(--hud-border)] opacity-55'
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {dailyQuests.livePulseAnswered && (
                      <p className="mt-2 text-xs font-medium text-[var(--hud-text-muted)]">
                        {pulseSelectedId === null
                          ? t('pulse.completedToday', language)
                          : dailyQuests.livePulseCorrect
                            ? t('pulse.correct', language)
                            : t('pulse.wrong', language, {
                                answer: livePulse.correctLabel,
                              })}
                      </p>
                    )}
                    {pulseSelectedId !== null && dailyQuests.livePulseCorrect && (
                      <button
                        type="button"
                        data-testid="pulse-see-on-map"
                        onClick={() => handleDistrictClick(livePulse.targetSlug)}
                        className="mt-2 inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-[var(--hud-border)] px-3 text-xs font-semibold text-[var(--hud-text)] hover:border-[var(--map-brand)] focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
                      >
                        {t('pulse.seeOnMap', language)}
                      </button>
                    )}
                  </section>
                </div>
              )}

              {tab === 'card' && (
                <div className="flex flex-col gap-4">
                  {/* Shareable Mini-Map Card Preview */}
                  <section className="rounded-lg border border-[var(--hud-border)] p-3">
                    <h3 className="text-xs font-semibold text-[var(--hud-text)]">
                      {t('share.heading', language)}
                    </h3>

                    <div className="mt-2.5 flex items-center gap-4 rounded-lg bg-slate-900 p-3 text-slate-100">
                      <svg
                        viewBox="0 0 120 140"
                        className="h-28 w-24 shrink-0"
                        aria-hidden="true"
                      >
                        {ALL_DISTRICTS.map((d) => {
                          const x = 10 + ((d.lng - 88.0) / (92.7 - 88.0)) * 100;
                          const y = 10 + (1 - (d.lat - 20.6) / (26.65 - 20.6)) * 120;
                          const stamped = visitedSet.has(d.districtCode);
                          return (
                            <circle
                              key={d.districtCode}
                              cx={x}
                              cy={y}
                              r={stamped ? 2.7 : 1.7}
                              fill={stamped ? '#10b981' : 'rgba(148,163,184,0.35)'}
                            />
                          );
                        })}
                      </svg>
                      <div className="min-w-0 flex-1">
                        <div className="text-lg font-bold tabular-nums text-white">
                          {formatNumber(stampedCount, language)} /{' '}
                          {formatNumber(TOTAL_DISTRICTS, language)}
                        </div>
                        <div className="text-xs font-medium text-emerald-400">
                          {language === 'bn' ? currentRank.titleBn : currentRank.titleEn}
                        </div>
                        <button
                          type="button"
                          data-testid="passport-download-card"
                          onClick={handleDownloadCard}
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 cursor-pointer"
                        >
                          <Download size={13} aria-hidden="true" />
                          <span>
                            {cardSaved
                              ? t('share.copiedCard', language)
                              : t('share.downloadPng', language)}
                          </span>
                        </button>
                      </div>
                    </div>
                  </section>

                  {/* Zero-Login Transfer Code */}
                  <section className="rounded-lg border border-[var(--hud-border)] p-3">
                    <h3 className="text-xs font-semibold text-[var(--hud-text)]">
                      {t('transfer.heading', language)}
                    </h3>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="passport-copy-code"
                        onClick={handleCopyCode}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--hud-border)] px-3 py-1.5 text-xs font-semibold text-[var(--hud-text)] hover:bg-slate-500/10 cursor-pointer"
                      >
                        <Copy size={13} aria-hidden="true" />
                        <span>
                          {copiedCode
                            ? t('transfer.codeCopied', language)
                            : t('transfer.copyCode', language)}
                        </span>
                      </button>
                    </div>

                    <form onSubmit={handleRestore} className="mt-2.5 flex gap-2">
                      <input
                        type="text"
                        value={restoreInput}
                        onChange={(e) => setRestoreInput(e.target.value)}
                        placeholder={t('transfer.restorePlaceholder', language)}
                        aria-label={t('transfer.restorePlaceholder', language)}
                        className={cn(
                          'min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-xs focus:outline-2 focus:outline-[var(--map-brand)]',
                          isDark
                            ? 'border-slate-700 bg-slate-900 text-slate-100'
                            : 'border-slate-300 bg-white text-slate-900'
                        )}
                      />
                      <button
                        type="submit"
                        disabled={!restoreInput.trim()}
                        className="rounded-lg bg-[var(--map-brand)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
                      >
                        {t('transfer.restoreBtn', language)}
                      </button>
                    </form>
                    {restoreFeedback && (
                      <p
                        className={cn(
                          'mt-1.5 text-xs font-medium',
                          restoreFeedback === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        )}
                      >
                        {restoreFeedback === 'ok'
                          ? t('transfer.restoreSuccess', language)
                          : t('transfer.restoreError', language)}
                      </p>
                    )}
                  </section>

                  {/* Replay 4-Step Guide */}
                  <div className="flex justify-start">
                    <button
                      type="button"
                      data-testid="passport-replay-tour"
                      onClick={startGuidedTour}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] cursor-pointer"
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>{t('onboarding.replayTour', language)}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
