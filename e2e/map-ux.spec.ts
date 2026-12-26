import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import {
  MOCK_DEVELOPING_EVENT_DETAIL,
  MOCK_DEVELOPING_EVENTS_LIST,
} from '../src/data/developingEventsMock';
import { snapDetentFromDrag } from '../src/lib/mapSheet';

/**
 * Map UX polish suite (docs/map-ux/). Each slice adds its own assertions.
 *
 * The mocked routes only take effect in a build with NEXT_PUBLIC_NEWS_API_BASE_URL set. Without it
 * the app serves its own sample alerts and developing-event fixtures, and has no national news.
 */

const SPOTLIGHT_ID = MOCK_DEVELOPING_EVENTS_LIST.spotlight_event!.id;

const NATIONAL_HEADLINE_BN = 'জাতীয় বাজেট নিয়ে সংসদে আলোচনা শুরু';

const CRITICAL_ALERT = {
  id: 'a1e7c0de-0000-4000-8000-000000000001',
  pin_type: 'alert',
  source_id: 'bmd-warnings',
  external_id: 'bmd:cyclone-10',
  source_name_en: 'Bangladesh Meteorological Department',
  source_name_bn: 'বাংলাদেশ আবহাওয়া অধিদপ্তর',
  agency_en: 'BMD',
  agency_bn: 'বিএমডি',
  domain: 'bmd.gov.bd',
  priority_tier: 1,
  alert_category: 'weather_cyclone',
  severity: 'extreme',
  urgency: 'immediate',
  certainty: 'observed',
  is_high_priority: true,
  headline_en: 'Great danger signal 10 for the coastal districts',
  headline_bn: 'উপকূলীয় জেলাগুলোতে ১০ নম্বর মহাবিপদ সংকেত',
  summary_en: 'Move to the nearest cyclone shelter.',
  summary_bn: 'নিকটস্থ আশ্রয়কেন্দ্রে যান।',
  instruction_en: null,
  instruction_bn: null,
  source_url: 'https://bmd.gov.bd/warnings',
  primary_district_id: 'BD1009',
  affected_district_ids: ['BD1009'],
  location_precision: 'District-wide',
  coordinates: [90.35, 22.7],
  issued_at: '2026-12-12T16:45:00+06:00',
  issued_at_epoch: 1797072300,
  expires_at: null,
  is_active: true,
  updated_at: '2026-12-12T16:45:00+06:00',
};

const NATIONAL_CLUSTER = {
  id: 'b2e7c0de-0000-4000-8000-000000000001',
  pin_type: 'news',
  district_id: null,
  district_name_en: null,
  district_name_bn: null,
  upazila_id: null,
  upazila_name_en: null,
  upazila_name_bn: null,
  location_precision: 'National',
  resolved_landmark: null,
  coordinates: null,
  category: 'politics',
  is_travel_alert: false,
  event_time: '2026-12-12T12:00:00+06:00',
  event_time_epoch: 1797055200,
  event_time_confidence: 'high',
  published_time: '2026-12-12T12:00:00+06:00',
  headline_en: 'Parliament opens debate on the national budget',
  headline_bn: NATIONAL_HEADLINE_BN,
  summary_en: 'Debate began today.',
  summary_bn: 'আজ আলোচনা শুরু হয়েছে।',
  corroboration_index: 80,
  coverage_breakdown: {
    international_count: 0,
    national_count: 4,
    local_count: 0,
    unique_original_count: 4,
    syndicated_duplicate_count: 0,
  },
  fact_attributions: [],
  sources: [],
  portal_url: 'https://news.aparajeyo.com/clusters/national-budget',
};

interface ZoneBox {
  zone: string;
  index: number;
  /** Indexes of the zones whose element contains this one. */
  within: number[];
  left: number;
  top: number;
  right: number;
  bottom: number;
}

async function mockNewsApi(page: Page) {
  await mockChatHealth(page);
  const json = (body: unknown) => ({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route(/\/api\/v1\/news\/events(?:\?|$)/, (route) =>
    route.fulfill(json(MOCK_DEVELOPING_EVENTS_LIST))
  );
  await page.route(new RegExp(`/api/v1/news/events/${SPOTLIGHT_ID}(?:\\?|$)`), (route) =>
    route.fulfill(json(MOCK_DEVELOPING_EVENT_DETAIL))
  );
  await page.route(/\/api\/v1\/alerts(?:\?|$)/, (route) =>
    route.fulfill(json({ timezone: 'Asia/Dhaka', total_count: 1, items: [CRITICAL_ALERT] }))
  );
  await page.route(/\/api\/v1\/pins\?overlay=alerts/, (route) =>
    route.fulfill(
      json({
        type: 'FeatureCollection',
        metadata: {
          overlay: 'alerts',
          timezone: 'Asia/Dhaka',
          high_priority_only: false,
          total_count: 0,
        },
        features: [],
      })
    )
  );
  await page.route(/\/api\/v1\/pins\?overlay=news/, (route) =>
    route.fulfill(
      json({
        type: 'FeatureCollection',
        metadata: {
          overlay: 'news',
          date: '2026-12-12',
          timezone: 'Asia/Dhaka',
          window_default_minutes: 120,
          decay_tail_minutes: 120,
          lookback_start_epoch: 1796918400,
        },
        features: [],
      })
    )
  );
  await page.route(/\/api\/v1\/news\/clusters(?:\?|$)/, (route) =>
    route.fulfill(
      json({
        date: '2026-12-12',
        timezone: 'Asia/Dhaka',
        total_count: 1,
        next_cursor: null,
        items: [NATIONAL_CLUSTER],
      })
    )
  );
}

/** The chat warms its API on page load; nothing listens there, so answer every bare /health. */
async function mockChatHealth(page: Page) {
  await page.route(/^https?:\/\/[^/]+\/health$/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: '{}',
    })
  );
}

async function waitForMapReady(page: Page) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const m = (window as unknown as {
        __aparajeyo_map?: {
          isStyleLoaded: () => boolean;
          getLayer: (id: string) => unknown;
        };
      }).__aparajeyo_map;
      return Boolean(m && m.isStyleLoaded() && m.getLayer('districts-hit'));
    },
    undefined,
    { timeout: 25_000 }
  );
}

async function getVisibleZoneBoxes(page: Page): Promise<ZoneBox[]> {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-hud-zone]'));
    return nodes.flatMap((el, index) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return [];
      return [
        {
          zone: el.getAttribute('data-hud-zone') ?? 'unknown',
          index,
          within: nodes.flatMap((other, i) => (other !== el && other.contains(el) ? [i] : [])),
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        },
      ];
    });
  });
}

/** Overlapping zone pairs, ignoring pairs where one element contains the other. */
function findOverlaps(boxes: ZoneBox[]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.within.includes(b.index) || b.within.includes(a.index)) continue;
      const separated =
        a.right <= b.left + 0.5 ||
        b.right <= a.left + 0.5 ||
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5;
      if (!separated) hits.push(`${a.zone} overlaps ${b.zone}`);
    }
  }
  return hits;
}

test.describe('Map UX baseline (slice 0)', () => {
  test.beforeEach(async ({ page }) => {
    await mockNewsApi(page);
  });

  for (const vp of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    test(`the critical alert shows alone, with events and key off the canvas, at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await page.goto('/?alertsStatus=live');
      await waitForMapReady(page);

      await expect(page.getByTestId('critical-alert-banner')).toBeVisible();
      await expect(page.getByTestId('developing-menu-toggle')).toBeVisible();
      await expect(page.getByTestId('developing-menu-badge')).toBeVisible();

      const boxes = await getVisibleZoneBoxes(page);
      const zones = boxes.map((b) => b.zone);
      expect(zones).toEqual(expect.arrayContaining(['banners', 'alert-banner']));
      expect(zones).not.toContain('developing-event-banner');
      expect(zones).not.toContain('key');
      expect(findOverlaps(boxes)).toEqual([]);
    });
  }

  test('national news shows in the News lens', async ({ page }) => {
    let requested = false;
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/news/')) requested = true;
    });
    await page.goto('/');
    await waitForMapReady(page);
    await page.getByTestId('lens-option-news').click();
    // Give the client time to issue its first News request, if this build has one configured.
    await page.waitForTimeout(1000);
    test.skip(!requested, 'Build has no NEXT_PUBLIC_NEWS_API_BASE_URL');

    await expect(page.getByRole('button', { name: NATIONAL_HEADLINE_BN })).toBeVisible();
  });
});

/** Twenty national stories, so the mobile pill shows "২০" and the list has to scroll. */
const NATIONAL_CLUSTERS = Array.from({ length: 20 }, (_, i) => ({
  ...NATIONAL_CLUSTER,
  id: `b2e7c0de-0000-4000-8000-0000000000${String(i + 10)}`,
  headline_bn: i === 0 ? NATIONAL_HEADLINE_BN : `${NATIONAL_HEADLINE_BN} ${(i + 1).toLocaleString('bn-BD')}`,
}));

const SLICE_1_VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

async function openNewsLens(page: Page) {
  // The live-update stream and the Food health check have no backend here.
  await page.route(/\/api\/v1\/events\/stream/, (route) => route.fulfill({ status: 204 }));
  await page.route(/\/api\/v1\/food\/health/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: '{}',
    })
  );
  await page.route(/\/api\/v1\/news\/clusters(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({
        date: '2026-12-12',
        timezone: 'Asia/Dhaka',
        total_count: NATIONAL_CLUSTERS.length,
        next_cursor: null,
        items: NATIONAL_CLUSTERS,
      }),
    })
  );
  let requested = false;
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/news/')) requested = true;
  });
  await page.goto('/?alertsStatus=live&lens=news');
  await waitForMapReady(page);
  await page.waitForTimeout(1000);
  test.skip(!requested, 'Build has no NEXT_PUBLIC_NEWS_API_BASE_URL');
}

function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Opens the Layers menu, which holds the developing events and the map key. */
async function openLayers(page: Page) {
  await page.getByTestId('layers-menu-toggle').click();
  await expect(page.getByTestId('layers-menu-popover')).toBeVisible();
}

/** Opens the spotlight event from the detached left-rail DevelopingMenu. */
async function openSpotlightEvent(page: Page) {
  await page.getByTestId('developing-menu-toggle').click();
  await expect(page.getByTestId('developing-menu-popover')).toBeVisible();
  await page.getByTestId('developing-event-track').click();
  await expect(page.getByTestId('developing-menu-popover')).toHaveCount(0);
}

async function expectTouchTarget(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box?.width, `${testId} width`).toBeGreaterThanOrEqual(44);
  expect(box?.height, `${testId} height`).toBeGreaterThanOrEqual(44);
}

test.describe('Map UX top banner column (slice 1)', () => {
  test.beforeEach(async ({ page }) => {
    await mockNewsApi(page);
  });

  for (const vp of SLICE_1_VIEWPORTS) {
    test(`alert and national news do not overlap at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openNewsLens(page);

      await expect(page.getByTestId('critical-alert-banner')).toBeVisible();
      await expect(page.getByTestId('national-news-toggle')).toBeVisible();

      const boxes = await getVisibleZoneBoxes(page);
      expect(boxes.map((b) => b.zone)).toEqual(
        expect.arrayContaining(['alert-banner', 'national-news'])
      );
      expect(findOverlaps(boxes)).toEqual([]);

      const top = (zone: string) => boxes.find((b) => b.zone === zone)!.top;
      if (vp.width < 768) {
        expect(top('alert-banner')).toBe(top('national-news'));
      } else {
        expect(top('alert-banner')).toBeLessThan(top('national-news'));
      }

      const columnBottom = await page
        .getByTestId('map-hud-v2')
        .evaluate((el) => parseFloat(el.style.getPropertyValue('--hud-top-column-bottom')));
      const nationalBottom = boxes.find((b) => b.zone === 'national-news')!.bottom;
      expect(Math.abs(columnBottom - nationalBottom)).toBeLessThanOrEqual(1);

      if (vp.width < 768) {
        await expect(page.getByTestId('national-news-toggle')).toHaveAccessibleName(
          new RegExp(`^জাতীয়.*${NATIONAL_HEADLINE_BN}`)
        );
        await expect(page.getByTestId('national-news-toggle-count')).toHaveText('২০');
        for (const id of [
          'national-news-toggle',
          'critical-alert-view',
          'critical-alert-dismiss',
        ]) {
          await expectTouchTarget(page, id);
        }
        // The pill has no room for the headline, so it is in the button's accessible name
        await expect(page.getByTestId('critical-alert-view')).toHaveAccessibleName(
          new RegExp(`^সতর্কতা.*${CRITICAL_ALERT.headline_bn}`)
        );
      }
      expect(errors).toEqual([]);
    });

    test(`national list stays above the time bar at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await openNewsLens(page);
      await page.getByTestId('national-news-toggle').click();

      const list = page.getByTestId('national-news-list');
      await expect(list).toBeVisible();
      const listBox = (await list.boundingBox())!;
      const timeBarTop = await page
        .locator('input[type="range"]')
        .evaluate((el) => el.closest('.pointer-events-auto')!.getBoundingClientRect().top);
      expect(listBox.height).toBeGreaterThanOrEqual(120);
      expect(listBox.x).toBeGreaterThanOrEqual(0);
      expect(listBox.x + listBox.width).toBeLessThanOrEqual(vp.width);
      expect(listBox.y + listBox.height).toBeLessThanOrEqual(timeBarTop);
      await expect(list).toContainText('৮০/১০০');
      await expect(list).not.toContainText(/[0-9]/);
    });
  }

  for (const vp of SLICE_1_VIEWPORTS.filter((v) => v.width < 768)) {
    test(`event stepper joins the column at ${vp.width}x${vp.height}`, async ({ page }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openNewsLens(page);
      await openSpotlightEvent(page);
      await expect(page.getByTestId('developing-event-stepper')).toBeVisible();
      await expectTouchTarget(page, 'event-day-all');
      await expectTouchTarget(page, 'exit-event-mode');

      const boxes = await getVisibleZoneBoxes(page);
      expect(boxes.map((b) => b.zone)).toContain('event-stepper');
      expect(findOverlaps(boxes)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('captures the screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(600_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of SLICE_1_VIEWPORTS) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          await page.goto('/');
          await page.evaluate(
            ([l, t]) => {
              localStorage.setItem('ab.lang', l);
              localStorage.setItem('ab.theme', t);
              sessionStorage.clear();
            },
            [lang, theme]
          );
          await openNewsLens(page);
          await expect(page.getByTestId('critical-alert-banner')).toBeVisible();
          await page.screenshot({
            path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}.png`,
          });
        }
      }
    }
  });
});

const SHORT_PHONE = { width: 360, height: 640 };
const DISTRICT_SECTIONS = ['overview', 'weather', 'alerts', 'news', 'food', 'travel'] as const;

/** A community post with a long unbroken word, the worst case for the Food tab at 360px. */
const COMMUNITY_POST = {
  id: 'c0de7001-0000-4000-8000-000000000001',
  district_id: 'BD3026',
  type: 'question',
  state: 'published',
  title: `ধানমন্ডিতে ভালো কাচ্চি কোথায় ${'বিরিয়ানি'.repeat(6)}`,
  body: null,
  author_name: 'Nadia',
  author_tag: '4F2A',
  place: null,
  is_resolved: false,
  vote_count: 0,
  reply_count: 0,
  has_voted: false,
  is_mine: false,
  editable_until: null,
  edited_at: null,
  created_at: '2026-12-15T10:05:00+06:00',
  last_activity_at: '2026-12-15T10:05:00+06:00',
  expires_at: null,
};

/** The Food and Travel builds point at ports with no server, so every request they make is mocked. */
async function mockDistrictApis(page: Page) {
  await mockNewsApi(page);
  const json = (body: unknown) => ({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  const emptyPins = (overlay: 'food' | 'travel') => ({
    type: 'FeatureCollection',
    metadata: {
      overlay,
      district_id: null,
      total_count: 0,
      truncated: false,
      dataset_version: '2026-12-12',
      attribution_text: '© OpenStreetMap contributors',
    },
    features: [],
  });
  await page.route(/\/api\/v1\/events\/stream/, (route) => route.fulfill({ status: 204 }));
  await page.route(/\/api\/v1\/food\/health/, (route) => route.fulfill(json({})));
  await page.route(/\/api\/v1\/pins\?overlay=food/, (route) =>
    route.fulfill(json(emptyPins('food')))
  );
  await page.route(/\/api\/v1\/pins\?overlay=travel/, (route) =>
    route.fulfill(json(emptyPins('travel')))
  );
  await page.route(/\/api\/v1\/food\/community\/posts/, (route) =>
    route.fulfill(
      json({ mode: 'on', district_post_count: 1, items: [COMMUNITY_POST], next_cursor: null })
    )
  );
}

async function openDistrict(
  page: Page,
  { lang = 'bn', theme = 'light', d = 'dhaka' }: { lang?: string; theme?: string; d?: string } = {}
) {
  await page.goto('/');
  await page.evaluate(
    ([l, t]) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('ab.lang', l);
      localStorage.setItem('ab.theme', t);
    },
    [lang, theme]
  );
  await page.goto(`/?d=${d}`);
  await waitForMapReady(page);
  // The alert count shows once the district's details have loaded
  await expect(page.getByTestId('district-tab-alerts-count')).toBeAttached();
}

const sheet = (page: Page) => page.locator('aside[data-hud-zone="panel"]');

/** Cycles the mobile sheet with its handle button until it reaches `detent`. */
async function setDetent(page: Page, detent: 'peek' | 'half' | 'full') {
  for (let i = 0; i < 3; i++) {
    if ((await sheet(page).getAttribute('data-detent')) === detent) return;
    await page.getByTestId('sheet-detent-handle').click();
  }
  await expect(sheet(page)).toHaveAttribute('data-detent', detent);
}

/** True when the element's label is cut by its own box or by an ancestor. */
async function isLabelTruncated(page: Page, testId: string): Promise<boolean> {
  return page.getByTestId(testId).evaluate((el) =>
    [el, ...Array.from(el.querySelectorAll('span:not(.sr-only)'))].some(
      (node) => node.scrollWidth - node.clientWidth > 1
    )
  );
}

/** True when the element sits wholly inside the horizontal bounds of its scroll rail. */
async function isInsideRail(page: Page, testId: string): Promise<boolean> {
  return page.getByTestId(testId).evaluate((el) => {
    const rail = el.closest('[data-scroll-rail]');
    if (!rail) return false;
    const a = el.getBoundingClientRect();
    const b = rail.getBoundingClientRect();
    return a.left >= b.left - 1 && a.right <= b.right + 1;
  });
}

async function expectNoHorizontalOverflow(page: Page) {
  const report = await sheet(page).evaluate((panel) => {
    const body = panel.querySelector<HTMLElement>('[data-testid="district-panel-body"]')!;
    const right = body.getBoundingClientRect().right;
    return {
      scrollers: Array.from(panel.querySelectorAll<HTMLElement>('*')).filter((node) => {
        const y = getComputedStyle(node).overflowY;
        return y === 'auto' || y === 'scroll' ? !node.closest('[data-scroll-rail]') : false;
      }).length,
      overflow: body.scrollWidth - body.clientWidth,
      outside: Array.from(body.querySelectorAll<HTMLElement>('*'))
        .filter((node) => node.getBoundingClientRect().right > right + 1)
        .map((node) => node.tagName),
    };
  });
  expect(report).toEqual({ scrollers: 1, overflow: 0, outside: [] });
}

test.describe('Map UX district tabs and peek (slice 2)', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
  });

  for (const vp of SLICE_1_VIEWPORTS) {
    for (const lang of ['bn', 'en']) {
      test(`district tabs are labelled and reachable at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await openDistrict(page, { lang });
        if (vp.width < 768) await setDetent(page, 'half');

        for (const id of DISTRICT_SECTIONS) {
          const testId = `district-tab-${id}`;
          if (id !== 'overview') await expect(page.getByTestId(testId)).toHaveText(/\S/);
          expect(await isLabelTruncated(page, testId), `${testId} label`).toBe(false);
          const fontSize = await page
            .getByTestId(testId)
            .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          expect(fontSize).toBeGreaterThanOrEqual(13);
          expect(fontSize).toBeLessThanOrEqual(14);
          await page.getByTestId(testId).scrollIntoViewIfNeeded();
          await expect.poll(() => isInsideRail(page, testId)).toBe(true);
          // Drawn 38px tall; an invisible area brings the target to 44px
          expect(await hitAreaFailures(page, 'body', `[data-testid="${testId}"]`)).toEqual([]);
        }
        // Overview shows its icon only, and keeps its name for screen readers and as a tooltip
        const overview = page.getByTestId('district-tab-overview');
        const overviewName = lang === 'bn' ? 'একনজরে' : 'Overview';
        await expect(overview).toHaveText('');
        await expect(overview.locator('svg')).toHaveCount(1);
        await expect(overview).toHaveAttribute('aria-label', overviewName);
        await expect(overview).toHaveAttribute('title', overviewName);

        const pageScroll = () => page.evaluate(() => [window.scrollX, window.scrollY]);
        const before = await pageScroll();
        await page.getByTestId('district-tab-overview').click();
        for (const [key, id] of [
          ['End', 'travel'],
          ['ArrowRight', 'overview'],
          ['ArrowRight', 'weather'],
          ['ArrowLeft', 'overview'],
          ['ArrowLeft', 'travel'],
          ['Home', 'overview'],
        ]) {
          await page.keyboard.press(key);
          const tab = page.getByTestId(`district-tab-${id}`);
          await expect(tab).toBeFocused();
          await expect(tab).toHaveAttribute('aria-selected', 'true');
          await expect.poll(() => isInsideRail(page, `district-tab-${id}`)).toBe(true);
        }
        await expect(page.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
        expect(await pageScroll()).toEqual(before);
        expect(errors).toEqual([]);
      });
    }
  }

  test('peek shows title and tabs with no body, and a tab opens half', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await openDistrict(page);
    await setDetent(page, 'peek');

    for (const id of ['district-panel-title', 'district-tab-overview']) {
      await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByTestId('district-panel-body')).toBeHidden();

    await page.getByTestId('district-tab-weather').click();
    await expect(sheet(page)).toHaveAttribute('data-detent', 'half');
    await expect(page.getByTestId('district-tab-weather')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('district-panel-body')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the active tab stays in view across the 768px breakpoint', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openDistrict(page);
    await setDetent(page, 'half');
    await page.getByTestId('district-tab-travel').click();
    await expect.poll(() => isInsideRail(page, 'district-tab-travel')).toBe(true);
    for (const width of [768, 360]) {
      await page.setViewportSize({ width, height: 1024 });
      await expect(sheet(page)).toHaveAttribute(
        'data-panel-mode',
        width < 768 ? 'sheet' : 'column'
      );
      await expect.poll(() => isInsideRail(page, 'district-tab-travel')).toBe(true);
    }
  });

  test('the Food tab at peek opens half on its section', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDistrict(page);
    await setDetent(page, 'peek');
    await page.getByTestId('district-tab-food').click();
    await expect(sheet(page)).toHaveAttribute('data-detent', 'half');
    await expect(page.getByTestId('district-tab-food')).toHaveAttribute('aria-selected', 'true');
  });

  test('a short peek keeps the whole tab bar', async ({ page }) => {
    await page.setViewportSize(SHORT_PHONE);
    await openDistrict(page);
    await setDetent(page, 'peek');
    await expect(page.getByTestId('district-tab-overview')).toBeInViewport({ ratio: 1 });
  });

  test('minimized keeps only the title row', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openDistrict(page);
    await page.getByTestId('district-panel-minimize').click();
    await expect(page.getByTestId('district-panel-title')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('tablist')).toHaveCount(0);
  });

  test('Food tab keeps one scroll container and no horizontal overflow at 360x800', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await openDistrict(page);
    await page.getByTestId('district-tab-food').click();
    await setDetent(page, 'full');
    await expect(page.getByTestId('district-section-food')).toBeVisible();

    const views = page.getByTestId('district-section-food').locator('button[aria-pressed]');
    await expect(views).toHaveCount(2);
    await expectNoHorizontalOverflow(page);
    await views.nth(1).click();
    await expect(page.getByText(/কাচ্চি/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test('captures the district screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(900_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of SLICE_1_VIEWPORTS) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          await openDistrict(page, { lang, theme });
          const shot = async (state: string) => {
            await page.waitForTimeout(500);
            await page.screenshot({
              path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${state}.png`,
            });
          };
          if (vp.width >= 768) {
            await shot('column');
            continue;
          }
          for (const detent of ['peek', 'half', 'full'] as const) {
            await setDetent(page, detent);
            await shot(detent);
          }
          await page.getByTestId('district-tab-food').click();
          await shot('food-places');
          await page.getByTestId('district-section-food').locator('button[aria-pressed]').nth(1).click();
          await shot('food-community');
          await setDetent(page, 'peek');
          await page.getByTestId('district-panel-minimize').click();
          await shot('minimized');
        }
      }
    }
  });
});

