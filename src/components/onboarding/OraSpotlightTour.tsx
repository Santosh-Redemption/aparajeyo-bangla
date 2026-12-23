'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Check,
  CloudRain,
  Compass,
  Newspaper,
  Sparkles,
  Utensils,
  X,
} from 'lucide-react';
import { TigerCompanion } from '@/components/companion';
import { useMapStore } from '@/store/useMapStore';
import {
  STARTER_STEPS,
  useProgressionStore,
  type OnboardingGoal,
  type StarterStepId,
} from '@/store/useProgressionStore';
import { formatNumber, t, type MapCopyKey } from '@/i18n/map';
import { cn } from '@/lib/utils';

export interface OraSpotlightTourProps {
  onOpenChat: () => void;
  /** Hide while user is actively viewing alerts overlay, chat, passport, or full mobile sheet. */
  paused?: boolean;
}

interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  isMapBeacon?: boolean;
}

const FLY_SPRING = {
  type: 'spring' as const,
  stiffness: 240,
  damping: 24,
  mass: 0.9,
};

const POP_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 28,
  mass: 0.85,
};

const CONFETTI_DOTS = [
  { dx: -44, dy: -36, color: '#10B981' },
  { dx: -16, dy: -52, color: '#F59E0B' },
  { dx: 18, dy: -50, color: '#10B981' },
  { dx: 46, dy: -34, color: '#F97316' },
  { dx: 54, dy: -4, color: '#FBBF24' },
  { dx: -52, dy: -6, color: '#34D399' },
  { dx: 34, dy: 24, color: '#10B981' },
  { dx: -34, dy: 24, color: '#F59E0B' },
] as const;

const STEP_TIP_KEY: Record<StarterStepId, MapCopyKey> = {
  district: 'onboarding.tourTip.district',
  lens: 'onboarding.tourTip.lens',
  weather_or_time: 'onboarding.tourTip.weather_or_time',
  ora: 'onboarding.tourTip.ora',
};

const STEP_CTA_KEY: Record<StarterStepId, MapCopyKey> = {
  district: 'onboarding.cta.district',
  lens: 'onboarding.cta.lens',
  weather_or_time: 'onboarding.cta.weather_or_time',
  ora: 'onboarding.cta.ora',
};

function measureTargetRect(step: StarterStepId): SpotlightRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  if (typeof document !== 'undefined') {
    if (step === 'lens') {
      const dock = document.querySelector<HTMLElement>('[data-testid="lens-dock"]');
      if (dock) {
        const r = dock.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return {
            x: r.left - 6,
            y: r.top - 6,
            width: r.width + 12,
            height: r.height + 12,
            radius: 28,
          };
        }
      }
    }

    if (step === 'weather_or_time') {
      const weatherBtn =
        document.querySelector<HTMLElement>('[data-testid="overlay-option-weather"]') ??
        document.querySelector<HTMLElement>('[data-testid="lens-dock"]');
      if (weatherBtn) {
        const r = weatherBtn.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return {
            x: r.left - 6,
            y: r.top - 6,
            width: r.width + 12,
            height: r.height + 12,
            radius: 24,
          };
        }
      }
    }

    if (step === 'ora') {
      const passportBtn = document.querySelector<HTMLElement>('[data-testid="passport-pill"]');
      if (passportBtn) {
        const r = passportBtn.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          return {
            x: r.left - 6,
            y: r.top - 6,
            width: r.width + 12,
            height: r.height + 12,
            radius: 24,
          };
        }
      }
    }
  }

  // Default / Step 1 (`district`): pulsing beacon near center of the visible Bangladesh map
  const panelEl =
    typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('[data-hud-zone="panel"]')
      : null;
  const panelWidth =
    panelEl && vw >= 768 ? Math.min(vw * 0.45, panelEl.getBoundingClientRect().width) : 0;
  const centerX = Math.max(80, (vw - panelWidth) / 2);
  const centerY = Math.max(150, vh * 0.48);
  return {
    x: centerX - 36,
    y: centerY - 36,
    width: 72,
    height: 72,
    radius: 9999,
    isMapBeacon: true,
  };
}

/**
 * Computes clamped `(x, y)` coordinates for Ora + her speech card next to `target`
 * so Ora physically flies across the viewport without clipping off-screen.
 */
