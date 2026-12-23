'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Minus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMapStore } from '@/store/useMapStore';
import type { Language } from '@/types';
import { cn } from '@/lib/utils';
import { EditorialSectionDivider } from './EditorialFrame';
import EmeraldSweepHeading from './motion/EmeraldSweepHeading';
import MaskedEditorialText from './motion/MaskedEditorialText';
import { useReplayInView } from './motion/useReplayInView';
import {
  BroadcastDiagram,
  CollapsedStepMiniWireframe,
  CollectDiagram,
  CrossCheckDiagram,
} from './PipelineDiagrams';

interface CivicPipelineAccordionProps {
  language: Language;
}

type StepIndex = 0 | 1 | 2;
type Step3Phase = 'relief' | 'ignition' | 'flood';

const PIPELINE_STEPS = [
  {
    index: 0 as StepIndex,
    numEn: '01',
    numBn: '০১',
    titleEn: 'Collect',
    titleBn: 'সংগ্রহ',
    captionEn: 'OSM/Overture food POIs, 48h weather, local news, and official alerts anchor by district P-code.',
    captionBn: 'ওএসএম খাবারের স্থান, ৪৮ ঘণ্টার আবহাওয়া, সংবাদ ও সরকারি সতর্কতা জেলা পি-কোডে সংযুক্ত হয়।',
  },
  {
    index: 1 as StepIndex,
    numEn: '02',
    numBn: '০২',
    titleEn: 'Cross-Check',
    titleBn: 'যাচাই',
    captionEn: 'Outlets corroborate stories, reviews pass moderation, and BMD rain & comfort tiers score hourly.',
    captionBn: 'গণমাধ্যম সূত্র যাচাই, রিভিউ পরিমার্জন এবং ঘণ্টাভিত্তিক বৃষ্টি ও আরাম সূচক নির্ণয় হয়।',
  },
  {
    index: 2 as StepIndex,
    numEn: '03',
    numBn: '০৩',
    titleEn: 'Broadcast',
    titleBn: 'সম্প্রচার',
    captionEn: 'Live layers power MapLibre lenses, 24h BST scrubbers, and Ora cited bilingual answers.',
    captionBn: 'লাইভ ম্যাপ লেন্স, ২৪ ঘণ্টার টাইম-বার এবং সূত্রসহ দ্বিভাষিক সহকারী অরায় তাৎক্ষণিক প্রকাশিত হয়।',
  },
];

