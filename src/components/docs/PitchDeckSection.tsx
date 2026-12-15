'use client';

import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, LayoutGrid, Presentation } from 'lucide-react';
import type { PitchSlide, TeamConfig } from '@/features/docs/types';
import TeamGrid from './TeamGrid';

interface PitchDeckSectionProps {
  slides: PitchSlide[];
  team: TeamConfig;
}

export default function PitchDeckSection({ slides, team }: PitchDeckSectionProps) {
  const sorted = [...slides].sort((a, b) => a.order - b.order);
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'deck' | 'all'>('deck');

  const currentSlide = sorted[activeIndex] ?? sorted[0];

  const renderSlideBody = (slide: PitchSlide) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          {slide.title}
        </span>
      </div>
      <h3 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-50 tracking-tight leading-snug">
        {slide.headline}
      </h3>
      <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
        {slide.body}
      </p>

      {slide.metrics && slide.metrics.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
          {slide.metrics.map((m, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5"
            >
              <div className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100">
                {m.value}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{m.label}</div>
            </div>
          ))}
        </div>
      )}

      {slide.key === 'team' && (
        <div className="pt-3">
          <TeamGrid team={team} />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setViewMode('deck')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              viewMode === 'deck'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Presentation className="w-3.5 h-3.5" />
            Slide Deck ({sorted.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('all')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              viewMode === 'all'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            All Slides
          </button>
        </div>

        {viewMode === 'deck' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              disabled={activeIndex === 0}
              aria-label="Previous slide"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 min-w-[52px] text-center">
              {activeIndex + 1} / {sorted.length}
            </span>
            <button
              type="button"
              onClick={() => setActiveIndex((i) => Math.min(sorted.length - 1, i + 1))}
              disabled={activeIndex === sorted.length - 1}
              aria-label="Next slide"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {viewMode === 'deck' && currentSlide ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 sm:p-8">
            {renderSlideBody(currentSlide)}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {sorted.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {s.title}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {sorted.map((slide) => (
            <div
              key={slide.id}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6"
            >
              {renderSlideBody(slide)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