const STACK_STATES = {
  plain: '/?alertsStatus=live',
  food: '/?alertsStatus=live&lens=food',
  news: '/?alertsStatus=live&lens=news',
  weather: '/?alertsStatus=live&overlay=weather',
} as const;
type StackState = keyof typeof STACK_STATES;

async function openStack(
  page: Page,
  state: StackState,
  { lang = 'bn', theme = 'light', district = false } = {}
) {
  await page.goto('/');
  await page.evaluate(
    ([l, t]) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('ab.lang', l);
      localStorage.setItem('ab.theme', t);
    },
    [lang, theme]
  );
  await page.goto(`${STACK_STATES[state]}${district ? '&d=dhaka' : ''}`);
  await waitForMapReady(page);
  await expect(page.getByTestId('critical-alert-banner')).toBeVisible();
  // Developing events sit in the detached left-rail trigger with their count badge
  await expect(page.getByTestId('developing-menu-badge')).toBeAttached();
  if (district) await expect(page.getByTestId('district-panel-title')).toBeVisible();
}

/** Pixels by which the time bar's contents spill past its card, towards the launcher. */
async function timeBarSpill(page: Page): Promise<number> {
  return page.locator('[data-hud-zone="time-bar"]').evaluate((card) => {
    const right = card.getBoundingClientRect().right;
    return Math.max(
      0,
      ...Array.from(card.querySelectorAll('*'), (el) => el.getBoundingClientRect().right - right)
    );
  });
}

const launcher = (page: Page) => page.getByTestId('chat-launcher');

/** Polls, because the stack settles one frame after its content is measured. */
async function expectStackClear(page: Page, zones: string[]): Promise<ZoneBox[]> {
  await expect
    .poll(async () => {
      const boxes = await getVisibleZoneBoxes(page);
      const names = boxes.map((b) => b.zone);
      return [...zones.filter((z) => !names.includes(z)).map((z) => `${z} missing`), ...findOverlaps(boxes)];
    })
    .toEqual([]);
  return getVisibleZoneBoxes(page);
}

test.describe('Map UX bottom stack and companion (slice 3)', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
  });

  for (const vp of SLICE_1_VIEWPORTS) {
    const isPhone = vp.width < 768;

    for (const lang of ['bn', 'en']) {
      test(`bottom stack is clear with no panel at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        for (const [state, zones] of [
          ['plain', ['hint']],
          ['food', []],
          ['news', isPhone ? [] : ['time-bar']],
          ['weather', isPhone ? [] : ['time-bar']],
        ] as [StackState, string[]][]) {
          await test.step(state, async () => {
            await openStack(page, state, { lang });
            const boxes = await expectStackClear(page, [
              'companion',
              'map-controls',
              'dock',
              ...zones,
            ]);
            const box = (zone: string) => boxes.find((b) => b.zone === zone)!;

            await expectTouchTarget(page, 'chat-launcher');
            expect(box('companion').bottom).toBeLessThanOrEqual(box('dock').top);
            expect(vp.width - box('companion').right).toBeLessThanOrEqual(16);
            if (isPhone && (state === 'news' || state === 'weather')) {
              await expect(page.getByTestId('time-scrubber-mobile-toggle')).toBeVisible();
            }
            if (zones.includes('time-bar')) {
              expect(box('companion').left - box('time-bar').right).toBeGreaterThanOrEqual(8);
              expect(box('dock').top - box('time-bar').bottom).toBeCloseTo(8, 0);
              expect(await timeBarSpill(page)).toBe(0);
            }
            if (isPhone) {
              const order = ['dock', ...zones];
              for (let i = 1; i < order.length; i++) {
                expect(box(order[i]).bottom).toBeLessThanOrEqual(box(order[i - 1]).top);
              }
            }
          });
        }
        expect(errors).toEqual([]);
      });
    }

    test(`bottom stack is clear with the district panel open at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      for (const state of Object.keys(STACK_STATES) as StackState[]) {
        await test.step(state, async () => {
          await openStack(page, state, { district: true });
          if (isPhone) await setDetent(page, 'peek');
          await expectStackClear(page, ['panel', 'companion', 'map-controls']);
          await expectTouchTarget(page, 'chat-launcher');
        });
      }
      expect(errors).toEqual([]);
    });
  }

  for (const vp of SLICE_1_VIEWPORTS.filter((v) => v.width < 768)) {
    test(`launcher hides at half and full and returns at peek at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await openStack(page, 'plain', { district: true });
      for (const detent of ['half', 'full'] as const) {
        await setDetent(page, detent);
        await expect(launcher(page)).toHaveCount(0);
      }
      await setDetent(page, 'peek');
      await expect(launcher(page)).toBeVisible();
      await expectStackClear(page, ['panel', 'companion', 'map-controls']);

      await page.getByTestId('district-panel-minimize').click();
      await expect(launcher(page)).toBeVisible();
      await expectStackClear(page, ['panel', 'companion']);
    });
  }

  for (const vp of SLICE_1_VIEWPORTS.filter((v) => v.width >= 768)) {
    test(`event stepper joins the bottom stack at ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await openStack(page, 'news');
      await openSpotlightEvent(page);
      const boxes = await expectStackClear(page, ['event-stepper', 'companion', 'dock']);
      const box = (zone: string) => boxes.find((b) => b.zone === zone)!;
      expect(box('dock').top - box('event-stepper').bottom).toBeCloseTo(8, 0);
    });
  }

  test('the map controls follow the time bar when the bar grows', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStack(page, 'weather');
    await expectStackClear(page, ['time-bar', 'map-controls']);
    await page.locator('[data-hud-zone="time-bar"]').evaluate((el) => {
      el.style.paddingBottom = '260px';
    });
    await expectStackClear(page, ['time-bar', 'map-controls']);
  });

  for (const vp of SLICE_1_VIEWPORTS) {
    test(`map controls clear the stack once banners are dismissed at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(vp);
      for (const state of ['food', 'news', 'weather'] as const) {
        await test.step(state, async () => {
          await openStack(page, state);
          await page.getByTestId('critical-alert-dismiss').click();
          await expectStackClear(page, ['map-controls', 'dock', 'companion']);
          await expect(page.getByTestId('map-controls').getByRole('button')).toHaveCount(5);

          // On phones and narrow tablets (<1024px) the active key sits inside Layers; on wider desktops it renders bottom-left
          if (vp.width < 1024) {
            await openLayers(page);
            await page.getByTestId('map-key-toggle').click();
            await expect(page.getByTestId(`map-key-${state}`)).toBeVisible();
            await expectPopoverUncovered(page, 'layers-menu-popover');
          } else {
            await expect(page.getByTestId('map-key-drawer')).toBeVisible();
            await expect(page.getByTestId(`map-key-${state}`)).toBeVisible();
          }
        });
      }
    });
  }

  test('the hint dismiss button responds over 44px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openStack(page, 'plain');
    const box = (await page.getByTestId('first-run-hint-dismiss').boundingBox())!;
    // 21px from the centre, on each side, still lands on the button.
    const hits = await page.evaluate(
      ([x, y]) =>
        [[-21, 0], [21, 0], [0, -21], [0, 21]].map(([dx, dy]) =>
          document
            .elementFromPoint(x + dx, y + dy)
            ?.closest('[data-testid="first-run-hint-dismiss"]') !== null
        ),
      [box.x + box.width / 2, box.y + box.height / 2]
    );
    expect(hits).toEqual([true, true, true, true]);
  });

  test('the map attribution is not covered', async ({ page }) => {
    for (const vp of SLICE_1_VIEWPORTS) {
      await page.setViewportSize(vp);
      for (const state of ['plain', 'weather'] as const) {
        await openStack(page, state);
        const attribution = (await page.locator('.maplibregl-ctrl-attrib').boundingBox())!;
        // The strip has 2px of padding, which the dock already touches on phones.
        const covering = (await getVisibleZoneBoxes(page)).filter(
          (b) =>
            b.left < attribution.x + attribution.width &&
            b.right > attribution.x &&
            b.top < attribution.y + attribution.height &&
            b.bottom > attribution.y + 2
        );
        expect(covering.map((b) => b.zone), `${vp.width} ${state}`).toEqual([]);
      }
    }
  });

  // The licence needs the credit itself to be readable, so this samples its text, not the strip's box.
  const creditTextFailures = (page: Page) =>
    page.locator('.maplibregl-ctrl-attrib').evaluate((el) => {
      const inner = el.querySelector('.maplibregl-ctrl-attrib-inner')!;
      const text = inner.textContent ?? '';
      const out = ['OpenStreetMap', 'CARTO'].filter((name) => !text.includes(name)).map((name) => `${name} missing`);
      const range = document.createRange();
      range.selectNodeContents(inner);
      const lines = Array.from(range.getClientRects()).filter((r) => r.width > 2);
      if (lines.length === 0) out.push('no visible text');
      for (const r of lines) {
        for (let x = r.left + 1; x < r.right; x += 4) {
          for (const y of [r.top + 1, (r.top + r.bottom) / 2, r.bottom - 1]) {
            const hit = document.elementFromPoint(x, y);
            if (!hit || !el.contains(hit)) {
              const owner = hit?.closest('[data-hud-zone]')?.getAttribute('data-hud-zone') ?? hit?.tagName;
              out.push(`${Math.round(x)},${Math.round(y)} under ${owner}`);
            }
          }
        }
      }
      return out;
    });

  for (const vp of [{ width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    test(`the map credit stays readable below the district panel at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      for (const state of Object.keys(STACK_STATES) as StackState[]) {
        await test.step(state, async () => {
          await openStack(page, state, { district: true });
          await expect.poll(() => creditTextFailures(page)).toEqual([]);
        });
      }
      expect(errors).toEqual([]);
    });
  }

  test('the map credit is readable on phones', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    for (const vp of SLICE_1_VIEWPORTS.filter((v) => v.width < 768)) {
      await page.setViewportSize(vp);
      await openStack(page, 'plain');
      await expect.poll(() => creditTextFailures(page), { message: `${vp.width}x${vp.height}` }).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test('captures the bottom stack screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(1_800_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of SLICE_1_VIEWPORTS) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          const shot = async (name: string) => {
            await page.waitForTimeout(600);
            await page.screenshot({
              path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${name}.png`,
            });
          };
          for (const state of Object.keys(STACK_STATES) as StackState[]) {
            await openStack(page, state, { lang, theme });
            await shot(`${state}_closed`);
            if (vp.width < 768 && state !== 'plain') continue;
            await openStack(page, state, { lang, theme, district: true });
            if (vp.width >= 768) {
              await shot(`${state}_panel`);
              continue;
            }
            for (const detent of ['peek', 'half', 'full'] as const) {
              await setDetent(page, detent);
              await shot(`sheet-${detent}`);
            }
          }
        }
      }
    }
  });
});

const TIME_BAR = '[data-hud-zone="time-bar"]';
const PHONE_VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
];

/** Visible controls of the time bar that respond over less than 44x44px. */
async function smallTimeBarTargets(page: Page): Promise<string[]> {
  return page.locator(TIME_BAR).evaluate((card) =>
    Array.from(card.querySelectorAll<HTMLElement>('button, input'), (el) => {
      const r = el.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44
        ? ''
        : `${el.getAttribute('aria-label') ?? el.textContent} ${r.width}x${r.height}`;
    }).filter(Boolean)
  );
}

/** Pixels of horizontal overflow of the bar's card or any of its rows. */
async function timeBarOverflow(page: Page): Promise<number> {
  return page.locator(TIME_BAR).evaluate((card) =>
    Math.max(
      ...[card, ...card.querySelectorAll('div')].map((el) => el.scrollWidth - el.clientWidth)
    )
  );
}

test.describe('Map UX time bar (slice 4)', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
  });

  for (const vp of PHONE_VIEWPORTS) {
    for (const lang of ['bn', 'en']) {
      test(`mobile scrubber collapses to horizontal pill and expands to horizontal card at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        test.setTimeout(90_000);
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        for (const state of ['news', 'weather'] as const) {
          await test.step(state, async () => {
            await openStack(page, state, { lang });
            const toggle = page.getByTestId('time-scrubber-mobile-toggle');
            await expect(toggle).toBeVisible();
            await expectTouchTarget(page, 'time-scrubber-mobile-toggle');
            await toggle.click();
            const rail = page.getByTestId('time-scrubber-mobile-rail');
            await expect(rail).toBeVisible();
            await expect(rail.locator('input[type="range"]')).toBeVisible();
            expect(await timeBarSpill(page)).toBe(0);
            expect(await timeBarOverflow(page)).toBe(0);
            expect(await smallTimeBarTargets(page)).toEqual([]);
          });
        }
        expect(errors).toEqual([]);
      });
    }
  }

  for (const lang of ['bn', 'en']) {
    test(`localized date and readouts leave the URL values unchanged (${lang})`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize({ width: 360, height: 800 });
      await openStack(page, 'news', { lang });
      const mobileToggle = page.getByTestId('time-scrubber-mobile-toggle');
      await expect(mobileToggle).toBeVisible();
      await mobileToggle.click();
      await expect(page.getByTestId('time-scrubber-mobile-rail')).toBeVisible();
      const rail = page.getByTestId('time-scrubber-mobile-rail');
      await expect(rail).toContainText(lang === 'bn' ? 'সারাদিন' : /all day/i);

      const date = rail.getByLabel(lang === 'bn' ? 'সংবাদের তারিখ' : 'News date');
      await expect(date).toHaveAttribute('max', /^\d{4}-\d{2}-\d{2}$/);
      const initialDate = await date.inputValue();
      const maxDate = (await date.getAttribute('max'))!;
      expect(initialDate < maxDate).toBe(true);
      // A tap anywhere on the localized label opens the native picker.
      await page.evaluate(() => {
        HTMLInputElement.prototype.showPicker = function () {
          this.dataset.pickerOpened = 'true';
        };
      });
      await date.click();
      await expect(date).toHaveAttribute('data-picker-opened', 'true');

      await date.fill('2025-12-17');
      await expect(page).toHaveURL(/[?&]date=2025-12-17(&|$)/);

      await rail.locator('input[type="range"]').fill('845');
      await expect(page).toHaveURL(/[?&]time=14(%3A|:)05(&|$)/);
      await expect(rail).toContainText(lang === 'bn' ? '১৪:০৫' : '14:05');
      await mobileToggle.click();
      await expect(mobileToggle).toContainText(lang === 'bn' ? '১৪:০৫' : '14:05');

      await openStack(page, 'weather', { lang });
      await expect(page.getByTestId('time-scrubber-mobile-toggle')).toBeVisible();
      await page.getByTestId('time-scrubber-mobile-toggle').click();
      await page.getByTestId('time-scrubber-mobile-rail').locator('input[type="range"]').fill('6');
      await expect(page).toHaveURL(/[?&]hour=\d{2}(&|$)/);
      await page.getByTestId('time-scrubber-mobile-toggle').click();
      await expect(page.getByTestId('weather-time-offset')).toContainText(/In 6h|৬ ঘণ্টা পর/);
      expect(errors).toEqual([]);
    });
  }

  test('a very short screen keeps the map controls clear and the Layers menu scrollable', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 560 });
    await openStack(page, 'weather');
    await expect(page.getByTestId('time-scrubber-mobile-toggle')).toBeVisible();
    await expectStackClear(page, ['map-controls', 'companion']);
    await openLayers(page);
    await page.getByTestId('map-key-toggle').click();
    await expectPopoverUncovered(page, 'layers-menu-popover');
    await page.getByTestId('map-key-weather').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('map-key-weather')).toBeInViewport();
  });

  test('desktop stays compact, 8px above the dock', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const state of ['news', 'weather'] as const) {
      await openStack(page, state);
      const boxes = await expectStackClear(page, ['time-bar', 'dock']);
      const box = (zone: string) => boxes.find((b) => b.zone === zone)!;
      expect(box('dock').top - box('time-bar').bottom).toBeCloseTo(8, 0);
      // The weather bar carries its colour key above the slider
      expect(box('time-bar').bottom - box('time-bar').top).toBeLessThanOrEqual(
        state === 'weather' ? 96 : 56
      );
    }
  });

  test('captures the time bar screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(900_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of [...PHONE_VIEWPORTS, ...SLICE_1_VIEWPORTS.filter((v) => v.width >= 768)]) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          for (const state of ['news', 'weather'] as const) {
            for (const district of vp.width === 768 ? [false, true] : [false]) {
              await openStack(page, state, { lang, theme, district });
              await page.waitForTimeout(600);
              const bar = await page.locator(TIME_BAR).boundingBox();
              console.log(
                `${phase} ${state} ${vp.width}x${vp.height} ${lang} ${theme}${district ? ' panel' : ''}: ${bar?.width}x${bar?.height}`
              );
              await page.screenshot({
                path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${state}${district ? '_panel' : ''}.png`,
              });
            }
          }
        }
      }
    }
  });
});

const DOCK_SHORT_VIEWPORT = { width: 800, height: 460 };

interface DockItem {
  id: string;
  width: number;
  height: number;
  label: string;
  fontSize: number;
  stacked: boolean;
  /** Why the label does not read cleanly; empty when it does. */
  problems: string[];
}

/** Nineteen active alerts, so the dock has to fit a two-digit count. */
async function mockManyAlerts(page: Page) {
  await page.route(/\/api\/v1\/alerts(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({
        timezone: 'Asia/Dhaka',
        total_count: 19,
        items: Array.from({ length: 19 }, (_, i) => ({
          ...CRITICAL_ALERT,
          id: `a1e7c0de-0000-4000-8000-0000000000${String(i + 10)}`,
          external_id: `bmd:cyclone-${i + 10}`,
        })),
      }),
    })
  );
}

async function readDockItems(page: Page): Promise<DockItem[]> {
  return page.getByTestId('lens-dock').evaluate((dock) => {
    const dockRect = dock.getBoundingClientRect();
    const buttons = Array.from(dock.querySelectorAll<HTMLElement>('button'));
    return buttons.map((button, i) => {
      const r = button.getBoundingClientRect();
      const icon = button.querySelector('svg')!.getBoundingClientRect();
      const label = button.querySelector<HTMLElement>('[data-dock-label]');
      const count = button.querySelector<HTMLElement>('[data-dock-count]');
      const problems: string[] = [];
      if (r.left < dockRect.left || r.right > dockRect.right) problems.push('outside the dock');
      const next = buttons[i + 1]?.getBoundingClientRect();
      if (next && r.right > next.left + 0.5) problems.push('overlaps the next item');

      let text = { left: 0, right: 0, top: 0, bottom: 0 };
      if (label) {
        const range = document.createRange();
        range.selectNodeContents(label);
        const lines = Array.from(range.getClientRects());
        text = range.getBoundingClientRect();
        if (lines.length !== 1) problems.push(`${lines.length} lines`);
        if (label.scrollWidth - label.clientWidth > 1) problems.push('label clipped');
        if (text.left < r.left + 1 || text.right > r.right - 1) problems.push('wider than its button');
        if (text.top < r.top - 1 || text.bottom > r.bottom + 1) problems.push('taller than its button');
      }
      if (label && count) {
        const c = count.getBoundingClientRect();
        if (c.left < r.left || c.right > r.right || c.top < r.top) problems.push('count leaves its button');
        const apart =
          c.right <= text.left + 0.5 || c.left >= text.right - 0.5 || c.bottom <= text.top + 1;
        if (!apart) problems.push('count covers the label');
      }
      return {
        id: button.dataset.testid ?? '',
        width: r.width,
        height: r.height,
        label: label?.textContent ?? '',
        fontSize: label ? parseFloat(getComputedStyle(label).fontSize) : 0,
        stacked: Boolean(label) && text.top >= icon.bottom - 4 && text.left < icon.right,
        problems,
      };
    });
  });
}

const DOCK_LABELS = {
  bn: ['খাবার', 'খবর', 'ভ্রমণ', 'আবহাওয়া', 'সতর্কতা'],
  en: ['Food', 'News', 'Travel', 'Weather', 'Alerts'],
} as const;

test.describe('Map UX dock labels (slice 5)', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
    await mockManyAlerts(page);
  });

  for (const vp of SLICE_1_VIEWPORTS) {
    for (const lang of ['bn', 'en'] as const) {
      test(`dock labels are complete at ${vp.width}x${vp.height} (${lang})`, async ({ page }) => {
        test.setTimeout(90_000);
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);

        for (const district of vp.width < 768 ? [false] : [false, true]) {
          const stacked = vp.width < 768 || (vp.width === 768 && district);
          const expectLabels = async () => {
            await expect
              .poll(async () => {
                const items = await readDockItems(page);
                return {
                  labels: items.map((item) => item.label),
                  stacked: items.map((item) => item.stacked),
                  problems: items.flatMap((item) => item.problems.map((p) => `${item.id}: ${p}`)),
                };
              })
              .toEqual({
                labels: [...DOCK_LABELS[lang]],
                stacked: Array(5).fill(stacked),
                problems: [],
              });
            for (const item of await readDockItems(page)) {
              expect(item.width, item.id).toBeGreaterThanOrEqual(44);
              expect(item.height, item.id).toBeGreaterThanOrEqual(44);
              expect(item.fontSize, item.id).toBe(stacked ? 12 : 14);
            }
          };

          await test.step(district ? 'panel open' : 'panel closed', async () => {
            await openStack(page, 'plain', { lang, district });
            await expect(page.locator('[data-dock-count]')).toHaveCount(0);
            await expectLabels();
            await expectStackClear(page, ['dock', 'companion', 'map-controls']);

            const dock = (await page.getByTestId('lens-dock').boundingBox())!;
            if (vp.width < 768) {
              expect(dock.x).toBeCloseTo(12, 0);
              expect(dock.x + dock.width).toBeCloseTo(vp.width - 12, 0);
            }

            // The selected styles must not change the fit. Turning alerts on clears the lens.
            await page.getByTestId('overlay-option-alerts').click();
            await expect(page.getByTestId('overlay-option-alerts')).toHaveAttribute('aria-checked', 'true');
            await expectLabels();
            await page.getByTestId('lens-option-food').click();
            await page.getByTestId('overlay-option-weather').click();
            await expect(page.getByTestId('overlay-option-weather')).toHaveAttribute('aria-checked', 'true');
            await expectLabels();
            expect((await page.getByTestId('lens-dock').boundingBox())!.height).toBe(dock.height);
          });
        }
        expect(errors).toEqual([]);
      });
    }
  }

  test('a short viewport keeps icons only', async ({ page }) => {
    await page.setViewportSize(DOCK_SHORT_VIEWPORT);
    await openStack(page, 'plain');
    const dock = page.getByTestId('lens-dock');
    await expect(dock).toHaveText('');
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-label', 'খাবার');
    for (const item of await readDockItems(page)) {
      expect(item.width, item.id).toBeGreaterThanOrEqual(44);
      expect(item.height, item.id).toBeGreaterThanOrEqual(44);
    }
  });

  test('captures the dock screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(900_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of [...SLICE_1_VIEWPORTS, DOCK_SHORT_VIEWPORT]) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          for (const district of vp.width < 768 || vp.height < 500 ? [false] : [false, true]) {
            const name = `${phase}_${lang}_${theme}_${vp.width}x${vp.height}_dock${district ? '_panel' : ''}`;
            await openStack(page, 'plain', { lang, theme, district });
            await page.waitForTimeout(600);
            const dock = await page.getByTestId('lens-dock').boundingBox();
            console.log(`${name}: ${dock?.width}x${dock?.height}`);
            await page.screenshot({ path: `${outDir}/${name}.png` });
            if (vp.height < 500) continue;
            await page.getByTestId('lens-option-news').click();
            await page.mouse.move(5, 300);
            await page.waitForTimeout(600);
            await page.screenshot({ path: `${outDir}/${name}_news.png` });
            await page.getByTestId('overlay-option-alerts').click();
            await page.mouse.move(5, 300);
            await page.waitForTimeout(600);
            await page.screenshot({ path: `${outDir}/${name}_active.png` });
          }
        }
      }
    }
  });
});

const chat = (page: Page) => page.locator('[data-hud-zone="chat"]');
const chatClose = (page: Page) => chat(page).locator('header button');
const CHAT_VIEWPORTS = SLICE_1_VIEWPORTS;

/** One assistant turn whose only source links to the Dhaka district panel. */
async function mockChatAnswer(page: Page) {
  const events: [string, unknown][] = [
    [
      'sources',
      {
        sources: [
          {
            n: 1,
            type: 'help',
            title_bn: 'ঢাকা জেলা',
            title_en: 'Dhaka district',
            attribution: 'Aparajeyo Bangla',
            deep_link: '/?d=dhaka',
          },
        ],
      },
    ],
    ['delta', { text: 'ঢাকা [1]' }],
    ['done', {}],
  ];
  await page.route(/\/api\/v1\/chat$/, (route) =>
    route.fulfill({
      status: 200,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'content-type': 'text/event-stream',
      },
      body: events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''),
    })
  );
}

async function openChat(page: Page) {
  await launcher(page).click();
  await expect(chat(page)).toBeFocused();
}

async function chatBox(page: Page) {
  return (await chat(page).boundingBox())!;
}

/** Waits for the bottom stack measurement to settle, then returns the gap under the chat. */
async function expectChatAbove(page: Page, zone: string) {
  await expect
    .poll(async () => {
      const boxes = await getVisibleZoneBoxes(page);
      const under = boxes.find((b) => b.zone === zone);
      const panel = boxes.find((b) => b.zone === 'chat');
      return under && panel ? under.top - panel.bottom : -1;
    })
    .toBeGreaterThanOrEqual(7.5);
}

async function openRankedList(page: Page, lens: 'food' | 'travel') {
  await page.getByTestId(`${lens}-more-toggle`).click();
  if (lens === 'travel') {
    await page.getByTestId('travel-list-toggle').click();
  } else {
    await page
      .getByTestId('food-more-popover')
      .locator('button[aria-pressed]:has(svg.lucide-list-ordered)')
      .click();
  }
}

test.describe('Map UX chat placement and focus (slice 6)', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
    await mockChatAnswer(page);
  });

  for (const vp of CHAT_VIEWPORTS.filter((v) => v.width >= 768)) {
    test(`chat clears the dock and time bar at ${vp.width}x${vp.height}`, async ({ page }) => {
      test.setTimeout(150_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      for (const district of [false, true]) {
        for (const state of ['plain', 'news', 'weather'] as const) {
          await test.step(`${state}${district ? ' with panel' : ''}`, async () => {
            await openStack(page, state, { district });
            await openChat(page);
            await expect(launcher(page)).toHaveCount(0);
            await expect(page.getByTestId('companion-dock')).toHaveCount(0);
            await expectChatAbove(page, 'dock');
            if (state !== 'plain') await expectChatAbove(page, 'time-bar');

            const box = await chatBox(page);
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
            if (district) {
              const panel = (await sheet(page).boundingBox())!;
              expect(box.x + box.width).toBeLessThanOrEqual(panel.x);
            }
            const boxes = await getVisibleZoneBoxes(page);
            const under = boxes.find((b) => b.zone === (state === 'plain' ? 'dock' : 'time-bar'))!;
            console.log(
              `chat ${vp.width}x${vp.height} ${state}${district ? ' panel' : ''}: ${box.width}x${box.height}, gap ${under.top - box.y - box.height}px`
            );
            if (vp.width === 1440) expect(box.height).toBeCloseTo(600, 0);
          });
        }
      }
      expect(errors).toEqual([]);
    });
  }

  test('a very short window lets the chat cover the time bar but not the dock', async ({
    page,
  }) => {
    await page.setViewportSize(DOCK_SHORT_VIEWPORT);
    await openStack(page, 'news');
    await openChat(page);
    await expectChatAbove(page, 'dock');
    expect((await chatBox(page)).y).toBeGreaterThanOrEqual(0);
  });

  for (const vp of CHAT_VIEWPORTS) {
    test(`the close button is a full 44px target at ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      await openStack(page, 'plain');
      await openChat(page);
      const button = (await chatClose(page).boundingBox())!;
      const header = (await chat(page).locator('header').boundingBox())!;
      console.log(`close ${vp.width}x${vp.height}: ${JSON.stringify(button)}`);
      expect(button.width).toBeGreaterThanOrEqual(44);
      expect(button.height).toBeGreaterThanOrEqual(44);
      expect(button.x).toBeGreaterThanOrEqual(header.x);
      expect(button.y).toBeGreaterThanOrEqual(header.y);
      expect(button.x + button.width).toBeLessThanOrEqual(header.x + header.width);
      expect(button.y + button.height).toBeLessThanOrEqual(header.y + header.height);
    });
  }

  for (const theme of ['light', 'dark']) {
    test(`mobile chat is opaque and unblurred (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await openStack(page, 'plain', { theme });
      await openChat(page);
      await expect(chat(page)).toHaveCSS(
        'background-color',
        theme === 'light' ? 'rgb(255, 253, 249)' : 'rgb(18, 13, 9)'
      );
      await expect(chat(page).locator('section')).toHaveCSS('backdrop-filter', 'none');
      expect(await chatBox(page)).toEqual({ x: 0, y: 0, width: 360, height: 800 });
    });
  }

  for (const vp of [CHAT_VIEWPORTS[1], CHAT_VIEWPORTS[4]]) {
    test(`focus enters the chat and returns to the launcher at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openStack(page, 'plain');

      await openChat(page);
      await expect(chat(page).locator('textarea')).not.toBeFocused();
      await chatClose(page).click();
      await expect(launcher(page)).toBeFocused();

      await openChat(page);
      await page.keyboard.press('Escape');
      await expect(chat(page)).toHaveCount(0);
      await expect(launcher(page)).toBeFocused();
      expect(errors).toEqual([]);
    });
  }

  test('focus falls back to search when the launcher is hidden', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStack(page, 'food');
    await openRankedList(page, 'food');
    await openChat(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await chatClose(page).click();
    await expect(launcher(page)).toHaveCount(0);
    await expect(page.getByTestId('search-input')).toBeFocused();
  });

  for (const vp of [CHAT_VIEWPORTS[1], CHAT_VIEWPORTS[4]]) {
    test(`a chat link leaves focus in the panel at ${vp.width}x${vp.height}`, async ({ page }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openStack(page, 'plain');
      await openChat(page);
      await chat(page).locator('textarea').fill('ঢাকা');
      await chat(page).locator('textarea').press('Enter');
      await page.getByTestId('source-chip').click();

      await expect(page.getByTestId('district-panel-title')).toBeVisible();
      await expect(page.locator('#map-panel-heading')).toBeFocused();
      await expect(chat(page)).toHaveCount(vp.width < 768 ? 0 : 1);
      // Still there once every focus frame has run.
      await page.waitForTimeout(300);
      await expect(page.locator('#map-panel-heading')).toBeFocused();
      expect(errors).toEqual([]);
    });
  }

  for (const lens of ['food', 'travel'] as const) {
    test(`the launcher hides on mobile while the ${lens} ranked list is open`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`/?lens=${lens}`);
      await waitForMapReady(page);
      await expect(launcher(page)).toBeVisible();
      await openRankedList(page, lens);
      await expect(
        lens === 'travel'
          ? page.getByTestId('travel-ranked-list')
          : page.getByRole('region', { name: 'খাবারের জায়গার তালিকা' })
      ).toBeAttached();
      await expect(launcher(page)).toHaveCount(0);
    });
  }

  test('captures the chat screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(900_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of CHAT_VIEWPORTS) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          for (const [name, state, district] of [
            ['chat', 'plain', false],
            ['chat_news', 'news', false],
            ['chat_panel', 'plain', true],
          ] as const) {
            if (vp.width < 768 && name !== 'chat') continue;
            await openStack(page, state, { lang, theme, district });
            await launcher(page).click();
            await expect(chat(page)).toBeVisible();
            await page.waitForTimeout(600);
            await page.screenshot({
              path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${name}.png`,
            });
          }
        }
      }
    }
  });
});

const FILTER_STATES = {
  food: { url: '/?alertsStatus=live&lens=food&fd=dhaka', bar: 'food-filter-bar', more: 'food-more-toggle' },
  travel: { url: '/?alertsStatus=live&lens=travel&td=dhaka', bar: 'travel-filter-bar', more: 'travel-more-toggle' },
  alerts: { url: '/?alertsStatus=live&overlay=alerts', bar: 'alerts-filter-bar', more: 'alerts-more-toggle' },
  weather: { url: '/?alertsStatus=live&overlay=weather', bar: 'weather-filter-bar', more: null },
} as const;
type FilterState = keyof typeof FILTER_STATES;

async function openFilterState(
  page: Page,
  state: FilterState,
  { lang = 'bn', theme = 'light' } = {}
) {
  await page.goto('/');
  await page.evaluate(
    ([l, t]) => {
      localStorage.clear();
      sessionStorage.clear();
      localStorage.setItem('ab.lang', l);
      localStorage.setItem('ab.theme', t);
    },
    [lang, theme]
  );
  await page.goto(FILTER_STATES[state].url);
  await waitForMapReady(page);
  const isPhoneVp = (page.viewportSize()?.width ?? 1280) < 768;
  if (!(isPhoneVp && (state === 'food' || state === 'travel' || state === 'alerts'))) {
    await expect(page.getByTestId(FILTER_STATES[state].bar)).toBeVisible();
  }
}

/**
 * Hit-tests the controls under `scope`: from 21.5px either side of each control's centre, the point
 * must land on that control (a pseudo-element hit area counts), so a clipped or overlapped hit area
 * fails here even when the box is large enough.
 */
async function hitAreaFailures(page: Page, scope: string, selector: string): Promise<string[]> {
  const controls = page.locator(
    selector
      .split(',')
      .map((part) => `${scope} ${part.trim()}`)
      .join(', ')
  );
  const total = await controls.count();
  const failures: string[] = [];
  for (let i = 0; i < total; i++) {
    const control = controls.nth(i);
    if (!(await control.isVisible())) continue;
    await control.scrollIntoViewIfNeeded();
    const label = await control.evaluate(
      (el) => el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24) ?? el.tagName
    );
    const misses = await control.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const out: string[] = [];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // The farthest-from-centre points a 44px area owns on each axis. Corners are skipped (pills
      // are rounded) and 21.5 leaves half a pixel for sub-pixel layout, so a 44px row is not
      // failed by a neighbour's rounding.
      for (const [dx, dy] of [
        [0, 0],
        [0, -21.5],
        [0, 21.5],
        [-21.5, 0],
        [21.5, 0],
      ]) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !el.contains(hit))
          out.push(`(${dx},${dy}) hit ${hit ? (hit.getAttribute('data-testid') ?? hit.tagName + ':' + (hit.textContent ?? '').slice(0, 20)) : 'nothing'}`);
      }
      return out;
    });
    if (misses.length > 0) failures.push(`${label}: missed at ${misses.join(' ')}`);
  }
  return failures;
}

test.describe('Map UX filters and touch targets (slice 7)', () => {
  test.beforeEach(async ({ page }) => {
    // Registered first so the specific mocks below win: search also calls Food and Travel.
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
  });

  const PHONES = SLICE_1_VIEWPORTS.filter((v) => v.width < 768);

  for (const vp of PHONES) {
    test(`filter controls respond over 44px at ${vp.width}x${vp.height}`, async ({ page }) => {
      test.setTimeout(150_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      for (const [state, lang, theme] of [
        ['food', 'bn', 'light'],
        ['travel', 'en', 'dark'],
        ['alerts', 'bn', 'dark'],
        ['weather', 'en', 'light'],
      ] as [FilterState, string, string][]) {
        await test.step(`${state} ${lang} ${theme}`, async () => {
          await openFilterState(page, state, { lang, theme });
          if (state !== 'weather') {
            await openLayers(page);
            await expect(page.getByTestId('layers-lens-filters')).toBeVisible();
            const bar = `[data-testid="layers-lens-filters"] [data-testid="${FILTER_STATES[state].bar}"]`;
            expect(await hitAreaFailures(page, bar, 'button, [role="radio"]')).toEqual([]);
          }
        });
      }
      expect(errors).toEqual([]);
    });
  }

  test('the district chip clear button responds over 44px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    for (const state of ['food', 'travel'] as const) {
      await openFilterState(page, state);
      await openLayers(page);
      expect(
        await hitAreaFailures(page, `[data-testid="${state}-district-chip"]`, 'button')
      ).toEqual([]);
    }
  });

  test('search input, clear button and result rows respond over 44px on phones', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = collectConsoleErrors(page);
    for (const vp of PHONES) {
      await page.setViewportSize(vp);
      await openStack(page, 'plain');
      const input = page.getByTestId('search-input');
      await input.fill('Dhaka');
      await expect(page.getByTestId('search-results-dropdown')).toBeVisible();
      const inputBox = (await input.boundingBox())!;
      expect(inputBox.height, `${vp.width}x${vp.height} input height`).toBeGreaterThanOrEqual(44);

      expect(
        await hitAreaFailures(page, 'body', '[data-testid="search-input"], button[aria-label*="lear"], button[aria-label*="ুছ"]')
      ).toEqual([]);
      const rows = page.locator('[data-testid="search-results-dropdown"] [role="option"]');
      expect(await rows.count()).toBeGreaterThan(0);
      for (let i = 0; i < (await rows.count()); i++) {
        expect((await rows.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await expectStackClear(page, ['dock']);
    }
    expect(errors).toEqual([]);
  });

  test('a rail shows a fade where chips are hidden and the last Bangla chip can be reached', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openFilterState(page, 'food');
    const rail = page.getByTestId('food-filter-bar').locator('[data-scroll-rail]');
    const video = page.getByTestId('food-video-filter');
    await expect(video).toContainText('ভিডিও রিভিউ');

    const fits = await rail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    if (!fits) {
      await expect(rail).toHaveAttribute('data-fade-end', 'true');
      await expect(rail).toHaveAttribute('data-fade-start', 'false');
    }
    await video.scrollIntoViewIfNeeded();
    const inside = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="food-video-filter"]')!.getBoundingClientRect();
      const p = document
        .querySelector('[data-testid="food-filter-bar"] [data-scroll-rail]')!
        .getBoundingClientRect();
      return r.left >= p.left - 0.5 && r.right <= p.right + 0.5;
    });
    expect(inside).toBe(true);
    // The label never clips inside its chip.
    expect(await video.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    // Scrolled to the far end, only the start fade is left.
    await rail.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    if (!fits) {
      await expect(rail).toHaveAttribute('data-fade-end', 'false');
      await expect(rail).toHaveAttribute('data-fade-start', 'true');
    }
  });

  test('a rail does not clip the top or bottom of a chip hit area or focus ring', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openFilterState(page, 'travel', { lang: 'en' });
    await openLayers(page);
    await expect(page.getByTestId('layers-lens-filters')).toBeVisible();
    await expect(page.getByTestId('travel-filter-bar')).toBeVisible();
    const clipped = await page.evaluate(() => {
      const rail = document.querySelector<HTMLElement>(
        '[data-testid="layers-lens-filters"] [data-testid="travel-filter-bar"] [data-scroll-rail]'
      )!;
      const rr = rail.getBoundingClientRect();
      return Array.from(rail.querySelectorAll<HTMLElement>('button')).flatMap((b) => {
        const r = b.getBoundingClientRect();
        const cy = r.top + r.height / 2;
        return cy - 22 < rr.top - 0.5 || cy + 22 > rr.bottom + 0.5 ? [b.textContent] : [];
      });
    });
    expect(clipped).toEqual([]);
  });

  test('the event stepper day chips scroll in a ScrollRail', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openStack(page, 'news');
    await openSpotlightEvent(page);
    await expect(
      page.getByTestId('developing-event-stepper').locator('[data-scroll-rail]')
    ).toBeVisible();
  });

  test('captures the filter screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(1_200_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of SLICE_1_VIEWPORTS) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          await page.setViewportSize(vp);
          for (const state of Object.keys(FILTER_STATES) as FilterState[]) {
            await openFilterState(page, state, { lang, theme });
            await page.waitForTimeout(400);
            const prefix = `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}`;
            await page.screenshot({ path: `${prefix}_${state}.png` });
            const more = FILTER_STATES[state].more;
            if (more && vp.width <= 390) {
              await page.getByTestId(more).click();
              await page.waitForTimeout(300);
              await page.screenshot({ path: `${prefix}_${state}_more.png` });
            }
          }
          await openStack(page, 'plain', { lang, theme });
          await page.getByTestId('search-input').fill('Dhaka');
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_search.png` });
        }
      }
    }
  });
});

