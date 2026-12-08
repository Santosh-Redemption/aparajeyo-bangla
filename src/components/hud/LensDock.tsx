'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CloudRain,
  Compass,
  Map,
  MapPin,
  Newspaper,
  Utensils,
} from 'lucide-react';
import {
  MAP_REGISTRY,
  getVisibleLenses,
  type MapRegistryEntry,
  type MapRegistryIcon,
} from '@/features/map/registry';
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
  /** Optional registry override for testing declarative additions. */
  entries?: readonly MapRegistryEntry[];
}

function renderRegistryIcon(icon: MapRegistryIcon): React.ReactNode {
  switch (icon) {
    case 'map':
      return <Map size={18} className="shrink-0" aria-hidden="true" />;
    case 'utensils':
      return <Utensils size={18} className="shrink-0" aria-hidden="true" />;
    case 'newspaper':
      return <Newspaper size={18} className="shrink-0" aria-hidden="true" />;
    case 'alert-triangle':
      return <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />;
    case 'map-pin':
      return <MapPin size={18} className="shrink-0" aria-hidden="true" />;
    case 'compass':
      return <Compass size={18} className="shrink-0" aria-hidden="true" />;
    case 'cloud-rain':
      return <CloudRain size={18} className="shrink-0" aria-hidden="true" />;
  }
}

/**
 * Labelled lens switcher (Map | Food | News) driven by `MAP_REGISTRY`
 * (SPEC.md §2.2, §2.3, §2.5, §2.6, Chunk 17). Hidden entries are omitted.
 */
export default function LensDock({
  fullWidth = false,
  compact = false,
  onLensSelect,
  entries = MAP_REGISTRY,
}: LensDockProps) {
  const lens = useMapStore((s) => s.lens);
  const setLens = useMapStore((s) => s.setLens);
  const language = useMapStore((s) => s.language);

  const visibleLenses = useMemo(() => getVisibleLenses(entries), [entries]);

  const options = useMemo<readonly SegmentedOption<string>[]>(
    () =>
      visibleLenses.map((entry) => ({
        value: entry.id,
        label: t(entry.labelKey, language),
        icon: renderRegistryIcon(entry.icon),
        activeClassName:
          entry.activeClassName ??
          'bg-[var(--map-brand)] text-white dark:text-slate-950',
        testId: `lens-option-${entry.id}`,
      })),
    [visibleLenses, language]
  );

  const handleChange = (next: string) => {
    const nextLens = next as MapLens;
    setLens(nextLens);
    onLensSelect?.(nextLens);
  };

  return (
    <SegmentedControl<string>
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
