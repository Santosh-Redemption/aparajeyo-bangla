import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  formatEventAllDaysLabel,
  formatEventDayChipLabel,
  formatShortBstDate,
} from '../../src/components/map/DevelopingEventStepper';

describe('DevelopingEventStepper compact labels', () => {
  it('formats All Days count concisely in English and Bangla', () => {
    assert.equal(formatEventAllDaysLabel(48, 'en'), 'All · 48');
    assert.equal(formatEventAllDaysLabel(48, 'bn'), 'সব · ৪৮');
  });

  it('formats day chip labels concisely in English and Bangla', () => {
    assert.equal(formatEventDayChipLabel(1, '2026-12-03', 'en'), 'D1 · Dec 3');
    const bnDate = formatShortBstDate('2026-12-03', 'bn');
    assert.equal(formatEventDayChipLabel(1, '2026-12-03', 'bn'), `দিন ১ · ${bnDate}`);
  });
});

describe('DevelopingEventStepper Option C static contract', () => {
  it('renders the ultra-slim rounded-full strip while keeping testids, HUD tokens, and 44px mobile hit areas', () => {
    const src = readFileSync(
      new URL('../../src/components/map/DevelopingEventStepper.tsx', import.meta.url),
      'utf8'
    );

    for (const token of [
      'data-testid="developing-event-stepper"',
      'data-hud-zone="event-stepper"',
      'data-testid="event-replay-toggle"',
      'data-testid="event-day-all"',
      'data-testid={`event-day-${bstDate}`}',
      'data-testid="exit-event-mode"',
      '<ScrollRail',
      'rounded-full',
      'max-w-[540px]',
      'h-9',
      'h-8',
      'h-6',
      'h-11',
      'bg-[var(--hud-bg)]',
      'border-[var(--hud-border)]',
      'shadow-[var(--hud-shadow)]',
      "aria-label={t('news.backToAll'",
    ]) {
      assert.equal(src.includes(token), true, `Missing ${token}`);
    }

    assert.equal(src.includes('CalendarDays'), false);
    assert.equal(src.includes('max-w-[660px]'), false);
    assert.equal(src.includes('py-2'), false);
    assert.equal(src.includes('aria-label={inColumn ?'), false);
  });
});
