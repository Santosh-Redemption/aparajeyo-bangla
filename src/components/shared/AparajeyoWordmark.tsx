'use client';

import React from 'react';
import type { Language } from '@/types';
import { cn } from '@/lib/utils';

interface AparajeyoWordmarkProps {
  language: Language;
  variant?: 'navbar' | 'masthead';
  surface?: 'auto' | 'dark';
  className?: string;
}

export default function AparajeyoWordmark({
  language,
  variant = 'navbar',
  surface = 'auto',
  className,
}: AparajeyoWordmarkProps) {
  const isBangla = language === 'bn';
  const isMasthead = variant === 'masthead';

  if (isBangla) {
    return (
      <span
        className={cn(
          'inline-block font-bangla font-extrabold tracking-[-0.03em] leading-[0.95] whitespace-nowrap transition-colors duration-300',
          surface === 'dark'
            ? 'text-white'
            : 'text-neutral-950 dark:text-white',
          isMasthead
            ? 'text-3xl sm:text-5xl md:text-6xl hover:text-[var(--brand-emerald)]'
            : 'text-base sm:text-lg group-hover:text-[var(--brand-emerald)]',
          className
        )}
      >
        অপরাজেয় বাংলা
      </span>
    );
  }

  return (
    <span
      style={{ fontFeatureSettings: '"ss01" 0' }}
      className={cn(
        'inline-block font-wordmark font-normal tracking-[-0.02em] leading-[0.9] whitespace-nowrap transition-colors duration-300',
        surface === 'dark'
          ? 'text-white'
          : 'text-neutral-950 dark:text-white',
        isMasthead
          ? 'text-4xl sm:text-6xl md:text-7xl hover:text-[var(--brand-emerald)]'
          : 'text-lg sm:text-xl group-hover:text-[var(--brand-emerald)]',
        className
      )}
    >
      {isMasthead ? (
        <>
          Aparajeyo{' '}
          <span className="transition-colors duration-300 group-hover:text-[var(--brand-crimson)]">
            Bangla
          </span>
        </>
      ) : (
        'Aparajeyo Bangla'
      )}
    </span>
  );
}
