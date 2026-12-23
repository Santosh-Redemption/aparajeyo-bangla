'use client';

import React from 'react';

interface DivisionArtTheme {
  skyTop: string;
  skyBottom: string;
  hillBack: string;
  hillFront: string;
  accent: string;
  water: string;
}

const DIVISION_THEMES: Record<string, DivisionArtTheme> = {
  dhaka: {
    skyTop: '#C4B5FD',
    skyBottom: '#E0F2FE',
    hillBack: '#93C5FD',
    hillFront: '#D9F93D',
    accent: '#FB7185',
    water: '#60A5FA',
  },
  chattogram: {
    skyTop: '#BAE6FD',
    skyBottom: '#FEF08A',
    hillBack: '#6EE7B7',
    hillFront: '#86EFAC',
    accent: '#F472B6',
    water: '#38BDF8',
  },
  sylhet: {
    skyTop: '#A7F3D0',
    skyBottom: '#ECFCCB',
    hillBack: '#4ADE80',
    hillFront: '#D9F93D',
    accent: '#FACC15',
    water: '#67E8F9',
  },
  khulna: {
    skyTop: '#99F6E4',
    skyBottom: '#E0F2FE',
    hillBack: '#34D399',
    hillFront: '#A3E635',
    accent: '#FDBA74',
    water: '#38BDF8',
  },
  rajshahi: {
    skyTop: '#FDE68A',
    skyBottom: '#FCE7F3',
    hillBack: '#FDBA74',
    hillFront: '#D9F93D',
    accent: '#A78BFA',
    water: '#93C5FD',
  },
  rangpur: {
    skyTop: '#DDD6FE',
    skyBottom: '#FEF3C7',
    hillBack: '#86EFAC',
    hillFront: '#BEF264',
    accent: '#FB923C',
    water: '#7DD3FC',
  },
  barishal: {
    skyTop: '#BAE6FD',
    skyBottom: '#DCFCE7',
    hillBack: '#7DD3FC',
    hillFront: '#86EFAC',
    accent: '#FDE047',
    water: '#38BDF8',
  },
  mymensingh: {
    skyTop: '#C7D2FE',
    skyBottom: '#ECFDF5',
    hillBack: '#6EE7B7',
    hillFront: '#D9F93D',
    accent: '#F9A8D4',
    water: '#60A5FA',
  },
};

const DEFAULT_THEME = DIVISION_THEMES.dhaka;

/**
 * Pastel-pop neo-brutalist SVG header artwork with crisp 2px ink linework,
 * customized per Bangladesh division (inspired by illustrated collector cards).
 */
export function DistrictBannerArt({
  division,
  isDark,
}: {
  division: string;
  isDark: boolean;
}) {
  const key = division.trim().toLowerCase();
  const palette = DIVISION_THEMES[key] ?? DEFAULT_THEME;
  const ink = '#111827';
  const uid = key || 'bd';

  return (
    <svg
      viewBox="0 0 400 116"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className="h-full w-full block"
      style={{ filter: isDark ? 'brightness(0.88) contrast(1.06)' : undefined }}
    >
      <defs>
        <linearGradient id={`banner-sky-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.skyTop} />
          <stop offset="100%" stopColor={palette.skyBottom} />
        </linearGradient>
      </defs>

      {/* Pastel sky canvas */}
      <rect width="400" height="116" fill={`url(#banner-sky-${uid})`} />

      {/* Playful rainbow ribbon sweep */}
      <path
        d="M -10 74 Q 72 10 156 54 T 326 36 T 420 62"
        fill="none"
        stroke={palette.accent}
        strokeWidth="13"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path
        d="M -10 74 Q 72 10 156 54 T 326 36 T 420 62"
        fill="none"
        stroke="#FEF08A"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path
        d="M -10 67.5 Q 72 3.5 156 47.5 T 326 29.5 T 420 55.5"
        fill="none"
        stroke={ink}
        strokeWidth="2"
      />
      <path
        d="M -10 80.5 Q 72 16.5 156 60.5 T 326 42.5 T 420 68.5"
        fill="none"
        stroke={ink}
        strokeWidth="2"
      />

      {/* Fluffy comic cloud */}
      <path
        d="M 48 36 C 48 27 59 23 66 28 C 71 21 86 22 88 31 C 96 31 99 41 91 44 L 51 44 C 44 44 43 37 48 36 Z"
        fill="#FFFFFF"
        stroke={ink}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />

      {/* Sun / orb */}
      <circle cx="318" cy="30" r="14" fill="#FEF08A" stroke={ink} strokeWidth="2.2" />

      {/* Rolling back hill */}
      <path
        d="M -10 116 L -10 74 Q 82 40 184 72 T 410 64 L 410 116 Z"
        fill={palette.hillBack}
        stroke={ink}
        strokeWidth="2.2"
      />

      {/* Foreground vivid hill + river strip */}
      <path
        d="M -10 116 L -10 86 Q 112 62 224 90 T 410 82 L 410 116 Z"
        fill={palette.hillFront}
        stroke={ink}
        strokeWidth="2.2"
      />

      {/* Stylized Bangladesh river wave line */}
      <path
        d="M 164 102 Q 204 92 246 102 T 330 100"
        fill="none"
        stroke={palette.water}
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 164 102 Q 204 92 246 102 T 330 100"
        fill="none"
        stroke={ink}
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Hand-drawn sparkle accents */}
      <g stroke={ink} strokeWidth="2" strokeLinecap="round">
        <path d="M 134 20 L 134 30 M 129 25 L 139 25" />
        <path d="M 264 50 L 264 58 M 260 54 L 268 54" />
      </g>

      {/* Tiny illustrated flower / boat accent */}
      <circle cx="294" cy="86" r="4.5" fill="#FFFFFF" stroke={ink} strokeWidth="1.8" />
      <circle cx="294" cy="86" r="1.8" fill="#FACC15" />
    </svg>
  );
}