const TABLET = { width: 768, height: 1024 };
const newsDrawer = (page: Page) =>
  page.locator('aside[aria-label="সংবাদের বিস্তারিত"], aside[aria-label="News cluster details"]');

/** The national story's and the alert's details, so their drawers open without a backend. */
async function mockDrawerDetails(page: Page) {
  const json = (body: unknown) => ({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route(/\/api\/v1\/pins\/news\//, (route) => route.fulfill(json(NATIONAL_CLUSTERS[0])));
  await page.route(new RegExp(`/api/v1/alerts/${CRITICAL_ALERT.id}`), (route) =>
    route.fulfill(json(CRITICAL_ALERT))
  );
}

/** Opens the News lens with the alerts filters, then the first national story's drawer. */
async function openNewsDrawer(page: Page, { lang = 'bn', theme = 'light' } = {}) {
  await openStack(page, 'news', { lang, theme });
  await page.getByTestId('national-news-toggle').click();
  await page.getByTestId('national-news-list').getByRole('button').first().click();
  await expect(newsDrawer(page)).toBeVisible();
}

/**
 * How a banner's headline reads: text cut to one line with an ellipsis (`truncated`), text that
 * loses lines below a line clamp (`clamped`), the headline's width and its visible line count.
 */
async function bannerHeadline(page: Page, zone: string) {
  return page.locator(`[data-hud-zone="${zone}"]`).evaluate((banner) => {
    const nodes = Array.from(banner.querySelectorAll<HTMLElement>('p, span, button')).filter(
      (el) => el.clientWidth > 0
    );
    const label = (el: HTMLElement) => (el.textContent ?? '').trim().slice(0, 30);
    // Bangla glyphs overshoot by a few px; a hidden line is half a line or more.
    const clamped = nodes.filter((el) => el.scrollHeight - el.clientHeight > 8).map(label);
    const truncated = nodes.filter((el) => el.scrollWidth - el.clientWidth > 1).map(label);
    const headline = banner.querySelector<HTMLElement>('[data-banner-headline]');
    const lineHeight = headline ? parseFloat(getComputedStyle(headline).lineHeight) : 0;
    return {
      truncated,
      clamped,
      width: headline ? Math.round(headline.getBoundingClientRect().width) : 0,
      lines: headline && lineHeight ? Math.round(headline.clientHeight / lineHeight) : 0,
    };
  });
}

/** The popover lies inside the viewport, and its corners and centre are not under anything. */
async function expectPopoverUncovered(page: Page, testId: string) {
  const popover = page.getByTestId(testId);
  await expect(popover).toBeVisible();
  const report = await popover.evaluate((content) => {
    // The Popover's own panel; some test ids sit on the content inside it
    const el = content.closest<HTMLElement>('[role="dialog"]') ?? content;
    const r = el.getBoundingClientRect();
    const inset = 4;
    const points = [
      [r.left + inset, r.top + inset],
      [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset],
      [r.right - inset, r.bottom - inset],
      [r.left + r.width / 2, r.top + r.height / 2],
    ];
    return {
      inside:
        r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      covered: points.flatMap(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        if (el.contains(hit)) return [];
        const owner = hit?.closest('[data-hud-zone], [data-testid], aside');
        return [
          `${Math.round(x)},${Math.round(y)} under ${owner?.getAttribute('data-hud-zone') ?? owner?.getAttribute('data-testid') ?? owner?.tagName ?? hit?.tagName}`,
        ];
      }),
    };
  });
  expect(report, testId).toEqual({ inside: true, covered: [] });
}

/** Boxes of the HUD zones by name, after the stack has settled with no overlap. */
async function tabletBoxes(page: Page, zones: string[]) {
  const boxes = await expectStackClear(page, zones);
  return (zone: string) => boxes.find((b) => b.zone === zone)!;
}

test.describe('Map UX tablet layout (slice 8)', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
    await mockDrawerDetails(page);
    await mockChatAnswer(page);
  });

  for (const lang of ['bn', 'en']) {
    test(`the panel docks under the first top-bar row beside filters and banners (${lang})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(TABLET);

      await openStack(page, 'plain', { lang, district: true });
      const withoutFilters = (await sheet(page).boundingBox())!.y;

      await openStack(page, 'food', { lang, district: true });
      await expect(page.getByTestId('mobile-food-filters-row')).toBeVisible();
      const box = await tabletBoxes(page, ['panel', 'filters', 'alert-banner', 'search', 'app']);
      console.log(
        `768 ${lang}: panel top ${box('panel').top} (without filters ${withoutFilters}), filters bottom ${box('filters').bottom}`
      );
      expect(Math.abs(box('panel').top - withoutFilters)).toBeLessThanOrEqual(8);
      expect(box('panel').top).toBeLessThan(box('filters').bottom);
      expect(box('panel').top).toBeGreaterThanOrEqual(box('search').bottom);
      expect(box('panel').top).toBeGreaterThanOrEqual(box('app').bottom);
      for (const zone of ['filters', 'alert-banner']) {
        expect(box('panel').left - box(zone).right, zone).toBeGreaterThanOrEqual(8);
      }
      expect(box('alert-banner').top).toBeGreaterThanOrEqual(box('filters').bottom);

      const alert = await bannerHeadline(page, 'alert-banner');
      expect(alert.truncated, 'alert headline truncated').toEqual([]);
      expect(alert.clamped, 'alert headline clamped').toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('alert and national headlines stay readable beside the panel', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize(TABLET);
    for (const lang of ['bn', 'en']) {
      await openStack(page, 'news', { lang, district: true });
      const box = await tabletBoxes(page, ['panel', 'alert-banner', 'national-news']);
      for (const testId of ['alert-banner', 'national-news']) {
        const headline = await bannerHeadline(page, testId);
        console.log(`768 ${lang} ${testId}: ${JSON.stringify(headline)}`);
        // The phone layout (PRD decision 3): up to two lines, never cut to one line
        expect(headline.truncated, `${testId} truncated to one line`).toEqual([]);
        expect(headline.width, `${testId} headline width`).toBeGreaterThanOrEqual(160);
        if (headline.clamped.length > 0) expect(headline.lines, `${testId} lines`).toBe(2);
      }
      // The whole alert headline fits
      expect((await bannerHeadline(page, 'alert-banner')).clamped).toEqual([]);
      expect(box('panel').left - box('national-news').right).toBeGreaterThanOrEqual(8);
      for (const id of ['critical-alert-view', 'critical-alert-dismiss', 'national-news-toggle']) {
        await expectTouchTarget(page, id);
      }
    }
    expect(errors).toEqual([]);
  });

  test('a news drawer docks under the first row with the banners and time bar beside it', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize(TABLET);
    await openNewsDrawer(page);
    const drawer = (await newsDrawer(page).boundingBox())!;
    const box = await tabletBoxes(page, [
      'search',
      'app',
      'alert-banner',
      'national-news',
      'time-bar',
      'dock',
      'companion',
    ]);
    console.log(`768 news drawer top ${drawer.y}`);
    expect(drawer.y).toBeGreaterThanOrEqual(box('app').bottom);
    expect(drawer.y - box('app').bottom).toBeLessThanOrEqual(12);
    for (const zone of ['alert-banner', 'national-news', 'time-bar', 'dock', 'companion']) {
      expect(drawer.x - box(zone).right, zone).toBeGreaterThanOrEqual(8);
    }
    expect(errors).toEqual([]);
  });

  test('alerts filters and their more popover stay beside an alert drawer', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize(TABLET);
    await openFilterState(page, 'alerts');
    const withoutDrawer = (await page.getByTestId('alerts-filter-bar').boundingBox())!;
    // The Alerts lens has no alert banner, so the bell opens the drawer
    await expect(page.getByTestId('critical-alert-banner')).toHaveCount(0);
    await openFirstAlertFromBell(page);
    const drawer = page.getByTestId('alert-detail-drawer');
    await expect(drawer).toBeVisible();
    const drawerBox = (await drawer.boundingBox())!;
    const bar = (await page.getByTestId('alerts-filter-bar').boundingBox())!;
    console.log(`768 alert drawer top ${drawerBox.y}, alerts filters ${bar.y}-${bar.y + bar.height}`);
    expect(drawerBox.y).toBeLessThan(bar.y + bar.height);
    expect(bar.y).toBeCloseTo(withoutDrawer.y, 0);
    expect(drawerBox.x - (bar.x + bar.width)).toBeGreaterThanOrEqual(8);
    await expectStackClear(page, ['filters']);

    await page.getByTestId('alerts-more-toggle').click();
    await expectPopoverUncovered(page, 'alerts-more-popover');
    expect(errors).toEqual([]);
  });

  test('the bell popover opens over the panel', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await openStack(page, 'plain', { district: true });
    await page.getByTestId('alert-bell-toggle').click();
    await expectPopoverUncovered(page, 'alert-bell-popover');
  });

  for (const lens of ['food', 'travel'] as const) {
    test(`the ${lens} more popover opens fully beside the panel`, async ({ page }) => {
      await page.setViewportSize(TABLET);
      await page.goto(`/?alertsStatus=live&lens=${lens}&d=dhaka`);
      await waitForMapReady(page);
      await expect(page.getByTestId('district-panel-title')).toBeVisible();
      await page.getByTestId(`${lens}-more-toggle`).click();
      await expectPopoverUncovered(page, `${lens}-more-popover`);
    });
  }

  test('the news time bar stays compact beside the panel', async ({ page }) => {
    await page.setViewportSize(TABLET);
    for (const lang of ['bn', 'en']) {
      await openStack(page, 'news', { lang, district: true });
      const box = await tabletBoxes(page, ['panel', 'time-bar', 'dock', 'companion']);
      const height = box('time-bar').bottom - box('time-bar').top;
      console.log(`768 ${lang} news time bar beside panel: ${box('time-bar').right - box('time-bar').left}x${height}`);
      expect(height).toBeLessThanOrEqual(112);
      expect(await timeBarSpill(page)).toBe(0);
    }
  });

  test('chat clears the dock, time bar and panel', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize(TABLET);
    for (const state of ['plain', 'news'] as const) {
      await openStack(page, state, { district: true });
      await openChat(page);
      await expectChatAbove(page, state === 'plain' ? 'dock' : 'time-bar');
      const box = await chatBox(page);
      const panel = (await sheet(page).boundingBox())!;
      const banners = (await page.locator('[data-hud-zone="banners"]').boundingBox())!;
      console.log(`768 chat ${state} beside panel: top ${box.y}, height ${box.height}, banners bottom ${banners.y + banners.height}`);
      expect(box.x + box.width).toBeLessThanOrEqual(panel.x);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y - (banners.y + banners.height)).toBeGreaterThanOrEqual(7.5);
      await chatClose(page).click();
    }
    expect(errors).toEqual([]);
  });

  test('the map behind mobile chat is inert', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await openStack(page, 'plain');
    const isInert = (selector: string) =>
      page.locator(selector).first().evaluate((el) => el.closest('[inert]') !== null);
    expect(await isInert('[data-testid="search-input"]')).toBe(false);

    await openChat(page);
    for (const selector of [
      '[data-testid="search-input"]',
      '[data-hud-zone="map-controls"]',
      '[data-testid="lens-dock"]',
      '.maplibregl-canvas',
    ]) {
      expect(await isInert(selector), selector).toBe(true);
    }
    expect(await isInert('[data-hud-zone="chat"]')).toBe(false);
    // Tab never reaches a control behind the chat. Past the chat's last control it may leave the
    // page for the browser's own UI, which leaves the body focused.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el.closest('[data-hud-zone="chat"]')) return 'ok';
        return `${el.tagName} ${el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? ''}`;
      });
      expect(focused, `tab ${i + 1}`).toBe('ok');
    }

    await chatClose(page).click();
    expect(await isInert('[data-testid="search-input"]')).toBe(false);
    await expect(launcher(page)).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('desktop chat leaves the map interactive', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStack(page, 'plain');
    await openChat(page);
    expect(
      await page.getByTestId('search-input').evaluate((el) => el.closest('[inert]') !== null)
    ).toBe(false);
  });

  test('captures the tablet screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(900_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const lang of ['bn', 'en']) {
      for (const theme of ['light', 'dark']) {
        const shot = async (vp: { width: number; height: number }, name: string) => {
          await page.waitForTimeout(600);
          await page.screenshot({
            path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${name}.png`,
          });
        };
        await page.setViewportSize(TABLET);
        for (const state of ['plain', 'food', 'news', 'weather'] as const) {
          await openStack(page, state, { lang, theme, district: true });
          const panelTop = (await sheet(page).boundingBox())!.y;
          const bar =
            state === 'news' || state === 'weather'
              ? await page.locator(TIME_BAR).boundingBox()
              : null;
          console.log(
            `${phase} ${lang} ${theme} ${state}_panel: panel top ${panelTop}${bar ? `, time bar ${bar.width}x${bar.height}` : ''}`
          );
          await shot(TABLET, `${state}_panel`);
        }
        await page.goto('/?alertsStatus=live&lens=travel&d=dhaka');
        await waitForMapReady(page);
        await shot(TABLET, 'travel_panel');
        await openFilterState(page, 'alerts', { lang, theme });
        await openFirstAlertFromBell(page);
        await expect(page.getByTestId('alert-detail-drawer')).toBeVisible();
        await shot(TABLET, 'alerts_drawer');
        await openNewsDrawer(page, { lang, theme });
        await shot(TABLET, 'news_drawer');
        await openStack(page, 'news', { lang, theme, district: true });
        await openChat(page);
        await shot(TABLET, 'chat_news_panel');

        const phone = { width: 360, height: 640 };
        await page.setViewportSize(phone);
        await openStack(page, 'plain', { lang, theme });
        await page.getByTestId('search-input').fill('Dhaka');
        await shot(phone, 'search');
        await openStack(page, 'plain', { lang, theme });
        await openChat(page);
        await shot(phone, 'chat');
      }
    }
  });
});

