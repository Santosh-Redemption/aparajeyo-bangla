'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CloudRain,
  Compass,
  Map,
  MapPin,
  Newspaper,
  Utensils,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  MAP_REGISTRY,
  getVisibleLenses,
  getVisibleOverlays,
  type MapRegistryEntry,
  type MapRegistryIcon,
} from '@/features/map/registry';
import { useMapStore, type MapLens } from '@/store/useMapStore';
import {
  getSegmentedTabIndex,
  nextSegmentedIndex,
} from '@/components/hud/primitives';
import { t } from '@/i18n/map';
import { cn } from '@/lib/utils';
import { PRESS_CLASS } from './primitives/press';
import { formatBadgeCount } from './alertBadge';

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

function renderRegistryIcon(icon: MapRegistryIcon, strokeWidth = 2): React.ReactNode {
  switch (icon) {
    case 'map':
      return <Map size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
    case 'utensils':
      return <Utensils size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
    case 'newspaper':
      return <Newspaper size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
    case 'alert-triangle':
      return <AlertTriangle size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
    case 'map-pin':
      return <MapPin size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
    case 'compass':
      return <Compass size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
    case 'cloud-rain':
      return <CloudRain size={19} strokeWidth={strokeWidth} className="shrink-0 md:size-4" aria-hidden="true" />;
  }
}

const DOCK_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 28,
  mass: 0.85,
};

const INSTANT = { duration: 0 };

/**
 * Items stack the icon over a 12px label until the dock's slot has 560px, then put them side by side.
 * The query runs against the `@container` around the dock, so an open panel counts (ADR 0002).
 */
const ITEM_BASE = cn(
  'relative inline-flex items-center justify-center min-w-[44px] cursor-pointer select-none whitespace-nowrap',
  'font-semibold transition-[background-color,color] duration-200 motion-reduce:transition-none',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]'
);
const ITEM_COMPACT = 'h-11 rounded-full px-3 md:h-9 md:rounded-md';
const ITEM_LABELLED = cn(
  'h-12 min-w-[60px] flex-wrap content-center gap-x-0.5 gap-y-0.5 rounded-[18px] px-1 text-xs leading-4',
  '@[560px]:h-11 @[560px]:flex-nowrap @[560px]:gap-1.5 @[560px]:rounded-full @[560px]:px-2.5 @[560px]:text-sm @[560px]:leading-5 md:h-9! md:rounded-md! md:font-medium'
);

interface DockItemContentProps {
  icon: MapRegistryIcon;
  label: string;
  selected: boolean;
  hovered: boolean;
  compact: boolean;
  /** Active item count, shown beside the icon when stacked and after the label otherwise. */
  count?: string;
}

function DockItemContent({ icon, label, selected, hovered, compact, count }: DockItemContentProps) {
  const prefersReduced = useReducedMotion() ?? false;
  return (
    <>
      <motion.span
        animate={{ scale: hovered && !prefersReduced ? 1.12 : 1 }}
        transition={prefersReduced ? INSTANT : DOCK_SPRING}
        className="inline-flex items-center justify-center"
      >
        {renderRegistryIcon(icon, selected ? 2.5 : 2)}
      </motion.span>

      {!compact && (
        // Stacked, the label takes the second row, so the count sits beside the icon and not over it
        <span
          data-dock-label=""
          aria-hidden="true"
          className="order-2 basis-full text-center @[560px]:order-none @[560px]:basis-auto"
        >
          {label}
        </span>
      )}

      {!compact && count && (
        <span
          data-dock-count=""
          aria-hidden="true"
          className={cn(
            'order-1 min-w-4 rounded-full px-1 text-center text-[11px] font-bold leading-4 tabular-nums',
            '@[560px]:order-none @[560px]:min-w-5 @[560px]:px-1.5 @[560px]:text-xs @[560px]:leading-5',
            selected
              ? 'bg-white text-slate-900 dark:bg-slate-950 dark:text-white'
              : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100'
          )}
        >
          {count}
        </span>
      )}
    </>
  );
}

/**
 * Floating lens dock: every item shows its icon and name, except on very short screens (`compact`).
 * Hovering a lens previews its layer on the map. Clicking an active lens
 * returns to the default `'map'` view.
 */
