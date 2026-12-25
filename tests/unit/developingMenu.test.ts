import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DevelopingEventSummary } from '../../src/features/news';
import {
  formatDevelopingTriggerAriaLabel,
  orderDevelopingEvents,
} from '../../src/components/hud/DevelopingEventsSection';

function makeEvent(id: string): DevelopingEventSummary {
  return {
    id,
    title_en: `Event ${id}`,
    title_bn: `ঘটনা ${id}`,
    sensitivity_tier: 'crisis',
    status: 'developing',
    distinct_bst_days: 2,
    cluster_count: 10,
  } as DevelopingEventSummary;
}

describe('DevelopingMenu ordering and aria helpers', () => {
  it('returns null when there are no active developing events', () => {
    assert.equal(orderDevelopingEvents([], null), null);
    assert.equal(orderDevelopingEvents([], 'missing'), null);
  });

  it('places the active event first when present, else the first event', () => {
    const a = makeEvent('a');
    const b = makeEvent('b');
    const c = makeEvent('c');

    assert.deepEqual(orderDevelopingEvents([a, b, c], 'b'), {
      lead: b,
      others: [a, c],
    });
    assert.deepEqual(orderDevelopingEvents([a, b, c], null), {
      lead: a,
      others: [b, c],
    });
    assert.deepEqual(orderDevelopingEvents([a, b, c], 'missing'), {
      lead: a,
      others: [b, c],
    });
  });

  it('formats localized trigger aria labels with digits', () => {
    const en = formatDevelopingTriggerAriaLabel(2, 'en');
    assert.match(en, /Developing/);
    assert.match(en, /2/);

    const bn = formatDevelopingTriggerAriaLabel(2, 'bn');
    assert.match(bn, /চলমান/);
    assert.match(bn, /২/);
  });
});

describe('DevelopingMenu static contract', () => {
  it('exposes the 1-click detached left-rail popover without pulsing animations or nested accordion', () => {
    const src = readFileSync(
      new URL('../../src/components/hud/DevelopingMenu.tsx', import.meta.url),
      'utf8'
    );

    for (const token of [
      'developing-menu-toggle',
      'developing-menu-badge',
      'developing-menu-popover',
      'developing-menu-count',
      'developing-menu-close',
      'developing-event-track',
      'developing-event-other-',
      'id="developing-events-list"',
    ]) {
      assert.equal(src.includes(token), true, `Missing ${token}`);
    }

    assert.equal(src.includes('layers-developing-toggle'), false);
    assert.equal(src.includes('animate-pulse'), false);
    assert.equal(src.includes('animate-ping'), false);
    assert.match(src, /if\s*\(\s*!ordered\s*\)\s*return\s+null/);

    const focusIdx = src.indexOf('[data-testid="developing-menu-toggle"]');
    const closeIdx = src.indexOf('onOpenChange(false)');
    const enterIdx = src.indexOf('enterDevelopingEvent(');
    assert.ok(focusIdx !== -1 && closeIdx !== -1 && enterIdx !== -1);
    assert.ok(
      focusIdx < closeIdx && closeIdx < enterIdx,
      'Must focus developing-menu-toggle before closing popover and entering event'
    );
  });
});
