'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  hasDismissedFirstRunHint,
  markFirstRunHintDismissed,
} from '@/lib/panelHelpers';
import { t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';
import { HudSurface } from '@/components/hud/primitives';

/**
 * Dismissible first-run hint chip positioned above the dock (Chunk 11 / SPEC.md §2.6).
 * Hidden forever after the user dismisses it OR opens their first district (localStorage).
 */
export default function FirstRunHint() {
  const language = useMapStore((s) => s.language);
  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const selection = useMapStore((s) => s.selection);

  const [dismissed, setDismissed] = useState<boolean>(() =>
    hasDismissedFirstRunHint()
  );

  const districtOpened =
    selectedDistrictCode !== null || selection?.kind === 'district';

  useEffect(() => {
    if (districtOpened && !dismissed) {
      markFirstRunHintDismissed();
    }
  }, [districtOpened, dismissed]);

  if (dismissed || districtOpened) return null;

  const handleDismiss = () => {
    markFirstRunHintDismissed();
    setDismissed(true);
  };

  return (
    <HudSurface
      data-testid="first-run-hint"
      className="inline-flex min-h-[32px] md:min-h-[36px] max-w-full items-center gap-1.5 rounded-full pl-3 pr-1 py-0.5 text-xs font-medium text-[var(--hud-text)]"
    >
      <span className="truncate">{t('hud.firstRunHint', language)}</span>
      <button
        type="button"
        data-testid="first-run-hint-dismiss"
        onClick={handleDismiss}
        aria-label={t('hud.dismissHint', language)}
        className="relative inline-flex h-7 w-7 shrink-0 before:absolute before:-inset-2 before:content-[''] items-center justify-center rounded-full text-[var(--hud-text-muted)] hover:bg-slate-900/8 dark:hover:bg-white/10 hover:text-[var(--hud-text)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </HudSurface>
  );
}
