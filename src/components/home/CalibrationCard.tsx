'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { cn } from '@/lib/utils';
import CalibrationMedallion from './CalibrationMedallion';
import VerticalRulerSlider from './VerticalRulerSlider';
import {
  type CalibrationLayerSpec,
  evaluateCalibrationState,
  formatCalibrationNumber,
  getStatusLabel,
} from './calibrationData';

interface CalibrationCardProps {
  spec: CalibrationLayerSpec;
  value: number;
  untouchedMode: boolean;
  sectionIsActive: boolean;
  index: number;
  isBangla: boolean;
  onUserDragStart: () => void;
  onChange: (nextValue: number) => void;
}

export default function CalibrationCard({
  spec,
  value,
  untouchedMode,
  sectionIsActive,
  index,
  isBangla,
  onUserDragStart,
  onChange,
}: CalibrationCardProps) {
  const uid = useId().replace(/:/g, '');
  const reduceMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);
  const latestValueRef = useRef(value);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const springValue = useSpring(value, { stiffness: 200, damping: 26 });

  useEffect(() => {
    latestValueRef.current = value;
    springValue.set(value);
  }, [springValue, value]);

  useEffect(() => {
    const unsubscribe = springValue.on('change', (latest) => {
      const rounded = Number(latest.toFixed(1));
      setDisplayValue((prev) => (prev !== rounded ? rounded : prev));
    });
    return unsubscribe;
  }, [springValue]);

  useEffect(() => {
    return () => {
      if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    };
  }, []);

  const visualState = evaluateCalibrationState(spec, value, untouchedMode);
  const isTarget = visualState === 'target';
  const isTooHigh = visualState === 'too-high';
  const isNeutralWave =
    visualState === 'untouched' || visualState === 'too-low' || visualState === 'intermediate';

  // Map spring value [min..max] to vertical card horizon percentage [83%..22%] matching top-24..bottom-20
  const horizonTop = useTransform(springValue, [spec.min, spec.max], ['83%', '22%']);
  const targetRatio = (spec.target - spec.min) / (spec.max - spec.min);
  const targetGuideTop = `${((1 - targetRatio) * 100).toFixed(2)}%`;

  const handleDragStart = () => {
    if (snapTimerRef.current) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
    onUserDragStart();
  };

  const handleDragChange = (nextVal: number) => {
    latestValueRef.current = nextVal;
    onChange(nextVal);
  };

  const handleDragEnd = () => {
    const current = latestValueRef.current;
    // Gentle optional snap-back only if dragged into extreme out-of-range
    const isExtreme = current >= 2.3 || (spec.target > 1.0 && current <= 0.4);
    if (isExtreme) {
      snapTimerRef.current = setTimeout(() => {
        onChange(spec.target);
      }, 500);
    }
  };

  const waveGradId = `waveGrad-${spec.id}-${uid}`;
  const waveGradBackId = `waveGradBack-${spec.id}-${uid}`;
  const statusLabel = getStatusLabel(spec, visualState, isBangla);
  const showTargetGuide = Math.abs(value - spec.target) > 0.08;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={sectionIsActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
      transition={{ duration: 0.5, delay: sectionIsActive ? index * 0.08 : 0, ease: 'easeOut' }}
      className="relative h-[430px] md:h-[470px] rounded-2xl overflow-hidden bg-[#F3F4F3] dark:bg-neutral-900/80 border border-black/[0.06] dark:border-white/[0.08] select-none flex flex-col justify-between p-5"
    >
      {/* ─── Layer 0: Animated Wave Liquid Fill (pointer-events-none) ─── */}
      <motion.div
        style={{ top: horizonTop }}
        className="absolute inset-x-0 bottom-[-120px] pointer-events-none z-0"
        aria-hidden="true"
      >
        <div
          className={cn(
            'absolute left-[46%] -top-12 -translate-x-1/2 w-56 h-32 rounded-full blur-2xl transition-opacity duration-500 pointer-events-none',
            isTarget && 'opacity-80 bg-lime-300/35 dark:bg-emerald-400/25',
            isTooHigh && 'opacity-80 bg-red-500/25 dark:bg-red-500/20',
            isNeutralWave && 'opacity-0'
          )}
        />

        <motion.svg
          viewBox="0 0 800 600"
          preserveAspectRatio="none"
          animate={{ x: reduceMotion ? '-50%' : ['-50%', '0%'] }}
          transition={reduceMotion ? { duration: 0 } : { duration: 9.5, repeat: Infinity, ease: 'linear' }}
          className="absolute -top-6 left-0 w-[200%] h-[calc(100%+24px)] opacity-55 pointer-events-none"
        >
          <defs>
            <linearGradient id={waveGradBackId} x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={
                  isTooHigh
                    ? 'rgba(245, 158, 11, 0.25)'
                    : isTarget
                    ? 'rgba(163, 230, 53, 0.24)'
                    : 'rgba(148, 163, 184, 0.08)'
                }
              />
              <stop
                offset="100%"
                stopColor={
                  isTooHigh
                    ? 'rgba(217, 56, 41, 0.35)'
                    : isTarget
                    ? 'rgba(16, 185, 129, 0.45)'
                    : 'rgba(148, 163, 184, 0.14)'
                }
              />
            </linearGradient>
          </defs>
          <path
            d="M 0 24 Q 100 10, 200 24 T 400 24 T 600 24 T 800 24 L 800 600 L 0 600 Z"
            fill={`url(#${waveGradBackId})`}
          />
        </motion.svg>

        <motion.svg
          viewBox="0 0 800 600"
          preserveAspectRatio="none"
          animate={{ x: reduceMotion ? '0%' : ['0%', '-50%'] }}
          transition={reduceMotion ? { duration: 0 } : { duration: 6.2, repeat: Infinity, ease: 'linear' }}
          className="absolute -top-5 left-0 w-[200%] h-[calc(100%+20px)] pointer-events-none"
        >
          <defs>
            <linearGradient id={waveGradId} x1="0" y1="0" x2="0" y2="1">
              {isTooHigh ? (
                <>
                  <stop offset="0%" stopColor="rgba(245, 158, 11, 0.34)" />
                  <stop offset="28%" stopColor="rgba(220, 38, 38, 0.28)" />
                  <stop offset="100%" stopColor="rgba(217, 56, 41, 0.56)" />
                </>
              ) : isTarget ? (
                <>
                  <stop offset="0%" stopColor="rgba(163, 230, 53, 0.32)" />
                  <stop offset="35%" stopColor="rgba(16, 185, 129, 0.48)" />
                  <stop offset="100%" stopColor="rgba(0, 90, 67, 0.72)" />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="rgba(100, 116, 139, 0.08)" />
                  <stop offset="100%" stopColor="rgba(100, 116, 139, 0.16)" />
                </>
              )}
            </linearGradient>
          </defs>
          <path
            d="M 0 22 Q 100 6, 200 22 T 400 22 T 600 22 T 800 22 L 800 600 L 0 600 Z"
            fill={`url(#${waveGradId})`}
          />
        </motion.svg>
      </motion.div>

      {/* Subtle horizontal dashed target guide whenever value differs from target */}
      {showTargetGuide && (
        <div className="pointer-events-none absolute inset-x-5 top-24 bottom-20 z-10">
          <div
            style={{ top: targetGuideTop }}
            className="absolute inset-x-0 border-t border-dashed border-black/18 dark:border-white/22"
          />
        </div>
      )}

      {/* ─── Layer 1: Buoyant Floating Medallion (pointer-events-none) ─── */}
      <motion.div
        style={{ top: horizonTop }}
        className="absolute left-[46%] -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none"
      >
        <CalibrationMedallion id={spec.id} visualState={visualState} />
      </motion.div>

      {/* ─── Layer 2: Top Header Row + Feature Description ─── */}
      <div className="relative z-20 pointer-events-none pr-10">
        <h3
          className={cn(
            'text-sm font-semibold text-neutral-900 dark:text-neutral-100',
            isBangla && 'font-bangla'
          )}
        >
          {isBangla ? spec.titleBn : spec.titleEn}
        </h3>
        <p
          className={cn(
            'mt-1 text-xs leading-snug text-neutral-600 dark:text-neutral-400 max-w-[28ch]',
            isBangla && 'font-bangla'
          )}
        >
          {isBangla ? spec.descBn : spec.descEn}
        </p>
      </div>

      {/* ─── Layer 3: Right-Edge Vertical Tactile Ruler Slider ─── */}
      <VerticalRulerSlider
        label={isBangla ? spec.titleBn : spec.titleEn}
        min={spec.min}
        max={spec.max}
        target={spec.target}
        value={value}
        springValue={springValue}
        isBangla={isBangla}
        onDragStart={handleDragStart}
        onDragChange={handleDragChange}
        onDragEnd={handleDragEnd}
      />

      {/* ─── Layer 4: Bottom Telemetry Footer ─── */}
      <div className="relative z-20 flex items-baseline justify-between gap-3 pointer-events-none">
        <div className="telemetry-mono text-4xl md:text-5xl font-normal tracking-tight text-neutral-950 dark:text-white leading-none">
          <span>{formatCalibrationNumber(displayValue, isBangla)}</span>
          <span className="text-xl text-[var(--brand-emerald)] ml-0.5">×</span>
        </div>

        <span
          className={cn(
            'telemetry-mono text-[10.5px] uppercase tracking-[0.08em] font-medium transition-colors duration-200',
            isTooHigh
              ? 'text-[var(--brand-crimson)]'
              : isTarget
              ? 'text-neutral-900 dark:text-white'
              : 'text-neutral-500 dark:text-neutral-400',
            isBangla && 'font-bangla'
          )}
        >
          {statusLabel}
        </span>
      </div>
    </motion.div>
  );
}
