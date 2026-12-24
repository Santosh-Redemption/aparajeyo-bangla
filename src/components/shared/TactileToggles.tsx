'use client';

import React, { useMemo, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';
import type { Language } from '@/types';

export type PillToggleSize = 'sm' | 'md';
export type PillTooltipSide = 'left' | 'right' | 'top' | 'bottom' | 'bottom-end';

const TOOLTIP_POSITION: Record<PillTooltipSide, string> = {
  left: 'right-full top-1/2 -translate-y-1/2 mr-2.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2.5',
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  'bottom-end': 'top-full right-0 mt-2',
};

const THEME_SIZE_TOKENS = {
  sm: {
    track: 'w-[52px] h-[26px] p-[3px]',
    knob: 20,
    travel: 26, // 52 - 6 - 20
    iconBox: 20,
    iconSize: 15,
  },
  md: {
    track: 'w-[62px] h-[32px] p-[3px]',
    knob: 26,
    travel: 30, // 62 - 6 - 26
    iconBox: 26,
    iconSize: 18,
  },
} as const;

const LANGUAGE_SIZE_TOKENS = {
  sm: {
    track: 'w-[56px] h-[26px] p-[3px]',
    knobW: 26,
    knobH: 20,
    travel: 24, // 56 - 6 - 26
    font: 'text-[10px]',
  },
  md: {
    track: 'w-[66px] h-[32px] p-[3px]',
    knobW: 30,
    knobH: 26,
    travel: 30, // 66 - 6 - 30
    font: 'text-[11px]',
  },
} as const;

const SPRING_TRANSITION = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 32,
  mass: 0.85,
};

const INSTANT_TRANSITION = { duration: 0 };

function getKnobSurfaceStyle(isLightKnob: boolean): React.CSSProperties {
  return {
    background: isLightKnob
      ? 'radial-gradient(circle at 35% 30%, #ffffff 0%, #f3f4f6 65%, #e2e6ec 100%)'
      : 'radial-gradient(circle at 35% 30%, #34343a 0%, #1c1c20 65%, #111114 100%)',
    boxShadow: isLightKnob
      ? '0 2px 6px rgba(0, 0, 0, 0.48), inset 0 -1px 2px rgba(0, 0, 0, 0.08)'
      : '0 2px 5px rgba(0, 0, 0, 0.28), inset 0 1px 1px rgba(255, 255, 255, 0.16)',
  };
}

/**
 * Crisp hollow-ring sun icon with 16 radiating ticks matching the reference switch.
 */