export default function LensDock({
  fullWidth = false,
  compact = false,
  onLensSelect,
  entries = MAP_REGISTRY,
}: LensDockProps) {
  const lens = useMapStore((s) => s.lens);
  const setLens = useMapStore((s) => s.setLens);
  const setPreviewLens = useMapStore((s) => s.setPreviewLens);
  const overlays = useMapStore((s) => s.overlays);
  const setOverlay = useMapStore((s) => s.setOverlay);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsStatus = useMapStore((s) => s.alertsStatus);
  const language = useMapStore((s) => s.language);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const dockLenses = useMemo(
    () => getVisibleLenses(entries).filter((entry) => entry.id !== 'map'),
    [entries]
  );
  const showAlertsToggle = useMemo(
    () => getVisibleOverlays(entries).some((entry) => entry.id === 'alerts'),
    [entries]
  );
  const showWeatherToggle = useMemo(
    () => getVisibleOverlays(entries).some((entry) => entry.id === 'weather'),
    [entries]
  );
  const activeAlertCount = alertsStatus.unsupported
    ? 0
    : alertsList.filter((a) => a.is_active).length;

  const handleSelect = (id: string) => {
    const targetLens = id as MapLens;
    const nextLens: MapLens = lens === targetLens ? 'map' : targetLens;
    setPreviewLens(null);
    setHoveredId(null);
    setLens(nextLens);
    onLensSelect?.(nextLens);
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    const nextIdx = nextSegmentedIndex(index, e.key, dockLenses.length);
    if (nextIdx === null) return;
    e.preventDefault();
    const nextEntry = dockLenses[nextIdx];
    if (!nextEntry) return;
    setLens(nextEntry.id as MapLens);
    onLensSelect?.(nextEntry.id as MapLens);
    buttonRefs.current[nextIdx]?.focus();
  };

  const hasSelectedDockLens = dockLenses.some((e) => e.id === lens);
  // Touch browsers fake a hover after a tap, and it would stick: only a mouse previews
  const hoverIn = (id: string, preview?: MapLens) => (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    setHoveredId(id);
    if (preview) setPreviewLens(preview);
  };
  const hoverOut = (id: string, preview?: MapLens) => () => {
    setHoveredId((prev) => (prev === id ? null : prev));
    if (preview) setPreviewLens(null);
  };
  const itemClassName = cn(
    ITEM_BASE,
    // After the base, so the press transition wins the merge
    PRESS_CLASS,
    compact ? ITEM_COMPACT : ITEM_LABELLED,
    fullWidth && 'flex-1'
  );
  const alertsHovered = hoveredId === 'alerts';
  const alertsLabel = t('overlay.alerts', language);
  const weatherOn = Boolean(overlays.weather);
  const weatherHovered = hoveredId === 'weather';
  const weatherLabel = t('lens.weather', language);

  return (
    <div
      data-testid="lens-dock"
      className={cn(
        'items-center border-[1.5px] border-slate-900/25 dark:border-white/25 transition-colors duration-300',
        compact
          ? 'gap-1.5 rounded-full p-1.5 md:gap-1 md:rounded-[10px] md:p-1'
          : 'gap-0.5 rounded-[22px] p-1 @[560px]:gap-1.5 @[560px]:rounded-full @[560px]:p-1.5 md:rounded-[10px]! md:gap-1! md:p-1!',
        fullWidth ? 'flex w-full' : 'inline-flex'
      )}
      style={{
        backgroundColor: 'var(--hud-bg)',
        boxShadow: 'var(--hud-shadow)',
        backdropFilter: 'blur(var(--hud-blur))',
        WebkitBackdropFilter: 'blur(var(--hud-blur))',
      }}
    >
      <div
        role="radiogroup"
        aria-label={t('hud.lensSwitcher', language)}
        className="contents"
      >
        {dockLenses.map((entry, idx) => {
          const selected = entry.id === lens;
          const isHovered = hoveredId === entry.id;
          const label = t(entry.labelKey, language);
          const tabIndex = hasSelectedDockLens
            ? getSegmentedTabIndex(selected)
            : idx === 0
              ? 0
              : -1;

          return (
            <button
              key={entry.id}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              data-testid={`lens-option-${entry.id}`}
              tabIndex={tabIndex}
              onClick={() => handleSelect(entry.id)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onPointerEnter={hoverIn(entry.id, entry.id as MapLens)}
              onPointerLeave={hoverOut(entry.id, entry.id as MapLens)}
              className={cn(
                itemClassName,
                selected
                  ? entry.activeClassName ?? 'bg-[var(--map-brand)] text-white dark:text-slate-950'
                  : isHovered
                    ? 'bg-slate-900/8 dark:bg-white/12 text-[var(--hud-text)]'
                    : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
              )}
            >
              <DockItemContent
                icon={entry.icon}
                label={label}
                selected={selected}
                hovered={isHovered}
                compact={compact}
              />
            </button>
          );
        })}
      </div>

      {(showWeatherToggle || showAlertsToggle) && (
        <span
          aria-hidden="true"
          className="mx-0.5 h-6 w-px shrink-0 bg-slate-900/15 dark:bg-white/15"
        />
      )}

      {showWeatherToggle && (
        <button
          type="button"
          role="switch"
          aria-checked={weatherOn}
          aria-label={weatherLabel}
          data-testid="overlay-option-weather"
          onClick={() => {
            setOverlay('weather', !weatherOn);
            onLensSelect?.(lens);
          }}
          onPointerEnter={hoverIn('weather')}
          onPointerLeave={hoverOut('weather')}
          className={cn(
            itemClassName,
            weatherOn
              ? 'bg-[var(--map-brand)] text-white dark:text-slate-950'
              : weatherHovered
                ? 'bg-slate-900/8 dark:bg-white/12 text-[var(--hud-text)]'
                : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
          )}
        >
          <DockItemContent
            icon="cloud-rain"
            label={weatherLabel}
            selected={weatherOn}
            hovered={weatherHovered}
            compact={compact}
          />
        </button>
      )}

      {showAlertsToggle && (
        <button
          type="button"
          role="switch"
          aria-checked={overlays.alerts}
          aria-label={alertsLabel}
          data-testid="overlay-option-alerts"
          onClick={() => setOverlay('alerts', !overlays.alerts)}
          onPointerEnter={hoverIn('alerts')}
          onPointerLeave={hoverOut('alerts')}
          className={cn(
            itemClassName,
            overlays.alerts
              ? 'bg-[var(--alert-high)] text-white shadow-sm dark:text-slate-950'
              : alertsHovered
                ? 'bg-slate-900/8 dark:bg-white/12 text-[var(--hud-text)]'
                : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
          )}
        >
          <DockItemContent
            icon="alert-triangle"
            label={alertsLabel}
            selected={overlays.alerts}
            hovered={alertsHovered}
            compact={compact}
            count={activeAlertCount > 0 ? formatBadgeCount(activeAlertCount, language) : undefined}
          />
        </button>
      )}
    </div>
  );
}
