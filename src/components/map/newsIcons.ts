import type { Map as MapLibreMap } from 'maplibre-gl';
import { NEWS_CATEGORIES, type NewsCategory } from '@/features/news';
import type { Theme } from '@/types';

export type NewsPinPrecision = 'Exact' | 'Upazila' | 'District-wide';

export interface NewsPinPalette {
  readonly rim: string;
  readonly glyph: string;
  readonly alertPip: string;
  readonly clusterFill: string;
  readonly clusterRing: string;
  readonly clusterText: string;
}

export const NEWS_PIN_PALETTE: Record<Theme, NewsPinPalette> = {
  light: {
    rim: '#ffffff',
    glyph: '#ffffff',
    alertPip: '#dc2626',
    clusterFill: '#f8fafc',
    clusterRing: '#1e293b',
    clusterText: '#0f172a',
  },
  dark: {
    rim: '#f1f5f9',
    glyph: '#ffffff',
    alertPip: '#f87171',
    clusterFill: '#161e27',
    clusterRing: '#cbd5e1',
    clusterText: '#f8fafc',
  },
};

export const NEWS_HIGH_SIGNAL_CATEGORIES: readonly NewsCategory[] = [
  'crime',
  'weather_disaster',
] as const;

const HIGH_SIGNAL_CATEGORY_SET = new Set<NewsCategory>(NEWS_HIGH_SIGNAL_CATEGORIES);

/**
 * Direction 3 (Signal Hierarchy) solid high-contrast print-ink pin fills.
 * Drawers, banners, and list badges stay monochrome Broadsheet Ink (`NEWS_CATEGORY_STYLE`).
 */
export const NEWS_CATEGORY_PIN_FILL: Readonly<
  Record<Theme, Readonly<Record<NewsCategory, string>>>
> = {
  light: {
    crime: '#b91c1c',
    weather_disaster: '#b45309',
    politics: '#1e40af',
    civic: '#1e40af',
    transport: '#0e7490',
    economy: '#047857',
    health: '#047857',
    education: '#475569',
    other: '#475569',
  },
  dark: {
    crime: '#dc2626',
    weather_disaster: '#c25e0a',
    politics: '#2563eb',
    civic: '#2563eb',
    transport: '#0d7c96',
    economy: '#04845f',
    health: '#04845f',
    education: '#64748b',
    other: '#64748b',
  },
};

export interface NewsSilhouettePath {
  readonly d: string;
  readonly fillRule?: 'evenodd' | 'nonzero';
}

export interface NewsSilhouetteCutoutStroke {
  readonly d: string;
  readonly strokeWidth: number;
  readonly lineCap: 'round';
  readonly lineJoin: 'round';
}

export interface NewsCategorySilhouette {
  readonly viewBox: '0 0 24 24';
  readonly paths: readonly NewsSilhouettePath[];
  readonly cutoutStroke?: NewsSilhouetteCutoutStroke;
}

/**
 * Canonical 24×24 filled silhouettes matching the approved Broadsheet Ink specimen
 * (`news_icon_specimen.html`). Shared identically by MapLibre Canvas 2D pins and
 * `<NewsCategoryIcon />` React components.
 */
export const NEWS_CATEGORY_SILHOUETTES: Readonly<
  Record<NewsCategory, NewsCategorySilhouette>
