import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WEATHER_RAIN_SCALE } from '@/components/map/layers/weather';
import { DryDayNotice } from '@/components/map/WeatherTimeBar';
import {
  formatNextRain,
  formatRainBarsLegend,
  formatRainOutlook,
  isDryRainOutlook,
  rainLikelihood,
} from '@/lib/weatherUi';

const NBSP = '\u00A0';
const verdict = {
  rain_level_24h: 'light' as const,
  rain_24h_total_mm: 0.2,
  next_rain_in_hours: 0,
  max_rain_prob_24h: 33,
};

describe('rain wording follows the percentage (AUD-119)', () => {
  it('splits at 20, 50 and above 80 percent', () => {
    const got = [0, 19, 20, 33, 49, 50, 80, 81, 100].map(rainLikelihood);
    assert.deepEqual(got, [
      'unlikely',
      'unlikely',
      'slight',
      'slight',
      'slight',
      'likely',
      'likely',
      'expected',
      'expected',
    ]);
  });

  it('never calls a 33% chance likely', () => {
    assert.equal(formatNextRain(0, 33, 'en'), 'Slight chance now');
    assert.equal(formatNextRain(0, 33, 'bn'), 'সামান্য সম্ভাবনা');
    const en = formatRainOutlook(verdict, 'en');
    assert.match(en, /slight chance of rain now/);
    assert.doesNotMatch(en, /likely/i);
    assert.match(formatRainOutlook(verdict, 'bn'), /এখন বৃষ্টির সামান্য সম্ভাবনা/);
  });

  it('says likely, expected or unlikely when the number says so', () => {
    assert.equal(formatNextRain(0, 60, 'en'), 'Likely now');
    assert.equal(formatNextRain(0, 90, 'en'), 'Expected now');
    assert.equal(formatNextRain(5, 10, 'en'), 'Unlikely');
    assert.equal(formatNextRain(5, 60, 'en'), 'In 5h');
    assert.equal(formatNextRain(null, 0, 'en'), 'None in 48h');
    const later = formatRainOutlook({ ...verdict, next_rain_in_hours: 5 }, 'en');
    assert.match(later, /slight chance of rain in 5h/);
  });
});

describe('rain amounts keep their unit (AUD-189)', () => {
  it('joins the number and unit with a no-break space', () => {
    assert.ok(formatRainOutlook(verdict, 'en').includes(`0.2${NBSP}mm`));
    assert.ok(formatRainOutlook(verdict, 'bn').includes(`০.২${NBSP}মিমি`));
    const dry = { ...verdict, next_rain_in_hours: null };
    assert.ok(formatRainOutlook(dry, 'en').includes(`0.2${NBSP}mm`));
  });
});

describe('chart digits match the language (AUD-118)', () => {
  it('writes the zero in the reader’s digits', () => {
    assert.equal(formatRainBarsLegend(5, 'en'), `Rain (bars): 0–5.0${NBSP}mm`);
    assert.equal(formatRainBarsLegend(5, 'bn'), `বৃষ্টি (বার): ০–৫.০${NBSP}মিমি`);
  });

  it('types no Bangla digit into the Weather tab', () => {
    const src = readFileSync(
      new URL('../../src/components/drawer/WeatherTab.tsx', import.meta.url),
      'utf8'
    );
    assert.doesNotMatch(src, /[০-৯]/);
  });
});

describe('dry-day prompt (AUD-115)', () => {
  const overlay = (...mm: number[]) => ({
    districts: mm.map((rain_24h_total_mm) => ({ rain_24h_total_mm })),
  });

  it('is dry only when every loaded district is under 0.2 mm', () => {
    assert.equal(isDryRainOutlook(overlay(0, 0.1)), true);
    assert.equal(isDryRainOutlook(overlay(0, 0.2)), false);
    assert.equal(isDryRainOutlook(overlay()), false);
    assert.equal(isDryRainOutlook(null), false);
  });

  for (const [language, status, action] of [
    ['en', 'No rain expected in the next 24h', 'See temperature'],
    ['bn', 'আগামী ২৪ ঘণ্টায় বৃষ্টির সম্ভাবনা নেই', 'তাপমাত্রা দেখুন'],
  ] as const) {
    it(`offers the temperature map (${language})`, () => {
      const html = renderToStaticMarkup(
        createElement(DryDayNotice, { language, onSeeTemperature: () => {} })
      );
      assert.ok(html.includes(status));
      assert.ok(html.includes(action));
    });
  }
});

describe('dark rain ramp (AUD-117)', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it('gets brighter at every step', () => {
    const levels = WEATHER_RAIN_SCALE.dark.map((s) => luminance(s.color));
    for (let i = 1; i < levels.length; i++) {
      assert.ok(levels[i] > levels[i - 1], `step ${i} is not brighter`);
    }
  });
});
