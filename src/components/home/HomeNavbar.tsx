'use client';

import React from 'react';
import { motion, useScroll, useSpring } from 'motion/react';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import type { Language } from '@/types';
import AparajeyoPinLogo from './AparajeyoPinLogo';
import MagneticPillButton from './motion/MagneticPillButton';
import AparajeyoWordmark from '@/components/shared/AparajeyoWordmark';
import {
  LanguagePillToggle,
  ThemePillToggle,
} from '@/components/shared/TactileToggles';

export default function HomeNavbar({ language }: { language: Language }) {
  const toggleLanguage = useMapStore((s) => s.toggleLanguage);
  const homeTheme = useMapStore((s) => s.homeTheme);
  const toggleHomeTheme = useMapStore((s) => s.toggleHomeTheme);

  const isDark = homeTheme === 'dark';
  const isBangla = language === 'bn';

  // Scroll Progress Indicator
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 30,
    restDelta: 0.001,
  });

  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (typeof window !== 'undefined') {
      if (window.location.hash) {
        window.history.pushState(null, '', '/home');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <header className="fixed top-0 inset-x-0 z-50 pointer-events-none">
      {/* Subtle top scroll progress line */}
      <motion.div
        style={{ scaleX }}
        className="fixed top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-[var(--brand-emerald)] via-emerald-400 to-[var(--brand-crimson)] origin-left pointer-events-none z-50"
      />

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4 h-16 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: AparajeyoPinLogo + Crisp Wordmark */}
        <a
          href="/home"
          onClick={handleLogoClick}
          className="pointer-events-auto inline-flex items-center gap-2 sm:gap-2.5 group select-none cursor-pointer"
          title="Aparajeyo Bangla — অপরাজেয় বাংলা"
          aria-label={isBangla ? 'অপরাজেয় বাংলা' : 'Aparajeyo Bangla'}
        >
          <AparajeyoPinLogo compact />
          {/* Phones: the name takes two short lines, and the narrowest keep only the pin */}
          <AparajeyoWordmark
            language={language}
            variant="navbar"
            className="max-sm:w-min max-sm:text-sm max-sm:whitespace-normal max-[389px]:hidden"
          />
        </a>

        {/* Right: Two Pills Side by Side */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Pill 1: Frosted Glass EN/বাং + Theme */}
          <div className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border border-black/5 dark:border-white/10 rounded-full p-1 pl-1.5 pr-1.5 shadow-sm flex items-center gap-1 sm:gap-1.5">
            <LanguagePillToggle
              language={language}
              isDark={isDark}
              size="md"
              minHitTarget={false}
              onToggle={toggleLanguage}
              ariaLabel={isBangla ? 'Switch language to English' : 'Switch language to Bangla'}
            />

            <ThemePillToggle
              isDark={isDark}
              size="md"
              minHitTarget={false}
              onToggle={toggleHomeTheme}
              ariaLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            />
          </div>

          {/* Pill 2: Primary Ink-Black Open Live Map CTA */}
          <MagneticPillButton
            href="/"
            className="pl-3 sm:pl-5 gap-2 sm:gap-3 text-xs shrink-0"
          >
            <span className={cn('hidden sm:inline', isBangla && 'font-bangla')}>
              {isBangla ? 'লাইভ মানচিত্র খুলুন' : 'Open Live Map'}
            </span>
            <span className={cn('sm:hidden', isBangla && 'font-bangla')}>
              {isBangla ? 'মানচিত্র' : 'Map'}
            </span>
          </MagneticPillButton>
        </div>
      </div>
    </header>
  );
}