> = {
  // Vote — ballot card entering ballot box
  politics: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M8.3 2.8A1.3 1.3 0 0 0 7 4.1v6.2h10V4.1a1.3 1.3 0 0 0-1.3-1.3H8.3zm6 3.1a.9.9 0 0 0-1.27-.02l-2.06 2.02-.86-.86a.9.9 0 1 0-1.28 1.28l1.5 1.5a.9.9 0 0 0 1.28 0l2.7-2.66a.9.9 0 0 0-.01-1.26z',
        fillRule: 'evenodd',
      },
      {
        d: 'M4.2 11.4c-1 0-1.7.8-1.7 1.7v6.4c0 1 .7 1.7 1.7 1.7h15.6c1 0 1.7-.7 1.7-1.7v-6.4c0-.9-.7-1.7-1.7-1.7h-15.6zm2.3 2.3h11a.8.8 0 0 1 0 1.6h-11a.8.8 0 0 1 0-1.6z',
        fillRule: 'evenodd',
      },
    ],
  },
  // Siren — flashing police beacon with radiating rays
  crime: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 2.4a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0v-2a1 1 0 0 1 1-1zM5.6 5.1a1 1 0 0 1 1.4 0l1.4 1.4a1 1 0 1 1-1.4 1.4L5.6 6.5a1 1 0 0 1 0-1.4zm12.8 0a1 1 0 0 1 0 1.4L17 7.9a1 1 0 1 1-1.4-1.4L17 5.1a1 1 0 0 1 1.4 0zM2.6 11.5a1 1 0 0 1 1-1h2a1 1 0 1 1 0 2h-2a1 1 0 0 1-1-1zm15.8-1a1 1 0 1 0 0 2h2a1 1 0 1 0 0-2h-2z',
      },
      {
        d: 'M12 8.2a4.6 4.6 0 0 0-4.6 4.6v4.1h9.2v-4.1A4.6 4.6 0 0 0 12 8.2zm-1.1 2.7a.8.8 0 0 1 .2 1.1 2 2 0 0 0-.3 1.1v1.4a.8.8 0 1 1-1.6 0v-1.4c0-.8.2-1.5.6-2.1a.8.8 0 0 1 1.1-.1z',
      },
      {
        d: 'M5.7 18h12.6a1.2 1.2 0 0 1 1.2 1.2v.6a1.2 1.2 0 0 1-1.2 1.2H5.7a1.2 1.2 0 0 1-1.2-1.2v-.6A1.2 1.2 0 0 1 5.7 18z',
      },
    ],
  },
  // BusFront — transit bus front silhouette
  transport: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M6.5 3.5C5.1 3.5 4 4.6 4 6v10.5c0 1.1.7 2 1.7 2.3V21h2.2v-2h8.2v2h2.2v-2.2c1-.3 1.7-1.2 1.7-2.3V6c0-1.4-1.1-2.5-2.5-2.5h-11zm-.3 3h11.6v5H6.2v-5zm1.5 7.3a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm8.6 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
        fillRule: 'evenodd',
      },
    ],
  },
  // CloudLightning — storm cloud with lightning bolt
  weather_disaster: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M7.2 15.2H6.5A4.2 4.2 0 0 1 6.3 6.8a5.5 5.5 0 0 1 10.6 1.1 3.7 3.7 0 0 1 .6 7.3h-1.8l1.2-2.6H12.7l1.3-3.1-4.8 5.7h-2z',
      },
      {
        d: 'M13.2 11.4L9.2 16.4h3l-1.1 4.8 4.4-5.7h-3l.7-4.1z',
      },
    ],
  },
  // Banknote — paper currency bill
  economy: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M3.2 5.5C2.5 5.5 2 6 2 6.7v10.6c0 .7.5 1.2 1.2 1.2h17.6c.7 0 1.2-.5 1.2-1.2V6.7c0-.7-.5-1.2-1.2-1.2H3.2zM12 8.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6zM5.6 10.7a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm12.8 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z',
        fillRule: 'evenodd',
      },
      {
        d: 'M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3z',
      },
    ],
  },
  // Building2 — municipal city skyline
  civic: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M4.8 3.2c-.7 0-1.3.6-1.3 1.3v14.8H2.2a.8.8 0 0 0 0 1.6h19.6a.8.8 0 0 0 0-1.6h-1.3V10.5c0-.7-.6-1.3-1.3-1.3h-6.2V4.5c0-.7-.6-1.3-1.3-1.3H4.8zm1.1 3h1.8v1.9H5.9V6.2zm3 0h1.8v1.9H8.9V6.2zm-3 3.6h1.8v1.9H5.9V9.8zm3 0h1.8v1.9H8.9V9.8zm-3 3.6h1.8v1.9H5.9v-1.9zm3 0h1.8v1.9H8.9v-1.9zm5.9-1.8h1.8v1.9h-1.8v-1.9zm0 3.4h1.8v1.9h-1.8V15zM7.1 17h2.4v2.3H7.1V17z',
        fillRule: 'evenodd',
      },
    ],
  },
  // HeartPulse — heart silhouette with transparent ECG pulse cutout
  health: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M12 20.6C7 16.9 3.2 13.7 3.2 9.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.8 2.1c0 4.3-3.8 7.5-8.8 11.2z',
      },
    ],
    cutoutStroke: {
      d: 'M3 12.2h4.2l1.6-3.2 2.2 6.4 2.1-4.8 1.3 1.6H21',
      strokeWidth: 2,
      lineCap: 'round',
      lineJoin: 'round',
    },
  },
  // GraduationCap — mortarboard cap
  education: {
    viewBox: '0 0 24 24',
    paths: [
      { d: 'M12 4L2 9.2l10 5.2 8.2-4.3v5.4H22V9.2L12 4z' },
      { d: 'M6.2 12.7v4.1c0 1.6 2.6 3.1 5.8 3.1s5.8-1.5 5.8-3.1v-4.1L12 15.8l-5.8-3.1z' },
    ],
  },
  // Newspaper — folded broadsheet dispatch
  other: {
    viewBox: '0 0 24 24',
    paths: [
      {
        d: 'M4.5 4.5C3.7 4.5 3 5.2 3 6v12.2C3 19.5 4 20.5 5.3 20.5h13.4c1.3 0 2.3-1 2.3-2.3V8.5h-3V6c0-.8-.7-1.5-1.5-1.5h-12zm1.8 3h8.4v3.4H6.3V7.5zm0 5.1h4.6v1.8H6.3v-1.8zm0 3.2h8.4v1.8H6.3v-1.8zm11.7-5.3h1.2v7.6c0 .4-.3.6-.6.6s-.6-.2-.6-.6v-7.6z',
        fillRule: 'evenodd',
      },
    ],
  },
};

