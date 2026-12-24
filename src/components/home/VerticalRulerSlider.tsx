'use client';

import React, { useCallback, useRef, useState } from 'react';
import { motion, type MotionValue, useTransform } from 'motion/react';
import { cn } from '@/lib/utils';

interface VerticalRulerSliderProps {
  label: string;
  min: number;
  max: number;
  target: number;
  value: number;
  springValue: MotionValue<number>;
  isBangla: boolean;
  onDragStart: () => void;
  onDragChange: (nextVal: number) => void;
  onDragEnd: () => void;
}

const MAJOR_TICKS = [0.5, 1.0, 1.5, 2.0, 2.5];
const ALL_TICKS = [
  0.2, 0.35, 0.5, 0.65, 0.8, 1.0, 1.15, 1.3, 1.5, 1.65, 1.8, 2.0, 2.15, 2.3, 2.5, 2.6,
];

const toBanglaDigits = (val: string) =>
  val.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);

export default function VerticalRulerSlider({
  label,
  min,
  max,
  target,
  value,
  springValue,
  isBangla,
  onDragStart,
  onDragChange,
  onDragEnd,
}: VerticalRulerSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const trackTapRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);

  const ratioOf = (v: number) => Math.max(0, Math.min(1, (v - min) / (max - min)));
  const targetTopPercent = `${((1 - ratioOf(target)) * 100).toFixed(2)}%`;

  // Solid ink-black ONLY when close to target and not actively dragging
  const isLockedOnTarget = Math.abs(value - target) <= 0.08 && !isDragging;

  const thumbTop = useTransform(springValue, (v) => {
    const r = Math.max(0, Math.min(1, (v - min) / (max - min)));
    return `${(1 - r) * 100}%`;
  });

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.height <= 0) return;
      // Top of track = max (2.6), bottom of track = min (0.2)
      const ratio = 1 - Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      const nextVal = Number((min + ratio * (max - min)).toFixed(1));
      onDragChange(nextVal);
    },
    [max, min, onDragChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // A finger off the handle is scrolling the page; a plain tap still arrives as a click
    trackTapRef.current =
      e.pointerType === 'touch' && !handleRef.current?.contains(e.target as Node);
    if (trackTapRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    onDragStart();
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromClientY(e.clientY);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onDragEnd();
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!trackTapRef.current) return;
    trackTapRef.current = false;
    onDragStart();
    updateFromClientY(e.clientY);
    onDragEnd();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      next = Math.min(max, Number((value + 0.1).toFixed(1)));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      next = Math.max(min, Number((value - 0.1).toFixed(1)));
    } else if (e.key === 'Home') {
      next = min;
    } else if (e.key === 'End') {
      next = max;
    }

    if (next !== null) {
      e.preventDefault();
      onDragStart();
      onDragChange(next);
      onDragEnd();
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(value.toFixed(1))}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
      onClick={handleClick}
      className="absolute right-3 top-24 bottom-20 w-14 z-30 select-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-emerald)] rounded-lg"
    >
      {/* Tick marks */}
      {ALL_TICKS.map((tick) => {
        const isMajor = MAJOR_TICKS.includes(tick);
        const isBaseline = tick === 1.0;
        const topPct = `${((1 - ratioOf(tick)) * 100).toFixed(2)}%`;

        return (
          <div
            key={tick}
            style={{ top: topPct }}
            className="absolute right-2 -translate-y-1/2 flex items-center pointer-events-none"
          >
            {isBaseline && (
              <span className="mr-1.5 text-[10px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
                {isBangla ? `${toBanglaDigits('1')}×` : '1×'}
              </span>
            )}
            <span
              className={cn(
                'block h-[1px]',
                isMajor
                  ? 'w-3.5 bg-black/25 dark:bg-white/30'
                  : 'w-2 bg-black/15 dark:bg-white/15'
              )}
            />
          </div>
        );
      })}

      {/* Permanent hollow dashed target ring */}
      <div
        style={{ top: targetTopPercent }}
        className="absolute right-2 -translate-y-1/2 translate-x-[2px] h-4 w-4 rounded-full border border-dashed border-neutral-400/70 pointer-events-none"
      />

      {/* Interactive Draggable Thumb */}
      <motion.div
        style={{ top: thumbTop }}
        className={cn(
          'absolute right-1.5 -translate-y-1/2 h-5 w-5 rounded-full transition-[background-color,border-color,transform] duration-150 pointer-events-none',
          isLockedOnTarget
            ? 'bg-neutral-950 dark:bg-white border border-transparent shadow-md'
            : 'bg-white dark:bg-neutral-900 border-[1.5px] border-neutral-900 dark:border-neutral-200 shadow-sm'
        )}
      />

      {/* 44px grab area over the thumb: the only part that holds back page scrolling */}
      <motion.div
        ref={handleRef}
        data-testid="ruler-handle"
        style={{ top: thumbTop, touchAction: 'none' }}
        className="absolute -right-1.5 -translate-y-1/2 h-11 w-11"
      />
    </div>
  );
}
