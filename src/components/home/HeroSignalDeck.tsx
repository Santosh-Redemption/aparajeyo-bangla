'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import type { HeroFeaturedSignal, HeroSignalId, Language } from '@/types';
import { cn } from '@/lib/utils';
import type { DistrictSilhouette } from './heroGeo';
import SampleDataBadge from './SampleDataBadge';

interface HeroSignalDeckProps {
  signals: HeroFeaturedSignal[];
  activeSignalId: HeroSignalId;
  onSelectSignal: (id: HeroSignalId) => void;
  silhouettes: Record<string, DistrictSilhouette>;
  language: Language;
}

const toBanglaDigits = (val: string | number) =>
  val.toString().replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);

function AnimatedVelocity({
  value,
  suffix,
  isBangla,
  reduceMotion,
}: {
  value: number;
  suffix: string;
  isBangla: boolean;
  reduceMotion: boolean;
}) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (reduceMotion) {
      queueMicrotask(() => setDisplay(value));
      return;
    }
    const start = Math.max(0.4, value * 0.55);
    const duration = 420;
    const t0 = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min((now - t0) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(start + (value - start) * eased);
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduceMotion]);

  const formatted = display.toFixed(1);
  const localizedSuffix = isBangla ? toBanglaDigits(suffix) : suffix;
  return (
    <span className="telemetry-mono">
      {isBangla ? toBanglaDigits(formatted) : formatted}
      <span className="text-xl text-[var(--brand-emerald)] ml-0.5">{localizedSuffix}</span>
    </span>
  );
}

