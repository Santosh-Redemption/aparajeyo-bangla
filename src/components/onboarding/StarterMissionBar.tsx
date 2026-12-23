'use client';

import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Sparkles, X } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import {
  STARTER_STEPS,
  useProgressionStore,
  type StarterStepId,
} from '@/store/useProgressionStore';
import { t, type MapCopyKey } from '@/i18n/map';
import { cn } from '@/lib/utils';

interface StarterMissionBarProps {
  onOpenChat: () => void;
  suppressed?: boolean;
}

const STEP_COPY: Record<StarterStepId, MapCopyKey> = {
  district: 'onboarding.step.district',
  food: 'onboarding.step.food',
  news: 'onboarding.step.news',
  travel: 'onboarding.step.travel',
  weather: 'onboarding.step.weather',
  passport: 'onboarding.step.passport',
};

/**
 * Compact 60fps learn-by-doing progress bar shown above the dock during `in_progress` onboarding.
 * Animates strictly via GPU-composited `scaleX` / `opacity` / `transform`.
 */
export function StarterMissionBar({
  onOpenChat,
  suppressed = false,
}: StarterMissionBarProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const setLens = useMapStore((s) => s.setLens);

  const hydrated = useProgressionStore((s) => s.hydrated);
  const onboardingStatus = useProgressionStore((s) => s.onboardingStatus);
  const completedSteps = useProgressionStore((s) => s.completedStarterSteps);
  const skipOnboarding = useProgressionStore((s) => s.skipOnboarding);

  const prefersReduced = useReducedMotion() ?? false;
  const isDark = theme === 'dark';

  if (suppressed || !hydrated || onboardingStatus !== 'in_progress') {
    return null;
  }

  const nextStep =
    STARTER_STEPS.find((step) => !completedSteps.includes(step)) ?? null;
  if (!nextStep) return null;

  const doneCount = completedSteps.length;
  const totalCount = STARTER_STEPS.length;
  const progressRatio = Math.max(0.08, doneCount / totalCount);

  const handleQuickAction = () => {
    if (nextStep === 'passport') {
      onOpenChat();
    } else if (nextStep === 'weather') {
      setOverlay('weather', true);
    } else if (nextStep === 'food' || nextStep === 'news' || nextStep === 'travel') {
      setLens(nextStep);
    }
  };

  const canQuickTap = nextStep !== 'district';

  return (
    <motion.div
      data-testid="starter-mission-bar"
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
      animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
      transition={
        prefersReduced
          ? { duration: 0.12 }
          : { type: 'spring', stiffness: 420, damping: 30, mass: 0.85 }
      }
      className={cn(
        'flex w-[min(420px,100%)] flex-col gap-1.5 rounded-xl border px-3 py-2 shadow-sm',
        isDark
          ? 'border-slate-700/90 bg-slate-950/95 text-slate-100'
          : 'border-slate-200 bg-white/98 text-slate-900'
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles
            size={14}
            className="shrink-0 text-amber-500"
            aria-hidden="true"
          />
          <span className="text-[11px] font-semibold text-[var(--hud-text-muted)] tabular-nums">
            {t('onboarding.starterHeading', language, {
              done: doneCount,
              total: totalCount,
            })}
          </span>
        </div>

        {/* 4 tactile step dots */}
        <div className="flex items-center gap-1" aria-hidden="true">
          {STARTER_STEPS.map((step) => {
            const done = completedSteps.includes(step);
            const active = step === nextStep;
            return (
              <span
                key={step}
                className={cn(
                  'inline-flex h-4 w-4 items-center justify-center rounded-full border text-[10px] transition-colors duration-150',
                  done
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : active
                      ? 'border-[var(--map-brand)] bg-emerald-500/15 text-[var(--map-brand)]'
                      : 'border-slate-300 dark:border-slate-700'
                )}
              >
                {done && <Check size={10} strokeWidth={3} />}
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

      {/* Active step instruction (clickable when it has a 1-tap shortcut) */}
      <div className="flex items-center justify-between gap-2">
        {canQuickTap ? (
          <button
            type="button"
            onClick={handleQuickAction}
            className="truncate text-left text-xs font-medium text-[var(--hud-text)] underline-offset-2 hover:underline cursor-pointer"
          >
            {t(STEP_COPY[nextStep], language)}
          </button>
        ) : (
          <span className="truncate text-xs font-medium text-[var(--hud-text)]">
            {t(STEP_COPY[nextStep], language)}
          </span>
        )}
      </div>

      {/* GPU-composited progress track (scaleX only -> locked 60fps) */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
        <motion.div
          className="h-full w-full origin-left rounded-full bg-[var(--map-brand)]"
          initial={false}
          animate={{ scaleX: progressRatio }}
          transition={
            prefersReduced
              ? { duration: 0.1 }
              : { type: 'spring', stiffness: 360, damping: 28 }
          }
        />
      </div>
    </motion.div>
  );
}
