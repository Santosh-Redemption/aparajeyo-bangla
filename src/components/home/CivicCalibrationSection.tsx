'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Language } from '@/types';
import { cn } from '@/lib/utils';
import CalibrationCard from './CalibrationCard';
import CalibrationMasterBar from './CalibrationMasterBar';
import { CALIBRATION_LAYERS, type CalibrationId } from './calibrationData';
import { EditorialSectionDivider } from './EditorialFrame';
import EmeraldSweepHeading from './motion/EmeraldSweepHeading';
import MaskedEditorialText from './motion/MaskedEditorialText';
import { useReplayInView } from './motion/useReplayInView';

interface CivicCalibrationSectionProps {
  language: Language;
}

export default function CivicCalibrationSection({
  language,
}: CivicCalibrationSectionProps) {
  const isBangla = language === 'bn';
  const sectionRef = useRef<HTMLElement>(null);

  const [values, setValues] = useState<Record<CalibrationId, number>>({
    noise: 1.0,
    priority: 1.0,
    news: 1.0,
  });

  const [untouched, setUntouched] = useState<Record<CalibrationId, boolean>>({
    noise: true,
    priority: true,
    news: true,
  });

  const [scrubProgress, setScrubProgress] = useState(0);
  const [userInterrupted, setUserInterrupted] = useState(false);
  const [isSweeping, setIsSweeping] = useState(false);

  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearChoreographyTimers = useCallback(() => {
    for (const timer of timersRef.current) {
      clearTimeout(timer);
    }
    timersRef.current = [];
  }, []);

  const handleSectionExit = useCallback(() => {
    clearChoreographyTimers();
    setUserInterrupted(false);
    setIsSweeping(false);
    setScrubProgress(0);
    setValues({ noise: 1.0, priority: 1.0, news: 1.0 });
    setUntouched({ noise: true, priority: true, news: true });
  }, [clearChoreographyTimers]);

  const { isActive, playCount } = useReplayInView(sectionRef, {
    enterThreshold: 0.22,
    onExit: handleSectionExit,
  });

  useEffect(() => {
    if (!isActive || userInterrupted) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      const tImmediate = setTimeout(() => {
        setValues({ noise: 0.5, priority: 2.0, news: 1.4 });
        setUntouched({ noise: false, priority: false, news: false });
        setScrubProgress(1);
        setIsSweeping(false);
      }, 0);
      timersRef.current = [tImmediate];
      return () => clearChoreographyTimers();
    }

    const tStart = setTimeout(() => setIsSweeping(true), 0);

    const t1 = setTimeout(() => {
      setValues((prev) => ({ ...prev, noise: 0.5 }));
      setUntouched((prev) => ({ ...prev, noise: false }));
      setScrubProgress(0.33);
    }, 450);

    const t2 = setTimeout(() => {
      setValues((prev) => ({ ...prev, priority: 2.0 }));
      setUntouched((prev) => ({ ...prev, priority: false }));
      setScrubProgress(0.67);
    }, 950);

    const t3 = setTimeout(() => {
      setValues((prev) => ({ ...prev, news: 1.4 }));
      setUntouched((prev) => ({ ...prev, news: false }));
      setScrubProgress(1);
    }, 1450);

    const t4 = setTimeout(() => {
      setIsSweeping(false);
    }, 1800);

    timersRef.current = [tStart, t1, t2, t3, t4];

    return () => clearChoreographyTimers();
  }, [isActive, playCount, userInterrupted, clearChoreographyTimers]);

  const cancelAutoIntro = useCallback(() => {
    clearChoreographyTimers();
    setUserInterrupted(true);
    setIsSweeping(false);
  }, [clearChoreographyTimers]);

  const handleCardDragStart = useCallback(
    (id: CalibrationId) => {
      cancelAutoIntro();
      setUntouched((prev) => ({ ...prev, [id]: false }));
    },
    [cancelAutoIntro]
  );

  const handleCardChange = useCallback((id: CalibrationId, nextVal: number) => {
    setValues((prev) => ({ ...prev, [id]: nextVal }));
    setUntouched((prev) => ({ ...prev, [id]: false }));
  }, []);

  const handleScrubChange = useCallback((nextProgress: number) => {
    const p = Math.max(0, Math.min(1, nextProgress));
    setScrubProgress(p);
    setValues({
      noise: Number((1.0 + (0.5 - 1.0) * p).toFixed(2)),
      priority: Number((1.0 + (2.0 - 1.0) * p).toFixed(2)),
      news: Number((1.0 + (1.4 - 1.0) * p).toFixed(2)),
    });
    const isZero = p <= 0.01;
    setUntouched({ noise: isZero, priority: isZero, news: isZero });
  }, []);

  const handleRecalibrate = useCallback(() => {
    cancelAutoIntro();
    setScrubProgress(1);
    setValues({ noise: 0.5, priority: 2.0, news: 1.4 });
    setUntouched({ noise: false, priority: false, news: false });
  }, [cancelAutoIntro]);

  const allCalibrated = CALIBRATION_LAYERS.every(
    (spec) => Math.abs(values[spec.id] - spec.target) <= 0.08
  );

  const anyTouchedOffTarget = CALIBRATION_LAYERS.some((spec) => {
    if (untouched[spec.id]) return false;
    return Math.abs(values[spec.id] - spec.target) > 0.08;
  });

  const outOfCalibration = !isSweeping && anyTouchedOffTarget && scrubProgress >= 0.98;

  return (
    <section
      ref={sectionRef}
      aria-label={isBangla ? 'বহু-স্তর মানচিত্র সমন্বয়' : 'Platform map layers calibration'}
      className="relative w-full bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] transition-colors duration-200"
    >
      <EditorialSectionDivider />

      <div className="py-20 md:py-28 px-6 md:px-12 max-w-[1380px] mx-auto">
        {/* ─── Asymmetric Editorial Header ─── */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end mb-10 md:mb-12">
          <div className="md:col-span-6">
            <EmeraldSweepHeading
              lines={
                isBangla
                  ? ['বহু স্তর।', 'এক *জীবন্ত* মানচিত্র।']
                  : ['Many layers.', 'One *living* map.']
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
                ? 'স্থানীয় খাবারের স্থান, ৪৮ ঘণ্টার বৃষ্টি ও আবহাওয়ার পূর্বাভাস, সরকারি নিরাপত্তা সতর্কতা এবং যাচাইকৃত সংবাদ এক মানচিত্রে যুক্ত। প্রতিটি লাইভ স্তর সমন্বয় করুন বা অরাকে জিজ্ঞাসা করুন।'
                : 'Local food spots, 48-hour rain & comfort forecasts, official safety alerts, and verified dispatches share one canvas. Tune every live lens at once—or ask Ora in Bangla or English.'}
            </MaskedEditorialText>
          </div>
        </div>

        {/* ─── Three-Column Interactive Wave-Slider Cards ─── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-5">
          {CALIBRATION_LAYERS.map((spec, idx) => (
            <CalibrationCard
              key={spec.id}
              spec={spec}
              value={values[spec.id]}
              untouchedMode={untouched[spec.id]}
              sectionIsActive={isActive}
              index={idx}
              isBangla={isBangla}
              onUserDragStart={() => handleCardDragStart(spec.id)}
              onChange={(nextVal) => handleCardChange(spec.id, nextVal)}
            />
          ))}
        </div>

        {/* ─── Full-Width Interactive Master Scrub Pill Bar ─── */}
        <CalibrationMasterBar
          scrubProgress={scrubProgress}
          allCalibrated={allCalibrated}
          outOfCalibration={outOfCalibration}
          isBangla={isBangla}
          onScrubStart={cancelAutoIntro}
          onScrubChange={handleScrubChange}
          onRecalibrate={handleRecalibrate}
        />
      </div>
    </section>
  );
}
