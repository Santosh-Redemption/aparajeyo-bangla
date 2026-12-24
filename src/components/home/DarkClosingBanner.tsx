'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { motion, useReducedMotion } from 'motion/react';
import type { Language } from '@/types';
import { cn } from '@/lib/utils';
import AparajeyoPinLogo from './AparajeyoPinLogo';
import EmeraldSweepHeading from './motion/EmeraldSweepHeading';
import AparajeyoWordmark from '@/components/shared/AparajeyoWordmark';

interface DarkClosingBannerProps {
  language: Language;
}

function BangladeshOrbitalWireframe({ isCtaHovered }: { isCtaHovered: boolean }) {
  const reduceMotion = useReducedMotion();

  return (
    <div className="relative z-10 flex-1 flex items-center justify-center my-6 pointer-events-none">
      {/* Centered Radial Ambient Emerald Bloom */}
      <div
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(circle, rgba(16,185,129,0.28) 0%, rgba(16,185,129,0.06) 45%, transparent 72%)',
        }}
        className={cn(
          'absolute w-[420px] h-[420px] md:w-[560px] md:h-[560px] rounded-full transition-all duration-500 ease-out pointer-events-none',
          isCtaHovered ? 'opacity-100 scale-105' : 'opacity-0 scale-92'
        )}
      />

      <svg
        viewBox="0 0 400 400"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={cn(
          'relative w-[290px] h-[290px] md:w-[400px] md:h-[400px] transition-all duration-500 ease-out',
          isCtaHovered
            ? 'text-[#34D399] drop-shadow-[0_0_24px_rgba(16,185,129,0.55)]'
            : 'text-white/[0.16]'
        )}
      >
        {/* Slow rotating outer orbital wireframe rings */}
        <motion.g
          animate={{ rotate: reduceMotion ? 0 : 360 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 90, repeat: Infinity, ease: 'linear' }}
          style={{ transformOrigin: '200px 200px' }}
        >
          <circle
            cx="200"
            cy="200"
            r="176"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="4 6"
          />
          <ellipse
            cx="200"
            cy="200"
            rx="178"
            ry="76"
            transform="rotate(-24 200 200)"
            stroke="currentColor"
            strokeWidth="1"
          />
          <ellipse
            cx="200"
            cy="200"
            rx="178"
            ry="76"
            transform="rotate(28 200 200)"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="6 4"
          />
        </motion.g>

        {/* Concentric district-centroid arcs */}
        <circle cx="200" cy="200" r="136" stroke="currentColor" strokeWidth="1" />
        <circle
          cx="200"
          cy="200"
          r="98"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        <path
          d="M 102 200 A 98 98 0 0 1 298 200"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeOpacity="0.85"
        />

        {/* Interlocking Section-4 style verification rings */}
        <circle cx="176" cy="200" r="64" stroke="currentColor" strokeWidth="0.9" />
        <circle cx="224" cy="200" r="64" stroke="currentColor" strokeWidth="0.9" />

        {/* Stylized Minimal Outline of Bangladesh at the Core */}
        <path
          d="M 178 122 L 204 128 L 228 150 L 218 172 L 240 192 L 254 222 L 240 250 L 224 274 L 202 260 L 184 282 L 166 266 L 158 240 L 144 218 L 156 184 L 146 158 L 164 138 Z"
          stroke={isCtaHovered ? '#10B981' : 'currentColor'}
          strokeWidth="1.5"
          strokeLinejoin="round"
          fill={isCtaHovered ? 'rgba(16, 185, 129, 0.10)' : 'rgba(255, 255, 255, 0.02)'}
          className="transition-colors duration-500"
        />

        {/* Division Hub Centroid Nodes */}
        <circle cx="198" cy="198" r="5" fill={isCtaHovered ? '#34D399' : 'currentColor'} />
        <circle
          cx="198"
          cy="198"
          r="12"
          stroke={isCtaHovered ? '#10B981' : 'currentColor'}
          strokeWidth="1.1"
        />
        <circle cx="226" cy="164" r="3" fill="currentColor" />
        <circle cx="236" cy="230" r="3" fill="currentColor" />
        <circle cx="168" cy="176" r="3" fill="currentColor" />
        <circle cx="174" cy="242" r="3" fill="currentColor" />
      </svg>
    </div>
  );
}

const FOOTER_LINK_CLASS =
  'inline-flex min-h-11 min-w-11 items-center justify-center hover:text-white transition-colors';

