'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { TigerCompanion } from '@/components/companion';
import { playOraGlide } from '@/lib/soundFx';
import { useMapStore } from '@/store/useMapStore';
import {
  STARTER_STEPS,
  shouldTriggerTourCompleteCard,
  useProgressionStore,
  type OnboardingStatus,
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
  food: 'onboarding.tourTip.food',
  news: 'onboarding.tourTip.news',
  travel: 'onboarding.tourTip.travel',
  weather: 'onboarding.tourTip.weather',
  passport: 'onboarding.tourTip.passport',
};

const STEP_CTA_KEY: Record<StarterStepId, MapCopyKey> = {
  district: 'onboarding.cta.district',
  food: 'onboarding.cta.food',
  news: 'onboarding.cta.news',
  travel: 'onboarding.cta.travel',
  weather: 'onboarding.cta.weather',
  passport: 'onboarding.cta.passport',
};

const STEP_SELECTOR: Partial<Record<StarterStepId, string>> = {
  food: '[data-testid="lens-option-food"]',
  news: '[data-testid="lens-option-news"]',
  travel: '[data-testid="lens-option-travel"]',
  weather: '[data-testid="overlay-option-weather"]',
  // Phones have no top-bar pill: the Passport lives in the More menu
  passport: '[data-testid="passport-pill"], [data-testid="app-overflow-toggle"]',
};

const DISPLAY_FONT =
  'font-[family-name:var(--font-display),var(--font-bn-sans),system-ui,sans-serif]';
const BODY_FONT =
  'font-[family-name:var(--font-bn-sans),var(--font-display),system-ui,sans-serif]';

