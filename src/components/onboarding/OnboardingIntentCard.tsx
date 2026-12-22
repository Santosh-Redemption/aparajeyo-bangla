'use client';

import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CloudRain, Compass, Newspaper, Utensils, X } from 'lucide-react';
import { TigerCompanion } from '@/components/companion';
import { useMapStore } from '@/store/useMapStore';
import {
  useProgressionStore,
  type OnboardingGoal,
} from '@/store/useProgressionStore';
import { t } from '@/i18n/map';
import { cn } from '@/lib/utils';

const CARD_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 30,
  mass: 0.85,
};

interface OnboardingIntentCardProps {
  /** Suppressed whenever urgent safety alerts or deep links should take priority. */
  suppressed?: boolean;
}

/**
 * Step 0 Duolingo-style 3-second intent picker hosted by Ora (`অরা`).
 * Zero sign-up friction: one tap configures the live map and starts the 4-step learn-by-doing bar.
 */
export function OnboardingIntentCard({ suppressed = false }: OnboardingIntentCardProps) {
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const setLens = useMapStore((s) => s.setLens);
  const setOverlay = useMapStore((s) => s.setOverlay);

  const hydrated = useProgressionStore((s) => s.hydrated);
  const onboardingStatus = useProgressionStore((s) => s.onboardingStatus);
  const arrivedViaDeepLink = useProgressionStore((s) => s.arrivedViaDeepLink);
  const pickOnboardingGoal = useProgressionStore((s) => s.pickOnboardingGoal);
  const skipOnboarding = useProgressionStore((s) => s.skipOnboarding);

  const prefersReduced = useReducedMotion() ?? false;
  const isDark = theme === 'dark';

  if (
    suppressed ||
    !hydrated ||
    arrivedViaDeepLink ||
    onboardingStatus !== 'new'
  ) {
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

  const goals: {
    id: OnboardingGoal;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    accentClass: string;
  }[] = [
    {
      id: 'food',
      title: t('onboarding.goal.food', language),
      subtitle: t('onboarding.goal.foodSub', language),
      icon: <Utensils size={17} aria-hidden="true" />,
      accentClass: isDark
        ? 'text-emerald-400 bg-emerald-500/12'
        : 'text-emerald-700 bg-emerald-600/10',
    },
    {
      id: 'weather',
      title: t('onboarding.goal.weather', language),
      subtitle: t('onboarding.goal.weatherSub', language),
      icon: <CloudRain size={17} aria-hidden="true" />,
      accentClass: isDark
        ? 'text-sky-400 bg-sky-500/12'
        : 'text-sky-700 bg-sky-600/10',
    },
    {
      id: 'news',
      title: t('onboarding.goal.news', language),
      subtitle: t('onboarding.goal.newsSub', language),
      icon: <Newspaper size={17} aria-hidden="true" />,
      accentClass: isDark
        ? 'text-indigo-400 bg-indigo-500/12'
        : 'text-indigo-700 bg-indigo-600/10',
    },
    {
      id: 'explore',
      title: t('onboarding.goal.explore', language),
      subtitle: t('onboarding.goal.exploreSub', language),
      icon: <Compass size={17} aria-hidden="true" />,
      accentClass: isDark
        ? 'text-amber-400 bg-amber-500/12'
        : 'text-amber-700 bg-amber-600/10',
    },
  ];

  return (
    <motion.section
      data-testid="onboarding-intent-card"
      aria-label={t('onboarding.greeting', language)}
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
      animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
      transition={prefersReduced ? { duration: 0.14 } : CARD_SPRING}
      className={cn(
        'w-[min(420px,calc(100vw-24px))] rounded-xl border p-3.5 shadow-md',
        isDark
          ? 'border-slate-700/90 bg-slate-950/96 text-slate-100'
          : 'border-slate-200 bg-white text-slate-900'
      )}
    >
      <div className="flex items-start gap-2.5">
        <div className="shrink-0 pt-0.5">
          <TigerCompanion state="guide" theme={theme} size={34} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold leading-snug text-[var(--hud-text)]">
            {t('onboarding.greeting', language)}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--hud-text-muted)]">
            {t('onboarding.subtitle', language)}
          </p>
        </div>
        <button
          type="button"
          data-testid="onboarding-skip"
          onClick={skipOnboarding}
          aria-label={t('onboarding.skip', language)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--hud-text-muted)] transition-colors hover:bg-slate-500/12 hover:text-[var(--hud-text)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {goals.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`onboarding-goal-${item.id}`}
            onClick={() => handleGoal(item.id)}
            className={cn(
              'group flex items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors duration-150 cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--map-brand)]',
              isDark
                ? 'border-slate-800 bg-slate-900/80 hover:border-emerald-500/50 hover:bg-slate-800/90'
                : 'border-slate-200 bg-slate-50/70 hover:border-emerald-700/40 hover:bg-emerald-50/40'
            )}
          >
            <span
              className={cn(
                'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                item.accentClass
              )}
            >
              {item.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-[var(--hud-text)]">
                {item.title}
              </span>
              <span className="block truncate text-[11px] text-[var(--hud-text-muted)]">
                {item.subtitle}
              </span>
            </span>
          </button>
        ))}
      </div>

      <div className="mt-2.5 flex items-center justify-end">
        <button
          type="button"
          onClick={skipOnboarding}
          className="text-xs font-medium text-[var(--hud-text-muted)] transition-colors hover:text-[var(--hud-text)] cursor-pointer"
        >
          {t('onboarding.skip', language)}
        </button>
      </div>
    </motion.section>
  );
}