const SLICE_9_PHONES = [
  { width: 360, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
];
const alertDrawer = (page: Page) => page.getByTestId('alert-detail-drawer');
const eventDrawer = (page: Page) => page.getByTestId('developing-event-drawer');

/** Opens an alert's drawer from the bell, the only list of alerts while the Alerts lens is on. */
async function openFirstAlertFromBell(page: Page) {
  await page.getByTestId('alert-bell-toggle').click();
  await page.getByTestId('alert-bell-popover').locator('[data-severity]').first().click();
}

/** Opens the alert drawer from the critical alert banner. */
async function openAlertDrawer(page: Page, { lang = 'bn', theme = 'light' } = {}) {
  await openStack(page, 'plain', { lang, theme });
  await page.getByTestId('critical-alert-view').click();
  await expect(alertDrawer(page)).toBeVisible();
}

/** Opens the spotlight event's drawer (and its stepper) from the News lens. */
async function openEventDrawer(page: Page, { lang = 'bn', theme = 'light' } = {}) {
  await openStack(page, 'news', { lang, theme });
  await openSpotlightEvent(page);
  await expect(eventDrawer(page)).toBeVisible();
  await expect(page.getByTestId('developing-event-stepper')).toBeVisible();
}

/** The computed `backdrop-filter` of every element the locator matches. */
async function backdropFilters(locator: ReturnType<Page['locator']>): Promise<string[]> {
  return locator.evaluateAll((els) =>
    els.map((el) => {
      const style = getComputedStyle(el);
      return style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter') || 'none';
    })
  );
}

/**
 * Text that sits straight on the drawer's surface and reads below 4.5:1 against it. The surface is
 * blended over black and over white, so a see-through surface counts at its worst.
 */
async function lowContrastText(locator: ReturnType<Page['locator']>): Promise<string[]> {
  return locator.evaluate((surface) => {
    // Computed colours may be oklab() or color(); a canvas pixel turns any of them into sRGB
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const parse = (c: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0, 0, 0, 0)';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
    };
    const over = (
      top: { r: number; g: number; b: number; a: number },
      under: { r: number; g: number; b: number }
    ) => ({
      r: top.r * top.a + under.r * (1 - top.a),
      g: top.g * top.a + under.g * (1 - top.a),
      b: top.b * top.a + under.b * (1 - top.a),
    });
    const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const bg = parse(getComputedStyle(surface).backgroundColor);
    const backs = [over(bg, { r: 0, g: 0, b: 0 }), over(bg, { r: 255, g: 255, b: 255 })];

    const failures: string[] = [];
    let checked = 0;
    const walker = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || seen.has(el) || !(node.textContent ?? '').trim()) continue;
      seen.add(el);
      if (el.getClientRects().length === 0) continue;
      // Only text on the surface itself: skip chips, badges and buttons with their own fill
      let onSurface = true;
      for (let a: Element | null = el; a && a !== surface; a = a.parentElement) {
        if (parse(getComputedStyle(a).backgroundColor).a > 0) {
          onSurface = false;
          break;
        }
      }
      if (!onSurface) continue;
      const style = getComputedStyle(el);
      const fg = parse(style.color);
      checked += 1;
      const worst = Math.min(...backs.map((b) => ratio(lum(over(fg, b)), lum(b))));
      if (worst < 4.5) {
        failures.push(`${(el.textContent ?? '').trim().slice(0, 24)} ${style.color} ${worst.toFixed(2)}`);
      }
    }
    return checked > 0 ? failures : ['no text checked'];
  });
}

test.describe('Map UX drawers, blur and viewport (slice 9)', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
    await mockDrawerDetails(page);
    await mockChatAnswer(page);
  });

  test('only / opts into viewport-fit=cover and keeps its SEO block and 2 font preloads', async ({
    page,
    request,
  }) => {
    const root = await request.get('/');
    const html = await root.text();
    expect(html).toMatch(
      /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"\/>/
    );
    expect(html).toContain(
      '<h1 id="site-summary-heading">অপরাজেয় বাংলা: বাংলাদেশের ৬৪ জেলার নাগরিক তথ্য মানচিত্র</h1>'
    );
    expect(html).toContain('<a href="/home" tabindex="-1">');
    const fontPreloads = (root.headers()['link'] ?? '')
      .split(/,\s*(?=<)/)
      .filter((l) => /rel=preload/.test(l) && /as="font"/.test(l));
    expect(fontPreloads).toHaveLength(2);

    const home = await (await request.get('/home')).text();
    expect(home).toContain('<meta name="viewport" content="width=device-width, initial-scale=1"/>');
    expect(home).not.toContain('viewport-fit');

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/?alertsStatus=live');
    await waitForMapReady(page);
    await expect(page.locator('h1#site-summary-heading')).toHaveCount(1);
  });

  for (const vp of [...SLICE_9_PHONES, TABLET, { width: 1440, height: 900 }]) {
    test(`the three drawers share one crisp shell at ${vp.width}x${vp.height}`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      const mobile = vp.width < 768;
      const shells: { radius: string; bg: string }[] = [];

      for (const kind of ['news', 'alert', 'event'] as const) {
        if (kind === 'news') await openNewsDrawer(page);
        if (kind === 'alert') await openAlertDrawer(page);
        if (kind === 'event') await openEventDrawer(page);
        const drawer =
          kind === 'news' ? newsDrawer(page) : kind === 'alert' ? alertDrawer(page) : eventDrawer(page);

        // Focus moves into the drawer, so it never stays on the body
        await expect
          .poll(() => drawer.evaluate((el) => el.contains(document.activeElement)))
          .toBe(true);

        expect(await backdropFilters(drawer), `${kind} drawer`).toEqual(['none']);
        expect(await lowContrastText(drawer), `${kind} contrast`).toEqual([]);

        const close = drawer.locator('[data-drawer-close]');
        const closeBox = (await close.boundingBox())!;
        expect(closeBox.width, `${kind} close width`).toBeGreaterThanOrEqual(44);
        expect(closeBox.height, `${kind} close height`).toBeGreaterThanOrEqual(44);

        if (mobile) {
          await expect(drawer.locator('[data-testid="sheet-detent-handle"]')).toHaveCount(1);
          await expect(drawer).toHaveAttribute('data-detent', 'peek');
          await sheetSettled(page);
          const peekBox = (await drawer.boundingBox())!;
          expect(Math.abs(peekBox.height - 0.3 * vp.height), `${kind} peek height`).toBeLessThanOrEqual(2);
          expect(peekBox.y + peekBox.height).toBeCloseTo(vp.height, 0);

          if (kind === 'event') {
            const stepperPeek = (await page.getByTestId('developing-event-stepper').boundingBox())!;
            expect(stepperPeek.y + stepperPeek.height, 'stepper above peek event sheet').toBeLessThanOrEqual(peekBox.y);
            expect(stepperPeek.y).toBeGreaterThanOrEqual(0);

            await setDetent(page, 'half');
            await sheetSettled(page);
            const halfBox = (await drawer.boundingBox())!;
            expect(Math.abs(halfBox.height - 0.5 * vp.height), 'event half height').toBeLessThanOrEqual(2);
            const stepperHalf = (await page.getByTestId('developing-event-stepper').boundingBox())!;
            expect(stepperHalf.y + stepperHalf.height, 'stepper above half event sheet').toBeLessThanOrEqual(halfBox.y);
            expect(stepperHalf.y).toBeGreaterThanOrEqual(0);
          }

          if (vp.height >= 500) {
            await setDetent(page, 'full');
            await sheetSettled(page);
            const modalBackdrop = page.getByTestId('sheet-modal-backdrop');
            await expect(modalBackdrop).toBeVisible();
            expect(await backdropFilters(modalBackdrop), `${kind} full modal backdrop`).toEqual(['none']);
          }
        } else {
          await expect(drawer.locator('[data-testid="sheet-detent-handle"]')).toHaveCount(0);
        }
        shells.push(
          await drawer.evaluate((el) => {
            const s = getComputedStyle(el);
            return { radius: s.borderTopLeftRadius, bg: s.backgroundColor };
          })
        );
      }
      console.log(`${vp.width}x${vp.height} shells: ${JSON.stringify(shells)}`);
      expect(new Set(shells.map((s) => JSON.stringify(s))).size, 'one shell').toBe(1);
      expect(errors).toEqual([]);
    });
  }

  test('text on the drawers and the sheet reads at 4.5:1 in dark mode', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const dark = { theme: 'dark' };
    await openNewsDrawer(page, dark);
    expect(await lowContrastText(newsDrawer(page)), 'news').toEqual([]);
    await openAlertDrawer(page, dark);
    expect(await lowContrastText(alertDrawer(page)), 'alert').toEqual([]);
    await openEventDrawer(page, dark);
    expect(await lowContrastText(eventDrawer(page)), 'event').toEqual([]);
    await openDistrict(page, dark);
    await setDetent(page, 'full');
    expect(await lowContrastText(sheet(page)), 'sheet').toEqual([]);
    expect(errors).toEqual([]);
  });

  test('a chat link that opens a drawer on mobile moves focus into it', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 360, height: 800 });
    // One assistant turn whose only source links to the critical alert
    const events: [string, unknown][] = [
      [
        'sources',
        {
          sources: [
            {
              n: 1,
              type: 'help',
              title_bn: CRITICAL_ALERT.headline_bn,
              title_en: CRITICAL_ALERT.headline_en,
              attribution: 'Aparajeyo Bangla',
              deep_link: `/?alert=${CRITICAL_ALERT.id}`,
            },
          ],
        },
      ],
      ['delta', { text: 'সংকেত [1]' }],
      ['done', {}],
    ];
    await page.route(/\/api\/v1\/chat$/, (route) =>
      route.fulfill({
        status: 200,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'content-type': 'text/event-stream',
        },
        body: events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''),
      })
    );
    await openStack(page, 'plain');
    await openChat(page);
    await chat(page).locator('textarea').fill('সংকেত');
    await chat(page).locator('textarea').press('Enter');
    await page.getByTestId('source-chip').click();

    await expect(alertDrawer(page)).toBeVisible();
    await expect(chat(page)).toHaveCount(0);
    await expect
      .poll(() => alertDrawer(page).evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
    // Still there once every focus frame has run
    await page.waitForTimeout(300);
    expect(await alertDrawer(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('the full mobile sheet is crisp and traps Tab without reaching unselected tabs', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await openDistrict(page);
    await setDetent(page, 'full');
    expect(await backdropFilters(sheet(page))).toEqual(['none']);
    const backdrop = page.getByTestId('sheet-modal-backdrop');
    await expect(backdrop).toBeAttached();
    expect(await backdropFilters(backdrop)).toEqual(['none']);
    expect(await lowContrastText(sheet(page))).toEqual([]);

    for (const key of ['Tab', 'Shift+Tab']) {
      await page.getByTestId('sheet-detent-handle').focus();
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press(key);
        const focused = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          const panel = document.querySelector('aside[data-hud-zone="panel"]');
          if (!el || !panel?.contains(el)) return `outside: ${el?.tagName} ${el?.getAttribute('data-testid') ?? ''}`;
          if (el.getAttribute('tabindex') === '-1' && el !== panel && el.id !== 'map-panel-heading') {
            return `unselected: ${el.getAttribute('data-testid') ?? el.textContent?.slice(0, 20)}`;
          }
          return 'ok';
        });
        expect(focused, `${key} ${i + 1}`).toBe('ok');
      }
    }
    expect(errors).toEqual([]);
  });

  test('the desktop panel is crisp', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDistrict(page);
    expect(await backdropFilters(sheet(page))).toEqual(['none']);
  });

  for (const lens of ['food', 'travel'] as const) {
    for (const vp of [{ width: 360, height: 640 }, TABLET, { width: 1440, height: 900 }]) {
      test(`the ${lens} ranked list starts under the top column at ${vp.width}x${vp.height}`, async ({
        page,
      }) => {
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await openFilterState(page, lens);
        await openRankedList(page, lens);
        const list =
          lens === 'travel'
            ? page.getByTestId('travel-ranked-list')
            : page.getByRole('region', { name: 'খাবারের জায়গার তালিকা' });
        await expect(list).toBeVisible();
        const box = (await list.boundingBox())!;
        const columnBottom = await page
          .getByTestId('map-hud-v2')
          .evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--hud-top-column-bottom')));
        console.log(`${lens} ${vp.width}x${vp.height}: list top ${box.y}, column bottom ${columnBottom}`);
        expect(box.y).toBeGreaterThanOrEqual(columnBottom);
        expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
        for (const zone of ['filters', 'banners', 'alert-banner']) {
          const zoneBox = await page.locator(`[data-hud-zone="${zone}"]`).first().boundingBox();
          if (zoneBox && zoneBox.height > 0 && zoneBox.x < box.x + box.width && box.x < zoneBox.x + zoneBox.width) {
            expect(box.y, zone).toBeGreaterThanOrEqual(zoneBox.y + zoneBox.height);
          }
        }
        expect(errors).toEqual([]);
      });
    }
  }

  // On phones (<768px), the compact attribution toggle sits top-left below `map-controls`,
  // so the full 44x44 hit area is reachable even on 360x640.
  for (const vp of [
    { width: 360, height: 640 },
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`the map attribution toggle has a full 44x44 hit area on ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await page.goto('/?alertsStatus=live');
      await waitForMapReady(page);
      const button = page.locator('.maplibregl-ctrl-attrib-button');
      await expect(button).toBeVisible();
      const report = await button.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const failures: string[] = [];
        // Nine points across a 44x44 box around the button's centre, inset 1px from its edges
        for (const dx of [-21, 0, 21]) {
          for (const dy of [-21, 0, 21]) {
            const x = cx + dx;
            const y = cy + dy;
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
              failures.push(`${Math.round(x)},${Math.round(y)} outside the viewport`);
              continue;
            }
            const hit = document.elementFromPoint(x, y);
            if (hit !== el && !el.contains(hit)) {
              failures.push(`${Math.round(x)},${Math.round(y)} ${hit?.className}`);
            }
          }
        }
        return failures;
      });
      expect(report).toEqual([]);
    });
  }

  test('captures the drawer, panel and ranked list screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(1_800_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';

    for (const vp of [...SLICE_9_PHONES, TABLET, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vp);
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          const shot = async (name: string) => {
            await page.waitForTimeout(600);
            await page.screenshot({
              path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${name}.png`,
            });
          };
          await openNewsDrawer(page, { lang, theme });
          await shot('news_drawer');
          await openAlertDrawer(page, { lang, theme });
          await shot('alert_drawer');
          await openEventDrawer(page, { lang, theme });
          await shot('event_drawer');
          await openDistrict(page, { lang, theme });
          if (vp.width < 768) await setDetent(page, 'full');
          await shot('panel');
          await openFilterState(page, 'food', { lang, theme });
          await openRankedList(page, 'food');
          await shot('food_list');
        }
      }
    }
  });
});

/** A live news stream that opens and stays open, so the live dot shows its connected state. */
async function mockLiveStream(page: Page) {
  await page.addInitScript(() => {
    class OpenEventSource extends EventTarget {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      static readonly CLOSED = 2;
      readyState = 1;
      constructor() {
        super();
        setTimeout(() => this.dispatchEvent(new Event('open')), 0);
      }
      close() {
        this.readyState = 2;
      }
    }
    Object.defineProperty(window, 'EventSource', { value: OpenEventSource });
  });
}

/** The sheet's top edge, and how much of the sheet shows above the bottom of the screen. */
async function sheetEdge(page: Page): Promise<number> {
  return sheet(page).evaluate((el) => el.getBoundingClientRect().top);
}

/** Waits until the sheet's own transitions are over. */
async function sheetSettled(page: Page) {
  await sheet(page).evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });
}

/** Pauses the sheet's next settle `atMs` in, from inside the page, so a slow machine cannot miss it. */
async function holdNextSettle(page: Page, atMs: number) {
  await sheet(page).evaluate((el, ms) => {
    el.removeAttribute('data-held');
    el.addEventListener('transitionrun', function hold(e) {
      if (e.target !== el) return;
      el.removeEventListener('transitionrun', hold);
      for (const a of el.getAnimations()) {
        a.pause();
        a.currentTime = ms;
      }
      el.setAttribute('data-held', 'true');
    });
  }, atMs);
}

async function grabHandle(page: Page) {
  const box = (await page.getByTestId('sheet-detent-handle').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return { x, y };
}

/** Names of the endless animations running inside the elements the selector matches. */
async function loopingAnimations(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((els) =>
    els.flatMap((el) =>
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getTiming().iterations === Infinity)
        .map((a) => (a as CSSAnimation).animationName ?? 'unnamed')
    )
  );
}

/** Records each transition that starts on, or inside, the elements this slice animates. */
async function recordTransitions(page: Page) {
  await page.addInitScript(() => {
    const log: string[] = [];
    (window as unknown as { __transitions: string[] }).__transitions = log;
    document.addEventListener(
      'transitionrun',
      (e) => {
        const el = e.target as HTMLElement;
        // The panel's tabs and chips belong to other files, so only the sheet itself counts there
        const owned =
          el.matches('aside[data-hud-zone="panel"], [data-testid="drawer-backdrop"]') ||
          el.closest('[data-hud-zone="national-news"], aside:not([data-hud-zone])');
        if (owned) log.push(`${el.tagName} ${e.propertyName}`);
      },
      true
    );
  });
}

const recordedTransitions = (page: Page) =>
  page.evaluate(() => (window as unknown as { __transitions: string[] }).__transitions);

