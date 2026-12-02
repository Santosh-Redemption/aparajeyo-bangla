'use client';

import React, { useEffect, useId, useState } from 'react';
import { animate, motion, useMotionValue } from 'motion/react';
import { cn } from '@/lib/utils';

export function formatBanglaPipelineMetric(value: number, isBangla: boolean): string {
  const raw = value.toFixed(1);
  if (!isBangla) return raw;
  return raw.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);
}

/** Miniature monochrome wireframe SVG shown in collapsed desktop strips once visited. */
export function CollapsedStepMiniWireframe({ step }: { step: 0 | 1 | 2 }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-16 h-16 text-neutral-500/70 dark:text-neutral-400/70"
      aria-hidden="true"
    >
      {step === 0 && (
        <>
          <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="1" strokeDasharray="2 3" />
          <circle cx="32" cy="32" r="16" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
          <path
            d="M27 17 L35 19 L40 26 L37 31 L42 37 L38 45 L32 47 L27 42 L23 36 L25 27 Z"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeDasharray="2 2"
          />
        </>
      )}

      {step === 1 && (
        <>
          <circle cx="26" cy="32" r="16" stroke="currentColor" strokeWidth="1" />
          <circle cx="38" cy="32" r="16" stroke="currentColor" strokeWidth="1" />
          <circle cx="32" cy="24" r="14" stroke="currentColor" strokeWidth="1" strokeDasharray="3 2" />
          <circle cx="32" cy="32" r="3" fill="currentColor" />
        </>
      )}

      {step === 2 && (
        <>
          <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="1" />
          <path
            d="M32 14 C42 13, 50 22, 49 32 C48 42, 40 50, 31 49 C22 48, 15 41, 16 32 C17 22, 23 15, 32 14 Z"
            stroke="currentColor"
            strokeWidth="1"
          />
          <circle cx="32" cy="32" r="9" stroke="currentColor" strokeWidth="1.1" />
          <circle cx="32" cy="32" r="2.8" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/** Shared rolling numeric metric readout used across all 3 pipeline panels. */
function RollingMetric({
  target,
  duration = 1.0,
  startFrom = 1.0,
  isBangla,
  className,
}: {
  target: number;
  duration?: number;
  startFrom?: number;
  isBangla: boolean;
  className?: string;
}) {
  const mv = useMotionValue(startFrom);
  const [shown, setShown] = useState(startFrom);

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || Math.abs(target - startFrom) < 0.01) {
      const t = setTimeout(() => setShown(target), 0);
      return () => clearTimeout(t);
    }

    mv.set(startFrom);
    const controls = animate(mv, target, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        const rounded = Number(latest.toFixed(1));
        setShown((prev) => (prev !== rounded ? rounded : prev));
      },
    });

    return () => controls.stop();
  }, [target, startFrom, duration, mv]);

  return (
    <span className={cn('telemetry-mono text-4xl md:text-5xl font-light tracking-tight leading-none', className)}>
      {formatBanglaPipelineMetric(shown, isBangla)}
      <span className="text-xl text-[var(--brand-emerald)] ml-0.5">×</span>
    </span>
  );
}

