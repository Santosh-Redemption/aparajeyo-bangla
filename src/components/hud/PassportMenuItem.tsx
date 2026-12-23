'use client';

import React from 'react';
import { Stamp } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { TOTAL_DISTRICTS, useProgressionStore } from '@/store/useProgressionStore';
import { formatNumber, t } from '@/i18n/map';

/** The phone form of the pill: a row in the More menu that opens the same Passport view. */
export default function PassportMenuItem({ onSelect }: { onSelect: () => void }) {
  const language = useMapStore((s) => s.language);
  const stampedCount = useProgressionStore((s) => Object.keys(s.visitedDistricts).length);
  const setPassportOpen = useProgressionStore((s) => s.setPassportOpen);

  return (
    <button
      type="button"
      data-testid="passport-menu-item"
      onClick={() => {
        onSelect();
        setPassportOpen(true, 'passport');
      }}
      aria-label={t('passport.pillLabel', language, { n: stampedCount, total: TOTAL_DISTRICTS })}
      className="flex h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-hud-control)] px-3 text-sm font-medium text-[var(--hud-text)] hover:bg-slate-500/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]"
    >
      <span className="flex items-center gap-2">
        <Stamp size={16} className="text-[var(--map-brand)]" aria-hidden="true" />
        <span>{t('passport.title', language)}</span>
      </span>
      <span className="text-xs font-semibold tabular-nums text-[var(--hud-text-muted)]">
        {formatNumber(stampedCount, language)}/{formatNumber(TOTAL_DISTRICTS, language)}
      </span>
    </button>
  );
}