export function resolveNewsCategory(category: string | null | undefined): NewsCategory {
  if (category && Object.prototype.hasOwnProperty.call(NEWS_CATEGORY_SILHOUETTES, category)) {
    return category as NewsCategory;
  }
  return 'other';
}

export function getNewsPinImageId(
  precision: NewsPinPrecision,
  category: NewsCategory,
  theme: Theme
): string {
  const prefix =
    precision === 'Exact'
      ? 'exact'
      : precision === 'District-wide'
        ? 'district'
        : 'upazila';
  return `news-pin-${prefix}-${category}-${theme}`;
}

export function getNewsAlertPipImageId(theme: Theme): string {
  return `news-alert-pip-${theme}`;
}

export function getNewsDcOfficeImageId(theme: Theme): string {
  return `news-dc-office-${theme}`;
}

export function getNewsOrbitBadgeImageId(theme: Theme): string {
  return `news-orbit-badge-${theme}`;
}

export function getNewsStreetStackImageId(
  category: NewsCategory,
  theme: Theme
): string {
  return `news-street-stack-${category}-${theme}`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGlyphCanvas(
  silhouette: NewsCategorySilhouette,
  color: string,
  size: number
): HTMLCanvasElement | null {
  const glyphCanvas = document.createElement('canvas');
  glyphCanvas.width = size;
  glyphCanvas.height = size;
  const gctx = glyphCanvas.getContext('2d');
  if (!gctx) return null;

  gctx.clearRect(0, 0, size, size);
  gctx.save();
  const scale = size / 24;
  gctx.scale(scale, scale);
  gctx.fillStyle = color;
  for (const p of silhouette.paths) {
    gctx.fill(new Path2D(p.d), p.fillRule ?? 'nonzero');
  }
  if (silhouette.cutoutStroke) {
    gctx.globalCompositeOperation = 'destination-out';
    gctx.lineWidth = silhouette.cutoutStroke.strokeWidth;
    gctx.lineCap = silhouette.cutoutStroke.lineCap;
    gctx.lineJoin = silhouette.cutoutStroke.lineJoin;
    gctx.stroke(new Path2D(silhouette.cutoutStroke.d));
  }
  gctx.restore();
  return glyphCanvas;
}

const TEARDROP_CANVAS_W = 88; // 44×50 CSS px at pixelRatio: 2
const TEARDROP_CANVAS_H = 100;
const SQUIRCLE_CANVAS_SIZE = 88; // 44×44 CSS px at pixelRatio: 2
const DISTRICT_CANVAS_SIZE = 92; // 46×46 CSS px at pixelRatio: 2
const DC_OFFICE_CANVAS_SIZE = 88; // 44×44 CSS px at pixelRatio: 2
const STREET_STACK_CANVAS_SIZE = 88; // 44×44 CSS px at pixelRatio: 2
const ORBIT_BADGE_CANVAS_W = 48; // 24×15 CSS px at pixelRatio: 2
const ORBIT_BADGE_CANVAS_H = 30;
const PIP_CANVAS_SIZE = 28; // 14×14 CSS px at pixelRatio: 2

function drawTeardropPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  headCy: number,
  r: number,
  tipY: number
): void {
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.bezierCurveTo(
    cx - r * 0.42,
    headCy + r * 1.15,
    cx - r,
    headCy + r * 0.55,
    cx - r,
    headCy
  );
  ctx.arc(cx, headCy, r, Math.PI, 0, false);
  ctx.bezierCurveTo(
    cx + r,
    headCy + r * 0.55,
    cx + r * 0.42,
    headCy + r * 1.15,
    cx,
    tipY
  );
  ctx.closePath();
}