/** Panel 01: Collect — Luminous Form -> Dotted Geospatial Blueprint */
export function CollectDiagram({
  isActive,
  playCount,
  isBangla,
}: {
  isActive: boolean;
  playCount: number;
  isBangla: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const [phase, setPhase] = useState<'form' | 'blueprint'>('form');

  useEffect(() => {
    if (!isActive) {
      const tReset = setTimeout(() => setPhase('form'), 0);
      return () => clearTimeout(tReset);
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      const t = setTimeout(() => setPhase('blueprint'), 0);
      return () => clearTimeout(t);
    }

    const tReset = setTimeout(() => setPhase('form'), 0);
    const tDissolve = setTimeout(() => setPhase('blueprint'), 650);

    return () => {
      clearTimeout(tReset);
      clearTimeout(tDissolve);
    };
  }, [isActive, playCount]);

  const isBlueprint = phase === 'blueprint';
  const medGradId = `collectMed-${uid}`;

  return (
    <div className="flex items-center justify-center gap-4 sm:gap-6 w-full">
      <div className="relative w-44 h-44 md:w-52 md:h-52 shrink-0 flex items-center justify-center">
        {/* Beat 1: Luminous Emerald Signal Medallion */}
        <motion.svg
          viewBox="0 0 180 180"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          animate={{
            opacity: isBlueprint ? 0 : 1,
            scale: isBlueprint ? 0.94 : 1,
          }}
          transition={{ duration: 0.65, ease: 'easeOut' }}
          className="absolute inset-0 w-full h-full"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={medGradId} cx="42%" cy="38%" r="60%">
              <stop offset="0%" stopColor="#A7F3D0" />
              <stop offset="50%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#005A43" />
            </radialGradient>
          </defs>
          <circle cx="90" cy="90" r="74" stroke="rgba(16, 185, 129, 0.28)" strokeWidth="1.5" />
          <circle cx="90" cy="90" r="56" stroke="rgba(16, 185, 129, 0.45)" strokeWidth="1.5" strokeDasharray="4 4" />
          <circle cx="90" cy="90" r="38" fill={`url(#${medGradId})`} />
          <circle cx="90" cy="90" r="10" fill="#FFFFFF" fillOpacity="0.92" />
        </motion.svg>

        {/* Beat 2: Dotted Architectural Blueprint SVG */}
        <motion.svg
          viewBox="0 0 180 180"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          animate={{
            opacity: isBlueprint ? 1 : 0,
            scale: isBlueprint ? 1 : 1.04,
          }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="absolute inset-0 w-full h-full text-neutral-700 dark:text-neutral-200"
          aria-hidden="true"
        >
          <circle cx="90" cy="90" r="76" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="2 3" />
          <circle cx="90" cy="90" r="60" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" strokeDasharray="2 3" />
          <circle cx="90" cy="90" r="44" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.2" strokeDasharray="2 3" />
          {/* Dotted Bangladesh Delta Contour */}
          <path
            d="M 76 46 L 96 50 L 114 66 L 106 82 L 122 96 L 130 116 L 120 134 L 104 142 L 90 132 L 78 144 L 66 132 L 62 114 L 54 98 L 62 76 L 56 60 Z"
            stroke="currentColor"
            strokeOpacity="0.8"
            strokeWidth="1.4"
            strokeDasharray="2 3"
            strokeLinejoin="round"
          />
          <circle cx="90" cy="94" r="3.5" fill="#10B981" />
        </motion.svg>
      </div>

      {/* Dotted leader line + Metric readout */}
      <motion.div
        animate={{ opacity: isBlueprint ? 1 : 0, x: isBlueprint ? 0 : -8 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="flex items-center gap-3 sm:gap-4"
      >
        <motion.div
          animate={{ scaleX: isBlueprint ? 1 : 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          style={{ transformOrigin: 'left center' }}
          className="w-8 sm:w-10 border-t border-dotted border-neutral-400 dark:border-neutral-500"
        />
        <div className="flex flex-col">
          <RollingMetric
            target={2.4}
            startFrom={2.4}
            isBangla={isBangla}
            className="text-neutral-950 dark:text-white"
          />
          <span className={cn('mt-1 telemetry-mono text-[10.5px] uppercase tracking-[0.08em] font-medium text-neutral-500 dark:text-neutral-400', isBangla && 'font-bangla')}>
            {isBangla ? 'সংকেত গ্রহণ' : 'Signal Intake'}
          </span>
        </div>
      </motion.div>
    </div>
  );
}

/** Panel 02: Cross-Check — Radial Stroke-Draw Multi-Outlet Wireframe */
export function CrossCheckDiagram({
  isActive,
  playCount,
  isBangla,
}: {
  isActive: boolean;
  playCount: number;
  isBangla: boolean;
}) {
  const radialPaths = [
    'M 90 90 m -66 0 a 66 66 0 1 0 132 0 a 66 66 0 1 0 -132 0',
    'M 72 90 m -44 0 a 44 44 0 1 0 88 0 a 44 44 0 1 0 -88 0',
    'M 108 90 m -44 0 a 44 44 0 1 0 88 0 a 44 44 0 1 0 -88 0',
    'M 90 72 m -42 0 a 42 42 0 1 0 84 0 a 42 42 0 1 0 -84 0',
    'M 42 90 L 138 90',
    'M 90 42 L 90 138',
    'M 56 56 L 124 124',
    'M 124 56 L 56 124',
  ];

  const outletNodes = [
    { x: 90, y: 42 },
    { x: 138, y: 90 },
    { x: 90, y: 138 },
    { x: 42, y: 90 },
    { x: 124, y: 56 },
    { x: 56, y: 124 },
  ];

  return (
    <div className="flex items-center justify-center gap-4 sm:gap-6 w-full">
      <div className="relative w-44 h-44 md:w-52 md:h-52 shrink-0 flex items-center justify-center">
        <svg
          viewBox="0 0 180 180"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full text-neutral-700 dark:text-neutral-200"
          aria-hidden="true"
        >
          {radialPaths.map((d, idx) => (
            <motion.path
              key={idx}
              d={d}
              stroke="currentColor"
              strokeOpacity={idx === 0 ? 0.32 : 0.55}
              strokeWidth={1}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={
                isActive
                  ? { pathLength: 1, opacity: 1 }
                  : { pathLength: 0, opacity: 0 }
              }
              transition={{
                pathLength: { duration: 0.75, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] },
                opacity: { duration: 0.25, delay: idx * 0.08 },
              }}
            />
          ))}

          {/* Multi-source cluster nodes */}
          {outletNodes.map((n, idx) => (
            <motion.circle
              key={`node-${idx}`}
              cx={n.x}
              cy={n.y}
              r="3.2"
              fill="currentColor"
              initial={{ scale: 0, opacity: 0 }}
              animate={isActive ? { scale: 1, opacity: 0.85 } : { scale: 0, opacity: 0 }}
              transition={{ duration: 0.3, delay: 0.35 + idx * 0.06 }}
              style={{ transformOrigin: `${n.x}px ${n.y}px` }}
            />
          ))}

          {/* Verified Central Hub */}
          <motion.circle
            cx="90"
            cy="90"
            r="9"
            fill="#10B981"
            initial={{ scale: 0, opacity: 0 }}
            animate={isActive ? { scale: 1, opacity: 1 } : { scale: 0, opacity: 0 }}
            transition={{ duration: 0.35, delay: 0.45 }}
            style={{ transformOrigin: '90px 90px' }}
          />
          <circle cx="90" cy="90" r="3" fill="#FFFFFF" />
        </svg>
      </div>

      {/* Dotted leader line + Rolling Metric */}
      <div className="flex items-center gap-3 sm:gap-4">
        <div className="w-8 sm:w-10 border-t border-dotted border-neutral-400 dark:border-neutral-500" />
        <div className="flex flex-col">
          <RollingMetric
            key={isActive ? `active-2-${playCount}` : 'idle-2'}
            target={2.4}
            startFrom={1.0}
            duration={1.0}
            isBangla={isBangla}
            className="text-neutral-950 dark:text-white"
          />
          <span className={cn('mt-1 telemetry-mono text-[10.5px] uppercase tracking-[0.08em] font-medium text-neutral-500 dark:text-neutral-400', isBangla && 'font-bangla')}>
            {isBangla ? 'সমন্বিত' : 'Corroborated'}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Panel 03: Broadcast — 3-Beat Crescendo -> Full Emerald Card Flood */
export function BroadcastDiagram({
  phase,
  isBangla,
}: {
  phase: 'relief' | 'ignition' | 'flood';
  isBangla: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const isIgnited = phase === 'ignition' || phase === 'flood';
  const isFlooded = phase === 'flood';
  const coreGradId = `broadcastCore-${uid}`;

  return (
    <div className="flex items-center justify-center gap-4 sm:gap-6 w-full">
      <div
        className={cn(
          'relative w-44 h-44 md:w-52 md:h-52 shrink-0 flex items-center justify-center transition-all duration-700',
          !isIgnited && 'grayscale opacity-85',
          isIgnited && 'drop-shadow-[0_14px_30px_rgba(16,185,129,0.42)]'
        )}
      >
        <svg
          viewBox="0 0 180 180"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={coreGradId} cx="40%" cy="35%" r="65%">
              <stop offset="0%" stopColor={isIgnited ? '#E7F874' : '#E5E7EB'} />
              <stop offset="50%" stopColor={isIgnited ? '#10B981' : '#9CA3AF'} />
              <stop offset="100%" stopColor={isIgnited ? '#005A43' : '#4B5563'} />
            </radialGradient>
          </defs>

          {/* Topographic layered relief rings */}
          <circle
            cx="90"
            cy="90"
            r="74"
            stroke={isIgnited ? 'rgba(255,255,255,0.45)' : 'rgba(115,115,115,0.28)'}
            strokeWidth="1.2"
          />
          <path
            d="M90 28 C122 26, 152 54, 150 90 C148 124, 122 152, 88 150 C54 148, 30 124, 32 90 C34 56, 58 30, 90 28 Z"
            stroke={isIgnited ? 'rgba(255,255,255,0.58)' : 'rgba(115,115,115,0.38)'}
            strokeWidth="1.4"
          />
          <circle
            cx="90"
            cy="90"
            r="44"
            stroke={isIgnited ? '#FFFFFF' : '#737373'}
            strokeOpacity={isIgnited ? 0.72 : 0.45}
            strokeWidth="1.3"
            strokeDasharray="4 3"
          />
          <circle cx="90" cy="90" r="28" fill={`url(#${coreGradId})`} />
          <circle cx="90" cy="90" r="6" fill="#FFFFFF" fillOpacity="0.95" />
        </svg>
      </div>

      {/* Dotted leader line + Metric + Beat Badge */}
      <div className="flex items-center gap-3 sm:gap-4">
        <div
          className={cn(
            'w-8 sm:w-10 border-t border-dotted transition-colors duration-500',
            isFlooded
              ? 'border-emerald-950/45 dark:border-white/50'
              : 'border-neutral-400 dark:border-neutral-500'
          )}
        />
        <div className="flex flex-col items-start">
          <RollingMetric
            target={isIgnited ? 2.4 : 1.0}
            startFrom={1.0}
            duration={0.7}
            isBangla={isBangla}
            className={cn(
              'transition-colors duration-500',
              isFlooded
                ? 'text-neutral-950 dark:text-white'
                : 'text-neutral-950 dark:text-white'
            )}
          />

          <div className="mt-1.5 min-h-[24px] flex items-center">
            {isFlooded ? (
              <motion.span
                initial={{ scale: 0.88, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.22 }}
                className={cn(
                  'bg-[#E7F874] text-neutral-950 px-2.5 py-0.5 rounded-full telemetry-mono text-[10.5px] uppercase tracking-[0.08em] font-medium shadow-xs',
                  isBangla && 'font-bangla'
                )}
              >
                {isBangla ? 'যাচাইকৃত' : 'Verified'}
              </motion.span>
            ) : (
              <span
                className={cn(
                  'telemetry-mono text-[10.5px] uppercase tracking-[0.08em] font-medium transition-colors duration-300',
                  isIgnited
                    ? 'text-[var(--brand-emerald)]'
                    : 'text-neutral-500 dark:text-neutral-400',
                  isBangla && 'font-bangla'
                )}
              >
                {isIgnited
                  ? isBangla
                    ? 'সক্রিয়'
                    : 'Live'
                  : isBangla
                  ? 'অপেক্ষমাণ'
                  : 'Queued'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