test.describe('Map UX motion (slice 10)', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
    await mockDrawerDetails(page);
  });

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`the sheet edge follows the pointer and settles on the snapped detent (${reducedMotion})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const errors = collectConsoleErrors(page);
      await recordTransitions(page);
      await page.emulateMedia({ reducedMotion });
      await page.setViewportSize({ width: 390, height: 844 });
      await openDistrict(page);

      const drags = [
        { from: 'peek', path: [-5, -60, -180, -320, -200] },
        { from: 'half', path: [40, 150, 240, 90] },
        { from: 'half', path: [-80, -200, -260] },
        { from: 'full', path: [120, 300, 420] },
        { from: 'half', path: [-20, 30] },
        { from: 'peek', path: [30, 60, 50] },
      ] as const;
      for (const { from, path } of drags) {
        await setDetent(page, from);
        await sheetSettled(page);
        const start = await sheetEdge(page);
        const { x, y } = await grabHandle(page);
        for (const delta of path) {
          await page.mouse.move(x, y + delta, { steps: 4 });
          expect(
            Math.abs((await sheetEdge(page)) - start - delta),
            `${from} ${delta}`
          ).toBeLessThanOrEqual(2);
        }
        const expected = snapDetentFromDrag(from, path[path.length - 1]);
        await page.mouse.up();
        await expect(sheet(page)).toHaveAttribute('data-detent', expected);
        await sheetSettled(page);
        const share = { peek: 0.3, half: 0.6, full: 0.92, close: 0 }[expected];
        expect(Math.abs((await sheetEdge(page)) - 844 * (1 - share)), `${from} settles`).toBeLessThanOrEqual(1);
      }

      // Past the tallest detent the sheet resists instead of leaving the screen
      await setDetent(page, 'full');
      await sheetSettled(page);
      const start = await sheetEdge(page);
      const { x, y } = await grabHandle(page);
      await page.mouse.move(x, y - 60, { steps: 4 });
      const pulled = start - (await sheetEdge(page));
      expect(pulled).toBeGreaterThan(0);
      expect(pulled).toBeLessThan(30);
      await page.mouse.up();

      const transitions = await recordedTransitions(page);
      if (reducedMotion === 'reduce') expect(transitions).toEqual([]);
      else expect(transitions).toContain('ASIDE height');
      expect(errors).toEqual([]);
    });
  }

  test('a drag can catch the sheet while it settles, without a jump', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await openDistrict(page);
    await setDetent(page, 'peek');
    await sheetSettled(page);
    const peekTop = await sheetEdge(page);

    await holdNextSettle(page, 40);
    await page.getByTestId('sheet-detent-handle').click();
    await expect(sheet(page)).toHaveAttribute('data-held', 'true');
    const caught = await sheetEdge(page);
    expect(caught).toBeLessThan(peekTop - 5);
    expect(caught).toBeGreaterThan(844 * 0.4 + 5);

    const { x, y } = await grabHandle(page);
    expect(Math.abs((await sheetEdge(page)) - caught), 'no jump on grab').toBeLessThanOrEqual(2);
    await page.mouse.move(x, y + 30, { steps: 3 });
    expect(Math.abs((await sheetEdge(page)) - caught - 30)).toBeLessThanOrEqual(2);
    await page.mouse.move(x, y + 60, { steps: 3 });
    const released = await sheetEdge(page);
    await holdNextSettle(page, 0);
    await page.mouse.up();
    await expect(sheet(page)).toHaveAttribute('data-held', 'true');
    const first = await sheetEdge(page);
    expect(Math.abs(first - released), 'no jump on release').toBeLessThanOrEqual(2);
    await sheet(page).evaluate((el) => el.getAnimations().forEach((a) => a.play()));
    await sheetSettled(page);
    await expect(sheet(page)).toHaveAttribute('data-detent', 'peek');
    expect(Math.abs((await sheetEdge(page)) - peekTop)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });

  test('a drag cut short by a resize to the desktop column leaves nothing behind', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openDistrict(page);
    const { x, y } = await grabHandle(page);
    await page.mouse.move(x, y + 40, { steps: 3 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(sheet(page)).toHaveAttribute('data-panel-mode', 'column');
    await page.mouse.up();
    const box = (await sheet(page).boundingBox())!;
    expect(box.y + box.height).toBeCloseTo(900 - 16, 0);
    expect(await sheet(page).evaluate((el) => [el.style.transform, el.style.transition])).toEqual(['', '']);
  });

  for (const vp of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`drawers enter in 200ms and stay crisp at ${vp.width}x${vp.height} (${reducedMotion})`, async ({
        page,
      }) => {
        test.setTimeout(90_000);
        const errors = collectConsoleErrors(page);
        await recordTransitions(page);
        await page.emulateMedia({ reducedMotion });
        await page.setViewportSize(vp);
        for (const [open, drawer] of [
          [openNewsDrawer, newsDrawer(page)],
          [openAlertDrawer, alertDrawer(page)],
          [openEventDrawer, eventDrawer(page)],
        ] as const) {
          await open(page);
          const style = await drawer.evaluate((el) => {
            const s = getComputedStyle(el);
            return { property: s.transitionProperty, duration: s.transitionDuration, ease: s.transitionTimingFunction };
          });
          expect(style.property).toContain('transform');
          expect(style.property).not.toContain('all');
          if (vp.width < 768) {
            expect(style.ease).toBe(
              reducedMotion === 'reduce' ? 'ease' : 'cubic-bezier(0.22, 1, 0.36, 1)'
            );
            expect(parseFloat(style.duration)).toBe(reducedMotion === 'reduce' ? 0 : 0.32);
          } else {
            expect(style.ease).toBe('cubic-bezier(0.16, 1, 0.3, 1)');
            expect(parseFloat(style.duration)).toBe(reducedMotion === 'reduce' ? 0 : 0.2);
          }
          const transitions = await recordedTransitions(page);
          if (reducedMotion === 'reduce') expect(transitions).toEqual([]);
          else expect(transitions).toContain('ASIDE translate');
          expect(await backdropFilters(drawer)).toEqual(['none']);
          expect(await loopingAnimations(page, 'aside')).toEqual([]);
          // At rest the drawer sits exactly at its docked edge
          await drawer.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
          const box = (await drawer.boundingBox())!;
          if (vp.width < 768) expect(box.y + box.height).toBeCloseTo(vp.height, 0);
          else expect(box.x + box.width).toBeCloseTo(vp.width - 16, 0);
        }
        expect(errors).toEqual([]);
      });
    }
  }

  for (const kind of ['news', 'alert', 'event'] as const) {
    test(`mobile ${kind} sheet drags through peek, half, full, header down, close, and resets to peek`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const errors = collectConsoleErrors(page);
      const vp = { width: 390, height: 844 };
      const shotDir = process.env.SHEET_SHOT_DIR;
      await page.setViewportSize(vp);

      const reopenInPage = async () => {
        if (kind === 'news') {
          await page.getByTestId('national-news-toggle').click();
          await page.getByTestId('national-news-list').getByRole('button').first().click();
        } else if (kind === 'alert') {
          await openFirstAlertFromBell(page);
        } else {
          await openSpotlightEvent(page);
        }
      };

      if (kind === 'news') await openNewsDrawer(page);
      if (kind === 'alert') await openAlertDrawer(page);
      if (kind === 'event') await openEventDrawer(page);
      const drawer =
        kind === 'news' ? newsDrawer(page) : kind === 'alert' ? alertDrawer(page) : eventDrawer(page);

      // Pause briefly before lifting so drag tests resolve by position, not flick speed
      const releaseAfterPause = async () => {
        await page.waitForTimeout(120);
        await page.mouse.up();
      };

      // Opens at peek (~30dvh) with no modal backdrop
      await expect(drawer).toHaveAttribute('data-detent', 'peek');
      await sheetSettled(page);
      expect(Math.abs((await drawer.boundingBox())!.height - 0.3 * vp.height)).toBeLessThanOrEqual(2);
      await expect(page.getByTestId('sheet-modal-backdrop')).toHaveCount(0);
      if (shotDir) {
        await page.screenshot({ path: `${shotDir}/${kind}-peek-390x844-light.png` });
      }

      // Drag handle up from peek -> half (~50dvh)
      let handle = await grabHandle(page);
      await page.mouse.move(handle.x, handle.y - 160, { steps: 8 });
      await releaseAfterPause();
      await expect(drawer).toHaveAttribute('data-detent', 'half');
      await sheetSettled(page);
      expect(Math.abs((await drawer.boundingBox())!.height - 0.5 * vp.height)).toBeLessThanOrEqual(2);
      await expect(page.getByTestId('sheet-modal-backdrop')).toHaveCount(0);
      if (shotDir) {
        await page.screenshot({ path: `${shotDir}/${kind}-half-390x844-light.png` });
      }

      // Drag handle up from half -> full (~92dvh) + modal backdrop
      handle = await grabHandle(page);
      await page.mouse.move(handle.x, handle.y - 340, { steps: 10 });
      await releaseAfterPause();
      await expect(drawer).toHaveAttribute('data-detent', 'full');
      await sheetSettled(page);
      expect(Math.abs((await drawer.boundingBox())!.height - 0.92 * vp.height)).toBeLessThanOrEqual(2);
      const modalBackdrop = page.getByTestId('sheet-modal-backdrop');
      await expect(modalBackdrop).toBeVisible();
      expect(await backdropFilters(modalBackdrop)).toEqual(['none']);

      // Drag header [data-sheet-drag] down from full -> half
      const headingBox = (await drawer.locator('#map-panel-heading').boundingBox())!;
      const hx = headingBox.x + Math.min(headingBox.width / 2, 120);
      const hy = headingBox.y + headingBox.height / 2;
      await page.mouse.move(hx, hy);
      await page.mouse.down();
      await page.mouse.move(hx, hy + 350, { steps: 10 });
      await releaseAfterPause();
      await expect(drawer).toHaveAttribute('data-detent', 'half');
      await sheetSettled(page);
      await expect(page.getByTestId('sheet-modal-backdrop')).toHaveCount(0);

      // Drag handle down from half -> peek
      handle = await grabHandle(page);
      await page.mouse.move(handle.x, handle.y + 170, { steps: 8 });
      await releaseAfterPause();
      await expect(drawer).toHaveAttribute('data-detent', 'peek');
      await sheetSettled(page);

      // Drag handle down from peek -> close
      handle = await grabHandle(page);
      await page.mouse.move(handle.x, handle.y + 140, { steps: 8 });
      await releaseAfterPause();
      await expect(drawer).toHaveCount(0);
      await expect(page.getByTestId('search-input')).not.toBeFocused();
      await expect(page.getByTestId('search-results-dropdown')).toHaveCount(0);
      if (kind === 'event') {
        await expect(page.getByTestId('developing-menu-toggle')).toBeFocused();
      }

      // Reopen in-page -> must reset to peek (~30dvh)
      await reopenInPage();
      await expect(drawer).toBeVisible();
      await expect(drawer).toHaveAttribute('data-detent', 'peek');
      await sheetSettled(page);
      expect(Math.abs((await drawer.boundingBox())!.height - 0.3 * vp.height)).toBeLessThanOrEqual(2);

      // Expand to full, close via header close tap (no accidental drag), reopen resets to peek
      await setDetent(page, 'full');
      await sheetSettled(page);
      if (kind === 'event') {
        const switcher = drawer.getByTestId('developing-event-switcher');
        if ((await switcher.count()) > 0) {
          await switcher.click();
          await expect(drawer).not.toHaveAttribute('data-sheet-dragging');
        }
      }
      await drawer.locator('[data-drawer-close]').click();
      await expect(drawer).toHaveCount(0);
      await expect(page.getByTestId('search-input')).not.toBeFocused();
      await expect(page.getByTestId('search-results-dropdown')).toHaveCount(0);
      if (kind === 'event') {
        await expect(page.getByTestId('developing-menu-toggle')).toBeFocused();
      }

      await reopenInPage();
      await expect(drawer).toBeVisible();
      await expect(drawer).toHaveAttribute('data-detent', 'peek');
      await sheetSettled(page);
      expect(Math.abs((await drawer.boundingBox())!.height - 0.3 * vp.height)).toBeLessThanOrEqual(2);
      await drawer.locator('[data-drawer-close]').click();
      await expect(drawer).toHaveCount(0);
      await expect(page.getByTestId('search-input')).not.toBeFocused();
      await expect(page.getByTestId('search-results-dropdown')).toHaveCount(0);
      if (kind === 'event') {
        await expect(page.getByTestId('developing-menu-toggle')).toBeFocused();
      }

      expect(errors).toEqual([]);
    });
  }

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`the live dot and the national headline stay still (${reducedMotion})`, async ({ page }) => {
      const errors = collectConsoleErrors(page);
      await mockLiveStream(page);
      // Twenty stories, so the old rotation would have had somewhere to go
      await openNewsLens(page);
      await page.emulateMedia({ reducedMotion });
      await openStack(page, 'news');
      await expect(page.getByTitle('লাইভ SSE সংযুক্ত')).toBeVisible();
      expect(
        await loopingAnimations(page, `${TIME_BAR}, [data-hud-zone="national-news"]`)
      ).toEqual([]);
      const toggle = page.getByTestId('national-news-toggle');
      const headline = await toggle.textContent();
      expect(headline).toContain(NATIONAL_HEADLINE_BN);
      // Longer than the old 6-second rotation
      await page.waitForTimeout(6_500);
      expect(await toggle.textContent()).toBe(headline);
      await toggle.click();
      await expect(page.getByTestId('national-news-list').getByRole('button')).toHaveCount(
        NATIONAL_CLUSTERS.length
      );
      expect(errors).toEqual([]);
    });
  }

  test('captures the motion screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(1_800_000);
    const phase = process.env.MAP_QA_PHASE ?? 'after';
    const errors = collectConsoleErrors(page);
    await mockLiveStream(page);

    for (const vp of [...SLICE_9_PHONES, TABLET, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vp);
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          const shot = async (name: string, settleMs = 600) => {
            await page.waitForTimeout(settleMs);
            await page.screenshot({
              path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}_${name}.png`,
            });
          };
          for (const reducedMotion of ['no-preference', 'reduce'] as const) {
            await page.emulateMedia({ reducedMotion });
            const prefix = reducedMotion === 'reduce' ? 'reduced_' : '';
            await openNewsDrawer(page, { lang, theme });
            // Reduced motion changes are instant, so nothing is left to wait for
            await shot(`${prefix}news_drawer`, prefix ? 0 : 600);
            await openStack(page, 'news', { lang, theme });
            await shot(`${prefix}live_dot_headline`);
            if (vp.width < 768) {
              await openDistrict(page, { lang, theme });
              await page.waitForTimeout(600);
              const { x, y } = await grabHandle(page);
              await page.mouse.move(x, y - 200, { steps: 8 });
              await shot(`${prefix}sheet_drag_up_200`, 100);
              await page.mouse.up();
              await expect(sheet(page)).toHaveAttribute('data-detent', 'half');
              await shot(`${prefix}sheet_released`, prefix ? 0 : 600);
            }
          }
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          await openAlertDrawer(page, { lang, theme });
          await shot('alert_drawer');
          await openEventDrawer(page, { lang, theme });
          await shot('event_drawer');
        }
      }
    }
    expect(errors).toEqual([]);
  });
});

