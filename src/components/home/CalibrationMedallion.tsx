'use client';

import React, { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';
import type { CalibrationId, CalibrationVisualState } from './calibrationData';

interface CalibrationMedallionProps {
  id: CalibrationId;
  visualState: CalibrationVisualState;
}

export default function CalibrationMedallion({
  id,
  visualState,
}: CalibrationMedallionProps) {
  const uid = useId().replace(/:/g, '');
  const reduceMotion = useReducedMotion();
  const isTarget = visualState === 'target';
  const isTooHigh = visualState === 'too-high';
  const isMonochrome = !isTarget && !isTooHigh;

  const coreGradId = `medCore-${id}-${uid}`;
  const ringGradId = `medRing-${id}-${uid}`;

  const primaryColor = isTooHigh
    ? '#ef4444'
    : isTarget
    ? '#10b981'
    : '#64748b';
  const secondaryColor = isTooHigh
    ? '#f59e0b'
    : isTarget
    ? '#84cc16'
    : '#94a3b8';

  return (
    <motion.div
      animate={{ y: reduceMotion ? -4 : [-4, 4, -4] }}
      transition={reduceMotion ? { duration: 0 } : { duration: 3.8, repeat: Infinity, ease: 'easeInOut' }}
      className={cn(
        'relative w-28 h-28 md:w-32 md:h-32 flex items-center justify-center transition-all duration-500 pointer-events-none select-none',
        isMonochrome && 'grayscale opacity-80',
        isTarget && 'drop-shadow-[0_10px_24px_rgba(16,185,129,0.34)]',
        isTooHigh && 'drop-shadow-[0_10px_24px_rgba(217,56,41,0.34)]'
      )}
      aria-hidden="true"
    >
      {/* Radial ambient halo behind medallion */}
      <div
        className={cn(
          'absolute inset-2 rounded-full blur-xl transition-opacity duration-500',
          isTarget && 'opacity-70 bg-emerald-400/35 dark:bg-emerald-500/25',
          isTooHigh && 'opacity-75 bg-red-500/30 dark:bg-red-500/25',
          isMonochrome && 'opacity-0'
        )}
      />

      <svg
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative w-full h-full"
      >
        <defs>
          <radialGradient id={coreGradId} cx="42" cy="40" r="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.95" />
            <stop offset="55%" stopColor={primaryColor} stopOpacity="0.92" />
            <stop offset="100%" stopColor={isTooHigh ? '#991b1b' : isTarget ? '#005a43' : '#334155'} />
          </radialGradient>
          <linearGradient id={ringGradId} x1="12" y1="12" x2="108" y2="108" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={secondaryColor} stopOpacity="0.85" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0.35" />
          </linearGradient>
        </defs>

        {id === 'noise' && (
          <>
            {/* Concentric Topographic Filter Ring */}
            <path
              d="M60 12 C86 10, 108 32, 106 60 C104 88, 84 108, 58 106 C30 104, 12 84, 14 58 C16 32, 34 14, 60 12 Z"
              stroke={`url(#${ringGradId})`}
              strokeWidth="1.4"
              strokeDasharray="4 3"
            />
            <path
              d="M60 22 C80 21, 97 38, 96 60 C95 82, 78 97, 58 96 C38 95, 22 78, 24 58 C26 38, 40 23, 60 22 Z"
              stroke={primaryColor}
              strokeOpacity="0.55"
              strokeWidth="1.6"
            />
            <path
              d="M60 32 C74 31, 87 44, 86 60 C85 75, 74 87, 59 86 C44 85, 33 74, 34 59 C35 44, 46 33, 60 32 Z"
              stroke={secondaryColor}
              strokeOpacity="0.7"
              strokeWidth="1.4"
              strokeDasharray="2 3"
            />
            <circle cx="60" cy="60" r="20" fill={`url(#${coreGradId})`} />
            <polygon
              points="60,48 70,60 60,72 50,60"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.88"
              strokeWidth="1.6"
            />
            <circle cx="60" cy="60" r="3" fill="#ffffff" />
          </>
        )}

        {id === 'priority' && (
          <>
            {/* Civic Beacon Pulse Orb */}
            <circle
              cx="60"
              cy="60"
              r="47"
              stroke={`url(#${ringGradId})`}
              strokeWidth="1.3"
              strokeDasharray="6 4"
            />
            <path
              d="M 24 44 A 40 40 0 0 1 96 44"
              stroke={secondaryColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeOpacity="0.85"
            />
            <path
              d="M 96 76 A 40 40 0 0 1 24 76"
              stroke={primaryColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeOpacity="0.65"
            />
            <circle
              cx="60"
              cy="60"
              r="30"
              stroke={primaryColor}
              strokeOpacity="0.45"
              strokeWidth="1.2"
              strokeDasharray="2 3"
            />
            {/* Crosshairs */}
            <line x1="60" y1="18" x2="60" y2="28" stroke={primaryColor} strokeWidth="1.4" strokeLinecap="round" />
            <line x1="60" y1="92" x2="60" y2="102" stroke={primaryColor} strokeWidth="1.4" strokeLinecap="round" />
            <line x1="18" y1="60" x2="28" y2="60" stroke={primaryColor} strokeWidth="1.4" strokeLinecap="round" />
            <line x1="92" y1="60" x2="102" y2="60" stroke={primaryColor} strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="60" cy="60" r="21" fill={`url(#${coreGradId})`} />
            <circle cx="60" cy="60" r="10" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.4" />
            <circle cx="60" cy="60" r="3.5" fill="#ffffff" />
          </>
        )}

        {id === 'news' && (
          <>
            {/* Multi-Outlet Cluster Medallion */}
            <ellipse
              cx="60"
              cy="60"
              rx="46"
              ry="26"
              transform="rotate(-28 60 60)"
              stroke={`url(#${ringGradId})`}
              strokeWidth="1.5"
            />
            <ellipse
              cx="60"
              cy="60"
              rx="46"
              ry="26"
              transform="rotate(28 60 60)"
              stroke={primaryColor}
              strokeOpacity="0.55"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <circle cx="60" cy="60" r="20" fill={`url(#${coreGradId})`} />
            {/* Three clustered editorial nodes */}
            <circle cx="53" cy="56" r="3.2" fill="#ffffff" fillOpacity="0.95" />
            <circle cx="67" cy="56" r="3.2" fill="#ffffff" fillOpacity="0.95" />
            <circle cx="60" cy="68" r="3.2" fill="#ffffff" fillOpacity="0.95" />
            <path
              d="M53 56 L67 56 L60 68 Z"
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="1.3"
            />
          </>
        )}
      </svg>
    </motion.div>
  );
}
