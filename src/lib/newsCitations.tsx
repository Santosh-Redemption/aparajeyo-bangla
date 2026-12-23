import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { ArticleSource } from '@/features/news';
import { cn } from '@/lib/utils';

export function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Renders summary prose containing inline `[Outlet]` tags as clickable external links
 * matched against `sources` (`outlet_name_en`, `outlet_name_bn`, or `outlet_id`).
 */
export function renderSummaryWithCitations(
  summary: string,
  sources: readonly ArticleSource[],
  isDark: boolean
): React.ReactNode {
  const parts = summary.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.endsWith(']') && part.length > 2) {
      const inner = part.slice(1, -1).trim();
      const needle = inner.toLowerCase();
      const matched = sources.find(
        (s) =>
          s.outlet_name_en.trim().toLowerCase() === needle ||
          s.outlet_name_bn.trim() === inner ||
          s.outlet_id.trim().toLowerCase() === needle
      );
      const href = safeHttpUrl(matched?.url);
      if (href && matched) {
        return (
          <a
            key={`${idx}-${inner}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={matched.title}
            className={cn(
              'inline-flex items-center gap-0.5 mx-0.5 px-1.5 py-0.2 rounded text-[11px] font-semibold underline decoration-slate-400/70 underline-offset-2 hover:decoration-current transition-colors',
              isDark
                ? 'bg-slate-800/80 text-slate-200 border border-slate-700 hover:bg-slate-800'
                : 'bg-slate-100 text-[var(--hud-text)] border border-slate-300/80 hover:bg-slate-200/80'
            )}
          >
            <span>{inner}</span>
            <ExternalLink size={9} className="shrink-0" />
          </a>
        );
      }
      return (
        <span
          key={`${idx}-${inner}`}
          className={cn(
            'inline-block mx-0.5 px-1.5 py-0.2 rounded text-[11px] font-semibold',
            isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-200 text-slate-700'
          )}
        >
          {inner}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}