function computeCoachCoords(
  target: SpotlightRect,
  cardWidth: number,
  cardHeight: number
): { x: number; y: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const pad = 12;
  const gap = 16;

  // Prefer placing Ora above the target if the target is in the lower half, or below if in the top half
  const targetCenterX = target.x + target.width / 2;
  const targetCenterY = target.y + target.height / 2;

  let x = targetCenterX - cardWidth / 2;
  let y =
    targetCenterY > vh * 0.52
      ? target.y - cardHeight - gap
      : target.y + target.height + gap;

  // If step 1 beacon is centered on desktop, sit slightly right or below the beacon
  if (target.isMapBeacon && vw >= 768) {
    x = target.x + target.width + 20;
    y = targetCenterY - cardHeight / 2;
    if (x + cardWidth > vw - pad) {
      x = target.x - cardWidth - 20;
    }
  }

  // If an open right-side District/Place panel overlaps the coach bubble (e.g. Step 4 below
  // the top-right Passport pill), slide the coach cleanly to the left of the panel so both remain visible.
  if (typeof document !== 'undefined' && vw >= 768) {
    const panelEl = document.querySelector<HTMLElement>('[data-hud-zone="panel"]');
    if (panelEl) {
      const pr = panelEl.getBoundingClientRect();
      const overlapsHoriz = x + cardWidth > pr.left - 8 && x < pr.right + 8;
      const overlapsVert = y + cardHeight > pr.top - 8 && y < pr.bottom + 8;
      if (pr.width > 120 && pr.height > 80 && overlapsHoriz && overlapsVert) {
        const leftOfPanel = pr.left - cardWidth - 16;
        if (leftOfPanel >= pad) {
          x = leftOfPanel;
        }
      }
    }
  }

  x = Math.max(pad, Math.min(vw - cardWidth - pad, x));
  y = Math.max(pad + 56, Math.min(vh - cardHeight - pad, y));

  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * 60fps Flying Ora Interactive Guide & Spotlight Coach.
 * - Stage 1 (`new`): Expressive Welcome Card with large bouncing Ora + 1-tap Tour / Goal buttons.
 * - Stage 2 (`in_progress`): Ora physically glides across the screen from target to target
 *   (Map -> LensDock -> Weather -> Passport Pill) with live pulsing spotlight rings and 1-tap actions.
 * - Stage 3 (just completed): Celebratory burst card with direct Passport launch.
 */
export function OraSpotlightTour({
  onOpenChat,
  paused = false,
}: OraSpotlightTourProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const setLens = useMapStore((s) => s.setLens);
  const setOverlay = useMapStore((s) => s.setOverlay);

  const hydrated = useProgressionStore((s) => s.hydrated);
  const onboardingStatus = useProgressionStore((s) => s.onboardingStatus);
  const arrivedViaDeepLink = useProgressionStore((s) => s.arrivedViaDeepLink);
  const completedSteps = useProgressionStore((s) => s.completedStarterSteps);
  const pickOnboardingGoal = useProgressionStore((s) => s.pickOnboardingGoal);
  const startGuidedTour = useProgressionStore((s) => s.startGuidedTour);
  const skipOnboarding = useProgressionStore((s) => s.skipOnboarding);
  const setPassportOpen = useProgressionStore((s) => s.setPassportOpen);
  const oraCelebrateNonce = useProgressionStore((s) => s.oraCelebrateNonce);

  const prefersReduced = useReducedMotion() ?? false;
  const isDark = theme === 'dark';

  const activeStep: StarterStepId | null =
    onboardingStatus === 'in_progress'
      ? STARTER_STEPS.find((s) => !completedSteps.includes(s)) ?? null
      : null;

  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [burstKey, setBurstKey] = useState(0);
  const [celebratingStep, setCelebratingStep] = useState(false);
  const [showCompleteCard, setShowCompleteCard] = useState(false);

  // Track completion burst when moving from in_progress -> completed
  const prevStatusRef = React.useRef(onboardingStatus);
  useEffect(() => {
    if (prevStatusRef.current === 'in_progress' && onboardingStatus === 'completed') {
      queueMicrotask(() => setShowCompleteCard(true));
    }
    prevStatusRef.current = onboardingStatus;
  }, [onboardingStatus]);

  // Trigger brief Ora celebrate hop + confetti burst when steps complete during the tour
  const prevNonceRef = React.useRef(oraCelebrateNonce);
  useEffect(() => {
    if (oraCelebrateNonce === prevNonceRef.current) return;
    prevNonceRef.current = oraCelebrateNonce;
    if (onboardingStatus !== 'in_progress' && onboardingStatus !== 'completed') return;
    const startId = window.setTimeout(() => {
      setCelebratingStep(true);
      setBurstKey((k) => k + 1);
    }, 0);
    const endId = window.setTimeout(() => setCelebratingStep(false), 950);
    return () => {
      window.clearTimeout(startId);
      window.clearTimeout(endId);
    };
  }, [oraCelebrateNonce, onboardingStatus]);

  // Keep target rect locked onto the real DOM element across resize / layout shifts
  const syncRect = useCallback(() => {
    if (!activeStep) return;
    setTargetRect(measureTargetRect(activeStep));
  }, [activeStep]);

  useEffect(() => {
    if (!activeStep || paused) return;
    const raf = window.requestAnimationFrame(syncRect);
    const onResize = () => syncRect();
    window.addEventListener('resize', onResize, { passive: true });
    // Re-measure once after dock/panel transitions settle
    const settleTimer = window.setTimeout(syncRect, 320);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(settleTimer);
    };
  }, [activeStep, paused, syncRect, completedSteps.length, panelOpen, panelMinimized]);

  if (!hydrated || paused || arrivedViaDeepLink) {
    return null;
  }

  const handleGoal = (goal: OnboardingGoal) => {
    pickOnboardingGoal(goal);
    if (goal === 'food') {
      setLens('food');
    } else if (goal === 'weather') {
      setOverlay('weather', true);
    } else if (goal === 'news') {
      setLens('news');
    }
  };

  const handleStepHelperAction = (step: StarterStepId) => {
    if (step === 'district') {
      selectDistrict('dhaka', 'map');
    } else if (step === 'lens') {
      setLens('food');
    } else if (step === 'weather_or_time') {
      setOverlay('weather', true);
    } else if (step === 'ora') {
      setPassportOpen(true, 'passport');
    }
  };

  // ── STAGE 1: Expressive Welcome Card (`onboardingStatus === 'new'`) ─────
  if (onboardingStatus === 'new') {
    const quickGoals: {
      id: OnboardingGoal;
      label: string;
      icon: React.ReactNode;
      accent: string;
    }[] = [
      {
        id: 'food',
        label: t('onboarding.goal.food', language),
        icon: <Utensils size={15} aria-hidden="true" />,
        accent: isDark
          ? 'text-emerald-400 bg-emerald-500/12'
          : 'text-emerald-700 bg-emerald-600/10',
      },
      {
        id: 'weather',
        label: t('onboarding.goal.weather', language),
        icon: <CloudRain size={15} aria-hidden="true" />,
        accent: isDark
          ? 'text-sky-400 bg-sky-500/12'
          : 'text-sky-700 bg-sky-600/10',
      },
      {
        id: 'news',
        label: t('onboarding.goal.news', language),
        icon: <Newspaper size={15} aria-hidden="true" />,
        accent: isDark
          ? 'text-indigo-400 bg-indigo-500/12'
          : 'text-indigo-700 bg-indigo-600/10',
      },
    ];

    return (
      <div
        className="pointer-events-none fixed inset-x-0 z-[45] flex justify-center px-3"
        style={{
          bottom: 'calc(var(--hud-bottom-stack-top, 84px) + 14px)',
        }}
      >
        <motion.section
          data-testid="onboarding-intent-card"
          aria-label={t('onboarding.greeting', language)}
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.95 }}
          animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
          transition={prefersReduced ? { duration: 0.14 } : POP_SPRING}
          className={cn(
            'pointer-events-auto w-full max-w-[440px] rounded-xl border p-4 shadow-lg',
            isDark
              ? 'border-emerald-500/35 bg-slate-950/98 text-slate-100'
              : 'border-emerald-700/25 bg-white text-slate-900'
          )}
        >
          <div className="flex items-start gap-3">
            <div className="shrink-0">
              <TigerCompanion state="guide" theme={theme} size={56} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold leading-snug text-[var(--hud-text)]">
                {t('onboarding.greeting', language)}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--hud-text-muted)]">
                {t('onboarding.subtitle', language)}
              </p>
            </div>
            <button
              type="button"
              data-testid="onboarding-skip"
              onClick={skipOnboarding}
              aria-label={t('onboarding.skip', language)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--hud-text-muted)] hover:bg-slate-500/12 hover:text-[var(--hud-text)] cursor-pointer"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          {/* Primary Flying Tour CTA */}
          <button
            type="button"
            data-testid="onboarding-goal-explore"
            onClick={startGuidedTour}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--map-brand)] px-3.5 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 active:scale-[0.99] cursor-pointer dark:text-slate-950"
          >
            <Compass size={16} aria-hidden="true" />
            <span>{t('onboarding.startTourCta', language)}</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>

          {/* 3 Quick-Jump Lens Pills */}
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            {quickGoals.map((g) => (
              <button
                key={g.id}
                type="button"
                data-testid={`onboarding-goal-${g.id}`}
                onClick={() => handleGoal(g.id)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-center transition-colors cursor-pointer',
                  isDark
                    ? 'border-slate-800 bg-slate-900/80 hover:border-emerald-500/45'
                    : 'border-slate-200 bg-slate-50/80 hover:border-emerald-700/35'
                )}
              >
                <span
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-md',
                    g.accent
                  )}
                >
                  {g.icon}
                </span>
                <span className="truncate text-[11px] font-semibold text-[var(--hud-text)]">
                  {g.label}
                </span>
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={skipOnboarding}
              className="text-xs font-medium text-[var(--hud-text-muted)] hover:text-[var(--hud-text)] cursor-pointer"
            >
              {t('onboarding.skip', language)}
            </button>
          </div>
        </motion.section>
      </div>
    );
  }

  // ── STAGE 3: Tour Completion Celebration Card ───────────────────────────
  if (showCompleteCard && onboardingStatus === 'completed') {
    return (
      <div
        className="pointer-events-none fixed inset-x-0 z-[45] flex justify-center px-3"
        style={{ bottom: 'calc(var(--hud-bottom-stack-top, 84px) + 14px)' }}
      >
        <motion.section
          data-testid="onboarding-complete-card"
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.94 }}
          animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
          transition={prefersReduced ? { duration: 0.14 } : POP_SPRING}
          className={cn(
            'pointer-events-auto flex w-full max-w-[390px] flex-col gap-3 rounded-xl border p-4 shadow-lg',
            isDark
              ? 'border-emerald-500/45 bg-slate-950/98 text-slate-100'
              : 'border-emerald-700/30 bg-white text-slate-900'
          )}
        >
          <div className="flex items-start gap-3">
            <TigerCompanion state="celebrate" theme={theme} size={54} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-bold text-[var(--hud-text)]">
                <Sparkles size={15} className="text-amber-500" aria-hidden="true" />
                <span>{t('onboarding.completeTitle', language)}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--hud-text-muted)]">
                {t('onboarding.completeBody', language)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCompleteCard(false)}
              aria-label={t('onboarding.doneBtn', language)}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--hud-text-muted)] hover:bg-slate-500/12 cursor-pointer"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCompleteCard(false);
                setPassportOpen(true, 'passport');
              }}
              className="flex-1 rounded-lg bg-[var(--map-brand)] px-3 py-2 text-xs font-semibold text-white cursor-pointer dark:text-slate-950"
            >
              {t('onboarding.openPassport', language)}
            </button>
            <button
              type="button"
              onClick={() => setShowCompleteCard(false)}
              className="rounded-lg border border-[var(--hud-border)] px-3 py-2 text-xs font-semibold text-[var(--hud-text)] hover:bg-slate-500/10 cursor-pointer"
            >
              {t('onboarding.doneBtn', language)}
            </button>
          </div>
        </motion.section>
      </div>
    );
  }

  // ── STAGE 2: Flying Ora + Live Spotlight Ring (`in_progress`) ───────────
  if (onboardingStatus !== 'in_progress' || !activeStep || !targetRect) {
    return null;
  }

  const cardWidth =
    typeof window !== 'undefined' ? Math.min(340, window.innerWidth - 24) : 340;
  const cardHeight = 166;
  const coachPos = computeCoachCoords(targetRect, cardWidth, cardHeight);
  const doneCount = completedSteps.length;
  const stepIndex = STARTER_STEPS.indexOf(activeStep) + 1;

  return (
    <div
      data-testid="ora-spotlight-tour"
      className="pointer-events-none fixed inset-0 z-[45] overflow-hidden"
    >
      {/* Pulsing Live Target Spotlight Ring (strictly pointer-events-none so real UI stays clickable!) */}
      <motion.div
        aria-hidden="true"
        data-testid="ora-spotlight-ring"
        initial={false}
        animate={{
          x: targetRect.x,
          y: targetRect.y,
          width: targetRect.width,
          height: targetRect.height,
          borderRadius: targetRect.radius,
        }}
        transition={prefersReduced ? { duration: 0.1 } : FLY_SPRING}
        className="pointer-events-none fixed left-0 top-0"
      >
        <motion.div
          animate={
            prefersReduced
              ? undefined
              : {
                  scale: targetRect.isMapBeacon ? [1, 1.24, 1] : [1, 1.035, 1],
                  opacity: [0.95, 0.55, 0.95],
                }
          }
          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          style={{ borderRadius: targetRect.radius }}
          className={cn(
            'h-full w-full border-[2.5px] border-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.22)]',
            targetRect.isMapBeacon && 'bg-emerald-500/12'
          )}
        />
      </motion.div>

      {/* Flying Ora Coach Bubble (glides smoothly across screen at 60fps via GPU transform) */}
      <motion.div
        data-testid="starter-mission-bar"
        initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, x: coachPos.x, y: coachPos.y + 16 }}
        animate={{ opacity: 1, scale: 1, x: coachPos.x, y: coachPos.y }}
        transition={prefersReduced ? { duration: 0.14 } : FLY_SPRING}
        style={{ width: cardWidth }}
        className={cn(
          'pointer-events-auto fixed left-0 top-0 rounded-xl border p-3.5 shadow-xl',
          isDark
            ? 'border-emerald-500/45 bg-slate-950/98 text-slate-100'
            : 'border-emerald-700/30 bg-white text-slate-900'
        )}
      >
        {/* Confetti burst dots around Ora when a step completes */}
        <AnimatePresence>
          {burstKey > 0 && !prefersReduced && (
            <div
              key={burstKey}
              aria-hidden="true"
              className="pointer-events-none absolute left-8 top-8"
            >
              {CONFETTI_DOTS.map((dot, idx) => (
                <motion.span
                  key={idx}
                  initial={{ x: 0, y: 0, scale: 0.4, opacity: 1 }}
                  animate={{ x: dot.dx, y: dot.dy, scale: 1.1, opacity: 0 }}
                  transition={{ duration: 0.65, ease: 'easeOut' }}
                  style={{ backgroundColor: dot.color }}
                  className="absolute h-2 w-2 rounded-full"
                />
              ))}
            </div>
          )}
        </AnimatePresence>

        {/* Top row: Progress badge + 4 step dots + Skip */}
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--map-brand)] tabular-nums">
            <Sparkles size={13} className="text-amber-500" aria-hidden="true" />
            <span>
              {t('onboarding.starterHeading', language, {
                done: stepIndex,
                total: STARTER_STEPS.length,
              })}
            </span>
          </span>

          <div className="flex items-center gap-1" aria-hidden="true">
            {STARTER_STEPS.map((step) => {
              const done = completedSteps.includes(step);
              const isCurrent = step === activeStep;
              return (
                <span
                  key={step}
                  className={cn(
                    'inline-flex h-4 w-4 items-center justify-center rounded-full border text-[10px] transition-colors',
                    done
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : isCurrent
                        ? 'border-[var(--map-brand)] bg-emerald-500/18 text-[var(--map-brand)]'
                        : 'border-slate-300 dark:border-slate-700'
                  )}
                >
                  {done ? (
                    <Check size={10} strokeWidth={3} />
                  ) : isCurrent ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--map-brand)]" />
                  ) : null}
                </span>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="starter-mission-dismiss"
            onClick={skipOnboarding}
            aria-label={t('onboarding.skip', language)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--hud-text-muted)] hover:bg-slate-500/12 hover:text-[var(--hud-text)] cursor-pointer"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        {/* Flying Ora + Live Step Instruction */}
        <div className="mt-2 flex items-start gap-2.5">
          <div className="shrink-0">
            <TigerCompanion
              state={celebratingStep ? 'celebrate' : 'guide'}
              theme={theme}
              size={48}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium leading-relaxed text-[var(--hud-text)]">
              {t(STEP_TIP_KEY[activeStep], language)}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid={`tour-helper-${activeStep}`}
                onClick={() => handleStepHelperAction(activeStep)}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--map-brand)] px-2.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 cursor-pointer dark:text-slate-950"
              >
                <span>{t(STEP_CTA_KEY[activeStep], language)}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
              {activeStep === 'ora' && (
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--hud-border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--hud-text)] hover:bg-slate-500/10 cursor-pointer"
                >
                  {t('onboarding.cta.askOra', language)}
                </button>
              )}
              <span className="ml-auto text-[11px] text-[var(--hud-text-muted)] tabular-nums">
                {formatNumber(doneCount, language)}/{formatNumber(STARTER_STEPS.length, language)}
              </span>
            </div>
          </div>
        </div>

        {/* GPU-composited progress bar */}
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <motion.div
            className="h-full w-full origin-left rounded-full bg-[var(--map-brand)]"
            initial={false}
            animate={{ scaleX: Math.max(0.12, doneCount / STARTER_STEPS.length) }}
            transition={
              prefersReduced
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 360, damping: 28 }
            }
          />
        </div>
      </motion.div>
    </div>
  );
}