export default function DarkClosingBanner({ language }: DarkClosingBannerProps) {
  const isBangla = language === 'bn';
  const [isCtaHovered, setIsCtaHovered] = useState(false);

  const handleScrollToDivisions = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const el = document.getElementById('divisions');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <footer className="w-full px-4 md:px-6 pb-6 pt-4 bg-[var(--surface-paper)] dark:bg-[var(--surface-dark)]">
      <div className="relative w-full max-w-[1380px] mx-auto min-h-[78vh] rounded-[28px] bg-[#141514] text-white overflow-hidden flex flex-col justify-between px-6 md:px-12 py-10 md:py-14 border border-white/[0.06]">
        {/* 1. Top Centered Headline */}
        <div className="relative z-20 flex flex-col items-center gap-4">
          <span
            className={cn(
              'telemetry-mono text-[10px] uppercase tracking-[0.14em] text-neutral-400',
              isBangla && 'font-bangla'
            )}
          >
            {isBangla
              ? '৬৪ জেলা · খাবার · সংবাদ · আবহাওয়া · সতর্কতা · অরা সহকারী'
              : '64 DISTRICTS · FOOD · NEWS · WEATHER · ALERTS · ORA ASSISTANT'}
          </span>

          <EmeraldSweepHeading
            darkSurface
            lines={
              isBangla
                ? ['আপনার জেলায় *কী হচ্ছে*,', 'দেখে নিন।']
                : ['Find out what’s *happening*', 'in your district.']
            }
            className={cn(
              'text-center text-3xl md:text-5xl lg:text-[54px] font-normal tracking-[-0.03em] leading-[1.08] max-w-4xl mx-auto',
              isBangla && 'font-bangla leading-[1.16] tracking-tight'
            )}
          />
        </div>

        {/* 2. Giant Interactive Center Wireframe Graphic */}
        <BangladeshOrbitalWireframe isCtaHovered={isCtaHovered} />

        {/* 3. Minimalist 3-Zone Footer Strip */}
        <div className="relative z-20 flex flex-col md:flex-row items-center justify-between gap-6 pt-6 border-t border-white/[0.08]">
          {/* Left: White AparajeyoPinLogo + Crisp White Wordmark */}
          <Link
            href="/home"
            className="inline-flex items-center gap-2.5 select-none group"
          >
            <AparajeyoPinLogo compact />
            <AparajeyoWordmark language={language} variant="navbar" surface="dark" />
          </Link>

          {/* Center: Clean Horizontal Links */}
          <nav
            aria-label={isBangla ? 'ফুটার নেভিগেশন' : 'Footer navigation'}
            className="text-xs text-neutral-400 flex flex-wrap items-center justify-center gap-x-4 gap-y-0"
          >
            <Link
              href="/"
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? 'লাইভ মানচিত্র' : 'Live Map'}
            </Link>
            <a
              href="#divisions"
              onClick={handleScrollToDivisions}
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? '৮টি বিভাগ' : '8 Divisions'}
            </a>
            <Link
              href="/?lens=food"
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? 'খাবারের ম্যাপ' : 'Food Map'}
            </Link>
            <Link
              href="/?overlay=weather"
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? 'আবহাওয়া' : 'Weather'}
            </Link>
            <Link
              href="/?view=priority"
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? 'জরুরি সতর্কতা' : 'Safety Alerts'}
            </Link>
            <a
              href="#pipeline"
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? 'পদ্ধতি' : 'Methodology'}
            </a>
            <a
              href="https://news.aparajeyobangla.live"
              className={cn(FOOTER_LINK_CLASS, isBangla && 'font-bangla')}
            >
              {isBangla ? 'সংবাদ পোর্টাল' : 'News Portal'}
            </a>
            <span className="text-neutral-500">
              © 2026 {isBangla ? 'অপরাজেয় বাংলা' : 'Aparajeyo Bangla'}
            </span>
          </nav>

          {/* Right: Dual Pill Action Cluster */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href="#divisions"
              onClick={handleScrollToDivisions}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full px-5 py-2.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-neutral-200 transition cursor-pointer',
                isBangla && 'font-bangla'
              )}
            >
              {isBangla ? 'বিভাগসমূহ দেখুন' : 'Explore Divisions'}
            </a>

            <Link
              href="/"
              onMouseEnter={() => setIsCtaHovered(true)}
              onMouseLeave={() => setIsCtaHovered(false)}
              onFocus={() => setIsCtaHovered(true)}
              onBlur={() => setIsCtaHovered(false)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full px-6 py-2.5 text-xs font-medium shadow-sm transition-all duration-300 cursor-pointer',
                isCtaHovered
                  ? 'bg-[#E7F874] text-neutral-950 shadow-[0_0_32px_rgba(231,248,116,0.35)] scale-[1.03]'
                  : 'bg-white text-neutral-950',
                isBangla && 'font-bangla'
              )}
            >
              {isBangla ? 'মানচিত্র খুলুন' : 'Launch Live Map'}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
