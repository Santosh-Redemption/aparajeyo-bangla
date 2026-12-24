'use client';

import React from 'react';
import { Flame, Stamp } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { TOTAL_DISTRICTS, useProgressionStore } from '@/store/useProgressionStore';
import { formatNumber, t } from '@/i18n/map';
import { cn } from '@/lib/utils';

export interface PassportPillButtonProps {
  compact?: boolean;
}

/**
 * Restrained top-bar Passport pill (next to AlertBell) showing stamped district progress
 * and optional gentle streak count. Opens the lazy-loaded 64-District Passport modal.
 */
export function PassportPillButton({ compact = false }: PassportPillButtonProps) {
  const language = useMapStore((s) => s.language);
  const visitedDistricts = useProgressionStore((s) => s.visitedDistricts);
  const streakCurrent = useProgressionStore((s) => s.streak.current);
  const passportOpen = useProgressionStore((s) => s.passportOpen);
  const setPassportOpen = useProgressionStore((s) => s.setPassportOpen);

  const stampedCount = Object.keys(visitedDistricts).length;
  const ariaLabel = t('passport.pillLabel', language, {
    n: stampedCount,
    total: TOTAL_DISTRICTS,
  });

  return (
    <button
      type="button"
      data-testid="passport-pill"
      onClick={() => setPassportOpen(!passportOpen, 'passport')}
      aria-label={ariaLabel}
      aria-expanded={passportOpen}
      title={ariaLabel}
      className={cn(
        'hud-island-button inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 md:h-9 text-xs font-semibold tabular-nums transition-colors duration-150 cursor-pointer',
        'text-[var(--hud-text)] hover:bg-slate-900/6 dark:hover:bg-white/10',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
        passportOpen && 'bg-emerald-700/12 text-[var(--map-brand)] dark:bg-emerald-500/15'
      )}
    >
      <Stamp
        size={16}
        className="shrink-0 text-[var(--map-brand)] md:size-3.5"
        aria-hidden="true"
      />
      <span>
        {formatNumber(stampedCount, language)}/{formatNumber(TOTAL_DISTRICTS, language)}
      </span>
      {!compact && streakCurrent >= 2 && (
        <span
          className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        >
          <Flame size={13} />
          <span>{formatNumber(streakCurrent, language)}</span>
        </span>
      )}
    </button>
  );
}
