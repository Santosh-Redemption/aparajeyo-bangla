'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export function EditorialSectionDivider() {
  return (
    <div
      aria-hidden="true"
      className="w-full border-t border-black/[0.08] dark:border-white/[0.08] relative"
    >
      <div className="max-w-[1380px] mx-auto px-6 md:px-12 relative h-0">
        <span className="absolute left-6 md:left-12 -top-[9px] -translate-x-1/2 text-[11px] leading-none telemetry-mono text-neutral-400 dark:text-neutral-500 select-none pointer-events-none bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] px-0.5">
          +
        </span>
        <span className="absolute right-6 md:right-12 -top-[9px] translate-x-1/2 text-[11px] leading-none telemetry-mono text-neutral-400 dark:text-neutral-500 select-none pointer-events-none bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)] px-0.5">
          +
        </span>
      </div>
    </div>
  );
}

export function EditorialMarginalia({
  text,
  side = 'left',
  className,
}: {
  text: string;
  side?: 'left' | 'right';
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      style={{ writingMode: 'vertical-rl' }}
      className={cn(
        'hidden xl:flex items-center pointer-events-none select-none telemetry-mono text-[10px] uppercase tracking-[0.14em] text-neutral-400/80 dark:text-neutral-500/80 absolute top-1/2 -translate-y-1/2 z-20',
        side === 'left' ? 'left-3 rotate-180' : 'right-3',
        className
      )}
    >
      {text}
    </div>
  );
}

export function EditorialStamp({
  children,
  tone = 'emerald',
  className,
}: {
  children: React.ReactNode;
  tone?: 'emerald' | 'crimson';
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 px-3 py-1 rounded-full border border-black/12 dark:border-white/15 bg-white/60 dark:bg-white/[0.04] backdrop-blur-xs telemetry-mono text-[10.5px] uppercase tracking-[0.1em] text-neutral-700 dark:text-neutral-200',
        className
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full animate-pulse shrink-0',
          tone === 'crimson'
            ? 'bg-[var(--brand-crimson)]'
            : 'bg-[var(--brand-emerald)]'
        )}
      />
      <span>{children}</span>
    </span>
  );
}