function measureTargetRect(step: StarterStepId): SpotlightRect {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  if (typeof document !== 'undefined') {
    const selector = STEP_SELECTOR[step];
    if (selector) {
      const el =
        document.querySelector<HTMLElement>(selector) ??
        (step !== 'passport'
          ? document.querySelector<HTMLElement>('[data-testid="lens-dock"]')
          : null);
      if (el) {
        const r = el.getBoundingClientRect();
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

  // Step 1 (`district`): pulsing beacon near center of the visible Bangladesh map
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
 * so Ora physically flies across the viewport without clipping off-screen or hiding behind panels.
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

  const targetCenterX = target.x + target.width / 2;
  const targetCenterY = target.y + target.height / 2;

  let x = targetCenterX - cardWidth / 2;
  let y =
    targetCenterY > vh * 0.52
      ? target.y - cardHeight - gap
      : target.y + target.height + gap;

  if (target.isMapBeacon && vw >= 768) {
    x = target.x + target.width + 20;
    y = targetCenterY - cardHeight / 2;
    if (x + cardWidth > vw - pad) {
      x = target.x - cardWidth - 20;
    }
  }

  // Slide cleanly to the left of an open right-side District/Place panel on desktop/tablet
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

  // Keep the mobile onboarding coach card above the mobile time scrubber pill so taps never get blocked
  if (typeof document !== 'undefined' && vw < 768) {
    const scrubberToggle = document.querySelector<HTMLElement>(
      '[data-testid="time-scrubber-mobile-toggle"]'
    );
    if (scrubberToggle) {
      const toggleRect = scrubberToggle.getBoundingClientRect();
      const overlapsHoriz = x + cardWidth > toggleRect.left - 8 && x < toggleRect.right + 8;
      if (toggleRect.width > 0 && toggleRect.height > 0 && overlapsHoriz) {
        y = Math.min(y, Math.max(pad + 56, toggleRect.top - (cardHeight + 24) - 12));
      }
    }
  }

  return { x: Math.round(x), y: Math.round(y) };
}

/**
 * 60fps Flying Ora Interactive Guide & Spotlight Coach.
 * Automatically starts for new users with a warm welcome ("Let's explore Aparajeyo Bangla together!"),
 * then guides through all 6 core map features:
 * Districts -> Food -> News -> Travel -> Weather -> 64-District Passport & Ora AI.
 */
export function OraSpotlightTour({
  onOpenChat,
  paused = false,
}: OraSpotlightTourProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const lens = useMapStore((s) => s.lens);
  const weatherOn = useMapStore((s) => Boolean(s.overlays.weather));
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelMinimized = useMapStore((s) => Boolean(s.panel.minimized));
  const selectDistrict = useMapStore((s) => s.selectDistrict);
  const setLens = useMapStore((s) => s.setLens);
  const setOverlay = useMapStore((s) => s.setOverlay);

  const hydrated = useProgressionStore((s) => s.hydrated);
  const onboardingStatus = useProgressionStore((s) => s.onboardingStatus);
  const arrivedViaDeepLink = useProgressionStore((s) => s.arrivedViaDeepLink);
  const completedSteps = useProgressionStore((s) => s.completedStarterSteps);
  const soundEnabled = useProgressionStore((s) => s.soundEnabled);
  const skipOnboarding = useProgressionStore((s) => s.skipOnboarding);
  const setPassportOpen = useProgressionStore((s) => s.setPassportOpen);
  const oraCelebrateNonce = useProgressionStore((s) => s.oraCelebrateNonce);

  const prefersReduced = useReducedMotion() ?? false;
  const isDark = theme === 'dark';

  // The ring points at the map, so wait for the districts to be drawn and settled
  const districtsReady = useMapStore((s) => s.districtsReady);
  const [mapSettled, setMapSettled] = useState(false);
  useEffect(() => {
    if (!districtsReady) return;
    const id = window.setTimeout(() => setMapSettled(true), 500);
    return () => window.clearTimeout(id);
  }, [districtsReady]);

  const isTourActive =
    onboardingStatus === 'in_progress' || onboardingStatus === 'new';

  const activeStep: StarterStepId | null = isTourActive
    ? STARTER_STEPS.find((s) => !completedSteps.includes(s)) ?? null
    : null;

  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [burstKey, setBurstKey] = useState(0);
  const [celebratingStep, setCelebratingStep] = useState(false);
  const [showCompleteCard, setShowCompleteCard] = useState(false);

  // Track completion burst only after hydration settles so reloading a
  // completed session never replays the "That's the tour" card.
  const prevStatusRef = React.useRef<OnboardingStatus | null>(null);
  useEffect(() => {
    if (!hydrated) {
      prevStatusRef.current = null;
      return;
    }
    if (shouldTriggerTourCompleteCard(prevStatusRef.current, onboardingStatus, hydrated)) {
      queueMicrotask(() => setShowCompleteCard(true));
    }
    prevStatusRef.current = onboardingStatus;
  }, [hydrated, onboardingStatus]);

  // Play soft glide sound whenever Ora moves to a new step
  const prevStepRef = React.useRef<StarterStepId | null>(activeStep);
  useEffect(() => {
    if (activeStep && prevStepRef.current && activeStep !== prevStepRef.current) {
      playOraGlide(soundEnabled);
    }
    prevStepRef.current = activeStep;
  }, [activeStep, soundEnabled]);

  // Trigger brief Ora celebrate hop + confetti burst when steps complete during the tour
  const prevNonceRef = React.useRef(oraCelebrateNonce);
  useEffect(() => {
    if (oraCelebrateNonce === prevNonceRef.current) return;
    prevNonceRef.current = oraCelebrateNonce;
    if (!isTourActive && onboardingStatus !== 'completed') return;
    const startId = window.setTimeout(() => {
      setCelebratingStep(true);
      setBurstKey((k) => k + 1);
    }, 0);
    const endId = window.setTimeout(() => setCelebratingStep(false), 1050);
    return () => {
      window.clearTimeout(startId);
      window.clearTimeout(endId);
    };
  }, [oraCelebrateNonce, isTourActive, onboardingStatus]);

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
    const settleTimer = window.setTimeout(syncRect, 320);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(settleTimer);
    };
  }, [activeStep, paused, syncRect, completedSteps.length, panelOpen, panelMinimized, lens, weatherOn, mapSettled]);

  const completeCardShowing = showCompleteCard && onboardingStatus === 'completed';
  const tourShowing =
    hydrated &&
    mapSettled &&
    !paused &&
    !arrivedViaDeepLink &&
    (completeCardShowing || Boolean(isTourActive && activeStep && targetRect));

  useEffect(() => {
    if (!tourShowing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // Menus, search and panels take Escape first and mark it handled
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (completeCardShowing) setShowCompleteCard(false);
      else skipOnboarding();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tourShowing, completeCardShowing, skipOnboarding]);

  const isCompleteVisible = hydrated && mapSettled && !paused && !arrivedViaDeepLink && showCompleteCard && onboardingStatus === 'completed';
  const isFirstWelcomeStep = completedSteps.length === 0 && activeStep === 'district';
  const liveMessage = isCompleteVisible
    ? `${t('onboarding.completeTitle', language)}. ${t('onboarding.completeBody', language)}`
    : hydrated && mapSettled && !paused && !arrivedViaDeepLink && isTourActive && activeStep && targetRect
      ? `${t('onboarding.starterHeading', language, { done: STARTER_STEPS.indexOf(activeStep) + 1, total: STARTER_STEPS.length })}. ${t(STEP_TIP_KEY[activeStep], language)}`
      : '';

  // Stays mounted across every return branch so screen readers announce Step 1 and completion
  const renderShell = (body: React.ReactNode) => (
    <>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </span>
      {body}
    </>
  );

  if (!hydrated || !mapSettled || paused || arrivedViaDeepLink) {
    return renderShell(null);
  }

  const handleStepHelperAction = (step: StarterStepId) => {
    if (step === 'district') {
      selectDistrict('dhaka', 'map');
    } else if (step === 'food') {
      setLens('food');
    } else if (step === 'news') {
      setLens('news');
    } else if (step === 'travel') {
      setLens('travel');
    } else if (step === 'weather') {
      setOverlay('weather', true);
    } else if (step === 'passport') {
      setPassportOpen(true, 'passport');
    }
  };

  // Neo-Brutalist Pop Collector-Card theme (matching DistrictPanelV2 & MapPanel)
  const cardSurface = isDark
    ? 'border-2 border-slate-200/80 bg-[#121722] text-slate-100 shadow-[4px_4px_0px_#000000]'
    : 'border-2 border-[#111827] bg-[#FFFDF7] text-[#111827] shadow-[4px_4px_0px_#111827]';

  const mutedText = isDark ? 'text-slate-400' : 'text-[#4B5563]';

  // Electric-lime neo-brutalist pressable primary button (matches DistrictPanelV2 LIME_CTA_CLASS)
  const primaryBtn =
    'border-2 border-[#111827] bg-[#D9F93D] text-[#111827] shadow-[3px_3px_0px_#111827] hover:bg-[#E2FF54] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none dark:border-slate-100 dark:shadow-[3px_3px_0px_#000000]';

  const secondaryBtn =
    'border-2 border-[#111827] bg-white text-[#111827] shadow-[2px_2px_0px_#111827] hover:bg-[#FEFCE8] active:translate-x-[1px] active:translate-y-[1px] active:shadow-none dark:border-slate-200/80 dark:bg-[#1A2233] dark:text-slate-100 dark:shadow-[2px_2px_0px_#000000]';

  // ── Tour Completion Celebration Card ────────────────────────────────────
  if (showCompleteCard && onboardingStatus === 'completed') {
    return renderShell(
      <div
        className="pointer-events-none fixed inset-x-0 z-[45] flex justify-center px-3"
        style={{ bottom: 'calc(var(--hud-bottom-stack-top, 84px) + 14px)' }}
      >
        <motion.section
          data-testid="onboarding-complete-card"
          aria-label={t('onboarding.regionLabel', language)}
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.94 }}
          animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
          transition={prefersReduced ? { duration: 0.14 } : POP_SPRING}
          className={cn(
            'pointer-events-auto flex w-full max-w-[400px] flex-col gap-3 rounded-[20px] p-4',
            BODY_FONT,
            cardSurface
          )}
        >
          <div className="flex items-center gap-3">
            <div className="shrink-0">
              <TigerCompanion state="celebrate" theme={theme} size={52} />
            </div>
            <div className="min-w-0 flex-1">
              <div className={cn('flex items-center gap-1.5 text-[15px] font-extrabold', DISPLAY_FONT)}>
                <Sparkles size={16} className="text-[#111827] dark:text-[#D9F93D]" aria-hidden="true" />
                <span>{t('onboarding.completeTitle', language)}</span>
              </div>
              <p className={cn('mt-1 text-xs leading-relaxed', mutedText)}>
                {t('onboarding.completeBody', language)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCompleteCard(false);
                setPassportOpen(true, 'passport');
              }}
              className={cn(
                'flex-1 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-transform duration-100 cursor-pointer',
                DISPLAY_FONT,
                primaryBtn
              )}
            >
              {t('onboarding.openPassport', language)}
            </button>
            <button
              type="button"
              onClick={() => setShowCompleteCard(false)}
              className={cn(
                'rounded-xl px-3.5 py-2 text-xs font-extrabold transition-transform duration-100 cursor-pointer',
                DISPLAY_FONT,
                secondaryBtn
              )}
            >
              {t('onboarding.doneBtn', language)}
            </button>
          </div>
        </motion.section>
      </div>
    );
  }

  // ── Auto-Started Flying Ora + Live Spotlight Ring (6 Feature Steps) ─────
  if (!isTourActive || !activeStep || !targetRect) {
    return renderShell(null);
  }

  const cardWidth =
    typeof window !== 'undefined'
      ? Math.min(isFirstWelcomeStep ? 388 : 356, window.innerWidth - 24)
      : 360;
  const cardHeight = isFirstWelcomeStep ? 216 : 184;
  const coachPos = computeCoachCoords(targetRect, cardWidth, cardHeight);
  const doneCount = completedSteps.length;
  const stepIndex = STARTER_STEPS.indexOf(activeStep) + 1;

  return renderShell(
    <div
      data-testid="ora-spotlight-tour"
      className="pointer-events-none fixed inset-0 z-[45] overflow-hidden"
    >
      {/* Pulsing Live Target Spotlight Ring (pointer-events-none so real UI stays clickable!) */}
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
                  scale: targetRect.isMapBeacon ? [1, 1.24, 1] : [1, 1.04, 1],
                  opacity: [0.95, 0.55, 0.95],
                }
          }
          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          style={{ borderRadius: targetRect.radius }}
          className={cn(
            'h-full w-full border-[2.5px] border-[#111827] shadow-[0_0_0_4px_#D9F93D] dark:border-slate-100',
            targetRect.isMapBeacon && 'bg-[#D9F93D]/25'
          )}
        />
      </motion.div>

      {/* Flying Ora Coach Bubble (glides smoothly across screen at 60fps via GPU transform) */}
      <motion.div
        data-testid="starter-mission-bar"
        role="region"
        aria-label={t('onboarding.regionLabel', language)}
        initial={
          prefersReduced
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.92, x: coachPos.x, y: coachPos.y + 16 }
        }
        animate={{ opacity: 1, scale: 1, x: coachPos.x, y: coachPos.y }}
        transition={prefersReduced ? { duration: 0.14 } : FLY_SPRING}
        style={{ width: cardWidth }}
        className={cn(
          'pointer-events-auto fixed left-0 top-0 rounded-[20px] p-3.5',
          BODY_FONT,
          cardSurface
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
                  animate={{ x: dot.dx, y: dot.dy, scale: 1.15, opacity: 0 }}
                  transition={{ duration: 0.65, ease: 'easeOut' }}
                  style={{ backgroundColor: dot.color }}
                  className="absolute h-2 w-2 rounded-full"
                />
              ))}
            </div>
          )}
        </AnimatePresence>

        {/* Top row: Step pill + 6 tactile dots + clean Skip text */}
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              'inline-flex items-center rounded-full border-[1.5px] border-[#111827] bg-[#FEF9C3] px-2.5 py-0.5 text-[11px] font-extrabold text-[#111827] tabular-nums dark:border-slate-200/75 dark:bg-[#1E293B] dark:text-amber-200',
              DISPLAY_FONT
            )}
          >
            {t('onboarding.starterHeading', language, {
              done: stepIndex,
              total: STARTER_STEPS.length,
            })}
          </span>

          <div className="flex items-center gap-1" aria-hidden="true">
            {STARTER_STEPS.map((step) => {
              const done = completedSteps.includes(step);
              const isCurrent = step === activeStep;
              return (
                <span
                  key={step}
                  className={cn(
                    'inline-flex h-4 w-4 items-center justify-center rounded-md border-[1.5px] text-[9px] transition-colors',
                    done
                      ? 'border-[#111827] bg-[#D9F93D] text-[#111827] dark:border-slate-100'
                      : isCurrent
                        ? 'border-[#111827] bg-white dark:border-slate-100 dark:bg-[#1A2233]'
                        : isDark
                          ? 'border-slate-600 bg-[#1A2233]'
                          : 'border-[#111827]/25 bg-white'
                  )}
                >
                  {done ? (
                    <Check size={10} strokeWidth={3} />
                  ) : isCurrent ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#111827] dark:bg-[#D9F93D]" />
                  ) : null}
                </span>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="starter-mission-dismiss"
            onClick={skipOnboarding}
            className={cn(
              '-my-2.5 -mr-1.5 inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-1.5 text-[14px] font-bold transition-colors cursor-pointer hover:underline',
              mutedText
            )}
          >
            {t('onboarding.skip', language)}
          </button>
        </div>

        {/* Warm Welcome Lead Banner on Step 1 (auto-starts without asking what to explore!) */}
        {isFirstWelcomeStep && (
          <h2
            className={cn(
              'mt-2 text-[15px] font-extrabold leading-snug tracking-[-0.01em]',
              DISPLAY_FONT
            )}
          >
            {t('onboarding.greeting', language)}
          </h2>
        )}

        {/* Flying Ora + Live Step Instruction */}
        <div className="mt-2.5 flex items-start gap-3">
          <div className="shrink-0 pt-0.5">
            <TigerCompanion
              state={celebratingStep ? 'celebrate' : 'guide'}
              theme={theme}
              size={50}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold leading-relaxed">
              {t(STEP_TIP_KEY[activeStep], language)}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid={`tour-helper-${activeStep}`}
                onClick={() => handleStepHelperAction(activeStep)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition-transform duration-100 cursor-pointer',
                  DISPLAY_FONT,
                  primaryBtn
                )}
              >
                <span>{t(STEP_CTA_KEY[activeStep], language)}</span>
                <ArrowRight size={13} strokeWidth={2.5} aria-hidden="true" />
              </button>
              {activeStep === 'passport' && (
                <button
                  type="button"
                  onClick={onOpenChat}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition-transform duration-100 cursor-pointer',
                    DISPLAY_FONT,
                    secondaryBtn
                  )}
                >
                  {t('onboarding.cta.askOra', language)}
                </button>
              )}
              <span
                className={cn(
                  'ml-auto text-[11px] font-bold tabular-nums',
                  mutedText
                )}
              >
                {formatNumber(doneCount, language)}/{formatNumber(STARTER_STEPS.length, language)}
              </span>
            </div>
          </div>
        </div>

        {/* Neo-Brutalist Electric-Lime GPU Progress Bar */}
        <div
          className={cn(
            'mt-3 h-2.5 w-full overflow-hidden rounded-full border-[1.5px]',
            isDark
              ? 'border-slate-200/70 bg-[#1A2233]'
              : 'border-[#111827] bg-white'
          )}
        >
          <motion.div
            className="h-full w-full origin-left rounded-full bg-[#D9F93D]"
            initial={false}
            animate={{ scaleX: Math.max(0.1, doneCount / STARTER_STEPS.length) }}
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
