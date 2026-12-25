import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

describe('LayersMenu cleanup & WeatherTimeBar mobile metric contract', () => {
  it('keeps Explored districts, mobile lens filters, and crisis controls while removing Alerts, Weather, and Developing', () => {
    const src = readFileSync(
      new URL('../../src/components/hud/LayersMenu.tsx', import.meta.url),
      'utf8'
    );

    for (const kept of [
      'layers-explored-switch',
      'layers-lens-filters',
      'layers-crisis-controls',
      'showExploredLayer',
    ]) {
      assert.equal(src.includes(kept), true, `Missing ${kept} in LayersMenu.tsx`);
    }

    assert.match(src, /import\s+FoodFilterStripV2\s+from\s+['"]\.\/FoodFilterStripV2['"]/);
    assert.match(src, /import\s+TravelFilterStripV2\s+from\s+['"]\.\/TravelFilterStripV2['"]/);
    assert.match(src, /import\s+AlertsFilterStripV2\s+from\s+['"]\.\/AlertsFilterStripV2['"]/);

    for (const removed of [
      'layers-alerts-switch',
      'layers-alerts-count',
      'layers-weather-switch',
      'layers-weather-metric',
      'DevelopingEventsSection',
      'layers-developing-dot',
      'getNationalPriorityIssues',
    ]) {
      assert.equal(src.includes(removed), false, `Unexpected ${removed} still in LayersMenu.tsx`);
    }
  });

  it('renders mobile Weather Rain/Temp SegmentedControl inside WeatherTimeBar gated strictly by isMobile', () => {
    const src = readFileSync(
      new URL('../../src/components/map/WeatherTimeBar.tsx', import.meta.url),
      'utf8'
    );

    assert.match(src, /import\s+\{[^}]*SegmentedControl[^}]*\}\s+from\s+['"]@\/components\/hud\/primitives['"]/);
    assert.match(src, /isMobile\s*\?\s*\(/);
    for (const token of ['weather-metric-mobile', 'weather-metric-rain', 'weather-metric-temp']) {
      assert.equal(src.includes(token), true, `Missing ${token} in WeatherTimeBar.tsx`);
    }
  });

  it('keeps mobile Weather Rain/Temp accessible on non-map lenses via LayersMenu fallback without duplicating map-lens WeatherTimeBar controls', () => {
    const src = readFileSync(
      new URL('../../src/components/hud/LayersMenu.tsx', import.meta.url),
      'utf8'
    );

    assert.match(src, /const showWeatherMetricFallback\s*=\s*isMobile\s*&&\s*Boolean\(overlays\.weather\)\s*&&\s*lens\s*!==\s*'map'/);
    assert.equal(src.includes('weather-metric-fallback'), true);
    assert.equal(src.includes('weather-metric-rain'), true);
    assert.equal(src.includes('weather-metric-temp'), true);
    assert.equal(src.includes('layers-weather-switch'), false);
    assert.equal(src.includes('layers-weather-metric'), false);
  });
});
