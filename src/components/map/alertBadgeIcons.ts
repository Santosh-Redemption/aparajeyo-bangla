import type { Map as MapLibreMap } from 'maplibre-gl';
import { MAP_TOKENS } from '@/styles/mapTokens';
import type { SeverityLevel, Theme } from '@/types';

const BADGE_CANVAS_SIZE = 48; // Rendered at pixelRatio: 2 → 24×24 CSS px

export function getAlertBadgeImageId(severity: SeverityLevel, theme: Theme): string {
  return `alert-badge-${severity.toLowerCase()}-${theme}`;
}

function drawBadgeCanvas(severity: SeverityLevel, theme: Theme): ImageData | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = BADGE_CANVAS_SIZE;
  canvas.height = BADGE_CANVAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const tokens = MAP_TOKENS[theme];
  const fillColor =
    severity === 'Critical'
      ? tokens.alertCritical
      : severity === 'High'
        ? tokens.alertHigh
        : tokens.alertAdvisory;
  const borderColor = theme === 'dark' ? '#0f172a' : '#ffffff';
  const glyphColor = theme === 'dark' ? '#0f172a' : '#ffffff';

  const cx = BADGE_CANVAS_SIZE / 2;
  const cy = BADGE_CANVAS_SIZE / 2;

  ctx.clearRect(0, 0, BADGE_CANVAS_SIZE, BADGE_CANVAS_SIZE);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Distinct geometric silhouette per severity so greyscale & colour-blind users
  // distinguish Critical (circle + !), High (diamond + ▲), Advisory (rounded square + i).
  ctx.beginPath();
  if (severity === 'Critical') {
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
  } else if (severity === 'High') {
    ctx.moveTo(cx, 4);
    ctx.lineTo(44, cy);
    ctx.lineTo(cx, 44);
    ctx.lineTo(4, cy);
    ctx.closePath();
  } else {
    const r = 7;
    const x = 6;
    const y = 6;
    const w = 36;
    const h = 36;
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

  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  // Draw crisp geometric glyph (! / ▲ / i) — never relies on external font PBF coverage.
  ctx.fillStyle = glyphColor;
  if (severity === 'Critical') {
    // Bold exclamation bar + dot
    ctx.fillRect(cx - 2.6, 13, 5.2, 14);
    ctx.beginPath();
    ctx.arc(cx, 33, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (severity === 'High') {
    // Crisp solid triangle ▲
    ctx.beginPath();
    ctx.moveTo(cx, 13);
    ctx.lineTo(cx + 9.5, 31);
    ctx.lineTo(cx - 9.5, 31);
    ctx.closePath();
    ctx.fill();
  } else {
    // Crisp info glyph i (dot + vertical stem)
    ctx.beginPath();
    ctx.arc(cx, 15.5, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 2.4, 21, 4.8, 13);
  }

  return ctx.getImageData(0, 0, BADGE_CANVAS_SIZE, BADGE_CANVAS_SIZE);
}

/**
 * Idempotently registers Map UI v2 alert severity badge icons for the given theme.
 * Safe to invoke on `style.load`, `idle`, and after theme switches.
 */
export function registerAlertBadgeIcons(map: MapLibreMap, theme: Theme): void {
  const severities: readonly SeverityLevel[] = ['Critical', 'High', 'Advisory'];
  for (const severity of severities) {
    const id = getAlertBadgeImageId(severity, theme);
    if (map.hasImage(id)) continue;
    const imageData = drawBadgeCanvas(severity, theme);
    if (!imageData) continue;
    try {
      map.addImage(id, imageData, { pixelRatio: 2 });
    } catch {
      // Ignore if image already registered concurrently
    }
  }
}