function drawExactTeardropPin(
  category: NewsCategory,
  theme: Theme
): ImageData | null {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = TEARDROP_CANVAS_W;
  canvas.height = TEARDROP_CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = NEWS_PIN_PALETTE[theme];
  const fillColor = NEWS_CATEGORY_PIN_FILL[theme][category];
  const isHighSignal = HIGH_SIGNAL_CATEGORY_SET.has(category);
  const cx = 44;
  const headCy = 42;
  const r = 27;
  const tipY = 81;

  ctx.clearRect(0, 0, TEARDROP_CANVAS_W, TEARDROP_CANVAS_H);

  // Subtle outer signal halo for high-signal beats (crime, weather_disaster)
  if (isHighSignal) {
    ctx.save();
    ctx.globalAlpha = theme === 'dark' ? 0.3 : 0.24;
    ctx.beginPath();
    ctx.arc(cx, headCy, 35, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.restore();
  }

  // Solid high-contrast body with elevation shadow
  ctx.save();
  ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  drawTeardropPath(ctx, cx, headCy, r, tipY);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();

  // Crisp outer rim
  drawTeardropPath(ctx, cx, headCy, r, tipY);
  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Centered pure-white glyph (offscreen composited so HeartPulse cutout stays transparent)
  const glyphSize = 33;
  const glyphCanvas = drawGlyphCanvas(
    NEWS_CATEGORY_SILHOUETTES[category],
    palette.glyph,
    glyphSize
  );
  if (glyphCanvas) {
    ctx.drawImage(glyphCanvas, cx - glyphSize / 2, headCy - glyphSize / 2);
  }

  return ctx.getImageData(0, 0, TEARDROP_CANVAS_W, TEARDROP_CANVAS_H);
}

function drawUpazilaSquirclePin(
  category: NewsCategory,
  theme: Theme
): ImageData | null {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = SQUIRCLE_CANVAS_SIZE;
  canvas.height = SQUIRCLE_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = NEWS_PIN_PALETTE[theme];
  const fillColor = NEWS_CATEGORY_PIN_FILL[theme][category];
  const isHighSignal = HIGH_SIGNAL_CATEGORY_SET.has(category);
  const x = 17;
  const y = 17;
  const size = 54;
  const radius = 14.5;

  ctx.clearRect(0, 0, SQUIRCLE_CANVAS_SIZE, SQUIRCLE_CANVAS_SIZE);

  // Subtle outer signal halo for high-signal beats
  if (isHighSignal) {
    ctx.save();
    ctx.globalAlpha = theme === 'dark' ? 0.3 : 0.24;
    drawRoundedRectPath(ctx, 10, 10, 68, 68, 20);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.restore();
  }

  // Solid high-contrast body with elevation shadow
  ctx.save();
  ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  drawRoundedRectPath(ctx, x, y, size, size, radius);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();

  // Crisp outer rim
  drawRoundedRectPath(ctx, x, y, size, size, radius);
  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Centered pure-white glyph
  const glyphSize = 34;
  const glyphCanvas = drawGlyphCanvas(
    NEWS_CATEGORY_SILHOUETTES[category],
    palette.glyph,
    glyphSize
  );
  if (glyphCanvas) {
    ctx.drawImage(glyphCanvas, 44 - glyphSize / 2, 44 - glyphSize / 2);
  }

  return ctx.getImageData(0, 0, SQUIRCLE_CANVAS_SIZE, SQUIRCLE_CANVAS_SIZE);
}

function drawDistrictDiamondPin(
  category: NewsCategory,
  theme: Theme
): ImageData | null {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = DISTRICT_CANVAS_SIZE;
  canvas.height = DISTRICT_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = NEWS_PIN_PALETTE[theme];
  const fillColor = NEWS_CATEGORY_PIN_FILL[theme][category];
  const isHighSignal = HIGH_SIGNAL_CATEGORY_SET.has(category);
  const center = DISTRICT_CANVAS_SIZE / 2;
  const side = 44;
  const rx = 8.5;

  ctx.clearRect(0, 0, DISTRICT_CANVAS_SIZE, DISTRICT_CANVAS_SIZE);

  // Subtle outer signal halo for high-signal beats
  if (isHighSignal) {
    ctx.save();
    ctx.globalAlpha = theme === 'dark' ? 0.3 : 0.24;
    ctx.translate(center, center);
    ctx.rotate(Math.PI / 4);
    drawRoundedRectPath(ctx, -28, -28, 56, 56, 12);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.restore();
  }

  // Solid high-contrast body with elevation shadow
  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(Math.PI / 4);
  ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  drawRoundedRectPath(ctx, -side / 2, -side / 2, side, side, rx);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();

  // Crisp outer rim
  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(Math.PI / 4);
  drawRoundedRectPath(ctx, -side / 2, -side / 2, side, side, rx);
  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // Centered pure-white glyph
  const glyphSize = 29;
  const glyphCanvas = drawGlyphCanvas(
    NEWS_CATEGORY_SILHOUETTES[category],
    palette.glyph,
    glyphSize
  );
  if (glyphCanvas) {
    ctx.drawImage(glyphCanvas, center - glyphSize / 2, center - glyphSize / 2);
  }

  return ctx.getImageData(0, 0, DISTRICT_CANVAS_SIZE, DISTRICT_CANVAS_SIZE);
}

function drawDcOfficeCrest(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = DC_OFFICE_CANVAS_SIZE;
  canvas.height = DC_OFFICE_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = NEWS_PIN_PALETTE[theme];
  const bodyColor = '#172026';
  const frameColor = theme === 'dark' ? '#c9a875' : '#8d7a5e';
  const glyphColor = theme === 'dark' ? '#f4f1ea' : '#ffffff';

  ctx.clearRect(0, 0, DC_OFFICE_CANVAS_SIZE, DC_OFFICE_CANVAS_SIZE);

  // Rounded Broadsheet Ink crest with elevation shadow
  ctx.save();
  ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  drawRoundedRectPath(ctx, 16, 16, 56, 56, 12);
  ctx.fillStyle = bodyColor;
  ctx.fill();
  ctx.restore();

  // Crisp outer rim
  drawRoundedRectPath(ctx, 16, 16, 56, 56, 12);
  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Warm collectorate inner hairline frame
  drawRoundedRectPath(ctx, 21.5, 21.5, 45, 45, 8);
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Centered 4-pillar pediment collectorate silhouette
  ctx.fillStyle = glyphColor;
  ctx.beginPath();
  ctx.moveTo(44, 29);
  ctx.lineTo(59.5, 38);
  ctx.lineTo(28.5, 38);
  ctx.closePath();
  ctx.fill();

  ctx.fillRect(28, 38, 32, 3);
  for (const colX of [30, 38, 46, 54]) {
    ctx.fillRect(colX, 41, 4, 12);
  }
  ctx.fillRect(28, 53, 32, 2.5);
  ctx.fillRect(26, 55.5, 36, 3);

  return ctx.getImageData(0, 0, DC_OFFICE_CANVAS_SIZE, DC_OFFICE_CANVAS_SIZE);
}

function drawOrbitBadgePill(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = ORBIT_BADGE_CANVAS_W;
  canvas.height = ORBIT_BADGE_CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const pillFill = theme === 'dark' ? '#f4f1ea' : '#172026';
  const rimColor = theme === 'dark' ? '#161e27' : '#ffffff';

  ctx.clearRect(0, 0, ORBIT_BADGE_CANVAS_W, ORBIT_BADGE_CANVAS_H);
  drawRoundedRectPath(ctx, 4, 3, 40, 24, 12);
  ctx.fillStyle = pillFill;
  ctx.fill();
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  return ctx.getImageData(0, 0, ORBIT_BADGE_CANVAS_W, ORBIT_BADGE_CANVAS_H);
}

function drawStreetStackPin(category: NewsCategory, theme: Theme): ImageData | null {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = STREET_STACK_CANVAS_SIZE;
  canvas.height = STREET_STACK_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = NEWS_PIN_PALETTE[theme];
  const fillColor = NEWS_CATEGORY_PIN_FILL[theme][category];
  const peekFill = theme === 'dark' ? '#334155' : '#475569';
  const center = STREET_STACK_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, STREET_STACK_CANVAS_SIZE, STREET_STACK_CANVAS_SIZE);

  // Two subtle tucked neutral-ink discs behind main badge so stacks read unmistakably
  for (const offsetX of [-14, 14]) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(center + offsetX, center - 6, 22, 0, Math.PI * 2);
    ctx.fillStyle = peekFill;
    ctx.fill();
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();
  }

  // Centered 60px canvas (30px logical) main circular ink badge with elevation shadow
  ctx.save();
  ctx.shadowColor = theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  ctx.arc(center, center, 30, 0, Math.PI * 2);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(center, center, 30, 0, Math.PI * 2);
  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Centered pure-white 32px silhouette
  const glyphSize = 32;
  const glyphCanvas = drawGlyphCanvas(
    NEWS_CATEGORY_SILHOUETTES[category],
    palette.glyph,
    glyphSize
  );
  if (glyphCanvas) {
    ctx.drawImage(glyphCanvas, center - glyphSize / 2, center - glyphSize / 2);
  }

  return ctx.getImageData(0, 0, STREET_STACK_CANVAS_SIZE, STREET_STACK_CANVAS_SIZE);
}