test.describe('Map core and polish', () => {
  test.beforeEach(async ({ page }) => {
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
    await mockDrawerDetails(page);
  });

  // BANGLADESH_BOUNDS from src/components/map/layers/types.ts (not imported: it pulls in app aliases)
  for (const vp of [
    { width: 360, height: 800 },
    { width: 360, height: 640 },
  ]) {
    test(`the whole country is visible on first load at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await page.goto('/');
      await waitForMapReady(page);
      await page.waitForTimeout(1500);
      const view = await page.evaluate(() => {
        const m = (window as unknown as {
          __aparajeyo_map: {
            getBounds: () => { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
          };
        }).__aparajeyo_map;
        const b = m.getBounds();
        return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
      });
      expect(view.west).toBeLessThanOrEqual(88.0);
      expect(view.south).toBeLessThanOrEqual(20.55);
      expect(view.east).toBeGreaterThanOrEqual(92.7);
      expect(view.north).toBeGreaterThanOrEqual(26.65);
      expect(errors).toEqual([]);
    });
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`the inactive language label reads at 4.5:1 or more (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      await page.evaluate(
        (t) => {
          localStorage.clear();
          localStorage.setItem('ab.lang', 'bn');
          localStorage.setItem('ab.theme', t);
        },
        theme
      );
      await page.goto('/');
      await waitForMapReady(page);
      const toggle = page.getByTestId('language-toggle').first();
      await expect(toggle).toBeVisible();
      await page.waitForTimeout(800);
      const result = await toggle.evaluate((el, t) => {
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const parse = (c: string) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = c;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          return { r, g, b, a: a / 255 };
        };
        const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
          const ch = (v: number) => {
            const x = v / 255;
            return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
        };
        // Pill track fill: the darkest stop of the light gradient, or the dark solid
        const back = t === 'light' ? { r: 0xec, g: 0xee, b: 0xf2 } : { r: 0x16, g: 0x16, b: 0x18 };
        const labels = Array.from(el.querySelectorAll('span span')).filter((n) =>
          ['EN', 'বাং'].includes((n.textContent ?? '').trim())
        );
        return labels.map((n) => {
          const cs = getComputedStyle(n);
          const fg = parse(cs.color);
          const alpha = Number(cs.opacity) * fg.a;
          const blended = {
            r: fg.r * alpha + back.r * (1 - alpha),
            g: fg.g * alpha + back.g * (1 - alpha),
            b: fg.b * alpha + back.b * (1 - alpha),
          };
          const l1 = lum(blended);
          const l2 = lum(back);
          return {
            label: (n.textContent ?? '').trim(),
            opacity: Number(cs.opacity),
            ratio: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05),
          };
        });
      }, theme);
      // Bangla is active, so the inactive label is "EN"
      const inactive = result.find((r) => r.label === 'EN')!;
      expect(inactive.ratio).toBeGreaterThanOrEqual(4.5);
      expect(inactive.opacity).toBe(1);
    });
  }

  // The news list closes and the alert banner leaves once the Alerts lens is on, so those openers are
  // gone and focus falls back to the search input. An event goes back to the Layers button.
  const drawerCases = [
    { name: 'news', open: openNewsDrawer, drawer: newsDrawer, returnsTo: 'search-input' },
    { name: 'alert', open: openAlertDrawer, drawer: alertDrawer, returnsTo: 'search-input' },
    { name: 'event', open: openEventDrawer, drawer: eventDrawer, returnsTo: 'developing-menu-toggle' },
  ];

  for (const c of drawerCases) {
    test(`closing the ${c.name} drawer returns focus to ${c.returnsTo}`, async ({ page }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await c.open(page);
      await c.drawer(page).first().waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await expect(c.drawer(page)).toHaveCount(0);
      await expect(page.getByTestId(c.returnsTo)).toBeFocused();
      if (c.name === 'event') {
        // Again, now that the drawer's code is loaded and it mounts in the same commit
        await openSpotlightEvent(page);
        await expect(c.drawer(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(c.drawer(page)).toHaveCount(0);
        await expect(page.getByTestId(c.returnsTo)).toBeFocused();
      }
      expect(errors).toEqual([]);
    });
  }

  test('a close followed at once by a reopen leaves the drawer open, with no stale copy', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAlertDrawer(page);
    await page.keyboard.press('Escape');
    await openFirstAlertFromBell(page);
    await expect(alertDrawer(page)).toHaveCount(1);
    await expect(alertDrawer(page)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('[data-exit-ghost]')).toHaveCount(0);
    await expect(alertDrawer(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('closing leaves an inert exit copy that is gone within 400ms; reduced motion has none', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAlertDrawer(page);
    await page.keyboard.press('Escape');
    await expect(alertDrawer(page)).toHaveCount(0);
    await expect(page.locator('[data-exit-ghost]')).toHaveCount(0, { timeout: 400 });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFirstAlertFromBell(page);
    await expect(alertDrawer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(alertDrawer(page)).toHaveCount(0);
    await expect(page.locator('[data-exit-ghost]')).toHaveCount(0);
  });

  test('the district sheet and column leave without a stale copy', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    for (const vp of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await openDistrict(page);
      await expect(sheet(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      for (const filter of await backdropFilters(page.locator('[data-exit-ghost]'))) {
        expect(filter).toBe('none');
      }
      await expect(page.locator('[data-exit-ghost]')).toHaveCount(0, { timeout: 400 });
    }
    expect(errors).toEqual([]);
  });
});

/** Saves a screenshot outside the repo when `MAP_QA_OUT_DIR` is set. */
async function saveShot(page: Page, name: string) {
  const outDir = process.env.MAP_QA_OUT_DIR;
  if (!outDir) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/${name}.png` });
}

/** Rounded width and height of an element's box, for the log. */
async function boxOf(locator: ReturnType<Page['locator']>) {
  const box = (await locator.boundingBox())!;
  return { x: Math.round(box.x), y: Math.round(box.y), width: box.width, height: box.height };
}

/** Real-browser checks of the chatbot (7c8a966) and Food community pill (52764fc) fixes. */
test.describe('Map UX chatbot and Food pill fixes in a real browser', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
    await mockChatAnswer(page);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`chat at 360x800 (${theme}): Send is at least 44px tall and the empty-chat text passes contrast`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto('/');
      await page.evaluate((t) => {
        localStorage.clear();
        localStorage.setItem('ab.lang', 'bn');
        localStorage.setItem('ab.theme', t);
      }, theme);
      await page.goto('/');
      await waitForMapReady(page);
      await openChat(page);

      const send = chat(page).locator('button[type="submit"]');
      await expect(send).toBeVisible();
      const box = await boxOf(send);
      console.log(`chat Send 360x800 ${theme}: ${box.width}x${box.height} at ${box.x},${box.y}`);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);

      const empty = chat(page).locator('li').first();
      await expect(empty).toBeVisible();
      const axe = await new AxeBuilder({ page })
        .include('[data-hud-zone="chat"]')
        .withRules(['color-contrast'])
        .analyze();
      console.log(
        `chat axe color-contrast ${theme}: ${axe.violations.length} violations, ${axe.passes.flatMap((p) => p.nodes).length} passing nodes`
      );
      expect(axe.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      await saveShot(page, `chatbot-360x800-${theme}`);
      expect(errors).toEqual([]);
    });
  }

  test('desktop chat panel has no backdrop blur', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForMapReady(page);
    await openChat(page);
    const filters = await backdropFilters(chat(page));
    console.log(`desktop chat backdrop-filter: ${filters.join(', ')}`);
    expect(filters).toEqual(['none']);
    await saveShot(page, 'chatbot-1440x900');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`Food community filter pills at 360x800 (${theme}, Bangla) are 44x44 and do not overflow`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize({ width: 360, height: 800 });
      await openDistrict(page, { lang: 'bn', theme });
      await page.getByTestId('district-tab-food').click();
      await setDetent(page, 'full');
      await page.getByTestId('district-section-food').locator('button[aria-pressed]').nth(1).click();
      await expect(page.getByText(/কাচ্চি/)).toBeVisible();

      const pills = page.getByTestId('district-section-food').locator('[role="group"] button[aria-pressed]');
      const labels = await pills.allTextContents();
      expect(labels.map((l) => l.trim())).toEqual(expect.arrayContaining(['সব', 'প্রশ্ন']));
      const small: string[] = [];
      for (let i = 0; i < (await pills.count()); i++) {
        const pill = pills.nth(i);
        const box = await boxOf(pill);
        const label = (await pill.textContent())!.trim();
        console.log(`food pill ${theme} "${label}": ${box.width}x${box.height}`);
        if (box.width < 44 || box.height < 44) small.push(`${label} ${box.width}x${box.height}`);
      }
      expect(small).toEqual([]);
      await expectNoHorizontalOverflow(page);
      await saveShot(page, `food-community-pills-360x800-${theme}`);
      expect(errors).toEqual([]);
    });
  }

  test('captures the final screenshots: dark toggle, mobile and desktop attribution', async ({ page }) => {
    test.skip(!process.env.MAP_QA_OUT_DIR, 'Set MAP_QA_OUT_DIR to capture screenshots');
    // The language and theme toggles sit in the top-right corner on desktop, in the overflow popover on phones.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDistrict(page, { lang: 'bn', theme: 'dark' });
    await page.keyboard.press('Escape');
    await saveShot(page, 'dark-toggle-1440x900');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByTestId('app-overflow-toggle').click();
    await expect(page.getByTestId('theme-toggle')).toBeVisible();
    await saveShot(page, 'dark-toggle-360x800');
    await page.keyboard.press('Escape');
    await page.goto('/');
    await waitForMapReady(page);
    await saveShot(page, 'mobile-attribution-360x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDistrict(page, { lang: 'bn', theme: 'light' });
    await saveShot(page, 'desktop-panel-attribution-1440x900');
  });
});

/** Six Dhaka stories: three transport, two economy, one civic. The other six categories are empty. */
const DISTRICT_NEWS = (['transport', 'transport', 'transport', 'economy', 'economy', 'civic'] as const).map(
  (category, i) => ({
    type: 'Feature',
    id: `c3e7c0de-0000-4000-8000-00000000000${i}`,
    geometry: { type: 'Point', coordinates: [90.41, 23.81] },
    properties: {
      id: `c3e7c0de-0000-4000-8000-00000000000${i}`,
      pin_type: 'news',
      district_id: 'BD3026',
      upazila_id: null,
      location_precision: 'Exact',
      corroboration_index: 80,
      category,
      is_travel_alert: false,
      event_time: new Date().toISOString(),
      event_time_epoch: Math.floor(Date.now() / 1000),
      headline_en: `Story ${i} about ${category}`,
      headline_bn: `${category} নিয়ে খবর ${i}`,
    },
  })
);

async function mockDistrictNews(page: Page) {
  await page.route(/\/api\/v1\/pins\?overlay=news/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        metadata: {
          overlay: 'news',
          date: '2026-12-12',
          timezone: 'Asia/Dhaka',
          window_default_minutes: 120,
          decay_tail_minutes: 120,
          lookback_start_epoch: 1796918400,
        },
        features: DISTRICT_NEWS,
      }),
    })
  );
}

async function openDistrictNews(page: Page, options: { lang?: string; theme?: string } = {}) {
  await openDistrict(page, options);
  if ((page.viewportSize()?.width ?? 0) < 768) await setDetent(page, 'full');
  await page.getByTestId('district-tab-news').click();
  await expect(page.getByTestId('news-category-trigger')).toContainText(/[6৬]/);
}

/** Production-sized event numbers: 19 other events, so every label is as wide as it gets. */
async function mockManyEvents(page: Page) {
  const other = MOCK_DEVELOPING_EVENTS_LIST.other_active_events[0];
  await page.route(/\/api\/v1\/news\/events(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({
        ...MOCK_DEVELOPING_EVENTS_LIST,
        spotlight_event: {
          ...MOCK_DEVELOPING_EVENTS_LIST.spotlight_event,
          distinct_bst_days: 17,
          cluster_count: 130,
        },
        other_active_events: Array.from({ length: 19 }, (_, i) => ({
          ...other,
          id: i === 0 ? other.id : `d4e7c0de-0000-4000-8000-0000000000${i + 10}`,
        })),
      }),
    })
  );
}

/** The drawn surface of a banner: the parts of its look that the alert and national news share. */
async function bannerLook(page: Page, zone: string) {
  return page.locator(`[data-hud-zone="${zone}"]`).evaluate((banner) => {
    const surface = Array.from(banner.querySelectorAll<HTMLElement>('div')).find(
      (el) => getComputedStyle(el).borderTopWidth !== '0px'
    )!;
    const s = getComputedStyle(surface);
    const label = banner.querySelector<HTMLElement>('[data-banner-headline], button > span:not([aria-hidden])')!;
    const font = getComputedStyle(label);
    const box = surface.getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      radius: s.borderTopLeftRadius,
      border: `${s.borderTopWidth} ${s.borderTopColor}`,
      shadow: s.boxShadow,
      background: s.backgroundColor,
      padding: s.padding,
      font: `${font.fontSize} ${font.fontWeight} ${font.lineHeight}`,
    };
  });
}

/** Contrast of a badge's text on its own opaque fill. */
async function badgeContrast(badge: ReturnType<Page['locator']>): Promise<number> {
  return badge.evaluate((el) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const lum = (colour: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = colour;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (a !== 255) throw new Error(`${colour} is not opaque`);
      const ch = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
    };
    const style = getComputedStyle(el);
    const [x, y] = [lum(style.color), lum(style.backgroundColor)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  });
}

/** Pixels of an item that show inside its scroll rail. */
async function visibleInRail(page: Page, testId: string): Promise<number> {
  return page.getByTestId(testId).evaluate((el) => {
    const a = el.getBoundingClientRect();
    const b = el.closest('[data-scroll-rail]')!.getBoundingClientRect();
    return Math.round(Math.min(a.right, b.right) - Math.max(a.left, b.left));
  });
}

test.describe('Map UX compact cards, News filter, minimized bar and tab peek', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
    await mockDistrictNews(page);
  });

  for (const vp of [
    { width: 360, height: 800 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    for (const lang of ['bn', 'en']) {
      test(`News shows one category dropdown that filters at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await openDistrictNews(page, { lang });

        const section = page.getByTestId('district-section-news');
        const trigger = page.getByTestId('news-category-trigger');
        const stories = section.locator('h3');
        await expect(trigger).toHaveText(lang === 'bn' ? 'বিভাগ:সব (৬)' : 'Category:All (6)');
        await expect(section.getByTestId('news-category-filter').getByRole('button')).toHaveCount(1);
        await expect(stories).toHaveCount(6);
        const row = (await trigger.boundingBox())!;
        expect(row.height).toBeGreaterThanOrEqual(vp.width < 1024 ? 44 : 36);
        expect(row.height).toBeLessThanOrEqual(46);
        const firstCard = (await section.locator('button:has(h3)').first().boundingBox())!;
        expect(firstCard.y - (row.y + row.height)).toBeLessThanOrEqual(16);

        // Keyboard: opens on the active option, arrows move, Enter selects, focus returns
        await trigger.focus();
        await page.keyboard.press('Enter');
        const options = page.getByTestId('news-category-list').getByRole('option');
        await expect(options).toHaveCount(10);
        await expect(page.getByTestId('news-category-option-all')).toBeFocused();
        const order = await options.evaluateAll((els) =>
          els.map((el) => el.getAttribute('data-testid')!.replace('news-category-option-', ''))
        );
        expect(order.slice(0, 4)).toEqual(['all', 'transport', 'civic', 'economy']);
        expect(await lowContrastText(page.getByTestId('news-category-list').locator('..'))).toEqual([]);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await expect(trigger).toBeFocused();
        await expect(trigger).toContainText(lang === 'bn' ? 'পরিবহন (৩)' : 'Transport (3)');
        await expect(stories).toHaveCount(3);

        // Escape closes the list and leaves the panel open; so does a click outside
        await trigger.click();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('news-category-list')).toHaveCount(0);
        await expect(page.getByTestId('district-panel-title')).toBeVisible();
        await trigger.click();
        await page.getByTestId('district-panel-title').click();
        await expect(page.getByTestId('news-category-list')).toHaveCount(0);

        await trigger.click();
        await page.getByTestId('news-category-option-health').click();
        await expect(stories).toHaveCount(0);
        await page.getByTestId('news-category-reset').click();
        await expect(stories).toHaveCount(6);
        await expect(trigger).toBeFocused();
        await expect(page.getByTestId('news-category-reset')).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
        expect(errors).toEqual([]);
      });
    }
  }

  for (const vp of [
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    test(`the minimized bar lines up with the app controls for every name at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.setViewportSize(vp);
      for (const lang of ['bn', 'en']) {
        for (const d of ['tangail', 'chapainawabganj', 'brahmanbaria', 'coxs_bazar']) {
          await openDistrict(page, { lang, d });
          await page.getByTestId('district-panel-minimize').click();
          await expect(sheet(page)).toHaveAttribute('data-minimized', 'true');
          const bar = (await sheet(page).boundingBox())!;
          const app = (await page.locator('[data-hud-zone="app"]').boundingBox())!;
          const title = await page.getByTestId('district-panel-title').evaluate((el) => ({
            lines: Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)),
            cut: el.scrollWidth - el.clientWidth,
            font: getComputedStyle(el).fontSize,
          }));
          console.log(
            `minimized ${vp.width} ${lang} ${d}: ${bar.width}x${bar.height}, upper bar ${app.width}x${app.height}, gap ${bar.y - app.y - app.height}, title ${JSON.stringify(title)}`
          );
          expect(bar.width).toBeLessThanOrEqual(216);
          expect(bar.height).toBeGreaterThanOrEqual(36);
          expect(bar.height).toBeLessThanOrEqual(40);
          expect(title.lines).toBe(1);
          expect(title.cut, `${d} name is cut`).toBeLessThanOrEqual(1);
          // Flush with the app controls on both sides
          expect(Math.abs(bar.x - app.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(bar.x + bar.width - app.x - app.width)).toBeLessThanOrEqual(1);
          expect(bar.y - (app.y + app.height)).toBeGreaterThanOrEqual(7.5);

          // The buttons look 32px but respond over 44x44 each, without sharing any point
          const hits = await sheet(page)
            .getByRole('button')
            .evaluateAll((buttons) =>
              buttons.map((button) => {
                const r = button.getBoundingClientRect();
                const y = r.top + r.height / 2;
                const x = r.left + r.width / 2;
                const owns = (px: number, py: number) =>
                  document.elementFromPoint(px, py)?.closest('button') === button;
                let left = x;
                let right = x;
                let top = y;
                let bottom = y;
                while (owns(left - 1, y)) left -= 1;
                while (owns(right + 1, y)) right += 1;
                while (owns(x, top - 1)) top -= 1;
                while (owns(x, bottom + 1)) bottom += 1;
                return { width: right - left + 1, height: bottom - top + 1 };
              })
            );
          expect(hits).toHaveLength(2);
          for (const hit of hits) {
            expect(Math.min(hit.width, hit.height), JSON.stringify(hits)).toBeGreaterThanOrEqual(43);
          }
        }
      }
    });

    for (const minimized of [true, false]) {
      test(`the bell popover opens over the ${minimized ? 'minimized' : 'expanded'} panel at ${vp.width}x${vp.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(vp);
        await openStack(page, 'plain', { lang: 'en' });
        await openDistrict(page, { lang: 'en', d: 'chapainawabganj' });
        if (minimized) await page.getByTestId('district-panel-minimize').click();
        await page.getByTestId('alert-bell-toggle').click();
        await expectPopoverUncovered(page, 'alert-bell-popover');
        // Every point where the two boxes meet belongs to the popover
        const shared = await page.getByTestId('alert-bell-popover').evaluate((content) => {
          const popover = content.closest('[role="dialog"]')!;
          const a = popover.getBoundingClientRect();
          const b = document.querySelector('aside[data-hud-zone="panel"]')!.getBoundingClientRect();
          let points = 0;
          const under: string[] = [];
          for (let x = Math.max(a.left, b.left) + 3; x < Math.min(a.right, b.right) - 3; x += 12) {
            for (let y = Math.max(a.top, b.top) + 3; y < Math.min(a.bottom, b.bottom) - 3; y += 6) {
              // The popover's own rounded corners
              if (Math.min(x - a.left, a.right - x) + Math.min(y - a.top, a.bottom - y) < 12) continue;
              points += 1;
              if (!popover.contains(document.elementFromPoint(x, y))) under.push(`${x},${y}`);
            }
          }
          return { points, under };
        });
        expect(shared.points).toBeGreaterThan(20);
        expect(shared.under).toEqual([]);
      });
    }
  }

  for (const lang of ['bn', 'en']) {
    for (const [vp, district] of [
      [{ width: 1440, height: 900 }, false],
      [{ width: 1440, height: 900 }, true],
      [{ width: 1024, height: 900 }, true],
      [TABLET, false],
      [TABLET, true],
    ] as const) {
      test(`alert and national news cards match and stack at ${vp.width}x${vp.height}${district ? ' beside the panel' : ''} (${lang})`, async ({
        page,
      }) => {
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await openStack(page, 'news', { lang, district });
        const boxes = await expectStackClear(page, ['alert-banner', 'national-news', 'map-controls']);
        const box = (zone: string) => boxes.find((b) => b.zone === zone)!;
        const alert = box('alert-banner');
        const national = box('national-news');
        const controls = box('map-controls');
        console.log(
          `cards ${vp.width} ${lang} panel=${district}: ${JSON.stringify({ alert, national, controlsTop: controls.top })}`
        );
        expect(national.top - alert.bottom).toBeCloseTo(8, 0);
        expect(national.left).toBe(alert.left);
        expect(alert.left).toBe(box('search').left);
        expect(controls.top).toBeGreaterThanOrEqual(national.bottom + 8);
        await expect(page.getByTestId('map-controls').getByRole('button')).toHaveCount(5);
        expect(await bannerLook(page, 'national-news')).toEqual(await bannerLook(page, 'alert-banner'));
        expect(alert.right - alert.left).toBe(280);
        for (const zone of ['alert-banner', 'national-news']) {
          const headline = await bannerHeadline(page, zone);
          expect(headline.truncated, zone).toEqual([]);
          expect(headline.width, zone).toBeGreaterThanOrEqual(200);
          expect(
            await lowContrastText(page.locator(`[data-hud-zone="${zone}"] > div`)),
            zone
          ).toEqual([]);
        }
        expect((await bannerHeadline(page, 'alert-banner')).clamped).toEqual([]);
        if (vp.width < 1024) {
          for (const id of ['critical-alert-view', 'critical-alert-dismiss', 'national-news-toggle']) {
            await expectTouchTarget(page, id);
          }
        }
        expect(errors).toEqual([]);
      });
    }
  }

  for (const vp of SLICE_1_VIEWPORTS.filter((v) => v.width < 768)) {
    for (const lang of ['bn', 'en']) {
      test(`alert and national news are one row of matching pills at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        test.setTimeout(90_000);
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await mockDrawerDetails(page);
        await openStack(page, 'news', { lang });

        const boxes = await expectStackClear(page, [
          'search',
          'alert-banner',
          'national-news',
          'map-controls',
        ]);
        const box = (zone: string) => boxes.find((b) => b.zone === zone)!;
        const alert = box('alert-banner');
        const national = box('national-news');
        console.log(
          `pills ${vp.width}x${vp.height} ${lang}: ${JSON.stringify([alert, national].map((b) => [b.left, b.top, b.right - b.left, b.bottom - b.top]))}`
        );
        expect(national.top).toBe(alert.top);
        expect(national.left - alert.right).toBeCloseTo(8, 0);
        expect(national.right).toBeLessThanOrEqual(vp.width - 12);
        expect(box('banners').bottom - box('banners').top).toBe(44);
        const look = await bannerLook(page, 'alert-banner');
        expect(look.height).toBe(36);
        expect({ ...(await bannerLook(page, 'national-news')), width: 0 }).toEqual({ ...look, width: 0 });

        // The alert pill says the hazard and its grade, then the district. A single alert has no count.
        const alertPill = page.getByTestId('critical-alert-view');
        await expect(alertPill.locator('> span:not(.sr-only)').nth(1)).toHaveText(
          // The part before the colon is read out only
          lang === 'bn' ? 'সতর্কতা: মহাবিপদ সংকেত ১০ · ভোলা' : 'Alert: Great danger signal 10 · Bhola'
        );
        await expect(page.getByTestId('critical-alert-view-count')).toHaveCount(0);

        const nationalPill = page.getByTestId('national-news-toggle');
        await expect(
          nationalPill
            .locator('> span:not(.sr-only)')
            .filter({ hasText: lang === 'bn' ? 'জাতীয়' : 'National' })
        ).toBeVisible();
        const nationalCount = page.getByTestId('national-news-toggle-count');
        await expect(nationalCount).toHaveText(lang === 'bn' ? '১' : '1');
        const cut = await nationalPill
          .locator('> span:not(.sr-only)')
          .evaluateAll((els) => els.filter((el) => el.scrollWidth - el.clientWidth > 1).length);
        expect(cut, 'national-news-toggle clipped').toBe(0);
        expect(await badgeContrast(nationalCount)).toBeGreaterThanOrEqual(4.5);
        for (const id of ['critical-alert-view', 'critical-alert-dismiss', 'national-news-toggle']) {
          await expectTouchTarget(page, id);
        }

        // The pill opens the alert's drawer
        await page.getByTestId('critical-alert-view').click();
        await expect(alertDrawer(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(alertDrawer(page)).toHaveCount(0);

        await openStack(page, 'plain', { lang });
        await page.getByTestId('critical-alert-dismiss').click();
        await expect(page.getByTestId('critical-alert-banner')).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }
  }

  test('the pills keep at least 80% of the map clear at 390x844', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // English has the wider pill
    await openStack(page, 'plain', { lang: 'en' });
    await expectStackClear(page, ['alert-banner', 'map-controls', 'hint']);
    /** Share of the screen with no HUD surface on it. A pill counts as drawn: 36px, not its 44px target. */
    const clearCanvas = (skip: string[]) =>
      page.evaluate((skipped) => {
        const rects = Array.from(document.querySelectorAll<HTMLElement>('[data-hud-zone]')).flatMap((el) => {
          const zone = el.dataset.hudZone!;
          // The banner column is a transparent wrapper that lets clicks through
          if (zone === 'banners' || skipped.includes(zone)) return [];
          const pill = zone === 'alert-banner';
          return [(pill ? el.querySelector('[aria-hidden="true"]')! : el).getBoundingClientRect()];
        });
        let covered = 0;
        for (let y = 0.5; y < window.innerHeight; y++) {
          for (let x = 0.5; x < window.innerWidth; x++) {
            if (rects.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) covered++;
          }
        }
        return 1 - covered / (window.innerWidth * window.innerHeight);
      }, skip);
    const pills = ['alert-banner'];
    const firstVisit = await clearCanvas([]);
    const withoutPills = await clearCanvas(pills);
    await page.getByTestId('first-run-hint-dismiss').click();
    await expect(page.getByTestId('first-run-hint')).toHaveCount(0);
    const settled = await clearCanvas([]);
    console.log(
      `clear canvas 390x844: pills ${(settled * 100).toFixed(2)}%, pills and first-run hint ${(firstVisit * 100).toFixed(2)}%, hint only ${(withoutPills * 100).toFixed(2)}%`
    );
    expect(settled).toBeGreaterThanOrEqual(0.8);
    expect(withoutPills).toBeGreaterThanOrEqual(0.8);
    // The pill, which names the hazard and the district, costs at most 3.1% of the screen: 280x36px
    expect(withoutPills - firstVisit).toBeLessThanOrEqual(0.031);
  });

  for (const theme of ['light', 'dark']) {
    for (const vp of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      for (const lang of ['bn', 'en']) {
        test(`the district panel has one tab bar with count badges at ${vp.width}x${vp.height} (${theme}, ${lang})`, async ({
          page,
        }) => {
          const errors = collectConsoleErrors(page);
          await page.setViewportSize(vp);
          await openDistrict(page, { lang, theme });
          if (vp.width < 768) await setDetent(page, 'half');
          await expect(sheet(page).getByRole('tablist')).toHaveCount(1);
          await expect(sheet(page).locator('[data-scroll-rail]')).toHaveCount(1);
          await expect(page.getByTestId('district-tab-news-count')).toHaveText(lang === 'bn' ? '৬' : '6');
          const digits = lang === 'bn' ? /^[০-৯,]+\+?$/ : /^[0-9,]+\+?$/;
          // Once with each badge on a selected tab, once on an unselected one
          for (const id of ['alerts', 'news', 'food', 'travel']) {
            const badge = page.getByTestId(`district-tab-${id}-count`);
            await expect(badge).toHaveText(digits);
            await page.getByTestId('district-tab-overview').click();
            await page.waitForTimeout(250);
            expect(await badgeContrast(badge), `${id} unselected`).toBeGreaterThanOrEqual(4.5);
            await page.getByTestId(`district-tab-${id}`).click();
            await page.waitForTimeout(250);
            expect(await badgeContrast(badge), `${id} selected`).toBeGreaterThanOrEqual(4.5);
          }
          for (const id of ['overview', 'weather']) {
            await expect(page.getByTestId(`district-tab-${id}-count`)).toHaveCount(0);
          }
          expect(errors).toEqual([]);
        });
      }
    }
  }

  test('a click on the card edge opens the alert, and the Developing menu opens the event by keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStack(page, 'plain');
    // The tag row, outside the headline button's own box
    await page.getByTestId('critical-alert-banner').click({ position: { x: 20, y: 14 } });
    await expect(alertDrawer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('developing-menu-toggle').focus();
    await page.keyboard.press('Enter');
    await page.getByTestId('developing-event-track').focus();
    await page.keyboard.press('Enter');
    await expect(eventDrawer(page)).toBeVisible();
  });

  for (const vp of SLICE_1_VIEWPORTS) {
    for (const lang of ['bn', 'en']) {
      test(`the next tab peeks on both sides at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await openDistrict(page, { lang });
        if (vp.width < 768) await setDetent(page, 'half');
        // Before any scroll, the first tab that does not fit shows its icon, not a sliver
        const resting = await page.getByRole('tab').evaluateAll((tabs) => {
          const right = tabs[0].closest('[data-scroll-rail]')!.getBoundingClientRect().right;
          const shown = tabs.map((tab) => {
            const box = tab.getBoundingClientRect();
            return { cut: box.right > right + 1, px: Math.round(right - box.left) };
          });
          return shown.find((tab) => tab.cut)?.px ?? null;
        });
        console.log(`peek ${vp.width} ${lang} at rest: ${resting}px`);
        if (resting !== null) expect(resting).toBeGreaterThanOrEqual(20);
        // Forwards, then backwards, so every tab is reached from both sides
        for (const id of [...DISTRICT_SECTIONS, ...[...DISTRICT_SECTIONS].reverse()]) {
          await page.getByTestId(`district-tab-${id}`).click();
          const at = DISTRICT_SECTIONS.indexOf(id);
          for (const neighbour of [DISTRICT_SECTIONS[at - 1], DISTRICT_SECTIONS[at + 1]].filter(Boolean)) {
            await expect
              .poll(() => visibleInRail(page, `district-tab-${neighbour}`), {
                message: `${neighbour} beside district-tab-${id}`,
              })
              .toBeGreaterThanOrEqual(32);
          }
          await expect.poll(() => isInsideRail(page, `district-tab-${id}`)).toBe(true);
        }
        for (const [id, neighbour] of [['food', 'travel'], ['alerts', 'weather'], ['news', 'alerts']]) {
          await page.getByTestId(`district-tab-${id}`).click();
          await page.waitForTimeout(400);
          console.log(`peek ${vp.width} ${lang} ${id}: ${neighbour} ${await visibleInRail(page, `district-tab-${neighbour}`)}px, weather ${await visibleInRail(page, 'district-tab-weather')}px`);
        }
        const bars = await page
          .locator('aside [data-scroll-rail]')
          .evaluateAll((els) => (els as HTMLElement[]).map((el) => {
              const s = getComputedStyle(el);
              return el.offsetHeight - el.clientHeight - parseFloat(s.borderTopWidth) - parseFloat(s.borderBottomWidth);
            })
          );
        expect(bars).toEqual([0]);
        expect(errors).toEqual([]);
      });
    }
  }

  test('captures the UI polish screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(900_000);
    await mockManyEvents(page);
    for (const vp of SLICE_1_VIEWPORTS) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          const shot = async (state: string) => {
            await page.waitForTimeout(500);
            await page.screenshot({
              path: `${outDir}/polish3_${lang}_${theme}_${vp.width}x${vp.height}_${state}.png`,
            });
          };
          await page.setViewportSize(vp);
          await openStack(page, 'plain', { lang, theme });
          await shot('cards');
          await page.getByTestId('developing-menu-toggle').click();
          await shot('others');
          await openStack(page, 'news', { lang, theme });
          await shot('news-lens');
          if (vp.width >= 768) {
            await openStack(page, 'plain', { lang, theme, district: true });
            await shot('cards-panel');
          } else {
            await openSpotlightEvent(page);
            await shot('event-stepper');
          }
          await openDistrict(page, { lang, theme });
          if (vp.width < 768) {
            await setDetent(page, 'peek');
            await shot('peek');
            await setDetent(page, 'half');
          }
          await shot('overview');
          await page.getByTestId('district-tab-news').click();
          await shot('news');
          await page.getByTestId('district-tab-food').click();
          await shot('food');
          for (const d of ['tangail', 'chapainawabganj']) {
            await openDistrict(page, { lang, theme, d });
            await page.getByTestId('district-panel-minimize').click();
            await shot(`minimized-${d}`);
          }
          await page.getByTestId('alert-bell-toggle').click();
          await shot('minimized-chapainawabganj-bell');
        }
      }
    }
  });
});

