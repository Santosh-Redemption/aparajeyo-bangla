'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  animate,
  motion,
  type MotionValue,
  useMotionValue,
  useTransform,
} from 'motion/react';
import { useSiteTheme } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { useReplayInView } from './useReplayInView';

interface EmeraldSweepHeadingProps {
  lines: string[];
  className?: string;
  darkSurface?: boolean;
  delay?: number;
  as?: 'h1' | 'h2' | 'h3';
}

type SegmentVariant = 'normal' | 'italic' | 'chip';

type LineItem =
  | { kind: 'space'; key: string }
  | {
      kind: 'word';
      key: string;
      variant: SegmentVariant;
      glyphs: { char: string; pos: number }[];
    };

const BANGLA_SCRIPT = /[\u0980-\u09FF]/;

/** The pieces of a word that sweep one by one. Bangla letters join up, so a Bangla word stays whole. */
function segmentGraphemes(text: string): string[] {
  if (BANGLA_SCRIPT.test(text)) return [text];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (seg) => seg.segment);
  }
  return Array.from(text);
}

function parseLineTokens(line: string): { text: string; variant: SegmentVariant }[] {
  const tokens: { text: string; variant: SegmentVariant }[] = [];
  const regex = /(\*[^*]+\*|\[[^\]]+\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), variant: 'normal' });
    }
    const raw = match[0];
    if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ text: raw.slice(1, -1), variant: 'italic' });
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      tokens.push({ text: raw.slice(1, -1), variant: 'chip' });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), variant: 'normal' });
  }

  return tokens;
}

function SweepGlyph({
  char,
  pos,
  sweepProgress,
  inkColor,
  mutedColor,
  isAnimating,
}: {
  char: string;
  pos: number;
  sweepProgress: MotionValue<number>;
  inkColor: string;
  mutedColor: string;
  isAnimating: boolean;
}) {
  const color = useTransform(
    sweepProgress,
    [pos - 0.1, pos - 0.04, pos, pos + 0.05, pos + 0.11],
    [mutedColor, mutedColor, '#10B981', '#10B981', inkColor]
  );

  const filter = useTransform(
    sweepProgress,
    [pos - 0.12, pos - 0.01, pos + 0.06],
    ['blur(4px)', 'blur(1px)', 'blur(0px)']
  );

  return (
    <motion.span
      style={{ color, filter }}
      className={cn('inline-block', isAnimating && 'will-change-[filter,color]')}
    >
      {char}
    </motion.span>
  );
}

export default function EmeraldSweepHeading({
  lines,
  className,
  darkSurface = false,
  delay = 0,
  as: Tag = 'h2',
}: EmeraldSweepHeadingProps) {
  const containerRef = useRef<HTMLHeadingElement>(null);
  const { isActive, playCount } = useReplayInView(containerRef, {
    enterThreshold: 0.25,
  });
  const theme = useSiteTheme();
  const isDark = darkSurface || theme === 'dark';

  const inkColor = isDark ? '#FFFFFF' : '#0A0A0A';
  const mutedColor = isDark ? 'rgba(163, 163, 163, 0.55)' : 'rgba(163, 163, 163, 0.7)';

  const sweepProgress = useMotionValue(-0.15);
  const [isAnimating, setIsAnimating] = useState(false);

  const parsedLines = useMemo(() => {
    type RawItem =
      | { kind: 'space' }
      | { kind: 'word'; text: string; variant: SegmentVariant };

    const rawByLine: RawItem[][] = lines.map((line) => {
      const tokens = parseLineTokens(line);
      const items: RawItem[] = [];

      for (const token of tokens) {
        const parts = token.text.split(/(\s+)/);
        for (const part of parts) {
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            if (items.length > 0 && items[items.length - 1].kind !== 'space') {
              items.push({ kind: 'space' });
            }
          } else {
            items.push({ kind: 'word', text: part, variant: token.variant });
          }
        }
      }

      return items;
    });

    const totalGlyphs = Math.max(
      1,
      rawByLine.reduce(
        (acc, items) =>
          acc +
          items.reduce(
            (iAcc, item) =>
              iAcc + (item.kind === 'word' ? segmentGraphemes(item.text).length : 0),
            0
          ),
        0
      )
    );

    let cursor = 0;
    return rawByLine.map((items, lineIdx): LineItem[] =>
      items.map((item, itemIdx): LineItem => {
        if (item.kind === 'space') {
          return { kind: 'space', key: `${lineIdx}-s-${itemIdx}` };
        }
        const glyphs = segmentGraphemes(item.text).map((char) => {
          const pos = cursor / Math.max(1, totalGlyphs - 1);
          cursor++;
          return { char, pos };
        });
        return {
          kind: 'word',
          key: `${lineIdx}-w-${itemIdx}`,
          variant: item.variant,
          glyphs,
        };
      })
    );
  }, [lines]);

  useEffect(() => {
    if (!isActive) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      sweepProgress.set(1.15);
      return;
    }

    let cancelled = false;
    sweepProgress.set(-0.15);
    queueMicrotask(() => {
      if (!cancelled) setIsAnimating(true);
    });
    const controls = animate(sweepProgress, 1.15, {
      duration: 1.15,
      delay,
      ease: [0.22, 1, 0.36, 1],
      onComplete: () => {
        if (!cancelled) setIsAnimating(false);
      },
    });

    return () => {
      cancelled = true;
      controls.stop();
      setIsAnimating(false);
    };
  }, [isActive, playCount, delay, sweepProgress]);

  return (
    <Tag ref={containerRef} className={cn('font-sans font-medium tracking-[-0.04em]', className)}>
      {parsedLines.map((items, lineIdx) => (
        <span key={lineIdx} className="block">
          {items.map((item) => {
            if (item.kind === 'space') {
              return <React.Fragment key={item.key}> </React.Fragment>;
            }
            return (
              <span
                key={item.key}
                className={cn(
                  'inline-block whitespace-nowrap',
                  item.variant === 'italic' && 'editorial-italic pr-[0.06em]',
                  item.variant === 'chip' &&
                    'px-2.5 py-0.5 rounded-lg border border-black/15 dark:border-white/20 bg-black/[0.03] dark:bg-white/[0.05]'
                )}
              >
                {item.glyphs.map((glyph, charIdx) => (
                  <SweepGlyph
                    key={`${item.key}-${charIdx}`}
                    char={glyph.char}
                    pos={glyph.pos}
                    sweepProgress={sweepProgress}
                    inkColor={inkColor}
                    mutedColor={mutedColor}
                    isAnimating={isAnimating}
                  />
                ))}
              </span>
            );
          })}
        </span>
      ))}
    </Tag>
  );
}
