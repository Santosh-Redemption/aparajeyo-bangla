'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Moon, Sun } from 'lucide-react';
import { motion, useScroll, useSpring } from 'motion/react';
import { getNationalPriorityIssues } from '@/services/dataService';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import AparajeyoPinLogo from './AparajeyoPinLogo';
import MagneticPillButton from './motion/MagneticPillButton';
import AparajeyoWordmark from '@/components/shared/AparajeyoWordmark';

const toBanglaDigits = (val: string | number) =>
  val.toString().replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);

export default function HomeNavbar() {
  const language = useMapStore((s) => s.language);
  const setLanguage = useMapStore((s) => s.setLanguage);
  const homeTheme = useMapStore((s) => s.homeTheme);
  const toggleHomeTheme = useMapStore((s) => s.toggleHomeTheme);

  const isDark = homeTheme === 'dark';
  const isBangla = language === 'bn';

  const [activeSection, setActiveSection] = useState<string>('');
  const [p1Count, setP1Count] = useState<number>(2);

  // Scroll Progress Indicator
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 30,
    restDelta: 0.001,
  });

  useEffect(() => {
    getNationalPriorityIssues().then((issues) => {
      const criticalCount = issues.filter((i) => i.severity === 'Critical' && i.isActive).length;
      setP1Count(criticalCount > 0 ? criticalCount : issues.length);
    });
  }, []);

  // IntersectionObserver Scroll-Spy
  useEffect(() => {
    const sectionIds = ['divisions', 'pipeline'];
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        });
      },
      {
        rootMargin: '-20% 0px -60% 0px',
        threshold: 0.1,
      }
    );

    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (typeof window !== 'undefined') {
      if (window.location.hash) {
        window.history.pushState(null, '', '/home');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const navLinks = [
    { id: 'live-map', href: '/', labelEn: 'Live Map', labelBn: 'লাইভ মানচিত্র', isRoute: true },
    { id: 'divisions', href: '#divisions', labelEn: 'Divisions', labelBn: 'বিভাগসমূহ', isRoute: false },
    { id: 'priority-feed', href: '/?view=priority', labelEn: 'Priority Feed', labelBn: 'জরুরি ফিড', isRoute: true },
    { id: 'pipeline', href: '#pipeline', labelEn: 'About', labelBn: 'পরিচিতি', isRoute: false },
  ];

  return (
    <header className="fixed top-0 inset-x-0 z-50 pointer-events-none">
      {/* Subtle top scroll progress line */}
      <motion.div
        style={{ scaleX }}
        className="fixed top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-[var(--brand-emerald)] via-emerald-400 to-[var(--brand-crimson)] origin-left pointer-events-none z-50"
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-4 h-16 flex items-center justify-between gap-3">
        {/* Left: AparajeyoPinLogo + Crisp Wordmark */}
        <a
          href="/home"
          onClick={handleLogoClick}
          className="pointer-events-auto inline-flex items-center gap-2.5 group select-none cursor-pointer"
          title="Aparajeyo Bangla — অপরাজেয় বাংলা"
        >
          <AparajeyoPinLogo compact />
          <AparajeyoWordmark language={language} variant="navbar" />
        </a>

        {/* Center: Floating Frosted Glass Pill */}
        <nav
          aria-label="Primary navigation"
          className="pointer-events-auto hidden md:flex items-center gap-1 bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border border-black/5 dark:border-white/10 rounded-full px-5 py-2 shadow-sm"
        >
          {navLinks.map((link) => {
            const isActive = !link.isRoute && activeSection === link.id;
            const classes = cn(
              'relative px-3 py-1 rounded-full text-xs font-medium transition-colors',
              isActive
                ? 'text-neutral-950 dark:text-white bg-black/5 dark:bg-white/10'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white',
              isBangla && 'font-bangla'
            );

            if (link.isRoute) {
              return (
                <Link key={link.id} href={link.href} className={classes}>
                  {isBangla ? link.labelBn : link.labelEn}
                </Link>
              );
            }

            return (
              <a key={link.id} href={link.href} className={classes}>
                {isBangla ? link.labelBn : link.labelEn}
              </a>
            );
          })}
        </nav>

        {/* Right: Two Pills Side by Side */}
        <div className="pointer-events-auto flex items-center gap-2">
          {/* Pill 1: Frosted Glass EN/বাং + Theme + Live P1 Alert Counter */}
          <div className="bg-white/75 dark:bg-slate-900/75 backdrop-blur-md border border-black/5 dark:border-white/10 rounded-full p-1 pl-1.5 pr-1.5 shadow-sm flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={cn(
                'px-2 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer',
                language === 'en'
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                  : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
              )}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage('bn')}
              className={cn(
                'px-2 py-1 rounded-full text-[11px] font-semibold font-bangla transition-colors cursor-pointer',
                language === 'bn'
                  ? 'bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
                  : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white'
              )}
            >
              বাং
            </button>

            <span className="h-3.5 w-px bg-black/10 dark:bg-white/15 mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={toggleHomeTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="h-6 w-6 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              {isDark ? <Sun size={13} className="text-amber-400" /> : <Moon size={13} />}
            </button>

            <Link
              href="/"
              title={
                isBangla
                  ? `${toBanglaDigits(p1Count)}টি জরুরি সতর্কতা সক্রিয়`
                  : `${p1Count} active P1 critical alerts`
              }
              aria-label={
                isBangla
                  ? `${toBanglaDigits(p1Count)}টি জরুরি সতর্কতা`
                  : `${p1Count} active P1 alerts`
              }
              className="h-6 min-w-6 px-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[10px] font-bold tabular-nums flex items-center justify-center gap-1"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
              <span>{isBangla ? toBanglaDigits(p1Count) : p1Count}</span>
            </Link>
          </div>

          {/* Pill 2: Primary Ink-Black Open Live Map CTA */}
          <MagneticPillButton
            href="/"
            className="pl-4 sm:pl-5 text-xs shrink-0"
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
