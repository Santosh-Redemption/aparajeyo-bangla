'use client';

import React, { useId } from 'react';
import type { NewsCategory as ContractNewsCategory } from '@/features/news';
import {
  NEWS_CATEGORY_SILHOUETTES,
  resolveNewsCategory,
} from '@/components/map/newsIcons';
import type { NewsCategory as LegacyNewsCategory } from '@/types';

export interface NewsCategoryIconProps {
  category: ContractNewsCategory | string;
  size?: number;
  className?: string;
}

/**
 * Renders the canonical filled 24×24 Broadsheet Ink category silhouette.
 * Unknown category slugs fall back cleanly to `other` (`Newspaper`).
 * Uses React `useId()` for cutout masks so multiple `HeartPulse` icons coexist safely.
 */
export function NewsCategoryIcon({
  category,
  size = 14,
  className,
}: NewsCategoryIconProps): React.ReactElement {
  const rawId = useId();
  const resolved = resolveNewsCategory(category);
  const silhouette = NEWS_CATEGORY_SILHOUETTES[resolved];
  const maskId = silhouette.cutoutStroke
    ? `news-icon-mask-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
    : undefined;

  return (
    <svg
      viewBox={silhouette.viewBox}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      {silhouette.cutoutStroke && maskId && (
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="24" height="24" fill="#ffffff" />
            <path
              d={silhouette.cutoutStroke.d}
              fill="none"
              stroke="#000000"
              strokeWidth={silhouette.cutoutStroke.strokeWidth}
              strokeLinecap={silhouette.cutoutStroke.lineCap}
              strokeLinejoin={silhouette.cutoutStroke.lineJoin}
            />
          </mask>
        </defs>
      )}
      <g mask={maskId ? `url(#${maskId})` : undefined}>
        {silhouette.paths.map((p) => (
          <path key={p.d} d={p.d} fillRule={p.fillRule} clipRule={p.fillRule} />
        ))}
      </g>
    </svg>
  );
}

/** Maps legacy mock NewsCategory labels to Contract NewsCategory slugs. */
export function legacyCategoryToNewsCategory(
  category: LegacyNewsCategory
): ContractNewsCategory {
  switch (category) {
    case 'Disaster':
      return 'weather_disaster';
    case 'Infrastructure':
      return 'civic';
    case 'Politics':
      return 'politics';
    case 'Economy':
      return 'economy';
    case 'Crime':
      return 'crime';
    case 'Local':
    case 'All':
    default:
      return 'other';
  }
}
