'use client';

import React, { useCallback, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface ContinuityScrubberProps {
  timelineProgress: number; // 0..1
  isBangla: boolean;
  onScrubStart: () => void;
  onScrubChange: (nextProgress: number) => void;
}

const TICK_COUNT = 45;

export default function ContinuityScrubber({
  timelineProgress,
  isBangla,
  onScrubStart,
  onScrubChange,
}: ContinuityScrubberProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const startRef = useRef({ x: 0, moved: false });
  const [isDragging, setIsDragging] = useState(false);

  const clamped = Math.max(0, Math.min(1, timelineProgress));
  const isComplete = clamped >= 0.98 && !isDragging;

  const progressFromClientX = useCallback((clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    startRef.current = { x: e.clientX, moved: false };
    // A finger may be starting a page scroll: wait for a sideways move or a lift
    if (e.pointerType === 'touch') return;
    onScrubStart();
    onScrubChange(progressFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.pointerType === 'touch' && !startRef.current.moved) {
      if (Math.abs(e.clientX - startRef.current.x) <= 4) return;
      startRef.current.moved = true;
      onScrubStart();
    }
    onScrubChange(progressFromClientX(e.clientX));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (e.pointerType === 'touch' && !startRef.current.moved) {
      onScrubStart();
      onScrubChange(progressFromClientX(e.clientX));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onScrubStart();
      onScrubChange(Math.min(1, Number((clamped + 0.05).toFixed(2))));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onScrubStart();
      onScrubChange(Math.max(0, Number((clamped - 0.05).toFixed(2))));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onScrubStart();
      onScrubChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onScrubStart();
      onScrubChange(1);
    }
  };

  return (
    <div className="mt-5 select-none">
      {/* Interactive Horizontal Tick Track */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={isBangla ? 'সংবাদ ধারাবাহিকতা সময়রেখা' : 'Signal continuity timeline'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped * 100)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={() => setIsDragging(false)}
        onKeyDown={handleKeyDown}
        style={{ touchAction: 'pan-y' }}
        className="relative h-10 w-full flex items-center justify-between cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-emerald)] rounded-lg"
      >
        {/* 45 evenly spaced vertical tick marks */}
        {Array.from({ length: TICK_COUNT }).map((_, idx) => {
          const isAnchor = idx === 0 || idx === 22 || idx === TICK_COUNT - 1;
          const tickPct = idx / (TICK_COUNT - 1);
          const isPassed = tickPct <= clamped;

          return (
            <span
              key={idx}
              className={cn(
                'block w-[1px] transition-colors duration-150 pointer-events-none',
                isAnchor ? 'h-4' : 'h-2.5',
                isPassed
                  ? 'bg-neutral-900/50 dark:bg-white/60'
                  : 'bg-black/15 dark:bg-white/20'
              )}
            />
          );
        })}

        {/* Draggable Scrubber Knob */}
        <div
          style={{ left: `${(clamped * 100).toFixed(2)}%` }}
          className={cn(
            'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-6 w-6 rounded-full flex items-center justify-center transition-[background-color,border-color,transform] duration-150 pointer-events-none',
            isComplete
              ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 shadow-md scale-105'
              : 'bg-white dark:bg-neutral-900 border-[1.5px] border-neutral-900 dark:border-white shadow-sm'
          )}
        >
          <AnimatePresence>
            {isComplete && (
              <motion.span
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                transition={{ duration: 0.16 }}
                className="flex items-center justify-center"
              >
                <Check size={13} className="stroke-[2.8]" />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* 3 Caption Labels underneath at 0%, 50%, 100% */}
      <div className="mt-1.5 flex items-center justify-between text-xs font-medium text-neutral-500 dark:text-neutral-400">
        <span className={cn(isBangla && 'font-bangla')}>
          {isBangla ? 'প্রথম প্রতিবেদন' : 'First Report'}
        </span>
        <span className={cn(isBangla && 'font-bangla')}>
          {isBangla ? '৩ ঘণ্টায় বিস্তার' : '3h Spread'}
        </span>
        <span className={cn(isBangla && 'font-bangla')}>
          {isBangla ? '১২ ঘণ্টার চিত্র' : '12h Outcome'}
        </span>
      </div>
    </div>
  );
}