function SunBurstSvg({ size }: { size: number }) {
  const rays = useMemo(() => {
    const count = 16;
    const inner = 6.15;
    const outer = 8.45;
    return Array.from({ length: count }, (_, i) => {
      const angle = (i * 2 * Math.PI) / count;
      return {
        x1: Number((12 + Math.cos(angle) * inner).toFixed(2)),
        y1: Number((12 + Math.sin(angle) * inner).toFixed(2)),
        x2: Number((12 + Math.cos(angle) * outer).toFixed(2)),
        y2: Number((12 + Math.sin(angle) * outer).toFixed(2)),
      };
    });
  }, []);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="3.85"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      {rays.map((r, idx) => (
        <line
          key={idx}
          x1={r.x1}
          y1={r.y1}
          x2={r.x2}
          y2={r.y2}
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

/**
 * Crisp crescent moon with two 4-point sparkle stars matching the reference switch.
 */
function MoonSparklesSvg({
  size,
  twinkle,
  reducedMotion,
}: {
  size: number;
  twinkle: boolean;
  reducedMotion: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11.6 4.4a6.9 6.9 0 1 0 6.8 9.2 5.45 5.45 0 0 1-6.8-9.2Z"
        fill="currentColor"
      />
      <motion.path
        d="M17.2 4.3 L17.9 6.2 L19.8 6.9 L17.9 7.6 L17.2 9.5 L16.5 7.6 L14.6 6.9 L16.5 6.2 Z"
        fill="currentColor"
        style={{ transformOrigin: '17.2px 6.9px' }}
        animate={
          reducedMotion
            ? undefined
            : twinkle
              ? { scale: [1, 1.24, 0.94, 1], opacity: [0.95, 1, 0.85, 1] }
              : { scale: 1, opacity: 0.95 }
        }
        transition={
          reducedMotion
            ? INSTANT_TRANSITION
            : { duration: 0.55, ease: 'easeInOut' }
        }
      />
      <motion.path
        d="M19.8 9.9 L20.25 11.05 L21.4 11.5 L20.25 11.95 L19.8 13.1 L19.35 11.95 L18.2 11.5 L19.35 11.05 Z"
        fill="currentColor"
        style={{ transformOrigin: '19.8px 11.5px' }}
        animate={
          reducedMotion
            ? undefined
            : twinkle
              ? { scale: [1, 0.85, 1.28, 1], opacity: [0.85, 1, 0.8, 1] }
              : { scale: 1, opacity: 0.9 }
        }
        transition={
          reducedMotion
            ? INSTANT_TRANSITION
            : { duration: 0.55, delay: 0.08, ease: 'easeInOut' }
        }
      />
    </svg>
  );
}

export interface ThemePillVisualProps {
  isDark: boolean;
  size?: PillToggleSize;
  hovered?: boolean;
  pressed?: boolean;
}

/**
 * Pure visual pill track + sliding sphere knob for light/dark theme switching.
 * Dark mode: dark pill, white sphere on left, crescent moon + stars on right.
 * Light mode: light pill, dark sun on left, dark sphere on right.
 */
export function ThemePillVisual({
  isDark,
  size = 'md',
  hovered = false,
  pressed = false,
}: ThemePillVisualProps) {
  const prefersReduced = useReducedMotion() ?? false;
  const spec = THEME_SIZE_TOKENS[size];
  const transition = prefersReduced ? INSTANT_TRANSITION : SPRING_TRANSITION;

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full border transition-colors duration-200',
        spec.track,
        isDark
          ? 'border-[#0a0a0c] bg-[#161618] ring-1 ring-white/12 shadow-[inset_0_1px_2px_rgba(0,0,0,0.65),0_1px_2px_rgba(0,0,0,0.3)]'
          : 'border-slate-900/12 bg-gradient-to-b from-[#f8f9fb] to-[#eceef2] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08),0_1px_2px_rgba(15,23,42,0.04)]'
      )}
    >
      {/* Left slot: Sun icon (visible in light mode) */}
      <motion.span
        initial={false}
        animate={{
          opacity: isDark ? 0 : 1,
          scale: isDark ? 0.55 : hovered ? 1.08 : 1,
          rotate: isDark ? -75 : hovered ? 22 : 0,
        }}
        transition={transition}
        style={{ width: spec.iconBox, height: spec.iconBox }}
        className="pointer-events-none flex items-center justify-center text-[#18181b]"
      >
        <SunBurstSvg size={spec.iconSize} />
      </motion.span>

      {/* Right slot: Moon + stars icon (visible in dark mode) */}
      <motion.span
        initial={false}
        animate={{
          opacity: isDark ? 1 : 0,
          scale: isDark ? (hovered ? 1.08 : 1) : 0.55,
          rotate: isDark ? (hovered ? -6 : 0) : 75,
        }}
        transition={transition}
        style={{ width: spec.iconBox, height: spec.iconBox }}
        className="pointer-events-none ml-auto flex items-center justify-center text-white"
      >
        <MoonSparklesSvg
          size={spec.iconSize}
          twinkle={isDark && hovered}
          reducedMotion={prefersReduced}
        />
      </motion.span>

      {/* Sliding 3D spherical thumb */}
      <motion.span
        initial={false}
        animate={{
          x: isDark ? 0 : spec.travel,
          scale: prefersReduced ? 1 : pressed ? 0.91 : hovered ? 1.04 : 1,
        }}
        transition={transition}
        style={{
          width: spec.knob,
          height: spec.knob,
          ...getKnobSurfaceStyle(isDark),
        }}
        className="pointer-events-none absolute left-[3px] top-1/2 -translate-y-1/2 rounded-full"
      />
    </span>
  );
}

export interface LanguagePillVisualProps {
  language: Language;
  isDark: boolean;
  size?: PillToggleSize;
  hovered?: boolean;
  pressed?: boolean;
}

/**
 * Cohesive animated pill switch for EN / বাং matching the tactile sphere aesthetic.
 */
export function LanguagePillVisual({
  language,
  isDark,
  size = 'md',
  hovered = false,
  pressed = false,
}: LanguagePillVisualProps) {
  const prefersReduced = useReducedMotion() ?? false;
  const spec = LANGUAGE_SIZE_TOKENS[size];
  const isBangla = language === 'bn';
  const transition = prefersReduced ? INSTANT_TRANSITION : SPRING_TRANSITION;

  const locales: readonly { id: Language; label: string; active: boolean; isBn: boolean }[] = [
    { id: 'en', label: 'EN', active: !isBangla, isBn: false },
    { id: 'bn', label: 'বাং', active: isBangla, isBn: true },
  ];

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center justify-between rounded-full border transition-colors duration-200 select-none',
        spec.track,
        isDark
          ? 'border-white/14 bg-[#161618] shadow-[inset_0_1px_2px_rgba(0,0,0,0.65),0_1px_2px_rgba(0,0,0,0.3)]'
          : 'border-slate-900/12 bg-gradient-to-b from-[#f8f9fb] to-[#eceef2] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08),0_1px_2px_rgba(15,23,42,0.04)]'
      )}
    >
      {/* Sliding 3D thumb */}
      <motion.span
        initial={false}
        animate={{
          x: isBangla ? spec.travel : 0,
          scale: prefersReduced ? 1 : pressed ? 0.92 : hovered ? 1.03 : 1,
        }}
        transition={transition}
        style={{
          width: spec.knobW,
          height: spec.knobH,
          ...getKnobSurfaceStyle(isDark),
        }}
        className="pointer-events-none absolute left-[3px] top-1/2 -translate-y-1/2 rounded-full"
      />

      {locales.map((item) => (
        <motion.span
          key={item.id}
          initial={false}
          animate={{
            scale: item.active ? 1 : hovered ? 0.97 : 0.92,
            // Inactive label keeps full opacity: dimming dropped it below WCAG AA (4.5:1).
            opacity: 1,
          }}
          transition={transition}
          style={{ width: spec.knobW, height: spec.knobH }}
          className={cn(
            'relative z-10 flex items-center justify-center font-bold leading-none transition-colors duration-200',
            item.isBn ? 'font-bangla' : 'tracking-tight',
            spec.font,
            item.active
              ? isDark
                ? 'text-slate-950'
                : 'text-white'
              : isDark
                ? 'text-slate-300'
                : 'text-slate-700'
          )}
        >
          {item.label}
        </motion.span>
      ))}
    </span>
  );
}

