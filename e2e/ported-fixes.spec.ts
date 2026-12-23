import { test, expect, type Page } from '@playwright/test';
import { LIVE_CRITICAL_ALERT, mockLiveCriticalAlert, prepareLegacyPage } from './support/legacy';

const json = (body: unknown, status = 200) => ({
  status,
  headers: { 'access-control-allow-origin': '*' },
  contentType: 'application/json',
  body: JSON.stringify(body),
});

interface MapHandle {
  isStyleLoaded: () => boolean;
  isMoving: () => boolean;
  getLayer: (id: string) => unknown;
  getZoom: () => number;
  project: (lngLat: [number, number]) => { x: number; y: number };
  getBounds: () => { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
}

const settle = (page: Page) =>
  page.waitForFunction(
    () => {
      const map = (window as unknown as { __aparajeyo_map?: MapHandle }).__aparajeyo_map;
      return Boolean(map && map.getLayer('districts-hit') && !map.isMoving());
    },
    undefined,
    { timeout: 25_000 }
  );

test.beforeEach(async ({ page }) => {
  await prepareLegacyPage(page);
  await page.route(/\/api\/v1\/events\/stream/, (route) => route.fulfill({ status: 204 }));
});

test('the News tab never passes built-in stories off as live ones', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/pins\?overlay=news/, async (route) => {
    await held;
    await route.fulfill(json({ error: { code: 'UPSTREAM_UNAVAILABLE', message: 'down' } }, 503));
  });
  await page.goto('/?d=dhaka&section=news');
  await settle(page);
  await page.getByTestId('district-tab-news').click();
  const section = page.getByTestId('district-section-news');
  await expect(section.getByTestId('district-news-loading')).toBeAttached();
  await expect(section.locator('h3')).toHaveCount(0);
  release();
  await expect(section.getByTestId('district-news-error')).toContainText("News didn't load");
  await expect(section.locator('h3')).toHaveCount(0);
});

test('a district lists only the verified emergency numbers', async ({ page }) => {
  await page.goto('/?d=dhaka');
  await settle(page);
  const calls = page.getByTestId('district-section-overview').locator('a[href^="tel:"]');
  await expect(calls).toHaveCount(4);
  expect(await calls.evaluateAll((els) => els.map((el) => el.getAttribute('href')))).toEqual([
    'tel:999',
    'tel:102',
    'tel:1090',
    'tel:16263',
  ]);
});

test("a link gets a map position only from the user's own moves", async ({ page }) => {
  await page.goto('/?d=sylhet');
  await settle(page);
  // Longer than the flight and the 500ms the URL waits after it
  await page.waitForTimeout(2500);
  expect(new URL(page.url()).searchParams.has('ll')).toBe(false);
  await page.getByTestId('map-controls').getByRole('button', { name: /zoom in/i }).click();
  await expect.poll(() => new URL(page.url()).searchParams.has('ll')).toBe(true);
});

test('Reset view fits the whole country on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?ll=24.8949,91.8710&z=13');
  await settle(page);
  // Ora's first-visit tour card sits over the controls on a phone
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByTestId('map-controls').getByRole('button', { name: /reset/i }).click();
  await page.waitForTimeout(1300);
  await settle(page);
  const edges = await page.evaluate(() => {
    const map = (window as unknown as { __aparajeyo_map: MapHandle }).__aparajeyo_map;
    const nw = map.project([88.0, 26.65]);
    const se = map.project([92.7, 20.55]);
    return { left: nw.x, top: nw.y, right: se.x, bottom: se.y };
  });
  expect(edges.left).toBeGreaterThanOrEqual(0);
  expect(edges.top).toBeGreaterThanOrEqual(60);
  expect(edges.right).toBeLessThanOrEqual(390);
  expect(edges.bottom).toBeLessThanOrEqual(844 - 76);
});

test.describe('phone alert', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockLiveCriticalAlert(page);
    await page.route(new RegExp(`/api/v1/alerts/${LIVE_CRITICAL_ALERT.id}`), (route) =>
      route.fulfill(json(LIVE_CRITICAL_ALERT))
    );
  });

  test('the pill names the signal and district, and its pin stays above the drawer', async ({ page }) => {
    await page.goto('/?alertsStatus=live');
    await settle(page);
    await expect(page.getByTestId('critical-alert-view')).toContainText('Great danger signal 10 · Bhola');
    await page.getByTestId('critical-alert-view').click();
    const drawer = page.getByTestId('alert-detail-drawer');
    await expect(drawer).toBeVisible();
    await page.waitForTimeout(1500);
    await settle(page);
    const pinY = await page.evaluate(
      (at) => (window as unknown as { __aparajeyo_map: MapHandle }).__aparajeyo_map.project(at).y,
      LIVE_CRITICAL_ALERT.coordinates as [number, number]
    );
    const drawerTop = (await drawer.boundingBox())!.y;
    expect(pinY + 16).toBeLessThanOrEqual(drawerTop);
    expect(pinY).toBeGreaterThan(72);
  });

  test('a dismissed alert comes back when its severity changes', async ({ page }) => {
    await page.goto('/?alertsStatus=live');
    await settle(page);
    const banner = page.getByTestId('critical-alert-banner');
    await page.getByTestId('critical-alert-dismiss').click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await settle(page);
    await page.waitForTimeout(800);
    await expect(banner).toHaveCount(0);
    await page.route(/\/api\/v1\/alerts(?:\?|$)/, (route) =>
      route.fulfill(
        json({
          timezone: 'Asia/Dhaka',
          total_count: 1,
          items: [{ ...LIVE_CRITICAL_ALERT, severity: 'severe' }],
        })
      )
    );
    await page.reload();
    await expect(banner).toBeVisible();
  });
});
