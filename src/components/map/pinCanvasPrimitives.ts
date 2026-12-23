import type { Theme } from '@/types';

export interface PinSilhouettePath {
  readonly d: string;
  readonly fillRule?: 'evenodd' | 'nonzero';
}

export interface PinSilhouette {
  readonly viewBox: '0 0 24 24';
  readonly paths: readonly PinSilhouettePath[];
}

export type Direction3PinShape = 'Exact' | 'District-wide' | 'National';

const TEARDROP_CANVAS_W = 88; // 44×50 CSS px at pixelRatio: 2
const TEARDROP_CANVAS_H = 100;
const SQUIRCLE_CANVAS_SIZE = 88; // 44×44 CSS px at pixelRatio: 2
const NATIONAL_CANVAS_SIZE = 92; // 46×46 CSS px at pixelRatio: 2
const STREET_STACK_CANVAS_SIZE = 88; // 44×44 CSS px at pixelRatio: 2
const COUNT_PILL_CANVAS_W = 48; // 24×15 CSS px at pixelRatio: 2
const COUNT_PILL_CANVAS_H = 30;
const VIDEO_PIP_CANVAS_SIZE = 28; // 14×14 CSS px at pixelRatio: 2
const SEVERITY_PIP_CANVAS_SIZE = 30; // 15×15 CSS px at pixelRatio: 2
const CLUSTER_ALERT_PIP_CANVAS_SIZE = 24; // 12×12 CSS px at pixelRatio: 2