/**
 * Theme as two options with the current one lit, the way the language pill reads. For menu rows,
 * where the sliding Sun/Moon switch looked like a different kind of control.
 */
export function ThemeChoiceVisual({ isDark }: { isDark: boolean }) {
  const prefersReduced = useReducedMotion() ?? false;
  const spec = LANGUAGE_SIZE_TOKENS.sm;
  const options = [
    { id: 'light', Icon: Sun, active: !isDark },
    { id: 'dark', Icon: Moon, active: isDark },
  ];

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center justify-between rounded-full border select-none',
        spec.track,
        isDark
          ? 'border-white/14 bg-[#161618] shadow-[inset_0_1px_2px_rgba(0,0,0,0.65),0_1px_2px_rgba(0,0,0,0.3)]'
          : 'border-slate-900/12 bg-gradient-to-b from-[#f8f9fb] to-[#eceef2] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08),0_1px_2px_rgba(15,23,42,0.04)]'
      )}
    >
      <motion.span
        initial={false}
        animate={{ x: isDark ? spec.travel : 0 }}
        transition={prefersReduced ? INSTANT_TRANSITION : SPRING_TRANSITION}
        style={{ width: spec.knobW, height: spec.knobH, ...getKnobSurfaceStyle(isDark) }}
        className="pointer-events-none absolute left-[3px] top-1/2 -translate-y-1/2 rounded-full"
      />
      {options.map(({ id, Icon, active }) => (
        <span
          key={id}
          style={{ width: spec.knobW, height: spec.knobH }}
          className={cn(
            'relative z-10 flex items-center justify-center transition-colors duration-200',
            active
              ? isDark
                ? 'text-slate-950'
                : 'text-white'
              : isDark
                ? 'text-slate-300'
                : 'text-slate-700'
          )}
        >
          <Icon size={13} strokeWidth={2.5} />
        </span>
      ))}
    </span>
  );
}

