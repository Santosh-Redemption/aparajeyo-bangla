import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DevelopingEventDrawer } from '@/components/drawer/DevelopingEventDrawer';
import { EVENT_PAGE_SIZE, paginateEventSteps } from '@/lib/eventPagination';
import { useMapStore } from '@/store/useMapStore';
import type { DevelopingEventDetail } from '@/features/news';

const steps = Array.from({ length: 766 }, (_, i) => ({
  step_no: i + 1,
  day_number: 1,
  bst_date: '2026-12-11',
  cluster: {
    id: `c${i + 1}`,
    headline_en: `Update ${i + 1}`,
    headline_bn: `আপডেট ${i + 1}`,
    summary_en: '',
    summary_bn: '',
    category: 'other',
    location_precision: 'National',
    event_time: '2026-12-11T03:00:00Z',
    corroboration_index: 1,
    sources: [],
    fact_attributions: [],
  },
}));

describe('long event pagination (AUD-168)', () => {
  it('starts with the newest page and counts what is left', () => {
    const page = paginateEventSteps(steps, EVENT_PAGE_SIZE, null);
    assert.equal(EVENT_PAGE_SIZE, 20);
    assert.equal(page.shown.length, 20);
    assert.equal(page.shown[0].step_no, 747);
    assert.equal(page.shown.at(-1)?.step_no, 766);
    assert.equal(page.hiddenCount, 746);
  });

  it('grows by pages and never counts below zero', () => {
    assert.equal(paginateEventSteps(steps, 40, null).shown[0].step_no, 727);
    assert.equal(paginateEventSteps(steps, 800, null).hiddenCount, 0);
    assert.equal(paginateEventSteps(steps.slice(0, 3), 20, null).shown.length, 3);
  });

  it('reaches back far enough to show the step picked on the map', () => {
    const page = paginateEventSteps(steps, EVENT_PAGE_SIZE, 'c700');
    assert.equal(page.shown[0].step_no, 700);
    assert.equal(page.hiddenCount, 699);
  });

  it('renders 20 rows of 766, with the earlier-updates button', () => {
    // Server rendering reads the store's initial state, so seed that object
    Object.assign(useMapStore.getInitialState(), {
      language: 'en',
      activeDevelopingEventId: 'ev1',
      selectedEventBstDate: null,
      selectedEventStepId: null,
      activeDevelopingEventDetail: {
        id: 'ev1',
        title_en: 'Long event',
        title_bn: 'দীর্ঘ ঘটনা',
        status: 'developing',
        sensitivity_tier: 'standard',
        distinct_bst_days: 1,
        cluster_count: 766,
        situation_summary_en: '',
        situation_summary_bn: '',
        sources: [],
        fact_attributions: [],
        developments: steps,
      } as unknown as DevelopingEventDetail,
    });
    const html = renderToStaticMarkup(createElement(DevelopingEventDrawer, {}));
    assert.equal(html.split('data-testid="event-step-row-').length - 1, 20);
    assert.match(html, /Show earlier updates/);
    assert.match(html, /746/);
    assert.match(html, /content-visibility:auto/);
  });
});
