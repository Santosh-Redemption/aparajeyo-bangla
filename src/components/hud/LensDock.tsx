'use client';

import React, { useMemo } from 'react';
import { Map, Newspaper, Utensils } from 'lucide-react';
import { useMapStore, type MapLens } from '@/store/useMapStore';
import {
  SegmentedControl,
  type SegmentedOption,
} from '@/components/hud/primitives';
import { t } from '@/i18n/map';

export interface LensDockProps {
  /** Stretch across available dock width (used on <768px viewports). */
  fullWidth?: boolean;
  /** Icons-only mode with accessible aria-labels (used when viewport height < 500px). */
  compact?: boolean;
  /** Optional callback fired when a lens is selected (e.g. to dismiss open popovers). */
  onLensSelect?: (next: MapLens) => void;
}

/**
 * Labelled lens switcher (Map | Food | News) built on `SegmentedControl`
 * (SPEC.md §2.2, §2.3, §2.5, §2.6). Active segment uses its lens hue
 * (Map uses neutral ink).
 */
export default function LensDock({
  fullWidth = false,
  compact = false,
  onLensSelect,
}: LensDockProps) {
  const lens = useMapStore((s) => s.lens);
  const setLens = useMapStore((s) => s.setLens);
  const language = useMapStore((s) => s.language);

  const options = useMemo<readonly SegmentedOption<MapLens>[]>(
    () => [
      {
        value: 'map',
        label: t('lens.map', language),
        icon: <Map size={18} className="shrink-0" aria-hidden="true" />,
        activeClassName: 'bg-[var(--hud-text)] text-[var(--bg-primary)]',
        testId: 'lens-option-map',
      },
      {
        value: 'food',
        label: t('lens.food', language),
        icon: <Utensils size={18} className="shrink-0" aria-hidden="true" />,
        activeClassName: 'bg-[var(--lens-food)] text-white dark:text-slate-950',
        testId: 'lens-option-food',
      },
      {
        value: 'news',
        label: t('lens.news', language),
        icon: <Newspaper size={18} className="shrink-0" aria-hidden="true" />,
        activeClassName: 'bg-[var(--lens-news)] text-white dark:text-slate-950',
        testId: 'lens-option-news',
      },
    ],
    [language]
  );

  const handleChange = (next: MapLens) => {
    setLens(next);
    onLensSelect?.(next);
  };

  return (
    <SegmentedControl<MapLens>
      data-testid="lens-dock"
      aria-label={t('hud.lensSwitcher', language)}
      options={options}
      value={lens}
      onChange={handleChange}
      fullWidth={fullWidth}
      compact={compact}
    />
  );
}