export default function HeroSignalDeck({
  signals,
  activeSignalId,
  onSelectSignal,
  silhouettes,
  language,
}: HeroSignalDeckProps) {
  const isBangla = language === 'bn';
  const reduceMotion = useReducedMotion();

  return (
    <aside
      aria-label={isBangla ? 'জেলার নমুনা সংকেত' : 'Example district signals'}
      className="w-full max-w-[340px] lg:w-[310px] lg:absolute lg:right-8 lg:top-1/2 lg:-translate-y-1/2 z-20"
    >
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl rounded-2xl border border-white/70 dark:border-white/10 shadow-[0_24px_60px_rgba(0,0,0,0.08)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.5)] p-2 flex flex-col gap-1.5">
        <SampleDataBadge isBangla={isBangla} className="self-center" />
        {signals.map((signal) => {
          const isActive = signal.id === activeSignalId;
          const silhouette = silhouettes[signal.districtCode];

          const statusPillClass =
            signal.tone === 'crimson'
              ? 'bg-[var(--brand-crimson)]/10 text-[#a82417] dark:text-red-300 border-[var(--brand-crimson)]/25'
              : signal.tone === 'amber'
                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                : 'bg-[var(--brand-emerald)]/12 text-[var(--brand-emerald)] border-[var(--brand-emerald)]/25';

          const barGradientClass =
            signal.tone === 'crimson'
              ? 'bg-gradient-to-r from-amber-500 via-[var(--brand-crimson)] to-red-500'
              : signal.tone === 'amber'
                ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                : 'bg-gradient-to-r from-emerald-500 to-[var(--brand-emerald)]';

          const beaconColor =
            signal.tone === 'crimson'
              ? 'var(--brand-crimson)'
              : signal.tone === 'amber'
                ? '#f59e0b'
                : 'var(--brand-emerald)';

          return (
            <motion.div
              key={signal.id}
              layout
              transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            >
              {isActive ? (
                <div className="bg-white dark:bg-slate-950 rounded-xl p-3.5 shadow-sm border border-black/5 dark:border-white/10 space-y-3">
                  {/* Header Row */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-6 w-6 rounded-full bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-[11px] font-bold flex items-center justify-center shrink-0">
                        {signal.pinLabel}
                      </span>
                      <h3 className="text-xs font-semibold leading-snug text-balance text-neutral-950 dark:text-white">
                        {isBangla
                          ? `${signal.nameBn} · ${signal.topicBn}`
                          : `${signal.nameEn} · ${signal.topicEn}`}
                      </h3>
                    </div>

                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full telemetry-mono text-[12px] uppercase tracking-[0.08em] font-medium border shrink-0',
                        statusPillClass
                      )}
                    >
                      {isBangla ? signal.statusBn : signal.statusEn}
                    </span>
                  </div>

                  {/* Middle Telemetry Row */}
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={signal.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                      className="flex items-center justify-between gap-3"
                    >
                      {/* District GeoJSON SVG Silhouette */}
                      <div className="w-16 h-16 rounded-lg bg-neutral-50 dark:bg-slate-900 border border-black/5 dark:border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                        {silhouette ? (
                          <svg
                            viewBox="0 0 64 64"
                            className="w-14 h-14"
                            aria-hidden="true"
                          >
                            <path
                              d={silhouette.pathD}
                              fill="currentColor"
                              className="text-emerald-600/12 dark:text-emerald-400/15"
                              stroke="currentColor"
                              strokeWidth="1.25"
                              strokeLinejoin="round"
                            />
                            <motion.circle
                              cx={silhouette.centroidX}
                              cy={silhouette.centroidY}
                              r="6.5"
                              fill="none"
                              stroke={beaconColor}
                              strokeWidth="1.2"
                              initial={{ scale: 0.6, opacity: 0.85 }}
                              animate={reduceMotion ? { scale: 0.6, opacity: 0.85 } : { scale: 1.85, opacity: 0 }}
                              transition={
                                reduceMotion
                                  ? { duration: 0 }
                                  : { duration: 1.8, repeat: Infinity, ease: 'easeOut' }
                              }
                              style={{
                                transformOrigin: `${silhouette.centroidX}px ${silhouette.centroidY}px`,
                              }}
                            />
                            <circle
                              cx={silhouette.centroidX}
                              cy={silhouette.centroidY}
                              r="3.2"
                              fill={beaconColor}
                            />
                          </svg>
                        ) : (
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: beaconColor }}
                          />
                        )}
                      </div>

                      {/* Oversized Tabular Metric */}
                      <div className="flex flex-col items-end text-right">
                        <div className="text-4xl font-medium tracking-tight leading-none text-neutral-950 dark:text-white">
                          <AnimatedVelocity
                            value={signal.metricValue}
                            suffix={signal.metricSuffix}
                            isBangla={isBangla}
                            reduceMotion={Boolean(reduceMotion)}
                          />
                        </div>
                        <span className="mt-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                          {isBangla ? signal.metricLabelBn : signal.metricLabelEn}
                        </span>
                      </div>
                    </motion.div>
                  </AnimatePresence>

                  {/* Bottom Baseline Comparison Meter */}
                  <div className="space-y-1.5 pt-0.5">
                    <div className="h-2 rounded-full bg-neutral-100 dark:bg-slate-800 relative overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.round(signal.liveRatio * 100)}%` }}
                        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                        className={cn('h-full rounded-full', barGradientClass)}
                      />
                      {/* 24h baseline tick mark */}
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-neutral-950/60 dark:bg-white/75"
                        style={{ left: `${Math.round(signal.baselineRatio * 100)}%` }}
                        title={isBangla ? 'নমুনা ভিত্তিরেখা' : 'Example baseline'}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span>{isBangla ? 'নমুনা সময়রেখা' : 'Example timeline'}</span>

                      <Link
                        href={`/?district=${signal.districtCode}`}
                        className="-my-3.5 inline-flex min-h-[44px] items-center gap-1 font-semibold text-neutral-950 dark:text-white hover:text-[var(--brand-emerald)] transition-colors"
                      >
                        <span>{isBangla ? 'জেলা দেখুন' : 'Inspect District'}</span>
                        <ArrowRight size={11} className="stroke-[2.5]" />
                      </Link>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectSignal(signal.id)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/50 dark:bg-slate-800/50 hover:bg-white/90 dark:hover:bg-slate-800/90 transition flex items-center justify-between gap-2 text-left cursor-pointer border border-transparent hover:border-black/5 dark:hover:border-white/10"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-5 w-5 rounded-full bg-neutral-200/90 dark:bg-slate-700 text-neutral-700 dark:text-neutral-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                      {signal.pinLabel}
                    </span>
                    <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {isBangla ? signal.nameBn : signal.nameEn}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="telemetry-mono text-[10.5px] uppercase tracking-[0.08em] font-medium text-neutral-500 dark:text-neutral-400">
                      {isBangla ? signal.statusBn : signal.statusEn}
                    </span>
                    <span className="text-xs font-semibold telemetry-mono text-neutral-800 dark:text-neutral-200">
                      {isBangla
                        ? `${toBanglaDigits(signal.metricValue.toFixed(1))}${toBanglaDigits(signal.metricSuffix)}`
                        : `${signal.metricValue.toFixed(1)}${signal.metricSuffix}`}
                    </span>
                  </div>
                </button>
              )}
            </motion.div>
          );
        })}
      </div>
    </aside>
  );
}