function hasCanvasSupport(): boolean {
  return typeof document !== 'undefined' && typeof Path2D !== 'undefined';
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

function drawGlyphCanvas(
  silhouette: PinSilhouette,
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
  gctx.restore();
  return glyphCanvas;
}

/**
 * Draws a Direction 3 solid print-ink pin sprite at `pixelRatio: 2`.
 * - `'Exact'`: teardrop (`88×100`)
 * - `'District-wide'`: rounded squircle (`88×88`)
 * - `'National'`: rotated diamond crest (`92×92`)
 */
export function drawDirection3Pin(opts: {
  shape: Direction3PinShape;
  fill: string;
  rim: string;
  silhouette: PinSilhouette;
  theme: Theme;
  halo?: boolean;
}): ImageData | null {
  if (!hasCanvasSupport()) return null;

  const { shape, fill, rim, silhouette, theme, halo = false } = opts;
  const shadowColor =
    theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  const haloAlpha = theme === 'dark' ? 0.3 : 0.24;

  if (shape === 'Exact') {
    const canvas = document.createElement('canvas');
    canvas.width = TEARDROP_CANVAS_W;
    canvas.height = TEARDROP_CANVAS_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const cx = 44;
    const headCy = 42;
    const r = 27;
    const tipY = 81;

    ctx.clearRect(0, 0, TEARDROP_CANVAS_W, TEARDROP_CANVAS_H);

    if (halo) {
      ctx.save();
      ctx.globalAlpha = haloAlpha;
      ctx.beginPath();
      ctx.arc(cx, headCy, 35, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = 6;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
    drawTeardropPath(ctx, cx, headCy, r, tipY);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();

    drawTeardropPath(ctx, cx, headCy, r, tipY);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    const glyphSize = 33;
    const glyphCanvas = drawGlyphCanvas(silhouette, '#ffffff', glyphSize);
    if (glyphCanvas) {
      ctx.drawImage(glyphCanvas, cx - glyphSize / 2, headCy - glyphSize / 2);
    }

    return ctx.getImageData(0, 0, TEARDROP_CANVAS_W, TEARDROP_CANVAS_H);
  }

  if (shape === 'District-wide') {
    const canvas = document.createElement('canvas');
    canvas.width = SQUIRCLE_CANVAS_SIZE;
    canvas.height = SQUIRCLE_CANVAS_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, SQUIRCLE_CANVAS_SIZE, SQUIRCLE_CANVAS_SIZE);

    if (halo) {
      ctx.save();
      ctx.globalAlpha = haloAlpha;
      drawRoundedRectPath(ctx, 10, 10, 68, 68, 20);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = shadowColor;
    ctx.shadowBlur = 6;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
    drawRoundedRectPath(ctx, 17, 17, 54, 54, 14.5);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();

    drawRoundedRectPath(ctx, 17, 17, 54, 54, 14.5);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 4;
    ctx.stroke();

    const glyphSize = 34;
    const glyphCanvas = drawGlyphCanvas(silhouette, '#ffffff', glyphSize);
    if (glyphCanvas) {
      ctx.drawImage(glyphCanvas, 44 - glyphSize / 2, 44 - glyphSize / 2);
    }

    return ctx.getImageData(0, 0, SQUIRCLE_CANVAS_SIZE, SQUIRCLE_CANVAS_SIZE);
  }

  // National rotated diamond crest
  const canvas = document.createElement('canvas');
  canvas.width = NATIONAL_CANVAS_SIZE;
  canvas.height = NATIONAL_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const center = NATIONAL_CANVAS_SIZE / 2;
  const side = 44;
  const rx = 8.5;

  ctx.clearRect(0, 0, NATIONAL_CANVAS_SIZE, NATIONAL_CANVAS_SIZE);

  if (halo) {
    ctx.save();
    ctx.globalAlpha = haloAlpha;
    ctx.translate(center, center);
    ctx.rotate(Math.PI / 4);
    drawRoundedRectPath(ctx, -28, -28, 56, 56, 12);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(Math.PI / 4);
  ctx.shadowColor = shadowColor;
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  drawRoundedRectPath(ctx, -side / 2, -side / 2, side, side, rx);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(center, center);
  ctx.rotate(Math.PI / 4);
  drawRoundedRectPath(ctx, -side / 2, -side / 2, side, side, rx);
  ctx.strokeStyle = rim;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  const glyphSize = 29;
  const glyphCanvas = drawGlyphCanvas(silhouette, '#ffffff', glyphSize);
  if (glyphCanvas) {
    ctx.drawImage(glyphCanvas, center - glyphSize / 2, center - glyphSize / 2);
  }

  return ctx.getImageData(0, 0, NATIONAL_CANVAS_SIZE, NATIONAL_CANVAS_SIZE);
}

/**
 * Draws a resting co-located street stack sprite (`88×88` at `pixelRatio: 2`)
 * with two tucked shoulder peek discs behind the lead circular badge.
 */
export function drawDirection3StreetStack(opts: {
  fill: string;
  rim: string;
  silhouette: PinSilhouette;
  theme: Theme;
}): ImageData | null {
  if (!hasCanvasSupport()) return null;

  const { fill, rim, silhouette, theme } = opts;
  const canvas = document.createElement('canvas');
  canvas.width = STREET_STACK_CANVAS_SIZE;
  canvas.height = STREET_STACK_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const peekFill = theme === 'dark' ? '#334155' : '#475569';
  const center = STREET_STACK_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, STREET_STACK_CANVAS_SIZE, STREET_STACK_CANVAS_SIZE);

  for (const offsetX of [-14, 14]) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(center + offsetX, center - 6, 22, 0, Math.PI * 2);
    ctx.fillStyle = peekFill;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor =
    theme === 'dark' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;
  ctx.beginPath();
  ctx.arc(center, center, 30, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(center, center, 30, 0, Math.PI * 2);
  ctx.strokeStyle = rim;
  ctx.lineWidth = 4.5;
  ctx.stroke();

  const glyphSize = 32;
  const glyphCanvas = drawGlyphCanvas(silhouette, '#ffffff', glyphSize);
  if (glyphCanvas) {
    ctx.drawImage(glyphCanvas, center - glyphSize / 2, center - glyphSize / 2);
  }

  return ctx.getImageData(0, 0, STREET_STACK_CANVAS_SIZE, STREET_STACK_CANVAS_SIZE);
}

/**
 * Draws the Broadsheet Ink count pill background (`48×30` at `pixelRatio: 2`).
 */
export function drawDirection3CountPill(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = COUNT_PILL_CANVAS_W;
  canvas.height = COUNT_PILL_CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const pillFill = theme === 'dark' ? '#f4f1ea' : '#172026';
  const rimColor = theme === 'dark' ? '#161e27' : '#ffffff';

  ctx.clearRect(0, 0, COUNT_PILL_CANVAS_W, COUNT_PILL_CANVAS_H);
  drawRoundedRectPath(ctx, 4, 3, 40, 24, 12);
  ctx.fillStyle = pillFill;
  ctx.fill();
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  return ctx.getImageData(0, 0, COUNT_PILL_CANVAS_W, COUNT_PILL_CANVAS_H);
}

/**
 * Draws the compact Broadsheet Ink video play pip (`28×28` at `pixelRatio: 2`).
 */
export function drawDirection3VideoPip(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = VIDEO_PIP_CANVAS_SIZE;
  canvas.height = VIDEO_PIP_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const bg = theme === 'dark' ? '#f4f1ea' : '#172026';
  const fg = theme === 'dark' ? '#172026' : '#f4f1ea';
  const rim = theme === 'dark' ? '#161e27' : '#ffffff';
  const center = VIDEO_PIP_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, VIDEO_PIP_CANVAS_SIZE, VIDEO_PIP_CANVAS_SIZE);
  ctx.beginPath();
  ctx.arc(center, center, 11, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Centered play triangle slightly shifted right for optical balance
  ctx.beginPath();
  ctx.moveTo(center - 3.2, center - 4.8);
  ctx.lineTo(center + 5.2, center);
  ctx.lineTo(center - 3.2, center + 4.8);
  ctx.closePath();
  ctx.fillStyle = fg;
  ctx.fill();

  return ctx.getImageData(0, 0, VIDEO_PIP_CANVAS_SIZE, VIDEO_PIP_CANVAS_SIZE);
}

/**
 * Draws a non-color CAP severity pip (`30×30` at `pixelRatio: 2`) with `'!'`, `'▲'`, or `'i'`.
 */
export function drawDirection3SeverityPip(
  glyph: '!' | '▲' | 'i',
  fill: string,
  rim: string
): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = SEVERITY_PIP_CANVAS_SIZE;
  canvas.height = SEVERITY_PIP_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const center = SEVERITY_PIP_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, SEVERITY_PIP_CANVAS_SIZE, SEVERITY_PIP_CANVAS_SIZE);
  ctx.beginPath();
  ctx.arc(center, center, 11.5, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font =
    glyph === '▲'
      ? '900 13px Inter, ui-sans-serif, system-ui, sans-serif'
      : '900 16px Inter, ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, center, glyph === '▲' ? center - 0.5 : center + 0.5);

  return ctx.getImageData(0, 0, SEVERITY_PIP_CANVAS_SIZE, SEVERITY_PIP_CANVAS_SIZE);
}

/**
 * Draws the high-severity red indicator pip for frosted Alert clusters (`24×24` at `pixelRatio: 2`).
 */
export function drawDirection3ClusterAlertPip(theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = CLUSTER_ALERT_PIP_CANVAS_SIZE;
  canvas.height = CLUSTER_ALERT_PIP_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rim = theme === 'dark' ? '#f1f5f9' : '#ffffff';
  const dot = theme === 'dark' ? '#f87171' : '#dc2626';
  const center = CLUSTER_ALERT_PIP_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, CLUSTER_ALERT_PIP_CANVAS_SIZE, CLUSTER_ALERT_PIP_CANVAS_SIZE);
  ctx.beginPath();
  ctx.arc(center, center, 9, 0, Math.PI * 2);
  ctx.fillStyle = rim;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(center, center, 6, 0, Math.PI * 2);
  ctx.fillStyle = dot;
  ctx.fill();

  return ctx.getImageData(0, 0, CLUSTER_ALERT_PIP_CANVAS_SIZE, CLUSTER_ALERT_PIP_CANVAS_SIZE);
}
