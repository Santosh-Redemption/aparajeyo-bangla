import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { prepareLegacyPage } from './support/legacy';

interface ZoneBox {
  zone: string;
  /** Indexes of the zones whose element contains this one. */
  within: number[];
  index: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// Defaults under the git-ignored test-results/ so a run never rewrites the tracked PNGs in docs/.
const QA_SCREENSHOT_DIR = process.env.MAP_QA_OUT_DIR || path.join(process.cwd(), 'test-results', 'qa-v2');

const QA_VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;

async function waitForMapReady(page: Page) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const m = (window as unknown as { __aparajeyo_map?: {
        isStyleLoaded: () => boolean;
        getLayer: (id: string) => unknown;
        getSource: (id: string) => unknown;
      } }).__aparajeyo_map;
      return Boolean(m && m.isStyleLoaded() && m.getLayer('districts-hit') && m.getSource('bangladesh-districts'));
    },
    undefined,
    { timeout: 25_000 }
  );
  await page.waitForTimeout(200);
}

async function getVisibleZoneBoxes(page: Page): Promise<ZoneBox[]> {
  return page.evaluate(() => {
    const out: ZoneBox[] = [];
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-hud-zone]'));
    for (const [index, el] of nodes.entries()) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      out.push({
        zone: el.getAttribute('data-hud-zone') ?? 'unknown',
        index,
        within: nodes.flatMap((other, i) => (other !== el && other.contains(el) ? [i] : [])),
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
      });
    }
    return out;
  });
}

function findCollisions(boxes: ZoneBox[]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      // A zone nested inside another (a banner inside `banners`) is not a collision.
      if (a.within.includes(b.index) || b.within.includes(a.index)) continue;
      const separated =
        a.right <= b.left + 0.5 ||
        b.right <= a.left + 0.5 ||
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5;
      if (!separated) {
        hits.push(
          `${a.zone}(${Math.round(a.left)},${Math.round(a.top)},${Math.round(a.right)},${Math.round(a.bottom)}) overlaps ${b.zone}(${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.right)},${Math.round(b.bottom)})`
        );
      }
    }
  }
  return hits;
}

/** Exact union area of `[data-hud-zone]` boxes clipped to the viewport. */
function computeUnionArea(boxes: ZoneBox[], vw: number, vh: number): number {
  const clipped = boxes
    .map((b) => ({
      left: Math.max(0, b.left),
      top: Math.max(0, b.top),
      right: Math.min(vw, b.right),
      bottom: Math.min(vh, b.bottom),
    }))
    .filter((b) => b.right > b.left && b.bottom > b.top);
  if (clipped.length === 0) return 0;

  const xs = Array.from(new Set(clipped.flatMap((b) => [b.left, b.right]))).sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i];
    const x1 = xs[i + 1];
    const w = x1 - x0;
    if (w <= 0) continue;
    const ys = clipped
      .filter((b) => b.left <= x0 + 0.001 && b.right >= x1 - 0.001)
      .map((b) => [b.top, b.bottom] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let coveredY = 0;
    let curStart = -1;
    let curEnd = -1;
    for (const [y0, y1] of ys) {
      if (curStart < 0) {
        curStart = y0;
        curEnd = y1;
      } else if (y0 <= curEnd) {
        curEnd = Math.max(curEnd, y1);
      } else {
        coveredY += curEnd - curStart;
        curStart = y0;
        curEnd = y1;
      }
    }
    if (curStart >= 0) coveredY += curEnd - curStart;
    total += w * coveredY;
  }
  return total;
}