/** `count` active alerts, for badges past 99. `from` shifts the ids, so a later list can hold new ones. */
async function mockAlertCount(page: Page, count: number) {
  await page.route(/\/api\/v1\/alerts(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({
        timezone: 'Asia/Dhaka',
        total_count: count,
        items: Array.from({ length: count }, (_, i) => ({
          ...CRITICAL_ALERT,
          id: `a1e7c0de-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
          external_id: `bmd:cyclone-${i + 1}`,
        })),
      }),
    })
  );
}

test.describe('Map UX HUD refinement', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
    await mockDrawerDetails(page);
    await mockManyEvents(page);
    await mockAlertCount(page, 120);
  });

  for (const vp of [{ width: 390, height: 844 }, TABLET, { width: 1440, height: 900 }]) {
    test(`the top-bar islands share one 44px envelope at ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize(vp);
      for (const theme of ['light', 'dark']) {
        await openStack(page, 'plain', { lang: 'en', theme });
        // 120 alerts: the badge is at its widest
        await expect(page.getByTestId('alert-bell-badge')).toHaveText('120');
        // The bell is the only count: the dock has none
        await expect(page.locator('[data-dock-count]')).toHaveCount(0);
        const islands = await Promise.all(
          ['home-island', 'search-island', 'app-island'].map((id) =>
            page.getByTestId(id).evaluate((el) => {
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return {
                top: r.top,
                height: r.height,
                look: [s.borderTopLeftRadius, s.borderTopWidth, s.borderTopColor, s.boxShadow, s.backgroundColor],
              };
            })
          )
        );
        console.log(`islands ${vp.width} ${theme}: ${islands.map((i) => i.height).join(' / ')}`);
        for (const island of islands) {
          expect(Math.abs(island.height - 44)).toBeLessThanOrEqual(1);
          expect(Math.abs(island.top - islands[0].top)).toBeLessThanOrEqual(1);
          expect(island.look).toEqual(islands[0].look);
        }
        // The badge stays inside the envelope and off the bell
        const inside = await page.getByTestId('app-island').evaluate((island) => {
          const box = island.getBoundingClientRect();
          const badge = island.querySelector('[data-testid="alert-bell-badge"]')!.getBoundingClientRect();
          return badge.top >= box.top && badge.bottom <= box.bottom && badge.left >= box.left && badge.right <= box.right;
        });
        expect(inside).toBe(true);
        for (const [icon, count] of [
          ['[data-testid="alert-bell-toggle"] svg', '[data-testid="alert-bell-badge"]'],
        ]) {
          const a = (await page.locator(icon).boundingBox())!;
          const b = (await page.locator(count).boundingBox())!;
          // A bell's box has empty corners, so a 4px corner overlap is still clear of its strokes
          const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          expect(Math.min(overlapX, overlapY), count).toBeLessThanOrEqual(4);
        }
        expect(await badgeContrast(page.getByTestId('alert-bell-badge'))).toBeGreaterThanOrEqual(4.5);
        // The active lens's filter bar takes the same envelope
        for (const query of ['lens=food', 'lens=travel', 'overlay=weather', 'overlay=alerts']) {
          await page.goto(`/?alertsStatus=live&${query}`);
          const bar = page.locator('[data-hud-zone="filters"] [data-scroll-rail]').locator('..');
          await expect(bar).toBeVisible();
          expect((await bar.boundingBox())!.height, query).toBe(44);
        }
      }
    });
  }

  for (const vp of SLICE_1_VIEWPORTS.filter((v) => v.width < 768)) {
    for (const lang of ['bn', 'en']) {
      test(`the search placeholder fits at ${vp.width}x${vp.height} (${lang})`, async ({ page }) => {
        await page.setViewportSize(vp);
        for (const state of ['plain', 'food', 'news'] as const) {
          await openStack(page, state, { lang });
          const room = await page.getByTestId('search-input').evaluate((el) => {
            const input = el as HTMLInputElement;
            const s = getComputedStyle(input);
            const ctx = document.createElement('canvas').getContext('2d')!;
            ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
            return input.clientWidth - ctx.measureText(input.placeholder).width;
          });
          expect(room, state).toBeGreaterThanOrEqual(0);
        }
      });
    }
  }

  for (const vp of [{ width: 390, height: 844 }, TABLET, { width: 1440, height: 900 }]) {
    test(`the bell popover is above every layer and clears the unread badge at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openStack(page, 'plain', { lang: 'en' });
      // The Alerts lens puts its filter bar right under the top bar
      await page.getByTestId('overlay-option-alerts').click();
      await expect(page.getByTestId('alerts-filter-bar')).toBeVisible();
      await expect(page.getByTestId('alert-bell-badge')).toHaveText('120');

      await page.getByTestId('alert-bell-toggle').click();
      await expectPopoverUncovered(page, 'alert-bell-popover');
      const popover = page.getByTestId('alert-bell-popover');
      const look = await popover.evaluate((content) => {
        const dialog = content.closest<HTMLElement>('[role="dialog"]')!;
        const box = dialog.getBoundingClientRect();
        const covered: string[] = [];
        for (let x = box.left + 14; x < box.right - 14; x += 20) {
          for (let y = box.top + 14; y < box.bottom - 14; y += 16) {
            if (!dialog.contains(document.elementFromPoint(x, y))) covered.push(`${x},${y}`);
          }
        }
        return {
          covered,
          inHud: dialog.closest('[data-testid="map-hud-v2"]') !== null,
          z: Number(getComputedStyle(dialog).zIndex),
          blur: getComputedStyle(dialog.firstElementChild!).backdropFilter,
        };
      });
      expect(look).toEqual({ covered: [], inHud: false, z: 60, blur: 'none' });

      // Seen now, after closing, and after a reload
      await expect(page.getByTestId('alert-bell-badge')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      await expect(page.getByTestId('alert-bell-toggle')).toBeFocused();
      await expect(page.getByTestId('alert-bell-badge')).toHaveCount(0);
      await page.reload();
      await waitForMapReady(page);
      await expect(page.getByTestId('alert-bell-toggle')).toHaveAttribute('aria-label', 'Alerts, 120 active');
      await expect(page.getByTestId('alert-bell-badge')).toHaveCount(0);

      // Only the new arrivals count
      await mockAlertCount(page, 123);
      await page.reload();
      await waitForMapReady(page);
      await expect(page.getByTestId('alert-bell-badge')).toHaveText('3');
      await expect(page.getByTestId('alert-bell-toggle')).toHaveAttribute('aria-label', 'Alerts, 123 active, 3 new');
      expect(errors).toEqual([]);
    });
  }

  test('the bell badge clears when storage is blocked', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStack(page, 'plain', { lang: 'en' });
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new Error('blocked');
      };
    });
    await page.getByTestId('alert-bell-toggle').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('alert-bell-badge')).toHaveCount(0);
  });

  test('Tab past the end of the bell popover closes it and returns to the bell', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStack(page, 'plain', { lang: 'en' });
    await page.getByTestId('alert-bell-toggle').click();
    await page.getByRole('link', { name: 'All Official Alerts' }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('alert-bell-popover')).toHaveCount(0);
    await expect(page.getByTestId('alert-bell-toggle')).toBeFocused();
  });

  for (const vp of [...SLICE_1_VIEWPORTS]) {
    test(`the Layers menu holds the events and the key at ${vp.width}x${vp.height}`, async ({ page }) => {
      test.setTimeout(120_000);
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openStack(page, 'plain', { lang: 'en' });
      for (const id of ['developing-event-banner', 'map-legend', 'map-legend-toggle', 'developing-event-track']) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }
      await page.getByTestId('developing-menu-toggle').click();
      await expectPopoverUncovered(page, 'developing-menu-popover');
      await expect(page.getByTestId('developing-menu-count')).toHaveText('Developing (20)');
      await expect(page.locator('#developing-events-list')).toBeVisible();
      await page.keyboard.press('Escape');
      await openLayers(page);
      await expectPopoverUncovered(page, 'layers-menu-popover');
      await expect(page.getByTestId('layers-explored-switch')).toBeVisible();
      await expect(page.getByTestId('layers-alerts-switch')).toHaveCount(0);
      await expect(page.getByTestId('layers-weather-switch')).toHaveCount(0);
      await expect(page.getByTestId('map-legend')).toHaveCount(0);
      await page.keyboard.press('Escape');

      for (const [url, key] of [
        ['/?alertsStatus=live&lens=news', 'news'],
        ['/?alertsStatus=live&lens=food', 'food'],
        ['/?alertsStatus=live&overlay=weather', 'weather'],
        ['/?alertsStatus=live&overlay=alerts', 'alerts'],
      ]) {
        await page.goto(url);
        await waitForMapReady(page);
        if (vp.width < 1024) {
          await openLayers(page);
          await page.getByTestId('map-key-toggle').click();
          const content = page.getByTestId('map-key-content');
          await expect(content.locator('> [data-testid^="map-key-"]')).toHaveCount(1);
          await page.getByTestId(`map-key-${key}`).scrollIntoViewIfNeeded();
          await expect(page.getByTestId(`map-key-${key}`)).toBeInViewport();
          await expectPopoverUncovered(page, 'layers-menu-popover');
          const overflow = await page.getByTestId('layers-menu-popover').evaluate((el) => el.scrollWidth - el.clientWidth);
          expect(overflow, key).toBe(0);
        } else {
          await expect(page.getByTestId('map-key-drawer')).toBeVisible();
          const content = page.getByTestId('map-key-content');
          await expect(content.locator('> [data-testid^="map-key-"]')).toHaveCount(1);
          await expect(page.getByTestId(`map-key-${key}`)).toBeVisible();
          await openLayers(page);
          await expect(page.getByTestId('layers-menu-popover').getByTestId('map-legend')).toHaveCount(0);
        }
      }

      // Switching to another event from the detached DevelopingMenu list
      await page.getByTestId('developing-menu-toggle').click();
      const other = MOCK_DEVELOPING_EVENTS_LIST.other_active_events[0].id;
      await page.route(new RegExp(`/api/v1/news/events/${other}(?:\\?|$)`), (route) =>
        route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify({ ...MOCK_DEVELOPING_EVENT_DETAIL, id: other }),
        })
      );
      await page.getByTestId(`developing-event-other-${other}`).click();
      await expect(page).toHaveURL(new RegExp(`event=${other}`));
      if (vp.width >= 768) {
        await page.getByTestId('developing-menu-toggle').click();
        await expect(page.getByTestId('developing-event-track')).toHaveAttribute('aria-current', 'true');
        await expect(page.getByTestId('developing-event-track')).toContainText(
          MOCK_DEVELOPING_EVENTS_LIST.other_active_events[0].title_en
        );
      }
      expect(errors).toEqual([]);
    });

    test(`the Alerts lens drops the alert banner, other lenses keep it at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await openStack(page, 'plain');
      const banner = page.getByTestId('critical-alert-banner');
      await page.getByTestId('overlay-option-alerts').click();
      await expect(page.getByTestId('alerts-filter-bar')).toBeVisible();
      await expect(banner).toHaveCount(0);
      await page.getByTestId('overlay-option-alerts').click();
      await expect(banner).toBeVisible();
      for (const id of ['lens-option-food', 'lens-option-news', 'lens-option-travel', 'overlay-option-weather']) {
        await page.getByTestId(id).click();
        await expect(banner, id).toBeVisible();
      }
    });
  }

  for (const vp of PHONE_VIEWPORTS) {
    test(`chat covers the district sheet with its composer free at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openDistrict(page, { lang: 'en', d: 'coxs_bazar' });
      await expect(page.getByTestId('district-panel-title')).toHaveText("Cox's Bazar");
      await expect(page.getByTestId('district-panel-title')).toHaveAttribute('translate', 'no');
      await expect(page.getByTestId('district-panel-secondary-name')).toHaveText('কক্সবাজার');
      const url = page.url();

      await openChat(page);
      await expect(page.getByTestId('district-panel-title')).toBeHidden();
      await expect(chat(page).getByRole('heading', { name: 'Ora' })).toHaveAttribute('translate', 'no');
      const box = await chatBox(page);
      expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, vp.width, vp.height]);
      const composer = chat(page).locator('textarea');
      const send = chat(page).getByRole('button', { name: 'Send' });
      await composer.fill('Best beaches?');
      for (const control of [composer, send]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const covered = await control.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [
            [r.left + 8, r.top + 8],
            [r.right - 8, r.top + 8],
            [r.left + 8, r.bottom - 8],
            [r.right - 8, r.bottom - 8],
            [r.left + r.width / 2, r.top + r.height / 2],
          ].filter(([x, y]) => !el.contains(document.elementFromPoint(x, y))).length;
        });
        expect(covered).toBe(0);
      }
      console.log(`chat send ${vp.width}x${vp.height}: ${JSON.stringify(await boxOf(send))}`);
      await expect(send).toBeEnabled();

      // Escape closes the chat only: the same district is still selected behind it
      await page.keyboard.press('Escape');
      await expect(chat(page)).toHaveCount(0);
      await expect(page.getByTestId('district-panel-title')).toBeVisible();
      await expect(sheet(page)).toHaveAttribute('data-detent', 'peek');
      expect(page.url()).toBe(url);
      expect(errors).toEqual([]);
    });
  }

  test('captures the HUD refinement screenshot matrix', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(1_200_000);
    const only = process.env.MAP_QA_ONLY?.split(',');
    for (const vp of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      TABLET,
      { width: 1440, height: 900 },
    ]) {
      for (const lang of ['bn', 'en']) {
        for (const theme of ['light', 'dark']) {
          const id = `${lang}_${theme}_${vp.width}x${vp.height}`;
          if (only && !only.includes(id)) continue;
          const shot = async (state: string) => {
            await page.waitForTimeout(500);
            await page.screenshot({ path: `${outDir}/${id}_${state}.png` });
          };
          await page.setViewportSize(vp);
          await openStack(page, 'plain', { lang, theme });
          await shot('01-navbar');
          await page.getByTestId('layers-menu-toggle').click();
          await shot('02-layers-plain');
          await page.keyboard.press('Escape');
          await page.getByTestId('overlay-option-alerts').click();
          await page.getByTestId('alert-bell-toggle').click();
          await shot('03-bell-alerts-lens');
          await page.keyboard.press('Escape');
          await page.getByTestId('layers-menu-toggle').click();
          await shot('04-layers-alerts-key');
          await openNewsLens(page);
          await shot('05-news-time-bar');
          await page.getByTestId('developing-menu-toggle').click();
          await shot('06-layers-news-key-events');
          await openStack(page, 'weather', { lang, theme });
          await shot('07-weather-time-bar');
          await page.getByTestId('layers-menu-toggle').click();
          await shot('08-layers-weather-key');
          await openDistrict(page, { lang, theme, d: 'coxs_bazar' });
          await shot('09-district');
          await openChat(page);
          await shot('10-district-chat');
        }
      }
    }
  });
});

test.describe('Map UX UI polish pass 4', () => {
  test.beforeEach(async ({ page }) => {
    // Registered first so the specific mocks below win: search also calls Food and Travel.
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
  });

  const PHONES = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ];

  for (const vp of PHONES) {
    for (const lang of ['bn', 'en']) {
      test(`polish4 mobile scrubber toggle clears Ora and dock at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        test.setTimeout(90_000);
        await page.setViewportSize(vp);
        for (const state of ['news', 'weather'] as const) {
          await openStack(page, state, { lang });
          const toggle = page.getByTestId('time-scrubber-mobile-toggle');
          await expect(toggle).toBeVisible();
          const tBox = (await toggle.boundingBox())!;
          const cBox = (await launcher(page).boundingBox())!;
          expect(cBox.x - (tBox.x + tBox.width), `${state} Ora horizontal clearance`).toBeGreaterThanOrEqual(4);
          await expectTouchTarget(page, 'time-scrubber-mobile-toggle');
        }
      });
    }

    test(`polish4 the overflow menu stays on top of the Alerts Layers controls at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await openStack(page, 'plain', { lang: 'en' });
      await page.goto('/?alertsStatus=live&overlay=alerts');
      await waitForMapReady(page);
      await openLayers(page);
      await expect(page.getByTestId('alerts-filter-bar')).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByTestId('app-overflow-toggle').click();
      const panel = page.getByRole('dialog', { name: /more options/i });
      await expect(panel).toBeVisible();
      const hits = await panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const pts: [number, number][] = [
          [r.left + 6, r.top + 6],
          [r.right - 6, r.top + 6],
          [r.left + 6, r.bottom - 6],
          [r.right - 6, r.bottom - 6],
          [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
        ];
        return pts.map(([x, y]) => document.elementFromPoint(x, y)?.closest('[role="dialog"]') === el);
      });
      expect(hits).toEqual([true, true, true, true, true]);
    });

    test(`polish4 mobile lens filter strips render inside Layers at ${vp.width}x${vp.height}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(vp);
      for (const key of ['food', 'travel', 'alerts'] as const) {
        await openFilterState(page, key, { lang: 'en' });
        await openLayers(page);
        await expect(page.getByTestId('layers-lens-filters')).toBeVisible();
        await expect(page.getByTestId(FILTER_STATES[key].bar)).toBeVisible();
      }
    });
  }

  test('polish4 Layers map key expands cleanly and DevelopingMenu opens directly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStack(page, 'news', { lang: 'en' });
    await page.getByTestId('developing-menu-toggle').click();
    await expect(page.getByTestId('developing-menu-popover')).toBeVisible();
    await expect(page.locator('#developing-events-list')).toBeVisible();
    await expectPopoverUncovered(page, 'developing-menu-popover');
    await page.keyboard.press('Escape');

    await openLayers(page);
    const popover = page.getByTestId('layers-menu-popover');
    const keyToggle = page.getByTestId('map-key-toggle');
    await expect(keyToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('map-key-content')).toHaveCount(0);
    expect((await keyToggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const collapsed = (await popover.boundingBox())!.height;
    await keyToggle.click();
    await expect(page.getByTestId('map-key-news')).toBeVisible();
    const keyOpen = (await popover.boundingBox())!.height;
    expect(keyOpen).toBeGreaterThan(collapsed);
    await expectPopoverUncovered(page, 'layers-menu-popover');
    // Icon column: every key marker is centred in a 24px column
    const cols = await page.getByTestId('map-key-news').evaluate((el) =>
      Array.from(el.querySelectorAll('.grid > div > span:first-child'), (s) => Math.round(s.getBoundingClientRect().width))
    );
    expect(new Set(cols)).toEqual(new Set([24]));
    console.log(`polish4 Layers popover height collapsed ${Math.round(collapsed)}, Map key open ${Math.round(keyOpen)}`);
  });

  test('polish4 attribution sits below map controls on phone and dock rests near bottom edge', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openStack(page, 'plain', { lang: 'en' });
    const controls = (await page.locator('[data-hud-zone="map-controls"]').boundingBox())!;
    const dock = (await page.locator('[data-hud-zone="dock"]').boundingBox())!;
    const attrib = (await page.locator('.maplibregl-ctrl-attrib').boundingBox())!;
    const attribButton = (await page.locator('.maplibregl-ctrl-attrib-button').boundingBox())!;
    expect(attrib.y).toBeGreaterThanOrEqual(controls.y + controls.height + 8);
    expect(attrib.y + attrib.height).toBeLessThanOrEqual(dock.y);
    const controlsCenterX = controls.x + controls.width / 2;
    const attribCenterX = attribButton.x + attribButton.width / 2;
    expect(Math.abs(attribCenterX - controlsCenterX)).toBeLessThanOrEqual(2);
    expect(844 - (dock.y + dock.height)).toBeLessThanOrEqual(16);
    console.log(`polish4 phone dock bottom gap ${Math.round(844 - (dock.y + dock.height))}, attribution gap below controls ${Math.round(attrib.y - (controls.y + controls.height))}`);
    await page.setViewportSize({ width: 1024, height: 768 });
    await openStack(page, 'plain', { lang: 'en' });
    const font = await page.locator('.maplibregl-ctrl-attrib').evaluate((el) => getComputedStyle(el).fontSize);
    const box = (await page.locator('.maplibregl-ctrl-attrib').boundingBox())!;
    expect(font).toBe('11px');
    console.log(`polish4 attribution strip ${Math.round(box.width)}x${Math.round(box.height)} at 11px`);
  });

  test('polish4 captures the screenshots', async ({ page }) => {
    const outDir = process.env.MAP_QA_OUT_DIR;
    test.skip(!outDir, 'Set MAP_QA_OUT_DIR to capture screenshots');
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const shot = async (name: string) => {
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${outDir}/${name}.png` });
    };
    await openStack(page, 'news', { lang: 'en' });
    await shot('01-news-single-row-slider-ora-above');
    await openStack(page, 'weather', { lang: 'bn', theme: 'dark' });
    await shot('02-weather-single-row-bn-dark');
    await page.goto('/?alertsStatus=live&overlay=alerts');
    await waitForMapReady(page);
    await page.getByTestId('app-overflow-toggle').click();
    await shot('03-alerts-full-width-bar-overflow-open');
    await page.keyboard.press('Escape');
    await openStack(page, 'news', { lang: 'en' });
    await openLayers(page);
    await shot('04-layers-collapsed');
    await page.getByTestId('map-key-toggle').click();
    await shot('06-layers-map-key-expanded');
    await page.keyboard.press('Escape');
    await page.getByTestId('developing-menu-toggle').click();
    await shot('05-developing-expanded');
  });
});

test.describe('ui-polish-5: district tabs drive the map lens, Ora is transparent with an outlined mascot', () => {
  const noShowCta = async (page: Page) => {
    await expect(page.getByRole('button', { name: /^Show (food|travel|news|alerts) in/i })).toHaveCount(0);
    await expect(page.getByTestId('district-show-food-btn')).toHaveCount(0);
    await expect(page.getByTestId('district-show-travel-btn')).toHaveCount(0);
  };

  test('Food, Travel, News and Alerts tabs show that district on the map with no Show CTA', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?alertsStatus=sample&district=BD3026');
    await waitForMapReady(page);
    await expect(page.getByTestId('district-panel-title')).toBeVisible();
    await noShowCta(page);

    await page.getByTestId('district-tab-food').click();
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('food-district-chip')).toContainText(/Dhaka|ঢাকা/);
    await expect(page.getByTestId('district-section-food')).toBeVisible();
    await noShowCta(page);

    await page.getByTestId('district-tab-travel').click();
    await expect(page.getByTestId('lens-option-travel')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('district-section-travel')).toBeVisible();
    await noShowCta(page);

    await page.getByTestId('district-tab-news').click();
    await expect(page.getByTestId('lens-option-news')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('district-section-news')).toBeVisible();

    await page.getByTestId('district-tab-alerts').click();
    await expect(page.getByTestId('lens-option-news')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('district-section-alerts')).toBeVisible();

    // Overview keeps the panel open and does not wipe the district
    await page.getByTestId('district-tab-overview').click();
    await expect(page.getByTestId('district-section-overview')).toBeVisible();
    await expect(page.getByTestId('district-panel-title')).toBeVisible();
  });

  test('URL hydration on the Food lens stays intact with no Show CTA', async ({ page }) => {
    // `district=` is the Food filter here: the chip appears and no panel button is needed
    await page.goto('/?overlay=food&district=BD3026');
    await waitForMapReady(page);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('food-district-chip')).toContainText(/Dhaka|ঢাকা/);
    await noShowCta(page);

    // An open district on the Food lens hydrates on the Food tab and never filters on its own
    await page.goto('/?overlay=food&d=dhaka');
    await waitForMapReady(page);
    await expect(page.getByTestId('district-panel-title')).toBeVisible();
    await expect(page.getByTestId('district-tab-food')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('food-district-chip')).toHaveCount(0);
    await noShowCta(page);
    await page.goBack();
    await page.goForward();
    await waitForMapReady(page);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('food-district-chip')).toHaveCount(0);
  });

  for (const theme of ['light', 'dark']) {
    test(`Ora launcher is transparent with an outlined mascot in ${theme} mode`, async ({ page }) => {
      await page.goto('/');
      await page.evaluate((t) => localStorage.setItem('ab.theme', t), theme);
      await page.reload();
      await waitForMapReady(page);
      const btn = launcher(page);
      await expect(btn).toBeVisible();
      const style = await btn.evaluate((el) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const mascot = el.querySelector('span');
        const m = mascot?.getBoundingClientRect();
        return {
          bg: cs.backgroundColor,
          img: cs.backgroundImage,
          border: cs.borderTopWidth,
          shadow: cs.boxShadow,
          w: r.width,
          h: r.height,
          filter: mascot ? getComputedStyle(mascot).filter : '',
          mw: m?.width ?? 0,
          mh: m?.height ?? 0,
        };
      });
      expect(style.bg).toBe('rgba(0, 0, 0, 0)');
      expect(style.img).toBe('none');
      expect(style.border).toBe('0px');
      // `shadow-none` leaves Tailwind's all-transparent ring layers behind
      expect(style.shadow.replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px,? ?/g, '').replace(/^none$/, '')).toBe('');
      expect(style.w).toBeGreaterThanOrEqual(44);
      expect(style.h).toBeGreaterThanOrEqual(44);
      expect(style.filter).toContain('drop-shadow');
      expect(style.mw).toBeGreaterThanOrEqual(34);
      expect(style.mh).toBeGreaterThanOrEqual(34);
      await expect(btn).toHaveAttribute('aria-label', /Ora|অরা/);
    });
  }
});

test.describe('Map UX news calendar and desktop Ora clearance', () => {
  test.beforeEach(async ({ page }) => {
    await mockDistrictApis(page);
    await mockDistrictNews(page);
  });

  const shotPath = (name: string) =>
    process.env.MAP_QA_OUT_DIR ? `${process.env.MAP_QA_OUT_DIR}/${name}` : null;

  for (const vp of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    for (const lang of ['en', 'bn']) {
      test(`news calendar shares the category row and sets the date at ${vp.width}x${vp.height} (${lang})`, async ({
        page,
      }) => {
        const errors = collectConsoleErrors(page);
        await page.setViewportSize(vp);
        await openDistrictNews(page, { lang });

        const cat = (await page.getByTestId('news-category-trigger').boundingBox())!;
        const cal = (await page.getByTestId('news-date-trigger').boundingBox())!;
        expect(Math.abs(cat.y - cal.y)).toBeLessThanOrEqual(4);
        expect(Math.abs(cat.height - cal.height)).toBeLessThanOrEqual(2);
        expect(cal.x).toBeGreaterThan(cat.x + cat.width - 1);
        await expectNoHorizontalOverflow(page);
        const panelBox = (await page.getByTestId('district-panel-body').boundingBox())!;
        expect(cal.x + cal.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 1);
        const p1 = shotPath('01-news-calendar-row.png');
        if (p1 && vp.width === 390 && lang === 'en') await sheet(page).screenshot({ path: p1 });

        await page.getByTestId('news-date-trigger').click();
        const grid = page.getByTestId('news-calendar-grid');
        await expect(grid).toBeVisible();
        const box = (await page.getByTestId('news-calendar').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
        expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
        const nextMonthBtn = page.getByTestId('news-calendar-next');
        if (await nextMonthBtn.isEnabled()) {
          // On the 1st of a month, the default date (yesterday) opens in the previous month.
          await nextMonthBtn.click();
        }
        await expect(nextMonthBtn).toBeDisabled();
        const surface = await page
          .getByTestId('news-calendar')
          .evaluate((el) => getComputedStyle(el.parentElement!).backdropFilter);
        expect(surface).toBe('none');

        const today = (await page
          .locator('[data-testid^="news-calendar-day-"][aria-current="date"]')
          .getAttribute('data-date'))!;
        expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const tomorrow = new Date(`${today}T00:00:00Z`);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        const tomorrowIso = tomorrow.toISOString().slice(0, 10);
        if (tomorrowIso.slice(0, 7) === today.slice(0, 7)) {
          await expect(page.getByTestId(`news-calendar-day-${tomorrowIso}`)).toBeDisabled();
        }

        // Previous month, first day: the date label changes and the calendar closes
        await page.getByTestId('news-calendar-prev').click();
        const first = page.locator('[data-testid^="news-calendar-day-"][data-day="1"]');
        await first.click();
        await expect(page.getByTestId('news-calendar')).toHaveCount(0);
        await expect(page.getByTestId('news-date-trigger')).toBeFocused();
        await expect(page.getByTestId('news-date-trigger')).toHaveAttribute(
          'aria-label',
          new RegExp(lang === 'bn' ? 'সংবাদের তারিখ' : 'News date')
        );
        await expect(page.getByTestId('news-date-trigger')).not.toHaveAttribute(
          'aria-label',
          new RegExp(`${Number(today.slice(8))} `)
        );

        // Reopen: Escape closes, Today restores
        await page.getByTestId('news-date-trigger').click();
        await expect(page.getByTestId('news-calendar')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('news-calendar')).toHaveCount(0);
        await page.getByTestId('news-date-trigger').click();
        await page.getByTestId('news-calendar-today').click();
        await expect(page.getByTestId('news-calendar')).toHaveCount(0);
        await page.getByTestId('news-date-trigger').click();
        await expect(page.getByTestId(`news-calendar-day-${today}`)).toHaveAttribute('aria-selected', 'true');
        await page.mouse.click(5, 5);
        await expect(page.getByTestId('news-calendar')).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    }
  }

  test('news calendar screenshots', async ({ page }) => {
    test.skip(!process.env.MAP_QA_OUT_DIR, 'Set MAP_QA_OUT_DIR to capture screenshots');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDistrictNews(page, { lang: 'en', theme: 'light' });
    await page.getByTestId('news-date-trigger').click();
    await expect(page.getByTestId('news-calendar')).toBeVisible();
    await page.screenshot({ path: shotPath('02-news-calendar-open-light.png')!, clip: { x: 900, y: 0, width: 540, height: 600 } });
    await page.keyboard.press('Escape');
    await openDistrictNews(page, { lang: 'bn', theme: 'dark' });
    await page.getByTestId('news-date-trigger').click();
    await expect(page.getByTestId('news-calendar')).toBeVisible();
    await page.screenshot({ path: shotPath('03-news-calendar-open-dark-bn.png')!, clip: { x: 900, y: 0, width: 540, height: 600 } });
  });

  for (const vp of [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    test(`Ora clears the minimized bar with the News time bar at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await page.goto('/');
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
        localStorage.setItem('ab.lang', 'en');
        localStorage.setItem('ab.theme', 'light');
      });
      await page.goto('/?d=tangail&lens=news');
      await waitForMapReady(page);
      await expect(page.getByTestId('district-tab-alerts-count')).toBeAttached();
      await page.getByTestId('district-panel-minimize').click();
      await expect(sheet(page)).toHaveAttribute('data-minimized', 'true');
      await openChat(page);

      await expect
        .poll(async () => {
          const bar = (await sheet(page).boundingBox())!;
          const c = await chatBox(page);
          return Math.round(c.y - (bar.y + bar.height));
        })
        .toBeGreaterThanOrEqual(6);
      const bar = (await sheet(page).boundingBox())!;
      const c = await chatBox(page);
      const closeBtn = chat(page).getByRole('button', { name: /close/i }).first();
      const x = (await closeBtn.boundingBox())!;
      const hit = await page.evaluate(
        ([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.getAttribute('aria-label'),
        [x.x + x.width / 2, x.y + x.height / 2]
      );
      expect(hit).toBe(await closeBtn.getAttribute('aria-label'));
      console.log(`ora clearance ${vp.width}x${vp.height}: ${Math.round(c.y - (bar.y + bar.height))}px, chat ${Math.round(c.height)}px tall`);
      const p4 = shotPath('04-desktop-ora-minimized-with-slider.png');
      if (p4 && vp.width === 1280) await page.screenshot({ path: p4 });
    });
  }
});

