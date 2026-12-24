'use client';

import React, { useCallback, useRef, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface CalibrationMasterBarProps {
  scrubProgress: number; // 0..1
  allCalibrated: boolean;
  outOfCalibration: boolean;
  isBangla: boolean;
  onScrubStart: () => void;
  onScrubChange: (progress: number) => void;
  onRecalibrate: () => void;
}

export default function CalibrationMasterBar({
  scrubProgress,
  allCalibrated,
  outOfCalibration,
  isBangla,
  onScrubStart,
  onScrubChange,
  onRecalibrate,
}: CalibrationMasterBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; moved: boolean; wasOutOfSync: boolean }>({
    x: 0,
    moved: false,
    wasOutOfSync: false,
  });

  const clampedProgress = Math.max(0, Math.min(1, scrubProgress));

  const progressFromClientX = useCallback((clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 48) return 0;
    const usableLeft = rect.left + 24;
    const usableWidth = rect.width - 48;
    return Math.min(1, Math.max(0, (clientX - usableLeft) / usableWidth));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragOriginRef.current = {
      x: e.clientX,
      moved: false,
      wasOutOfSync: outOfCalibration,
    };
    // A finger may be starting a page scroll: wait for a sideways move or a lift
    if (e.pointerType === 'touch') return;
    onScrubStart();

    if (!outOfCalibration) {
      onScrubChange(progressFromClientX(e.clientX));
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    const isTouch = e.pointerType === 'touch';
    if (Math.abs(e.clientX - dragOriginRef.current.x) > 4 && !dragOriginRef.current.moved) {
      dragOriginRef.current.moved = true;
      if (isTouch) onScrubStart();
    }
    if (dragOriginRef.current.moved || (!isTouch && !dragOriginRef.current.wasOutOfSync)) {
      onScrubChange(progressFromClientX(e.clientX));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (e.pointerType === 'touch' && !dragOriginRef.current.moved) {
      onScrubStart();
      if (!dragOriginRef.current.wasOutOfSync) onScrubChange(progressFromClientX(e.clientX));
    }
    if (dragOriginRef.current.wasOutOfSync && !dragOriginRef.current.moved) {
      onRecalibrate();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onScrubStart();
      onScrubChange(Math.min(1, Number((clampedProgress + 0.1).toFixed(2))));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onScrubStart();
      onScrubChange(Math.max(0, Number((clampedProgress - 0.1).toFixed(2))));
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (outOfCalibration) {
        e.preventDefault();
        onRecalibrate();
      }
    }
  };

  const showCheck = allCalibrated && !outOfCalibration && clampedProgress >= 0.98;

  const copy = outOfCalibration
    ? isBangla
      ? 'ম্যাপ স্তরের ভারসাম্য সমন্বয় হচ্ছে…'
      : 'Recalibrating map layers…'
    : showCheck
    ? isBangla
      ? 'এক মানচিত্র। খাবার, আবহাওয়া, সতর্কতা, সংবাদ ও অরা সমন্বিত।'
      : 'One map. Food, weather, alerts, news & Ora in sync.'
    : isBangla
    ? 'এক মানচিত্র।'
    : 'One map.';

  return (
    <div className="mt-4 md:mt-5">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={isBangla ? 'সমন্বয় স্কার্বার' : 'Master calibration scrubber'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedProgress * 100)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={() => setIsDragging(false)}
        onKeyDown={handleKeyDown}
        style={{ touchAction: 'pan-y' }}
        className="group relative h-12 md:h-14 w-full rounded-full overflow-hidden bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center select-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-emerald)]"
      >
        {/* Gradient fill follows knob's live horizontal position */}
        <motion.div
          animate={{
            width: `calc(24px + (100% - 24px) * ${clampedProgress})`,
          }}
          transition={
            isDragging
              ? { duration: 0 }
              : { type: 'spring', stiffness: 200, damping: 26 }
          }
          style={{
            background:
              'linear-gradient(90deg, rgba(163,230,53,0.45) 0%, rgba(16,185,129,0.75) 100%)',
          }}
          className={cn(
            'absolute inset-y-0 left-0 rounded-full transition-opacity duration-300 pointer-events-none',
            outOfCalibration ? 'opacity-28' : 'opacity-100'
          )}
        />

        {/* Gliding ink-black action circle */}
        <motion.div
          animate={{
            left: `calc(6px + (100% - 52px) * ${clampedProgress})`,
          }}
          transition={
            isDragging
              ? { duration: 0 }
              : { type: 'spring', stiffness: 200, damping: 26 }
          }
          className="absolute top-1/2 -translate-y-1/2 h-9 w-9 md:h-10 md:w-10 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 flex items-center justify-center shadow-md pointer-events-none z-10 group-hover:scale-105 transition-transform"
        >
          <AnimatePresence mode="wait">
            {showCheck ? (
              <motion.span
                key="check"
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.5, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="flex items-center justify-center"
              >
                <Check size={16} className="stroke-[2.6]" />
              </motion.span>
            ) : (
              <motion.span
                key="arrow"
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.5, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="flex items-center justify-center"
              >
                <ArrowRight size={16} className="stroke-[2.2]" />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Center Copy */}
        <span
          className={cn(
            'relative z-10 px-14 text-xs sm:text-sm font-medium tracking-tight text-neutral-900 dark:text-white transition-colors truncate pointer-events-none',
            isBangla && 'font-bangla'
          )}
        >
          {copy}
        </span>
      </div>
    </div>
  );
}
