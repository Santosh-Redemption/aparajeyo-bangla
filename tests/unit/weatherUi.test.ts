import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CloudLightning,
  CloudRain,
  Moon,
  Sun,
} from 'lucide-react';
import {
  formatBstHourLabel,
  formatWeatherHourParam,
  getBstHourFromIso,
  getWmoLucideIcon,
  parseWeatherHourParam,
  parseWeatherMetricParam,
  resolveWeatherSlotIndex,
  slotIndexToBstHour,
} from '../../src/lib/weatherUi';
import { buildWeatherLayers } from '../../src/components/map/layers/weather';
import { renderWeatherDistrictTooltip } from '../../src/components/map/tooltip';
import type {
  TooltipDocumentLike,
  TooltipElementLike,
} from '../../src/lib/mapTooltip';

class FakeNode implements TooltipElementLike<FakeNode> {
  tagName: string;
  className = '';
  textContent: string | null = null;
  style: { backgroundColor?: string } = {};
  children: FakeNode[] = [];

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  appendChild(child: FakeNode): FakeNode {
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: FakeNode[]): void {
    this.children = nodes;
  }
}

const fakeDoc: TooltipDocumentLike<FakeNode> = {
  createElement: (tag: string) => new FakeNode(tag),
};

function flattenNodes(root: FakeNode): FakeNode[] {
  const out: FakeNode[] = [root];
  for (const child of root.children) {
    out.push(...flattenNodes(child));
  }
  return out;
}

describe('Phase 3 Weather UI helpers, choropleth layers, and tooltip safety', () => {
  it('normalizes metric params (rain, temp, comfort) and validates 0..23 BST hours', () => {
    assert.equal(parseWeatherMetricParam(null), 'rain');
    assert.equal(parseWeatherMetricParam('rain'), 'rain');
    assert.equal(parseWeatherMetricParam('temp'), 'temp');
    assert.equal(parseWeatherMetricParam('comfort'), 'temp');
    assert.equal(parseWeatherMetricParam('unknown'), 'rain');

    assert.equal(parseWeatherHourParam('0'), 0);
    assert.equal(parseWeatherHourParam('09'), 9);
    assert.equal(parseWeatherHourParam('23'), 23);
    assert.equal(parseWeatherHourParam('24'), null);
    assert.equal(parseWeatherHourParam('-1'), null);
    assert.equal(parseWeatherHourParam('abc'), null);
    assert.equal(formatWeatherHourParam(7), '07');
  });

  it('maps 24-hour BST window slots bijectively across midnight', () => {
    const windowStart = '2026-12-13T22:00:00+06:00';
    assert.equal(getBstHourFromIso(windowStart), 22);
    assert.equal(resolveWeatherSlotIndex(windowStart, null), 0);

    for (let slot = 0; slot < 24; slot++) {
      const hour = slotIndexToBstHour(windowStart, slot);
      assert.ok(hour >= 0 && hour <= 23);
      assert.equal(resolveWeatherSlotIndex(windowStart, hour), slot);
    }

    assert.equal(formatBstHourLabel(14, 'en', -360), '14:00');
    assert.equal(formatBstHourLabel(14, 'bn', -360), '১৪:০০');
  });

  it('maps WMO 4677 codes to lucide-react icons across day and night', () => {
    assert.equal(getWmoLucideIcon(0, true), Sun);
    assert.equal(getWmoLucideIcon(0, false), Moon);
    assert.equal(getWmoLucideIcon(63, true), CloudRain);
    assert.equal(getWmoLucideIcon(95, false), CloudLightning);
  });

  it('builds weather-districts-fill and 1px weather-districts-outline without legacy districts-fill ID', () => {
    const layers = buildWeatherLayers({
      theme: 'dark',
      language: 'bn',
      lens: 'map',
      overlays: { alerts: false, weather: true, labels: 'auto' },
      weatherMetric: 'temp',
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    assert.deepEqual(
      layers.map((l) => l.id),
      ['weather-districts-fill', 'weather-districts-outline']
    );
    const outline = layers[1] as { paint?: Record<string, unknown> };
    assert.equal(outline.paint?.['line-width'], 1);
  });

  it('renders bilingual weather district tooltips via textContent with zero HTML injection', () => {
    const root = new FakeNode('div');
    const malicious = '<script>alert(1)</script>';
    renderWeatherDistrictTooltip(
      root,
      {
        nameEn: malicious,
        nameBn: 'ঢাকা',
        bstHour: 14,
        metric: 'rain',
        precipMm: 6.4,
        precipProb: 80,
        tempC: 29.2,
        apparentC: 34.1,
        weatherCode: 63,
        rainLevel24h: 'moderate',
        comfortTier: 'muggy',
        language: 'en',
        isDark: false,
      },
      fakeDoc
    );

    const nodes = flattenNodes(root);
    assert.equal(nodes.some((n) => n.tagName === 'script'), false);
    assert.ok(nodes.some((n) => n.textContent === malicious));
    assert.ok(nodes.some((n) => n.textContent === '6.4 mm · 80% chance'));
  });
});