const SWITCH_DISTRICTS = {
  BD3093: { coordinates: [89.92, 24.25], name: 'Tangail' },
  BD5088: { coordinates: [89.7, 24.45], name: 'Sirajganj' },
} as const;

/** One pin per district, filtered by `district_id` as the real pins endpoint does. */
async function mockSwitchPins(page: Page, overlay: 'food' | 'travel') {
  await page.route(new RegExp(`/api/v1/pins\\?.*overlay=${overlay}`), (route) => {
    const districtId = new URL(route.request().url()).searchParams.get('district_id');
    const features = Object.entries(SWITCH_DISTRICTS)
      .filter(([pcode]) => !districtId || pcode === districtId)
      .map(([pcode, district]) => {
        const id = `aaaaaaaa-0000-4000-8000-00000000${pcode.slice(2)}`;
        return {
          type: 'Feature',
          id,
          geometry: { type: 'Point', coordinates: district.coordinates },
          properties: {
            id,
            pin_type: `${overlay}_poi`,
            district_id: pcode,
            upazila_id: null,
            name_en: `${district.name} ${overlay} place`,
            name_bn: null,
            category: overlay === 'food' ? 'restaurant' : 'heritage_historical',
            has_video: false,
            thumbnail_url: null,
            source: 'osm',
            view_count: 0,
            rating: null,
          },
        };
      });
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        metadata: {
          overlay,
          district_id: districtId,
          total_count: features.length,
          truncated: false,
          dataset_version: '2026-12-12',
          attribution_text: '© OpenStreetMap contributors',
        },
        features,
      }),
    });
  });
}

/** District codes of the pins the map is drawing. */
async function mapPinDistricts(page: Page, source: 'food-pois' | 'travel-pois') {
  return page.evaluate((id) => {
    const map = (window as unknown as {
      __aparajeyo_map: {
        getSource: (s: string) => {
          serialize: () => { data: { features: Array<{ properties: { district_id: string } }> } };
        };
      };
    }).__aparajeyo_map;
    return map.getSource(id).serialize().data.features.map((f) => f.properties.district_id);
  }, source);
}

async function searchDistrict(page: Page, name: string) {
  await page.getByTestId('search-input').fill(name);
  await page
    .getByTestId('search-results-dropdown')
    .getByRole('option', { name: new RegExp(name) })
    // Loaded pins are searchable too; theirs are named "<district> <overlay> place"
    .filter({ hasNotText: 'place' })
    .first()
    .click();
  await expect(page.getByTestId('district-panel-title')).toHaveText(name);
}

async function clickMapAt(page: Page, lngLat: readonly [number, number]) {
  await page.waitForFunction(
    () => !(window as unknown as { __aparajeyo_map: { isMoving: () => boolean } }).__aparajeyo_map.isMoving()
  );
  const point = await page.evaluate((ll) => {
    const map = (window as unknown as {
      __aparajeyo_map: {
        project: (c: readonly [number, number]) => { x: number; y: number };
        getCanvas: () => HTMLCanvasElement;
      };
    }).__aparajeyo_map;
    const rect = map.getCanvas().getBoundingClientRect();
    const p = map.project(ll);
    return { x: rect.left + p.x, y: rect.top + p.y };
  }, lngLat);
  await page.mouse.click(point.x, point.y);
}

test.describe('ui-polish-8: switching districts moves the lens filter and pins', () => {
  test.beforeEach(async ({ page }) => {
    // Registered first so the specific mocks win: search also calls Food and Travel.
    await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: '{"items":[],"features":[],"results":[]}',
      })
    );
    await mockDistrictApis(page);
    await mockSwitchPins(page, 'food');
    await mockSwitchPins(page, 'travel');
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDistrict(page, { lang: 'en', d: 'tangail' });
  });

  for (const lens of ['food', 'travel'] as const) {
    const param = lens === 'food' ? 'fd' : 'td';
    for (const via of ['search', 'map'] as const) {
      test(`the ${lens} filter and pins follow a district picked by ${via}`, async ({ page }) => {
        const chip = page.getByTestId(`${lens}-district-chip`);
        const tab = page.getByTestId(`district-tab-${lens}`);
        const shot = async (name: string) => {
          const outDir = process.env.MAP_QA_OUT_DIR;
          if (!outDir || lens !== 'food' || via !== 'search') return;
          await page.waitForTimeout(1500);
          await page.screenshot({ path: `${outDir}/${name}` });
        };

        await tab.click();
        await expect(chip).toContainText('Tangail');
        await expect.poll(() => mapPinDistricts(page, `${lens}-pois`)).toEqual(['BD3093']);
        await shot('01-tangail-food.png');

        if (via === 'search') await searchDistrict(page, 'Sirajganj');
        else await clickMapAt(page, SWITCH_DISTRICTS.BD5088.coordinates);

        await expect(page.getByTestId('district-panel-title')).toHaveText('Sirajganj');
        await expect(chip).toContainText('Sirajganj');
        await expect.poll(() => mapPinDistricts(page, `${lens}-pois`)).toEqual(['BD5088']);
        await expect(page).toHaveURL(new RegExp(`[?&]${param}=sirajganj(&|$)`));
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await expect(sheet(page)).not.toHaveAttribute('data-minimized', 'true');
        await shot('02-sirajganj-food-after-switch.png');
      });
    }

    test(`a cleared ${lens} district chip stays cleared`, async ({ page }) => {
      const chip = page.getByTestId(`${lens}-district-chip`);
      await page.getByTestId(`district-tab-${lens}`).click();
      await searchDistrict(page, 'Sirajganj');
      await expect(chip).toContainText('Sirajganj');

      await page.getByTestId(`${lens}-district-clear`).click();
      await expect(chip).toHaveCount(0);
      // Picking the district already selected is not a switch
      await searchDistrict(page, 'Sirajganj');
      await page.waitForTimeout(1000);
      await expect(chip).toHaveCount(0);
      await expect(page).not.toHaveURL(new RegExp(`[?&]${param}=`));
    });
  }

  for (const section of ['news', 'alerts'] as const) {
    test(`the ${section} tab stays open across a district switch`, async ({ page }) => {
      await page.getByTestId(`district-tab-${section}`).click();
      await searchDistrict(page, 'Sirajganj');
      await expect(page.getByTestId(`district-tab-${section}`)).toHaveAttribute(
        'aria-selected',
        'true'
      );
    });
  }
});

/* ----------------------------- Place menu (Food v0.8) ----------------------------- */

const MENU_PLACE_A = '11111111-1111-4111-8111-1111111111a1';
const MENU_PLACE_B = '22222222-2222-4222-8222-2222222222b2';
const MENU_PLACE_C = '33333333-3333-4333-8333-3333333333c3';

function menuPlaceDetail(id: string, nameEn: string, nameBn: string, hasMenu: boolean) {
  return {
    id,
    pin_type: 'food_poi',
    district_id: 'BD3026',
    district_name_en: 'Dhaka',
    district_name_bn: 'ঢাকা',
    upazila_id: null,
    upazila_name_en: 'Dhanmondi',
    upazila_name_bn: 'ধানমন্ডি',
    coordinates: [90.4125, 23.8103],
    name_en: nameEn,
    name_bn: nameBn,
    category: 'restaurant',
    cuisines: ['kebab_grill'],
    description_en: null,
    description_bn: null,
    address_en: 'Satmasjid Road, Dhaka',
    address_bn: null,
    opening_hours: null,
    phone: null,
    website: null,
    photos: [],
    youtube_video_ids: [],
    videos: [],
    source: 'osm',
    source_id: `node/${id.slice(-4)}`,
    osm_attribution: {
      text: '© OpenStreetMap contributors',
      url: 'https://www.openstreetmap.org/copyright',
      license: 'ODbL',
    },
    attributions: [
      {
        source: 'osm',
        text: '© OpenStreetMap contributors',
        url: 'https://www.openstreetmap.org/copyright',
        license: 'ODbL-1.0',
      },
    ],
    rating: null,
    review_count: null,
    view_count: 5,
    updated_at: '2026-12-01T12:00:00+06:00',
    has_menu: hasMenu,
  };
}

function menuResponse(placeId: string, brand: string, dish: string, brandBn: string | null = null) {
  return {
    place_id: placeId,
    menus: [
      {
        menu_source_id: `${brand.toLowerCase().replace(/\W+/g, '_')}:menu`,
        brand,
        brand_bn: brandBn,
        scope: 'brand',
        outlet_label: null,
        prices_may_vary: true,
        source_url: 'https://example.com/menu',
        observed_at: '2026-12-15T10:00:00+06:00',
        attribution: {
          text: `Menu: ${brand} website`,
          url: 'https://example.com/menu',
          license: 'first-party-facts',
        },
        sections: [
          {
            category: 'Rice',
            items: [
              {
                category: 'Rice',
                name_en: dish,
                name_bn: null,
                option: 'Regular',
                servings: null,
                price_bdt: 1250,
                observed_at: '2026-12-15T10:00:00+06:00',
              },
              {
                category: 'Rice',
                name_en: 'Extraordinarily-long-unbroken-dish-name-for-overflow-checking-purposes',
                name_bn: null,
                option: null,
                servings: 3,
                price_bdt: 3400,
                observed_at: '2026-12-15T10:00:00+06:00',
              },
            ],
          },
        ],
      },
    ],
  };
}

async function mockMenuPlaces(
  page: Page,
  opts: { menuDelayMs?: Partial<Record<string, number>>; communityMode?: 'off' | 'on' } = {}
) {
  const cors = { 'access-control-allow-origin': '*' };
  const details = [
    menuPlaceDetail(MENU_PLACE_A, 'Alpha Kacchi House', 'আলফা কাচ্চি', true),
    menuPlaceDetail(MENU_PLACE_B, 'Bravo Biryani', 'ব্রাভো বিরিয়ানি', true),
    menuPlaceDetail(MENU_PLACE_C, 'Charlie Cafe', 'চার্লি ক্যাফে', false),
  ];
  const menus: Record<string, ReturnType<typeof menuResponse>> = {
    [MENU_PLACE_A]: menuResponse(MENU_PLACE_A, 'Alpha Kacchi', 'Alpha Special Kacchi', 'আলফা কাচ্চি'),
    [MENU_PLACE_B]: menuResponse(MENU_PLACE_B, 'Bravo Biryani', 'Bravo Beef Tehari'),
  };
  const menuRequests: string[] = [];
  const communityMode = opts.communityMode ?? 'off';
  const dishPriceRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/dish-prices')) dishPriceRequests.push(request.url());
  });
  await mockDistrictApis(page);
  await page.route(/\/api\/v1\/pins\/food\/[^/]+\/view(?:\?|$)/, (route) =>
    route.fulfill({ status: 204, headers: cors, body: '' })
  );
  await page.route(/\/api\/v1\/pins\/food\/[^/]+\/reviews(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ place_id: 'x', rating: null, review_count: null, total_count: 0, reviews: [] }),
    })
  );
  await page.route(/\/api\/v1\/pins\/food\/[^/]+\/menu(?:\?|$)/, async (route) => {
    const id = /pins\/food\/([^/]+)\/menu/.exec(route.request().url())![1];
    menuRequests.push(id);
    const delay = opts.menuDelayMs?.[id] ?? 0;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const official = menus[id] ?? { place_id: id, menus: [] };
    // Like the API: the community part is there only with ?include=community (Food v0.9).
    const wantsCommunity =
      new URL(route.request().url()).searchParams.get('include') === 'community';
    const closedReason =
      communityMode === 'off' ? 'mode' : official.menus.length > 0 ? 'official_menu' : null;
    const body = wantsCommunity
      ? {
          ...official,
          community: {
            mode: communityMode,
            accepts_submissions: closedReason === null,
            closed_reason: closedReason,
            sections: [],
            attribution: {
              text: 'Community-reported prices',
              text_bn: 'ব্যবহারকারীর দেওয়া দাম',
              license: 'community-ugc',
            },
          },
        }
      : official;
    await route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
  for (const d of details) {
    await page.route(new RegExp(`/api/v1/pins/food/${d.id}(?:\\?|$)`), (route) =>
      route.fulfill({
        status: 200,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify(d),
      })
    );
  }
  await page.route(/\/api\/v1\/pins\?overlay=food/, (route) =>
    route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'FeatureCollection',
        features: details.map((d) => ({
          type: 'Feature',
          id: d.id,
          geometry: { type: 'Point', coordinates: [90.4125, 23.8103] },
          properties: {
            id: d.id,
            pin_type: 'food_poi',
            district_id: 'BD3026',
            upazila_id: null,
            name_en: d.name_en,
            name_bn: d.name_bn,
            category: 'restaurant',
            has_video: false,
            thumbnail_url: null,
            source: 'osm',
            view_count: 5,
            rating: null,
            review_count: null,
          },
        })),
        metadata: {
          overlay: 'food',
          district_id: null,
          total_count: details.length,
          truncated: false,
          dataset_version: '2026-12-01',
          attribution_text: '© OpenStreetMap contributors',
        },
      }),
    })
  );
  await page.route(/\/api\/v1\/food\/dish-prices\/mine(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: cors,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    })
  );
  return { menuRequests, dishPriceRequests };
}

async function openMenuPlace(
  page: Page,
  placeId: string,
  vp: { width: number; height: number },
  lang: 'en' | 'bn',
  theme: 'light' | 'dark'
) {
  await page.setViewportSize(vp);
  await page.goto('/');
  await page.evaluate(
    ([l, t]) => {
      localStorage.clear();
      localStorage.setItem('ab.lang', l);
      localStorage.setItem('ab.theme', t);
    },
    [lang, theme]
  );
  await page.goto(`/?lens=food&place=${placeId}&ll=90.4125,23.8103&z=13`);
  await waitForMapReady(page);
  await expect(page.getByTestId('place-panel')).toBeVisible();
}

/** On a phone the sheet opens at "peek"; raise it so the menu can scroll into view. */
async function expandSheetIfMobile(page: Page) {
  const handle = page.getByTestId('sheet-detent-handle');
  if ((await handle.count()) === 0) return;
  await handle.click();
}

async function expectPlacePanelNoOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="place-panel"]') as HTMLElement;
    const scrollers = [panel, ...Array.from(panel.querySelectorAll<HTMLElement>('*'))].filter(
      (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible'
    );
    return {
      doc: document.documentElement.scrollWidth - window.innerWidth,
      panel: panel.scrollWidth - panel.clientWidth,
      scrollers: scrollers.length,
      // a descendant that sticks out past the panel's right edge
      outside: Array.from(panel.querySelectorAll<HTMLElement>('*')).filter(
        (el) => el.getBoundingClientRect().right > panel.getBoundingClientRect().right + 1
      ).length,
    };
  });
  expect(overflow).toEqual({ doc: expect.any(Number), panel: expect.any(Number), scrollers: 0, outside: 0 });
  expect(overflow.doc).toBeLessThanOrEqual(0);
  expect(overflow.panel).toBeLessThanOrEqual(0);
}

test.describe('Map UX place menu (Food v0.8)', () => {
  test('has_menu true: dishes, portions, BDT prices, date and credit, no overflow at 360x800 (bn + en, light + dark)', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    await mockMenuPlaces(page);
    for (const [lang, theme] of [
      ['bn', 'light'],
      ['bn', 'dark'],
      ['en', 'light'],
    ] as const) {
      await openMenuPlace(page, MENU_PLACE_A, { width: 360, height: 800 }, lang, theme);
      await expandSheetIfMobile(page);
      const menu = page.getByTestId('place-panel').locator('section[aria-label]').filter({
        hasText: lang === 'bn' ? 'মেনু' : 'Menu',
      });
      await expect(menu).toBeVisible();
      await menu.scrollIntoViewIfNeeded();
      await expect(menu).toContainText('Alpha Special Kacchi');
      await expect(menu).toContainText('Regular');
      await expect(menu).toContainText(lang === 'bn' ? '৳১,২৫০' : '৳1,250');
      await expect(menu).toContainText(lang === 'bn' ? 'তারিখে দেখা' : 'Seen on');
      await expect(menu).toContainText(lang === 'bn' ? 'শাখাভেদে' : 'Prices may vary by branch');
      const credit = menu.getByRole('link', { name: 'Menu: Alpha Kacchi website' });
      await expect(credit).toHaveAttribute('href', 'https://example.com/menu');
      await expectPlacePanelNoOverflow(page);
      await saveShot(page, `place-menu-360x800-${lang}-${theme}`);
    }
    expect(errors).toEqual([]);
  });

  test('has_menu true on desktop 1440x900 renders the menu in the one panel scroller', async ({ page }) => {
    await mockMenuPlaces(page);
    await openMenuPlace(page, MENU_PLACE_A, { width: 1440, height: 900 }, 'en', 'light');
    const menu = page.getByTestId('place-panel').locator('section[aria-label="Menu"]');
    await expect(menu).toBeVisible();
    await menu.scrollIntoViewIfNeeded();
    await expectPlacePanelNoOverflow(page);
    // No nested scroll trap and no backdrop blur inside the menu.
    const check = await menu.evaluate((el) => {
      const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('*'))];
      return {
        nestedScrollers: all.filter((n) => ['auto', 'scroll'].includes(getComputedStyle(n).overflowY)).length,
        blur: all.filter((n) => {
          const f = getComputedStyle(n).backdropFilter;
          return f !== '' && f !== 'none';
        }).length,
      };
    });
    expect(check.nestedScrollers).toBe(0);
    expect(check.blur).toBe(0);
    await saveShot(page, 'place-menu-1440x900-en-light');
  });

  test('has_menu false, community mode off: one menu read and nothing rendered', async ({
    page,
  }) => {
    const errors = collectConsoleErrors(page);
    const { menuRequests, dishPriceRequests } = await mockMenuPlaces(page);
    const answered = page.waitForResponse(/\/menu\?include=community/);
    await openMenuPlace(page, MENU_PLACE_C, { width: 360, height: 800 }, 'en', 'light');
    await expandSheetIfMobile(page);
    await expect(page.locator('#map-panel-heading')).toContainText('Charlie Cafe');
    await answered;
    await page.waitForTimeout(800);
    const panel = page.getByTestId('place-panel');
    await expect(panel.locator('section[aria-label="Menu"]')).toHaveCount(0);
    await expect(panel.locator('section[aria-label="Community prices"]')).toHaveCount(0);
    await expect(panel).not.toContainText('dish price');
    expect(menuRequests).toEqual([MENU_PLACE_C]);
    expect(dishPriceRequests).toEqual([]);
    await expectPlacePanelNoOverflow(page);
    expect(errors).toEqual([]);
  });

  test('has_menu false, community mode on: the guest can add a dish price', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    await mockMenuPlaces(page, { communityMode: 'on' });
    await openMenuPlace(page, MENU_PLACE_C, { width: 1440, height: 900 }, 'en', 'light');
    const prices = page.getByTestId('place-panel').locator('section[aria-label="Community prices"]');
    // Only a mount that passes the reviewer token offers this; without it the section is read-only.
    await expect(
      prices.getByRole('button', { name: 'Know a price here? Add a dish price' })
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('switching places never shows the previous place menu', async ({ page }) => {
    // B answers slowly: A's menu must be gone, and not replaced by stale content, while B loads.
    const { menuRequests } = await mockMenuPlaces(page, { menuDelayMs: { [MENU_PLACE_B]: 1200 } });
    await openMenuPlace(page, MENU_PLACE_A, { width: 1440, height: 900 }, 'en', 'light');
    const panel = page.getByTestId('place-panel');
    await expect(panel).toContainText('Alpha Special Kacchi');

    const input = page.getByTestId('search-input');
    await input.click();
    await input.fill('Bravo');
    await page.getByTestId('search-option-food').first().click();
    await expect(page.locator('#map-panel-heading')).toContainText('Bravo Biryani');
    await expect(panel).not.toContainText('Alpha Special Kacchi');
    await expect(panel).toContainText('Bravo Beef Tehari');
    await expect(panel).not.toContainText('Alpha Special Kacchi');
    expect(menuRequests).toEqual([MENU_PLACE_A, MENU_PLACE_B]);

    // Now to a place without a menu: B's menu is gone, and C's own read shows nothing.
    await input.click();
    await input.fill('Charlie');
    await page.getByTestId('search-option-food').first().click();
    await expect(page.locator('#map-panel-heading')).toContainText('Charlie Cafe');
    await expect(panel).not.toContainText('Bravo Beef Tehari');
    await expect(panel.locator('section[aria-label="Menu"]')).toHaveCount(0);
    await expect.poll(() => menuRequests).toEqual([MENU_PLACE_A, MENU_PLACE_B, MENU_PLACE_C]);
  });
});