async function setLangAndTheme(page: Page, width: number, lang: 'en' | 'bn', theme: 'light' | 'dark') {
  const currentLang = await page.locator('html').getAttribute('lang');
  const currentTheme = await page.locator('html').getAttribute('data-theme');
  const needLang = currentLang !== lang;
  const needTheme = currentTheme !== theme;

  if (width < 768) {
    if (needLang) {
      await page.getByTestId('app-overflow-toggle').click();
      await page.getByTestId('language-toggle').click();
    }
    if (needTheme) {
      await page.getByTestId('app-overflow-toggle').click();
      await page.getByTestId('theme-toggle').click();
    }
  } else {
    if (needLang) await page.getByTestId('language-toggle').click();
    if (needTheme) await page.getByTestId('theme-toggle').click();
  }
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test.describe('Map UI v2 QA & Cutover Suite (Chunk 15 / SPEC §2.11)', () => {
  test.beforeEach(async ({ page }) => {
    await prepareLegacyPage(page);
  });

  test('unobstructed canvas >= 90% at 1440x900 and >= 80% at 390x844 on first load', async ({
    page,
  }) => {
    for (const vp of [
      { width: 1440, height: 900, minCoverage: 0.9 },
      { width: 390, height: 844, minCoverage: 0.8 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await waitForMapReady(page);
      // The gate is for default chrome (SPEC §2.11): dismiss a transient event banner if one
      // is showing, but keep the first-run hint.
      const banner = page.locator('[data-hud-zone="developing-event-banner"]');
      if (await banner.isVisible()) {
        // On phones the dismiss button sits in the list of other events, when there are any
        const others = page.getByTestId('developing-event-others-toggle');
        if (vp.width < 768 && (await others.isVisible())) await others.click();
        await page.getByTestId('developing-event-banner-close').click();
        await expect(banner).toHaveCount(0);
      }
      const boxes = await getVisibleZoneBoxes(page);
      const union = computeUnionArea(boxes, vp.width, vp.height);
      const coverage = 1 - union / (vp.width * vp.height);
      expect(
        coverage,
        `Canvas coverage at ${vp.width}x${vp.height} was ${(coverage * 100).toFixed(2)}%`
      ).toBeGreaterThanOrEqual(vp.minCoverage);
    }
  });

  test('zero serious/critical axe-core violations across 4 core states', async ({ page }) => {
    const mockPlaceId = '33333333-3333-4333-8333-333333333333';
    await page.route(/\/api\/v1\/pins(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: mockPlaceId,
              geometry: { type: 'Point', coordinates: [91.871, 24.8949] },
              properties: {
                id: mockPlaceId,
                pin_type: 'food_poi',
                district_id: 'BD6091',
                upazila_id: null,
                name_en: 'Sylhet Tea Corner',
                name_bn: 'সিলেট চা কর্নার',
                category: 'tea_stall',
                has_video: false,
                thumbnail_url: null,
                source: 'osm',
                view_count: 10,
                rating: 4.5,
              },
            },
          ],
          metadata: {
            overlay: 'food',
            district_id: null,
            total_count: 1,
            truncated: false,
            dataset_version: '2026-12-01',
            attribution_text: '© OpenStreetMap contributors',
          },
        }),
      })
    );

    const assertNoSeriousAxe = async (label: string) => {
      const results = await new AxeBuilder({ page })
        .exclude('.maplibregl-control-container')
        .analyze();
      const serious = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical'
      );
      expect(
        serious.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.html).join(' | ')}`),
        `Axe serious/critical violations in "${label}"`
      ).toEqual([]);
    };

    // 1. First load (1440x900)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForMapReady(page);
    await assertNoSeriousAxe('first load');

    // 2. Food lens with filters
    await page.getByTestId('lens-option-food').click();
    await expect(page.getByTestId('food-filter-bar')).toBeVisible();
    await assertNoSeriousAxe('food lens with filters');

    // 3. District panel open (Desktop)
    await page.getByTestId('lens-option-food').click();
    await page.goto('/?d=dhaka');
    await waitForMapReady(page);
    await expect(page.getByTestId('district-drawer')).toBeVisible();
    await assertNoSeriousAxe('district panel open');

    // 4. Mobile sheet at half (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await page.getByTestId('sheet-detent-handle').click();
    await expect(page.getByTestId('district-drawer')).toHaveAttribute('data-detent', 'half');
    await assertNoSeriousAxe('mobile sheet at half');
  });

  test('full 5x2x2x2 QA collision matrix + captures QA screenshots', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(QA_SCREENSHOT_DIR, { recursive: true });
    await page.goto('/');
    await waitForMapReady(page);

    for (const vp of QA_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);

      for (const panelOpen of [false, true]) {
        if (panelOpen) {
          const isOpen = await page.getByTestId('district-drawer').count();
          if (isOpen === 0) {
            const pt = await page.evaluate(() => {
              const m = (window as unknown as {
                __aparajeyo_map: { project: (c: [number, number]) => { x: number; y: number } };
              }).__aparajeyo_map;
              return m.project([90.41, 23.81]);
            });
            await page.mouse.click(pt.x, pt.y);
            await expect(page.getByTestId('district-drawer')).toBeVisible();
          }
        } else {
          if ((await page.getByTestId('district-drawer').count()) > 0) {
            await page.keyboard.press('Escape');
            await expect(page.getByTestId('district-drawer')).toHaveCount(0);
          }
        }

        for (const theme of ['light', 'dark'] as const) {
          for (const lang of ['en', 'bn'] as const) {
            await setLangAndTheme(page, vp.width, lang, theme);
            await page.waitForTimeout(120);

            const boxes = await getVisibleZoneBoxes(page);
            expect(
              findCollisions(boxes),
              `Collision at ${vp.name} / ${lang} / ${theme} / panel=${panelOpen}`
            ).toEqual([]);

            // Save QA screenshots for each combination into QA_SCREENSHOT_DIR
            const stateTag = panelOpen ? 'panel' : 'closed';
            const file = `${vp.name}-${lang}-${theme}-${stateTag}.png`;
            await page.screenshot({ path: path.join(QA_SCREENSHOT_DIR, file) });
          }
        }
      }
    }
  });

  test('SPEC §2.11 task tests: plain map in 1 action, alerts in Khulna <= 3 actions, street food in Sylhet <= 4 actions', async ({
    page,
  }) => {
    const mockPlaceId = '44444444-4444-4444-8444-444444444444';
    const corsHeaders = { 'access-control-allow-origin': '*' };
    await page.route(/\/api\/v1\/pins\/food\/[^/]+\/view(?:\?|$)/, (route) =>
      route.fulfill({ status: 204, headers: corsHeaders, body: '' })
    );
    await page.route(/\/api\/v1\/pins\/food\/[^/]+\/reviews(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify({
          place_id: mockPlaceId,
          rating: 4.5,
          review_count: 2,
          total_count: 0,
          reviews: [],
        }),
      })
    );
    await page.route(new RegExp(`/api/v1/pins/food/${mockPlaceId}(?:\\?|$)`), (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify({
          id: mockPlaceId,
          pin_type: 'food_poi',
          district_id: 'BD6091',
          district_name_en: 'Sylhet',
          district_name_bn: 'সিলেট',
          upazila_id: null,
          upazila_name_en: 'Sylhet Sadar',
          upazila_name_bn: 'সিলেট সদর',
          coordinates: [91.871, 24.8949],
          name_en: 'Zindabazar Tea Cart',
          name_bn: 'জিন্দাবাজার চা কার্ট',
          category: 'tea_stall',
          cuisines: ['bangladeshi'],
          description_en: null,
          description_bn: null,
          address_en: 'Zindabazar, Sylhet',
          address_bn: null,
          opening_hours: null,
          phone: null,
          website: null,
          photos: [],
          youtube_video_ids: [],
          videos: [],
          source: 'osm',
          source_id: 'node/777111',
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
          rating: 4.5,
          review_count: 2,
          view_count: 19,
          updated_at: '2026-12-01T12:00:00+06:00',
        }),
      })
    );
    await page.route(/\/api\/v1\/pins(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              id: mockPlaceId,
              geometry: { type: 'Point', coordinates: [91.871, 24.8949] },
              properties: {
                id: mockPlaceId,
                pin_type: 'food_poi',
                district_id: 'BD6091',
                upazila_id: null,
                name_en: 'Zindabazar Tea Cart',
                name_bn: 'জিন্দাবাজার চা কার্ট',
                category: 'tea_stall',
                has_video: false,
                thumbnail_url: null,
                source: 'osm',
                view_count: 19,
                rating: 4.5,
              },
            },
          ],
          metadata: {
            overlay: 'food',
            district_id: null,
            total_count: 1,
            truncated: false,
            dataset_version: '2026-12-01',
            attribution_text: '© OpenStreetMap contributors',
          },
        }),
      })
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    // Alerts are live in this build; the task test reads the sample alerts (Khulna is `pri-006`).
    await page.goto('/?alertsStatus=sample');
    await waitForMapReady(page);

    // Task 1: "Open a street-food place in Sylhet" <= 4 actions
    // Action 1: Food lens; Action 2: Search 'Zindabazar'; Action 3/4: ArrowDown + Enter -> PlacePanel
    await page.getByTestId('lens-option-food').click();
    await page.getByTestId('search-input').fill('Zindabazar');
    await expect(page.getByTestId('search-option-food').first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('place-panel')).toBeVisible();
    await expect(page.locator('#map-panel-heading')).toHaveText('Zindabazar Tea Cart');

    // Task 2: "Back to the plain map" in 1 action from Food place open
    await page.getByTestId('lens-option-food').click();
    await expect(page.getByTestId('place-panel')).toHaveCount(0);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'false');

    // Task 3: "Are there alerts in Khulna?" <= 3 actions
    // Action 1: Open Alert Bell; Action 2: Click Khulna row -> Alerts tab of Khulna
    await page.getByTestId('alert-bell-toggle').click();
    await page.getByTestId('alert-row-pri-006').click();
    const khulnaPanel = page.getByTestId('district-drawer');
    await expect(khulnaPanel).toBeVisible();
    await expect(page.locator('#map-panel-heading')).toHaveText('Khulna');
    await expect(khulnaPanel.getByRole('tab', { name: /Alerts/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });
});
