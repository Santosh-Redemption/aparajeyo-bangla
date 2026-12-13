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
import { formatNumber, t } from '@/i18n/map';
import { cn } from '@/lib/utils';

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
      return <Map size={19} className="shrink-0" aria-hidden="true" />;
    case 'utensils':
      return <Utensils size={19} className="shrink-0" aria-hidden="true" />;
    case 'newspaper':
      return <Newspaper size={19} className="shrink-0" aria-hidden="true" />;
    case 'alert-triangle':
      return <AlertTriangle size={19} className="shrink-0" aria-hidden="true" />;
    case 'map-pin':
      return <MapPin size={19} className="shrink-0" aria-hidden="true" />;
    case 'compass':
      return <Compass size={19} className="shrink-0" aria-hidden="true" />;
    case 'cloud-rain':
      return <CloudRain size={19} className="shrink-0" aria-hidden="true" />;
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
 * Icon-first floating lens dock (Food & News).
 * Shows only icons initially; hovering an icon scales it up, reveals its label,
 * and previews the corresponding layer on the map. Clicking an active lens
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
  const prefersReduced = useReducedMotion() ?? false;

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
  const transition = prefersReduced ? INSTANT : DOCK_SPRING;
  const alertsHovered = hoveredId === 'alerts';
  const showAlertsLabel = alertsHovered && !compact;
  const alertsLabel = t('overlay.alerts', language);
  const weatherOn = Boolean(overlays.weather);
  const weatherHovered = hoveredId === 'weather';
  const showWeatherLabel = weatherHovered && !compact;
  const weatherLabel = t('lens.weather', language);

  return (
    <div
      data-testid="lens-dock"
      className={cn(
        'items-center gap-1.5 p-1.5 border-[1.5px] border-slate-900/25 dark:border-white/25 transition-colors duration-300',
        fullWidth ? 'flex w-full' : 'inline-flex'
      )}
      style={{
        backgroundColor: 'var(--hud-bg)',
        boxShadow: 'var(--hud-shadow)',
        backdropFilter: 'blur(var(--hud-blur))',
        WebkitBackdropFilter: 'blur(var(--hud-blur))',
        borderRadius: '9999px',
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
          const showLabel = isHovered && !compact;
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
              onMouseEnter={() => {
                setHoveredId(entry.id);
                setPreviewLens(entry.id as MapLens);
              }}
              onMouseLeave={() => {
                setHoveredId((prev) => (prev === entry.id ? null : prev));
                setPreviewLens(null);
              }}
              className={cn(
                'inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 rounded-full',
                showLabel ? 'px-3.5' : 'px-3',
                'text-sm font-semibold whitespace-nowrap cursor-pointer select-none transition-[padding,background-color,color] duration-200',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
                selected
                  ? entry.activeClassName ?? 'bg-[var(--map-brand)] text-white dark:text-slate-950'
                  : isHovered
                    ? 'bg-slate-900/8 dark:bg-white/12 text-[var(--hud-text)]'
                    : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
              )}
            >
              <motion.span
                animate={{ scale: isHovered && !prefersReduced ? 1.18 : 1 }}
                transition={transition}
                className="inline-flex items-center justify-center"
              >
                {renderRegistryIcon(entry.icon)}
              </motion.span>

              {!compact && (
                <motion.span
                  aria-hidden="true"
                  initial={false}
                  animate={{
                    width: showLabel ? 'auto' : 0,
                    opacity: showLabel ? 1 : 0,
                    marginLeft: showLabel ? 8 : 0,
                  }}
                  transition={transition}
                  className="overflow-hidden inline-block"
                >
                  {label}
                </motion.span>
              )}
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
          onMouseEnter={() => setHoveredId('weather')}
          onMouseLeave={() => setHoveredId((prev) => (prev === 'weather' ? null : prev))}
          className={cn(
            'inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 rounded-full',
            showWeatherLabel || (weatherOn && !compact) ? 'px-3.5' : 'px-3',
            'text-sm font-semibold whitespace-nowrap cursor-pointer select-none transition-[padding,background-color,color] duration-200',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
            weatherOn
              ? 'bg-[var(--map-brand)] text-white dark:text-slate-950'
              : weatherHovered
                ? 'bg-slate-900/8 dark:bg-white/12 text-[var(--hud-text)]'
                : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
          )}
        >
          <motion.span
            animate={{ scale: weatherHovered && !prefersReduced ? 1.18 : 1 }}
            transition={transition}
            className="inline-flex items-center justify-center"
          >
            <CloudRain size={19} className="shrink-0" aria-hidden="true" />
          </motion.span>

          {!compact && (
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{
                width: showWeatherLabel || weatherOn ? 'auto' : 0,
                opacity: showWeatherLabel || weatherOn ? 1 : 0,
                marginLeft: showWeatherLabel || weatherOn ? 8 : 0,
              }}
              transition={transition}
              className="overflow-hidden inline-flex items-center"
            >
              <span>{weatherLabel}</span>
            </motion.span>
          )}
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
          onMouseEnter={() => setHoveredId('alerts')}
          onMouseLeave={() => setHoveredId((prev) => (prev === 'alerts' ? null : prev))}
          className={cn(
            'inline-flex items-center justify-center min-h-[44px] min-w-[44px] h-11 rounded-full',
            showAlertsLabel || (overlays.alerts && !compact) ? 'px-3.5' : 'px-3',
            'text-sm font-semibold whitespace-nowrap cursor-pointer select-none transition-[padding,background-color,color] duration-200',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
            overlays.alerts
              ? 'bg-[var(--alert-high)] text-white shadow-sm'
              : alertsHovered
                ? 'bg-slate-900/8 dark:bg-white/12 text-[var(--hud-text)]'
                : 'text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]'
          )}
        >
          <motion.span
            animate={{ scale: alertsHovered && !prefersReduced ? 1.18 : 1 }}
            transition={transition}
            className="inline-flex items-center justify-center"
          >
            <AlertTriangle size={19} className="shrink-0" aria-hidden="true" />
          </motion.span>

          {!compact && (
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{
                width: showAlertsLabel || overlays.alerts ? 'auto' : 0,
                opacity: showAlertsLabel || overlays.alerts ? 1 : 0,
                marginLeft: showAlertsLabel || overlays.alerts ? 8 : 0,
              }}
              transition={transition}
              className="overflow-hidden inline-flex items-center gap-1.5"
            >
              <span>{alertsLabel}</span>
              {activeAlertCount > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.2 text-[11px] font-bold tabular-nums',
                    overlays.alerts
                      ? 'bg-white/25 text-white'
                      : 'bg-slate-900/10 text-[var(--hud-text-muted)] dark:bg-white/10'
                  )}
                >
                  {formatNumber(activeAlertCount, language)}
                </span>
              )}
            </motion.span>
          )}
        </button>
      )}
    </div>
  );
}
