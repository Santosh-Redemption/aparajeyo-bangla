import { test, expect, type Page } from '@playwright/test';
import {
  MOCK_DEVELOPING_EVENT_DETAIL,
  MOCK_DEVELOPING_EVENTS_LIST,
} from '../src/data/developingEventsMock';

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
    test(`critical alert and developing event stack without overlap at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await page.goto('/?alertsStatus=live');
      await waitForMapReady(page);

      await expect(page.getByTestId('critical-alert-banner')).toBeVisible();
      await expect(page.getByTestId('developing-event-banner')).toBeVisible();
      await expect(page.getByTestId('developing-event-others-toggle')).toBeVisible();

      const boxes = await getVisibleZoneBoxes(page);
      expect(boxes.map((b) => b.zone)).toEqual(
        expect.arrayContaining(['banners', 'alert-banner', 'developing-event-banner'])
      );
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
    test(`alert, event and national news do not overlap at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      const errors = collectConsoleErrors(page);
      await page.setViewportSize(vp);
      await openNewsLens(page);

      await expect(page.getByTestId('critical-alert-banner')).toBeVisible();
      await expect(page.getByTestId('developing-event-banner')).toBeVisible();
      await expect(page.getByTestId('national-news-toggle')).toBeVisible();

      const boxes = await getVisibleZoneBoxes(page);
      expect(boxes.map((b) => b.zone)).toEqual(
        expect.arrayContaining(['alert-banner', 'developing-event-banner', 'national-news'])
      );
      expect(findOverlaps(boxes)).toEqual([]);

      const top = (zone: string) => boxes.find((b) => b.zone === zone)!.top;
      expect(top('alert-banner')).toBeLessThan(top('developing-event-banner'));
      expect(top('developing-event-banner')).toBeLessThan(top('national-news'));

      const columnBottom = await page
        .getByTestId('map-hud-v2')
        .evaluate((el) => parseFloat(el.style.getPropertyValue('--hud-top-column-bottom')));
      const nationalBottom = boxes.find((b) => b.zone === 'national-news')!.bottom;
      expect(Math.abs(columnBottom - nationalBottom)).toBeLessThanOrEqual(1);

      if (vp.width < 768) {
        await expect(page.getByTestId('national-news-toggle')).toHaveText('২০ জাতীয় খবর');
        for (const id of [
          'national-news-toggle',
          'critical-alert-view',
          'critical-alert-dismiss',
          'developing-event-track',
          'developing-event-others-toggle',
          'developing-event-banner-close',
        ]) {
          await expectTouchTarget(page, id);
        }
        const clipped = await page
          .getByTestId('critical-alert-view')
          .evaluate((el) =>
            Array.from(el.querySelectorAll('*')).some(
              (node) =>
                // Bangla glyphs overshoot by a few px; a hidden line is half a line or more.
                node.clientHeight > 0 && node.scrollHeight - node.clientHeight > 8
            )
          );
        expect(clipped, 'alert headline is clipped').toBe(false);
        await expect(page.getByTestId('critical-alert-view')).toContainText(
          CRITICAL_ALERT.headline_bn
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
      await page.getByTestId('developing-event-track').click();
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
          await expect(page.getByTestId('developing-event-banner')).toBeVisible();
          await page.screenshot({
            path: `${outDir}/${phase}_${lang}_${theme}_${vp.width}x${vp.height}.png`,
          });
        }
      }
    }
  });
});