function drawAlertPip(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = PIP_CANVAS_SIZE;
  canvas.height = PIP_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = NEWS_PIN_PALETTE[theme];
  const center = PIP_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, PIP_CANVAS_SIZE, PIP_CANVAS_SIZE);
  ctx.beginPath();
  ctx.arc(center, center, 10.5, 0, Math.PI * 2);
  ctx.fillStyle = palette.rim;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(center, center, 7, 0, Math.PI * 2);
  ctx.fillStyle = palette.alertPip;
  ctx.fill();

  return ctx.getImageData(0, 0, PIP_CANVAS_SIZE, PIP_CANVAS_SIZE);
}

/**
 * Idempotently registers Direction 3 Signal Hierarchy News composite pin icons
 * (Exact teardrop, Upazila squircle, District-wide diamond — solid high-contrast print
 * inks with pure-white glyphs and soft halos on high-signal beats — plus DC Office
 * collectorate crest, orbit count badge pill, and travel-alert pip) for the given theme.
 * Safe no-op in Node/SSR environments without `document` or `Path2D`.
 */
export function registerNewsMapIcons(map: MapLibreMap, theme: Theme): void {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return;

  for (const precision of ['Exact', 'Upazila', 'District-wide'] as const) {
    for (const category of NEWS_CATEGORIES) {
      const id = getNewsPinImageId(precision, category, theme);
      if (map.hasImage(id)) continue;
      const data =
        precision === 'Exact'
          ? drawExactTeardropPin(category, theme)
          : precision === 'District-wide'
            ? drawDistrictDiamondPin(category, theme)
            : drawUpazilaSquirclePin(category, theme);
      if (!data) continue;
      try {
        map.addImage(id, data, { pixelRatio: 2 });
      } catch {
        // Ignore concurrent registration
      }
    }
  }

  const dcOfficeId = getNewsDcOfficeImageId(theme);
  if (!map.hasImage(dcOfficeId)) {
    const data = drawDcOfficeCrest(theme);
    if (data) {
      try {
        map.addImage(dcOfficeId, data, { pixelRatio: 2 });
      } catch {
        // Ignore concurrent registration
      }
    }
  }

  const orbitBadgeId = getNewsOrbitBadgeImageId(theme);
  if (!map.hasImage(orbitBadgeId)) {
    const data = drawOrbitBadgePill(theme);
    if (data) {
      try {
        map.addImage(orbitBadgeId, data, { pixelRatio: 2 });
      } catch {
        // Ignore concurrent registration
      }
    }
  }

  for (const category of NEWS_CATEGORIES) {
    const stackId = getNewsStreetStackImageId(category, theme);
    if (map.hasImage(stackId)) continue;
    const data = drawStreetStackPin(category, theme);
    if (!data) continue;
    try {
      map.addImage(stackId, data, { pixelRatio: 2 });
    } catch {
      // Ignore concurrent registration
    }
  }

  const pipId = getNewsAlertPipImageId(theme);
  if (!map.hasImage(pipId)) {
    const data = drawAlertPip(theme);
    if (data) {
      try {
        map.addImage(pipId, data, { pixelRatio: 2 });
      } catch {
        // Ignore concurrent registration
      }
    }
  }
}
