'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import { motion } from 'motion/react';
import type { HeroFeaturedSignal, HeroSignalId, Language } from '@/types';
import {
  buildFeaturedHeroSignalsSync,
  getFeaturedHeroSignals,
} from '@/services/dataService';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import HeroCivicCanvas from './HeroCivicCanvas';
import HeroSignalDeck from './HeroSignalDeck';
import {
  type DistrictSilhouette,
  type ProcessedDistrict,
  loadHeroGeoData,
} from './heroGeo';
import EmeraldSweepHeading from './motion/EmeraldSweepHeading';
import MagneticPillButton from './motion/MagneticPillButton';
import MaskedEditorialText from './motion/MaskedEditorialText';
import { useReplayInView } from './motion/useReplayInView';
import { EditorialMarginalia } from './EditorialFrame';

interface HeroSectionProps {
  language: Language;
}

export default function HeroSection({ language }: HeroSectionProps) {
  const router = useRouter();
  const isBangla = language === 'bn';
  const homeTheme = useMapStore((s) => s.homeTheme);
  const isDark = homeTheme === 'dark';

  const sectionRef = useRef<HTMLElement>(null);
  const hasLeftOnceRef = useRef(false);
  const [replayNonce, setReplayNonce] = useState(0);

  const handleHeroEnter = useCallback(() => {
    if (hasLeftOnceRef.current) {
      setReplayNonce((n) => n + 1);
    }
  }, []);

  const handleHeroExit = useCallback(() => {
    hasLeftOnceRef.current = true;
  }, []);

  useReplayInView(sectionRef, {
    enterThreshold: 0.2,
    onEnter: handleHeroEnter,
    onExit: handleHeroExit,
  });

  const [signals, setSignals] = useState<HeroFeaturedSignal[]>(() =>
    buildFeaturedHeroSignalsSync()
  );
  const [activeSignalId, setActiveSignalId] = useState<HeroSignalId>('sylhet');
  const [geoData, setGeoData] = useState<{
    districts: ProcessedDistrict[];
    silhouettes: Record<string, DistrictSilhouette>;
  }>({ districts: [], silhouettes: {} });

  const pinElementsRef = useRef<Partial<Record<HeroSignalId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    let active = true;
    getFeaturedHeroSignals().then((data) => {
      if (active && data.length > 0) {
        setSignals(data);
      }
    });
    loadHeroGeoData().then((loaded) => {
      if (active) {
        setGeoData(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleInspectDistrict = useCallback(
    (districtCode: string) => {
      router.push(`/?district=${districtCode}`);
    },
    [router]
  );

  return (
    <section
      ref={sectionRef}
      aria-label={isBangla ? 'অপরাজেয় বাংলা নাগরিক সংকেত মানচিত্র' : 'Aparajeyo Bangla civic signal overview'}
      className="relative min-h-[96vh] w-full overflow-hidden rounded-b-[28px] bg-[var(--surface-paper)] border-b border-black/5 dark:border-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.04)] dark:shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
    >
      {/* ─── Layer 0: GPU-Accelerated 3D 64-District Assembly Canvas ─── */}
      <HeroCivicCanvas
        districts={geoData.districts}
        signals={signals}
        activeSignalId={activeSignalId}
        isDark={isDark}
        language={language}
        replayNonce={replayNonce}
        pinElementsRef={pinElementsRef}
        onSelectSignal={setActiveSignalId}
        onInspectDistrict={handleInspectDistrict}
      />

      {/* ─── Layer 1: Floating Spatial Pin Markers (A, B, C) ─── */}
      <div className="hidden lg:block absolute inset-0 z-10 pointer-events-none">
        {signals.map((signal) => {
          const isActive = signal.id === activeSignalId;
          const pingRingClass =
            signal.tone === 'crimson'
              ? 'border-[var(--brand-crimson)]'
              : signal.tone === 'amber'
              ? 'border-amber-500'
              : 'border-[var(--brand-emerald)]';

          return (
            <button
              key={signal.id}
              ref={(el) => {
                pinElementsRef.current[signal.id] = el;
              }}
              type="button"
              onClick={() => setActiveSignalId(signal.id)}
              aria-label={`${isBangla ? signal.nameBn : signal.nameEn} (${signal.pinLabel})`}
              aria-pressed={isActive}
              style={{ opacity: 0 }}
              className={cn(
                'pointer-events-auto absolute top-0 left-0 h-8 w-8 rounded-full flex items-center justify-center text-xs font-semibold transition-[background-color,color,box-shadow,border-color] duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-emerald)]',
                isActive
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 ring-8 ring-black/10 dark:ring-white/15 scale-110 z-20'
                  : 'bg-white/95 dark:bg-slate-900/95 text-neutral-900 dark:text-white shadow-md border border-black/10 dark:border-white/15 hover:scale-110 z-10'
              )}
            >
              {isActive && (
                <span
                  className={cn(
                    'absolute -inset-1.5 rounded-full border-2 opacity-60 animate-ping pointer-events-none',
                    pingRingClass
                  )}
                />
              )}
              <span className="relative">{signal.pinLabel}</span>
            </button>
          );
        })}
      </div>

      {/* ─── Layer 2-3: Responsive Framing Container ─── */}
      <div className="relative z-20 w-full min-h-[96vh] px-6 sm:px-8 pt-28 pb-12 lg:p-0 flex flex-col justify-center gap-10 pointer-events-none">
        <EditorialMarginalia text="23.8103° N · 90.4125° E — APARAJEYO BANGLA" side="left" />

        {/* Left Editorial Hero Lockup */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="pointer-events-auto lg:absolute lg:left-12 lg:top-[18%] max-w-lg z-20"
        >
          <EmeraldSweepHeading
            as="h1"
            lines={
              isBangla
                ? ['প্রতিটি জেলা।', '*তাৎক্ষণিক* প্রতিচ্ছবি।']
                : ['Every district.', '*Heard* in real time.']
            }
            className={cn(
              'text-5xl md:text-7xl font-medium tracking-[-0.04em] leading-[1.02]',
              isBangla && 'font-bangla leading-[1.12] tracking-tight'
            )}
          />

          <MaskedEditorialText
            delay={0.14}
            className={cn(
              'mt-5 text-base md:text-lg text-neutral-600 dark:text-neutral-300 max-w-[34ch] leading-relaxed',
              isBangla && 'font-bangla'
            )}
          >
            {isBangla
              ? 'জরুরি নাগরিক বীকন, বহু-গণমাধ্যমের সংবাদ সমন্বয় এবং লাইভ জেলা টেলিমেট্রি—বাংলাদেশের ৬৪টি জেলার প্রতিটি মানচিত্রে সুনির্দিষ্টভাবে যুক্ত।'
              : 'Priority civic beacons, multi-outlet news synthesis, and live district telemetry—cartographically anchored across all 64 districts of Bangladesh.'}
          </MaskedEditorialText>

          <div className="mt-7">
            <MagneticPillButton
              href="/"
              labelClassName={cn(isBangla && 'font-bangla')}
            >
              {isBangla ? 'লাইভ মানচিত্র দেখুন' : 'Explore Live Map'}
            </MagneticPillButton>
          </div>
        </motion.div>

        {/* Right-Side Floating Frosted Accordion Card */}
        <div className="pointer-events-auto">
          <HeroSignalDeck
            signals={signals}
            activeSignalId={activeSignalId}
            onSelectSignal={setActiveSignalId}
            silhouettes={geoData.silhouettes}
            language={language}
          />
        </div>

        {/* Unobtrusive Replay Trigger */}
        <div className="pointer-events-auto lg:absolute lg:bottom-6 lg:left-8 z-20 self-start">
          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            aria-label={isBangla ? '৩ডি অ্যানিমেশন পুনরায় চালান' : 'Replay 3D assembly'}
            title={isBangla ? 'পুনরায় দেখুন' : 'Replay 3D assembly'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border border-black/8 dark:border-white/12 text-[11px] telemetry-mono uppercase tracking-[0.06em] text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white hover:bg-white/95 dark:hover:bg-slate-800/95 shadow-xs transition-colors cursor-pointer"
          >
            <RotateCcw size={11} className="stroke-[2.2]" />
            <span>{isBangla ? 'পুনরায়' : 'Replay'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