interface PillSwitchShellProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  tooltip?: string;
  tooltipSide?: PillTooltipSide;
  minHitTarget?: boolean;
  className?: string;
  'data-testid'?: string;
  renderVisual: (interaction: { hovered: boolean; pressed: boolean }) => React.ReactNode;
}

/**
 * Shared accessible `role="switch"` button shell with pointer state tracking
 * and fine-pointer-only tooltip handling.
 */
function PillSwitchShell({
  checked,
  onToggle,
  ariaLabel,
  tooltip,
  tooltipSide,
  minHitTarget = true,
  className,
  'data-testid': testId,
  renderVisual,
}: PillSwitchShellProps) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const tipText = tooltipSide ? (tooltip ?? ariaLabel) : undefined;

  return (
    <span className="relative inline-flex group">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        title={tooltipSide ? undefined : (tooltip ?? ariaLabel)}
        data-testid={testId}
        onClick={onToggle}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          setPressed(false);
        }}
        onPointerDown={() => setPressed(true)}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onBlur={() => setPressed(false)}
        className={cn(
          'inline-flex items-center justify-center rounded-full cursor-pointer select-none',
          'transition-colors duration-[var(--motion-fast)]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--map-brand)]',
          minHitTarget ? 'min-h-[44px] h-11 px-1' : 'p-0.5',
          className
        )}
      >
        {renderVisual({ hovered, pressed })}
      </button>

      {tipText && tooltipSide && (
        <span
          role="tooltip"
          className={cn(
            'hud-tooltip-fine pointer-events-none absolute z-[var(--z-popover)] whitespace-nowrap',
            'rounded-lg border border-slate-700/80 bg-slate-900/95 px-2.5 py-1 text-xs font-medium text-slate-100 shadow-md',
            TOOLTIP_POSITION[tooltipSide]
          )}
        >
          {tipText}
        </span>
      )}
    </span>
  );
}

export interface ThemePillToggleProps {
  isDark: boolean;
  onToggle: () => void;
  ariaLabel: string;
  size?: PillToggleSize;
  tooltip?: string;
  tooltipSide?: PillTooltipSide;
  minHitTarget?: boolean;
  className?: string;
  'data-testid'?: string;
}

/**
 * Accessible animated dark-mode toggle button (`role="switch"`).
 */
export function ThemePillToggle({
  isDark,
  size = 'md',
  ...shellProps
}: ThemePillToggleProps) {
  return (
    <PillSwitchShell
      checked={isDark}
      {...shellProps}
      renderVisual={({ hovered, pressed }) => (
        <ThemePillVisual
          isDark={isDark}
          size={size}
          hovered={hovered}
          pressed={pressed}
        />
      )}
    />
  );
}

export interface LanguagePillToggleProps {
  language: Language;
  isDark: boolean;
  onToggle: () => void;
  ariaLabel: string;
  size?: PillToggleSize;
  tooltip?: string;
  tooltipSide?: PillTooltipSide;
  minHitTarget?: boolean;
  className?: string;
  'data-testid'?: string;
}

/**
 * Accessible animated EN / বাং language toggle button (`role="switch"`).
 */
export function LanguagePillToggle({
  language,
  isDark,
  size = 'md',
  ...shellProps
}: LanguagePillToggleProps) {
  return (
    <PillSwitchShell
      checked={language === 'bn'}
      {...shellProps}
      renderVisual={({ hovered, pressed }) => (
        <LanguagePillVisual
          language={language}
          isDark={isDark}
          size={size}
          hovered={hovered}
          pressed={pressed}
        />
      )}
    />
  );
}
