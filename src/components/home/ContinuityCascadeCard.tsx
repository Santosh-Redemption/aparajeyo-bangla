'use client';

import React, { useId } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useSiteTheme } from '@/store/useMapStore';
import { cn } from '@/lib/utils';

interface ContinuityCascadeCardProps {
  variant: 'scattered' | 'thread';
  timelineProgress: number; // 0..1
  isBangla: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const COL1_NODE = { x: 84, y: 160 };
const COL2_NODES = [
  { x: 288, y: 92 },
  { x: 288, y: 228 },
];
const COL3_NODES = [
  { x: 484, y: 48, labelEn: 'Food & Reviews', labelBn: 'খাবার ও রিভিউ' },
  { x: 484, y: 122, labelEn: 'News Outlets', labelBn: 'গণমাধ্যম সংবাদ' },
  { x: 484, y: 198, labelEn: 'Rain & Alerts', labelBn: 'বৃষ্টি ও সতর্কতা' },
  { x: 484, y: 272, labelEn: 'Ora Assistant', labelBn: 'অরা সহকারী' },
];

function cubicBetween(x1: number, y1: number, x2: number, y2: number) {
  const cx = (x1 + x2) * 0.5;
  return `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
}

export default function ContinuityCascadeCard({
  variant,
  timelineProgress,
  isBangla,
}: ContinuityCascadeCardProps) {
  const uid = useId().replace(/:/g, '');
  const isDark = useSiteTheme() === 'dark';
  const isThread = variant === 'thread';
  const reduceMotion = useReducedMotion();

  // Reveal progressions synchronized with timelineProgress
  const pBranch1 = clamp01((timelineProgress - 0.25) / 0.3); // 0.25 -> 0.55
  const pBranch2 = clamp01((timelineProgress - 0.65) / 0.3); // 0.65 -> 0.95
  const showBadge = timelineProgress >= 0.88;

  const title = isThread
    ? isBangla
      ? 'অপরাজেয় সূত্র'
      : 'Aparajeyo Thread'
    : isBangla
      ? 'বিক্ষিপ্ত সংবাদ'
      : 'Scattered Feeds';

  const statusText = isThread
    ? isBangla
      ? 'সূত্রসহ'
      : 'Sourced'
    : isBangla
      ? 'বিচ্ছিন্ন'
      : 'Fragments';

  const threadBgStyle = isThread
    ? {
      background: isDark
        ? 'linear-gradient(135deg, #06281E 0%, #0A4634 48%, #0F6A4E 100%)'
        : 'linear-gradient(135deg, #E8F9C8 0%, #86EFAC 45%, #34D399 100%)',
    }
    : undefined;

  const branch1Paths = COL2_NODES.map((n) =>
    cubicBetween(COL1_NODE.x, COL1_NODE.y, n.x, n.y)
  );
  const branch2Paths = [
    cubicBetween(COL2_NODES[0].x, COL2_NODES[0].y, COL3_NODES[0].x, COL3_NODES[0].y),
    cubicBetween(COL2_NODES[0].x, COL2_NODES[0].y, COL3_NODES[1].x, COL3_NODES[1].y),
    cubicBetween(COL2_NODES[1].x, COL2_NODES[1].y, COL3_NODES[2].x, COL3_NODES[2].y),
    cubicBetween(COL2_NODES[1].x, COL2_NODES[1].y, COL3_NODES[3].x, COL3_NODES[3].y),
  ];

  const parentGradId = `cascadeParent-${variant}-${uid}`;
  const activeGradId = `cascadeActive-${variant}-${uid}`;

  return (
    <div
      style={threadBgStyle}
      className={cn(
        'h-[400px] md:h-[450px] rounded-2xl p-6 relative overflow-hidden border border-black/[0.06] dark:border-white/[0.08] flex flex-col justify-between select-none',
        !isThread && 'bg-[#F3F4F3] dark:bg-neutral-900'
      )}
    >
      {/* Subtle radial glow for Aparajeyo Thread card */}
      {isThread && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 78% 50%, rgba(52, 211, 153, 0.22), transparent 65%)'
              : 'radial-gradient(circle at 78% 50%, rgba(255, 255, 255, 0.35), transparent 65%)',
          }}
        />
      )}

      {/* Top Row: Title + Animated Status Pill */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <h3
          className={cn(
            'text-sm sm:text-base font-medium tracking-tight',
            isThread
              ? 'text-neutral-950 dark:text-white'
              : 'text-neutral-900 dark:text-neutral-100',
            isBangla && 'font-bangla'
          )}
        >
          {title}
        </h3>

        <AnimatePresence>
          {showBadge && (
            <motion.span
              initial={{ opacity: 0, scale: 0.9, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: -4 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={cn(
                'px-3 py-1 rounded-full telemetry-mono text-[10.5px] uppercase tracking-[0.08em]',
                isThread
                  ? 'bg-[#E7F874] text-neutral-950 font-medium shadow-sm'
                  : 'bg-black/[0.06] dark:bg-white/[0.08] text-neutral-500 dark:text-neutral-400 font-medium',
                isBangla && 'font-bangla'
              )}
            >
              {statusText}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* 3-Column Branching Cascade SVG (1 -> 2 -> 4 nodes) */}
      <div className="relative z-10 flex-1 flex items-center justify-center my-2">
        <svg
          viewBox="0 0 600 320"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full max-h-[300px]"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={parentGradId} cx="42%" cy="38%" r="60%">
              <stop offset="0%" stopColor="#6EE7B7" />
              <stop offset="55%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#005A43" />
            </radialGradient>
            <radialGradient id={activeGradId} cx="40%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#ECFDF5" />
              <stop offset="45%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#059669" />
            </radialGradient>
          </defs>

          {/* ── Base Ghost Guide Curves (always faintly visible) ── */}
          {[...branch1Paths, ...branch2Paths].map((d, idx) => (
            <path
              key={`ghost-${idx}`}
              d={d}
              stroke={
                isThread
                  ? isDark
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(0,90,67,0.14)'
                  : isDark
                    ? 'rgba(255,255,255,0.08)'
                    : 'rgba(0,0,0,0.08)'
              }
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
          ))}

          {/* ── Active Branch 1 Curves (Col 1 -> Col 2) ── */}
          {branch1Paths.map((d, idx) => (
            <path
              key={`b1-${idx}`}
              d={d}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - pBranch1}
              stroke={
                isThread
                  ? isDark
                    ? 'rgba(255,255,255,0.88)'
                    : 'rgba(255,255,255,0.92)'
                  : isDark
                    ? 'rgba(110,231,183,0.45)'
                    : 'rgba(16,185,129,0.42)'
              }
              strokeWidth={isThread ? '2.2' : '1.8'}
              strokeLinecap="round"
            />
          ))}

          {/* ── Active Branch 2 Curves (Col 2 -> Col 3) ── */}
          {branch2Paths.map((d, idx) => (
            <path
              key={`b2-${idx}`}
              d={d}
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset={1 - pBranch2}
              stroke={
                isThread
                  ? isDark
                    ? 'rgba(255,255,255,0.88)'
                    : 'rgba(255,255,255,0.92)'
                  : isDark
                    ? 'rgba(148,163,184,0.35)'
                    : 'rgba(100,116,139,0.32)'
              }
              strokeWidth={isThread ? '2' : '1.5'}
              strokeLinecap="round"
            />
          ))}

          {/* ── Column 1: Parent Node (0%) ── */}
          <g>
            <motion.circle
              cx={COL1_NODE.x}
              cy={COL1_NODE.y}
              r="28"
              fill={isThread ? 'rgba(255,255,255,0.22)' : 'rgba(16,185,129,0.16)'}
              animate={
                reduceMotion
                  ? { scale: 1, opacity: 0.65 }
                  : { scale: [1, 1.12, 1], opacity: [0.65, 0.25, 0.65] }
              }
              transition={reduceMotion ? { duration: 0 } : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
              style={{ transformOrigin: `${COL1_NODE.x}px ${COL1_NODE.y}px` }}
            />
            <circle
              cx={COL1_NODE.x}
              cy={COL1_NODE.y}
              r="20"
              fill={`url(#${parentGradId})`}
              stroke={isThread ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.7)'}
              strokeWidth="1.8"
            />
            <circle cx={COL1_NODE.x} cy={COL1_NODE.y} r="5.5" fill="#FFFFFF" />
          </g>

          {/* ── Column 2: 2 Branch Nodes (0.25 -> 0.55) ── */}
          {COL2_NODES.map((node, idx) => {
            const reached = pBranch1 > 0.15;
            const nodeOpacity = isThread
              ? 0.2 + 0.8 * pBranch1
              : 0.15 + 0.55 * pBranch1;

            return (
              <g key={`c2-${idx}`}>
                {/* Placeholder hollow dashed ring before reached */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r="17"
                  fill="none"
                  stroke={
                    isThread
                      ? isDark
                        ? 'rgba(255,255,255,0.45)'
                        : 'rgba(0,90,67,0.38)'
                      : isDark
                        ? 'rgba(255,255,255,0.25)'
                        : 'rgba(0,0,0,0.2)'
                  }
                  strokeWidth="1.4"
                  strokeDasharray="4 4"
                  opacity={reached ? 0 : 1}
                />

                {reached && (
                  <g
                    style={{
                      opacity: nodeOpacity,
                      filter: isThread ? 'none' : 'saturate(0.45)',
                    }}
                  >
                    {isThread && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="22"
                        fill="rgba(255,255,255,0.28)"
                        opacity={pBranch1}
                      />
                    )}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="16"
                      fill={`url(#${isThread ? activeGradId : parentGradId})`}
                      stroke={isThread ? '#FFFFFF' : 'rgba(255,255,255,0.65)'}
                      strokeWidth="1.6"
                    />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="4.5"
                      fill="#FFFFFF"
                      fillOpacity={isThread ? 0.95 : 0.75}
                    />
                  </g>
                )}
              </g>
            );
          })}

          {/* ── Column 3: 4 Leaf Nodes (0.65 -> 0.95) ── */}
          {COL3_NODES.map((node, idx) => {
            const reached = pBranch2 > 0.15;
            const nodeOpacity = isThread
              ? 0.2 + 0.8 * pBranch2
              : 0.15 + 0.4 * pBranch2;

            return (
              <g key={`c3-${idx}`}>
                {/* Placeholder hollow dashed ring before reached */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r="13.5"
                  fill="none"
                  stroke={
                    isThread
                      ? isDark
                        ? 'rgba(255,255,255,0.45)'
                        : 'rgba(0,90,67,0.38)'
                      : isDark
                        ? 'rgba(255,255,255,0.25)'
                        : 'rgba(0,0,0,0.2)'
                  }
                  strokeWidth="1.3"
                  strokeDasharray="4 4"
                  opacity={reached ? 0 : 1}
                />

                {reached && (
                  <g
                    style={{
                      opacity: nodeOpacity,
                      filter: isThread ? 'none' : 'grayscale(1)',
                    }}
                  >
                    {isThread && (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        r="18"
                        fill="rgba(255,255,255,0.32)"
                        opacity={pBranch2}
                      />
                    )}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="13"
                      fill={
                        isThread
                          ? `url(#${activeGradId})`
                          : isDark
                            ? '#525252'
                            : '#9ca3af'
                      }
                      stroke={
                        isThread
                          ? '#FFFFFF'
                          : isDark
                            ? 'rgba(255,255,255,0.3)'
                            : 'rgba(255,255,255,0.7)'
                      }
                      strokeWidth="1.5"
                    />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="3.8"
                      fill="#FFFFFF"
                      fillOpacity={isThread ? 0.95 : 0.65}
                    />
                  </g>
                )}

                {isThread && (
                  <text
                    x={node.x + 22}
                    y={node.y + 3.5}
                    className={cn(
                      'text-[10px] font-medium',
                      isDark ? 'fill-emerald-100/90' : 'fill-emerald-950/85',
                      isBangla && 'font-bangla'
                    )}
                    style={{ opacity: 0.25 + 0.75 * pBranch2 }}
                  >
                    {isBangla ? node.labelBn : node.labelEn}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Subtle bottom baseline caption */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-medium">
        <span
          className={cn(
            isThread
              ? 'text-emerald-950/75 dark:text-emerald-100/80'
              : 'text-neutral-500 dark:text-neutral-400',
            isBangla && 'font-bangla'
          )}
        >
          {isThread
            ? isBangla
              ? 'খাবার, সংবাদ, আবহাওয়া, সতর্কতা ও অরা—জেলা ধরে সাজানো'
              : 'Food, news, weather, alerts and Ora, sorted by district'
            : isBangla
            ? 'আলাদা অ্যাপ ও ফিডে আঞ্চলিক প্রেক্ষাপট হারিয়ে যায়'
            : 'Regional context scatters across disconnected apps & feeds'}
        </span>
      </div>
    </div>
  );
}
