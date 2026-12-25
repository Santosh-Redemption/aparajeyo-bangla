'use client';

import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { MotionConfig } from 'motion/react';
import { syncThemeColorMeta } from '@/lib/themeColor';
import { useMapStore, useSiteTheme } from '@/store/useMapStore';
import HomeNavbar from '@/components/home/HomeNavbar';
import HeroSection from '@/components/home/HeroSection';
import CivicCalibrationSection from '@/components/home/CivicCalibrationSection';
import SignalContinuitySection from '@/components/home/SignalContinuitySection';
import CivicPipelineAccordion from '@/components/home/CivicPipelineAccordion';
import DivisionExplorer from '@/components/home/DivisionExplorer';
import DarkClosingBanner from '@/components/home/DarkClosingBanner';

const noSubscription = () => () => {};
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export default function HomePageClient() {
  const theme = useSiteTheme();
  const savedLanguage = useMapStore((s) => s.language);
  // The server renders Bangla. Match it while hydrating, then switch to the saved language.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const language = hydrated ? savedLanguage : 'bn';
  const prevThemeRef = useRef<typeof theme | null>(null);

  // Sync document theme classes & browser chrome color before paint
  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    // Read the store: during hydration `theme` is still the server's light default
    const current = useMapStore.getState().theme;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (prevThemeRef.current !== null && prevThemeRef.current !== current) {
      root.classList.add('theme-transitioning');
      timer = setTimeout(() => root.classList.remove('theme-transitioning'), 400);
    }
    prevThemeRef.current = current;
    root.classList.toggle('dark', current === 'dark');
    root.setAttribute('data-theme', current);
    syncThemeColorMeta(current, document);
    return () => {
      if (timer) clearTimeout(timer);
      root.classList.remove('theme-transitioning');
    };
  }, [theme]);

  // Sync <html lang> with active language
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Hash anchors only: without one, the browser restores the scroll position itself
  useEffect(() => {
    const scrollToAnchor = () => {
      const anchor = window.location.hash.slice(1);
      document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    window.addEventListener('hashchange', scrollToAnchor);

    // Initial check on mount if hash was present
    const hashTimer = window.location.hash ? setTimeout(scrollToAnchor, 100) : null;

    return () => {
      if (hashTimer !== null) clearTimeout(hashTimer);
      window.removeEventListener('hashchange', scrollToAnchor);
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen flex flex-col bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] text-slate-900 dark:text-slate-100 transition-colors duration-200 overflow-x-clip selection:bg-emerald-500 selection:text-white">
        <HomeNavbar language={language} />
        <main className="flex-1">
          <HeroSection language={language} />
          <CivicCalibrationSection language={language} />
          <SignalContinuitySection language={language} />
          <CivicPipelineAccordion language={language} />
          <DivisionExplorer language={language} />
        </main>
        <DarkClosingBanner language={language} />
      </div>
    </MotionConfig>
  );
}
