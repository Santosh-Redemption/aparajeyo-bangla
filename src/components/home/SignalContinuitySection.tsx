'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { animate } from 'motion/react';
import type { Language } from '@/types';
import { cn } from '@/lib/utils';
import ContinuityCascadeCard from './ContinuityCascadeCard';
import ContinuityScrubber from './ContinuityScrubber';
import { EditorialSectionDivider } from './EditorialFrame';
import EmeraldSweepHeading from './motion/EmeraldSweepHeading';
import MaskedEditorialText from './motion/MaskedEditorialText';
import { useReplayInView } from './motion/useReplayInView';

interface SignalContinuitySectionProps {
  language: Language;
}

export default function SignalContinuitySection({
  language,
}: SignalContinuitySectionProps) {
  const isBangla = language === 'bn';
  const sectionRef = useRef<HTMLElement>(null);

  const [timelineProgress, setTimelineProgress] = useState(0);
  const [userInterrupted, setUserInterrupted] = useState(false);
  const animControlsRef = useRef<{ stop: () => void } | null>(null);

  const handleSectionExit = useCallback(() => {
    animControlsRef.current?.stop();
    animControlsRef.current = null;
    setUserInterrupted(false);
    setTimelineProgress(0);
  }, []);

  const { isActive, playCount } = useReplayInView(sectionRef, {
    enterThreshold: 0.22,
    onExit: handleSectionExit,
  });

  useEffect(() => {
    if (!isActive || userInterrupted) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      const t = setTimeout(() => setTimelineProgress(1), 0);
      return () => clearTimeout(t);
    }

    const controls = animate(0, 1, {
      duration: 2.1,
      ease: [0.25, 0.1, 0.25, 1],
      onUpdate: (latest) => {
        setTimelineProgress(latest);
      },
    });
    animControlsRef.current = controls;

    return () => {
      controls.stop();
      animControlsRef.current = null;
    };
  }, [isActive, playCount, userInterrupted]);

  const handleScrubStart = useCallback(() => {
    animControlsRef.current?.stop();
    animControlsRef.current = null;
    setUserInterrupted(true);
  }, []);

  const handleScrubChange = useCallback((nextProgress: number) => {
    setTimelineProgress(Math.max(0, Math.min(1, nextProgress)));
  }, []);

  return (
    <section
      ref={sectionRef}
      aria-label={isBangla ? 'তথ্য ধারাবাহিকতা তুলনা' : 'Signal continuity comparison'}
      className="relative w-full bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] transition-colors duration-200"
    >
      <EditorialSectionDivider />

      <div className="py-20 md:py-28 px-6 md:px-12 max-w-[1380px] mx-auto">
        {/* ─── Asymmetric Section Header ─── */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end mb-10 md:mb-12">
          <div className="md:col-span-6">
            <EmeraldSweepHeading
              lines={
                isBangla
                  ? ['এক জেলা সংকেত।', '*সত্য* অটুট থাকে।']
                  : ['One district alert.', 'The *truth* holds.']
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
                'text-sm md:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed max-w-[42ch]',
                isBangla && 'font-bangla'
              )}
            >
              {isBangla
                ? 'বিক্ষিপ্ত সামাজিক মাধ্যমে জরুরি স্থানীয় ঘটনা কয়েক ঘণ্টার মধ্যেই খণ্ডিত হয়ে পড়ে। অপরাজেয় বাংলা প্রতিটি আপডেটকে বিবিএস জেলা সীমানায় সংযুক্ত রাখে—প্রথম প্রতিবেদন থেকে চূড়ান্ত ফলাফল পর্যন্ত।'
                : 'Urgent local stories fracture within hours across scattered feeds. Aparajeyo Bangla anchors every update to its BBS district polygon so verified provenance holds from first report to outcome.'}
            </MaskedEditorialText>
          </div>
        </div>

        {/* ─── Split Side-by-Side Comparison Cards ─── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5">
          <ContinuityCascadeCard
            variant="scattered"
            timelineProgress={timelineProgress}
            isBangla={isBangla}
          />
          <ContinuityCascadeCard
            variant="thread"
            timelineProgress={timelineProgress}
            isBangla={isBangla}
          />
        </div>

        {/* ─── Full-Width Interactive Horizontal Timeline Scrubber ─── */}
        <ContinuityScrubber
          timelineProgress={timelineProgress}
          isBangla={isBangla}
          onScrubStart={handleScrubStart}
          onScrubChange={handleScrubChange}
        />
      </div>
    </section>
  );
}
