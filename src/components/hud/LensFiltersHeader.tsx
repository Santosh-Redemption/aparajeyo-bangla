'use client';

import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { t } from '@/i18n/map';
import { useMapStore } from '@/store/useMapStore';

/** Title row of a lens's filters inside the phone Layers popover: name, count, clear and off. */
export default function LensFiltersHeader({
  icon: Icon,
  title,
  count,
  countTestId,
  color,
  onClear,
  clearTestId,
  onTurnOff,
  turnOffLabel,
  turnOffTestId,
}: {
  icon: React.ElementType;
  title: string;
  count: React.ReactNode;
  countTestId: string;
  color: string;
  onClear?: () => void;
  clearTestId?: string;
  onTurnOff: () => void;
  turnOffLabel: string;
  turnOffTestId: string;
}) {
  const language = useMapStore((s) => s.language);
  return (
    <div className="flex min-w-0 items-center gap-1 px-1">
      <h3 className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold" style={{ color }}>
        <Icon size={15} className="shrink-0" aria-hidden="true" />
        <span className="truncate">{title}</span>
        <span aria-hidden="true" className="text-[var(--hud-text-muted)]">
          ·
        </span>
        <span data-testid={countTestId} className="tabular-nums text-[var(--hud-text)]">
          {count}
        </span>
      </h3>
      {onClear && (
        <button
          type="button"
          data-testid={clearTestId}
          onClick={onClear}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 px-2 text-xs font-semibold text-[var(--map-brand)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
        >
          <RotateCcw size={12} aria-hidden="true" />
          <span>{t('hud.clearFilters', language)}</span>
        </button>
      )}
      <button
        type="button"
        data-testid={turnOffTestId}
        onClick={onTurnOff}
        aria-label={turnOffLabel}
        title={turnOffLabel}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--hud-text-muted)] hover:bg-slate-900/10 dark:hover:bg-white/10 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
