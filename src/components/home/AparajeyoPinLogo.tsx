'use client';

import React, { useId } from 'react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

interface AparajeyoPinLogoProps {
  className?: string;
  compact?: boolean;
}

export default function AparajeyoPinLogo({ className, compact = false }: AparajeyoPinLogoProps) {
  const uid = useId().replace(/:/g, '');
  const pinChassisId = `pinChassis-${uid}`;
  const emeraldHeadId = `emeraldHead-${uid}`;
  const crimsonSunId = `crimsonSun-${uid}`;

  return (
    <motion.div
      initial={compact ? false : { scale: 0.8, y: -20, opacity: 0 }}
      animate={compact ? undefined : { scale: 1, y: 0, opacity: 1 }}
      transition={compact ? undefined : { type: 'spring', stiffness: 200, damping: 16 }}
      whileHover={{ scale: 1.06, rotate: -2, transition: { duration: 0.2 } }}
      className={cn(
        'relative shrink-0 select-none cursor-pointer',
        compact
          ? 'w-9 h-9 filter drop-shadow-[0_2px_6px_rgba(0,0,0,0.18)]'
          : 'w-28 h-28 sm:w-36 sm:h-36 lg:w-44 lg:h-44 filter drop-shadow-[0_16px_32px_rgba(0,0,0,0.48)]',
        className
      )}
      title="Aparajeyo Bangla Emblem"
    >
      <svg
        viewBox="0 0 100 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={pinChassisId} x1="50" y1="6" x2="50" y2="114" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FFFFFF" />
            <stop offset="0.75" stopColor="#F8FAFC" />
            <stop offset="1" stopColor="#E2E8F0" />
          </linearGradient>

          <radialGradient id={emeraldHeadId} cx="48" cy="40" r="32" gradientUnits="userSpaceOnUse">
            <stop stopColor="#007A5A" />
            <stop offset="0.6" stopColor="#005A43" />
            <stop offset="1" stopColor="#003E2E" />
          </radialGradient>

          <radialGradient id={crimsonSunId} cx="45" cy="40" r="15" gradientUnits="userSpaceOnUse">
            <stop stopColor="#EF4444" />
            <stop offset="0.7" stopColor="#D93829" />
            <stop offset="1" stopColor="#B6281B" />
          </radialGradient>
        </defs>

        <path
          d="M 50 114 C 47.5 106 14 74 14 42 A 36 36 0 1 1 86 42 C 86 74 52.5 106 50 114 Z"
          fill={`url(#${pinChassisId})`}
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinejoin="round"
        />

        <circle cx="50" cy="42" r="29" fill={`url(#${emeraldHeadId})`} />

        <circle
          cx="50"
          cy="42"
          r="22"
          stroke="rgba(52, 211, 153, 0.45)"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          className="animate-[spin_20s_linear_infinite] motion-reduce:animate-none"
        />

        <circle
          cx="50"
          cy="42"
          r="26"
          stroke="rgba(16, 185, 129, 0.25)"
          strokeWidth="1"
        />

        <circle
          cx="46"
          cy="42"
          r="14"
          fill={`url(#${crimsonSunId})`}
          stroke="rgba(255, 255, 255, 0.2)"
          strokeWidth="0.8"
        />

        <circle cx="46" cy="42" r="2.5" fill="#FFFFFF" opacity="0.95" />

        <path
          d="M 28 32 C 34 22 56 20 70 28"
          stroke="rgba(255, 255, 255, 0.4)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </motion.div>
  );
}