export default function CivicPipelineAccordion({
  language,
}: CivicPipelineAccordionProps) {
  const isBangla = language === 'bn';
  const homeTheme = useMapStore((s) => s.homeTheme);
  const isDark = homeTheme === 'dark';

  const sectionRef = useRef<HTMLElement>(null);

  const [activeStep, setActiveStep] = useState<StepIndex>(0);
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(() => new Set([0]));
  const [step3Phase, setStep3Phase] = useState<Step3Phase>('relief');

  const step3TimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearStep3Timers = useCallback(() => {
    for (const t of step3TimersRef.current) {
      clearTimeout(t);
    }
    step3TimersRef.current = [];
  }, []);

  const handleSectionExit = useCallback(() => {
    clearStep3Timers();
    setStep3Phase('relief');
  }, [clearStep3Timers]);

  const { isActive: sectionIsActive, playCount } = useReplayInView(sectionRef, {
    enterThreshold: 0.22,
    onExit: handleSectionExit,
  });

  useEffect(() => {
    clearStep3Timers();

    if (activeStep !== 2 || !sectionIsActive) {
      const tReset = setTimeout(() => setStep3Phase('relief'), 0);
      step3TimersRef.current = [tReset];
      return () => clearStep3Timers();
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      const tImmediate = setTimeout(() => setStep3Phase('flood'), 0);
      step3TimersRef.current = [tImmediate];
      return () => clearStep3Timers();
    }

    const t0 = setTimeout(() => setStep3Phase('relief'), 0);
    const t1 = setTimeout(() => setStep3Phase('ignition'), 550);
    const t2 = setTimeout(() => setStep3Phase('flood'), 1250);
    step3TimersRef.current = [t0, t1, t2];

    return () => clearStep3Timers();
  }, [activeStep, sectionIsActive, playCount, clearStep3Timers]);

  const handleSelectStep = (idx: StepIndex) => {
    setActiveStep(idx);
    setVisitedSteps((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  };

  return (
    <section
      id="pipeline"
      ref={sectionRef}
      aria-label={isBangla ? 'যাচাইকরণ প্রক্রিয়া' : 'Civic verification pipeline'}
      className="scroll-mt-24 relative w-full bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] transition-colors duration-200"
    >
      <EditorialSectionDivider />

      <div className="py-20 md:py-28 px-6 md:px-12 max-w-[1380px] mx-auto">
        {/* ─── Asymmetric Editorial Header ─── */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end mb-10 md:mb-12">
          <div className="md:col-span-6">
            <EmeraldSweepHeading
              lines={
                isBangla
                  ? ['প্রতিটি তথ্য', 'আগে *যাচাই* হয়।']
                  : ['Every layer', 'is *grounded* first.']
              }
              className={cn(
                'text-4xl md:text-6xl font-medium tracking-[-0.04em] leading-[1.04]',
                isBangla && 'font-bangla leading-[1.12] tracking-tight'
              )}
            />
          </div>

          <div className="md:col-span-5 md:col-start-8">
            <MaskedEditorialText
              className={cn(
                'text-sm md:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-[44ch]',
                isBangla && 'font-bangla'
              )}
            >
              {isBangla
                ? 'খাবারের স্থান ও ৪৮ ঘণ্টার আবহাওয়া থেকে শুরু করে বহু-গণমাধ্যমের সংবাদ ও বিএমডি/ইউএসজিএস সতর্কতা—মানচিত্রে বা অরার উত্তরে আসার আগেই প্রতিটি তথ্য যাচাই ও ভূ-সংযুক্ত হয়।'
                : 'From OSM food spots and 48-hour weather forecasts to multi-outlet news and official BMD/USGS alerts—every layer is geospatially anchored, verified, and citable by Ora.'}
            </MaskedEditorialText>
          </div>
        </div>

        {/* ─── 3-Stage Horizontal Expanding Accordion ─── */}
        <div className="flex flex-col lg:flex-row gap-3 md:gap-4 w-full lg:h-[520px]">
          {PIPELINE_STEPS.map((step) => {
            const isActive = activeStep === step.index;
            const isPanel3Flooded =
              step.index === 2 && isActive && step3Phase === 'flood';
            const isVisited = visitedSteps.has(step.index);

            return (
              <motion.div
                key={step.index}
                layout
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                onClick={!isActive ? () => handleSelectStep(step.index) : undefined}
                role={!isActive ? 'button' : undefined}
                tabIndex={!isActive ? 0 : undefined}
                aria-expanded={isActive}
                onKeyDown={
                  !isActive
                    ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectStep(step.index);
                      }
                    }
                    : undefined
                }
                className={cn(
                  'rounded-2xl p-6 md:p-7 relative overflow-hidden flex flex-col justify-between bg-[#F3F4F3] dark:bg-neutral-900 border border-black/[0.06] dark:border-white/[0.08] select-none',
                  isActive
                    ? 'lg:flex-[5.2] min-h-[420px] lg:min-h-0'
                    : 'lg:flex-[1] min-h-[96px] lg:min-h-0 cursor-pointer group hover:border-black/15 dark:hover:border-white/20'
                )}
              >
                {/* Panel 03 Full-Bleed Radiant Emerald Flood Overlay */}
                {step.index === 2 && (
                  <div
                    aria-hidden="true"
                    style={{
                      background: isDark
                        ? 'linear-gradient(145deg, #06281E 0%, #0B4F3B 48%, #10B981 100%)'
                        : 'linear-gradient(145deg, #E8F9C8 0%, #6EE7B7 48%, #10B981 100%)',
                    }}
                    className={cn(
                      'absolute inset-0 pointer-events-none transition-opacity duration-[800ms]',
                      isPanel3Flooded ? 'opacity-100' : 'opacity-0'
                    )}
                  />
                )}

                {/* ── Top Row: Step Title & Circular Toggle Badge ── */}
                <div className="flex items-center justify-between relative z-30">
                  <span
                    className={cn(
                      'text-sm font-medium transition-colors duration-300',
                      isPanel3Flooded
                        ? 'text-emerald-950 dark:text-white'
                        : 'text-neutral-800 dark:text-neutral-200',
                      isBangla && 'font-bangla'
                    )}
                  >
                    {isBangla ? step.titleBn : step.titleEn}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectStep(step.index);
                    }}
                    aria-label={isBangla ? step.titleBn : step.titleEn}
                    className={cn(
                      // 28px circle that responds over 44px
                      "relative h-7 w-7 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 after:absolute after:-inset-2 after:content-['']",
                      isActive
                        ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                        : 'bg-black/[0.06] dark:bg-white/10 text-neutral-700 dark:text-neutral-300 group-hover:bg-neutral-950 group-hover:text-white dark:group-hover:bg-white dark:group-hover:text-neutral-950'
                    )}
                  >
                    {isActive ? (
                      <Minus size={14} className="stroke-[2.2]" />
                    ) : (
                      <ArrowRight size={14} className="stroke-[2.2]" />
                    )}
                  </button>
                </div>

                {/* ── Centerpiece Zone: Expanded Diagram OR Collapsed Strip Preview ── */}
                {isActive ? (
                  <div className="relative flex-1 flex items-center justify-center z-10 py-4">
                    {step.index === 0 && (
                      <CollectDiagram
                        isActive={isActive && sectionIsActive}
                        playCount={playCount}
                        isBangla={isBangla}
                      />
                    )}
                    {step.index === 1 && (
                      <CrossCheckDiagram
                        isActive={isActive && sectionIsActive}
                        playCount={playCount}
                        isBangla={isBangla}
                      />
                    )}
                    {step.index === 2 && (
                      <BroadcastDiagram phase={step3Phase} isBangla={isBangla} />
                    )}
                  </div>
                ) : (
                  <div className="hidden lg:flex items-center justify-center flex-1 relative z-10">
                    {isVisited ? (
                      <CollapsedStepMiniWireframe step={step.index} />
                    ) : (
                      <div className="w-16 h-16 rounded-full border border-dashed border-black/15 dark:border-white/15" />
                    )}
                  </div>
                )}

                {/* ── Bottom Row: Oversized Editorial Index + Technical Caption ── */}
                <div className="flex items-end justify-between gap-4 relative z-20">
                  <span
                    style={{
                      fontFamily:
                        'var(--font-serif-latin), var(--font-bn-serif), Georgia, serif',
                    }}
                    className={cn(
                      'text-6xl md:text-8xl font-normal tracking-tight tabular-nums leading-[0.88] transition-colors duration-500',
                      isPanel3Flooded
                        ? 'text-emerald-950/45 dark:text-emerald-100/45'
                        : 'text-neutral-400/75 dark:text-neutral-600'
                    )}
                  >
                    {isBangla ? step.numBn : step.numEn}
                  </span>

                  <AnimatePresence>
                    {isActive && (
                      <motion.p
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        transition={{ duration: 0.28, ease: 'easeOut' }}
                        className={cn(
                          'text-xs max-w-[42ch] text-right leading-relaxed transition-colors duration-500',
                          isPanel3Flooded
                            ? 'text-emerald-950/85 dark:text-emerald-50/90'
                            : 'text-neutral-600 dark:text-neutral-400',
                          isBangla && 'font-bangla'
                        )}
                      >
                        {isBangla ? step.captionBn : step.captionEn}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
