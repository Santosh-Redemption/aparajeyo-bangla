import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_TOKENS } from '../../src/styles/mapTokens';

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function compositeOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function relativeLuminance([r, g, b]: Rgb): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Map UI v2 design tokens WCAG 2.2 AA contrast', () => {
  for (const mode of ['light', 'dark'] as const) {
    const t = MAP_TOKENS[mode];
    const land = parseHex(t.basemapLand);
    const hudSurface = compositeOver(parseHex(t.hudBgHex), t.hudBgAlpha, land);

    it(`${mode}: text tokens meet >= 4.5:1 on HUD surface`, () => {
      const primary = contrastRatio(parseHex(t.hudText), hudSurface);
      const muted = contrastRatio(parseHex(t.hudTextMuted), hudSurface);
      assert.ok(primary >= 4.5, `${mode} hudText contrast ${primary.toFixed(2)} < 4.5`);
      assert.ok(muted >= 4.5, `${mode} hudTextMuted contrast ${muted.toFixed(2)} < 4.5`);
    });

    it(`${mode}: pins, alert outlines, focus ring, selection ring, and district border meet >= 3:1 on basemap land`, () => {
      const checks: Array<[string, Rgb]> = [
        ['brand / focus ring', parseHex(t.brand)],
        ['lensFood', parseHex(t.lensFood)],
        ['lensNews', parseHex(t.lensNews)],
        ['lensTravel', parseHex(t.lensTravel)],
        ['alertCritical', parseHex(t.alertCritical)],
        ['alertHigh', parseHex(t.alertHigh)],
        ['alertAdvisory', parseHex(t.alertAdvisory)],
        ['selectionRing', parseHex(t.selectionRing)],
        [
          'districtBorder',
          compositeOver(parseHex(t.districtBorderHex), t.districtBorderAlpha, land),
        ],
      ];

      for (const [name, rgb] of checks) {
        const ratio = contrastRatio(rgb, land);
        assert.ok(
          ratio >= 3.0,
          `${mode} ${name} contrast ${ratio.toFixed(2)} < 3.0 against basemap ${t.basemapLand}`
        );
      }
    });
  }
});
