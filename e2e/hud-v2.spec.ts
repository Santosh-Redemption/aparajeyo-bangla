import { test, expect, type Page } from '@playwright/test';

interface ZoneBox {
  zone: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface PaddingHandle {
  isStyleLoaded: () => boolean;
  getLayer: (id: string) => unknown;
  getSource: (id: string) => unknown;
  getPadding: () => { left?: number; right?: number; top?: number; bottom?: number };
  project: (lngLat: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (
    point: [number, number],
    options?: { layers?: string[] }
  ) => Array<{ layer: { id: string } }>;
  getCanvas: () => HTMLCanvasElement;
}

async function waitForMapReady(page: Page) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      if (!map) return false;
      if (!map.isStyleLoaded() || !map.getLayer('districts-hit') || !map.getSource('bangladesh-districts')) {
        return false;
      }
      const pt = map.project([90.41, 23.81]);
      return map.queryRenderedFeatures([pt.x, pt.y], { layers: ['districts-hit'] }).length > 0;
    },
    undefined,
    { timeout: 25_000 }
  );
}

async function getVisibleZoneBoxes(page: Page): Promise<ZoneBox[]> {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-hud-zone]'));
    const out: ZoneBox[] = [];
    for (const el of nodes) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      out.push({
        zone: el.getAttribute('data-hud-zone') ?? 'unknown',
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
    }
    return out;
  });
}

function findCollisions(boxes: ZoneBox[]): string[] {
  const collisions: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const separated =
        a.right <= b.left + 0.5 ||
        b.right <= a.left + 0.5 ||
        a.bottom <= b.top + 0.5 ||
        b.bottom <= a.top + 0.5;
      if (!separated) {
        collisions.push(
          `${a.zone}(${Math.round(a.left)},${Math.round(a.top)},${Math.round(a.right)},${Math.round(a.bottom)}) overlaps ${b.zone}(${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.right)},${Math.round(b.bottom)})`
        );
      }
    }
  }
  return collisions;
}

const VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
] as const;

test.describe('Map UI v2 flag, zones and collision matrix (Chunk 7)', () => {
  test('flag defaults to v1, ?ui=v2 persists in sessionStorage, and ?ui=v1 switches back', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);
    await expect(page.locator('[data-ui-version]')).toHaveAttribute('data-ui-version', 'v1');
    await expect(page.getByTestId('map-hud-v2')).toHaveCount(0);

    await page.goto('/?ui=v2');
    await waitForMapReady(page);
    await expect(page.locator('[data-ui-version]')).toHaveAttribute('data-ui-version', 'v2');
    await expect(page.getByTestId('map-hud-v2')).toBeVisible();
    const storedV2 = await page.evaluate(() => sessionStorage.getItem('ab.ui'));
    expect(storedV2).toBe('v2');

    // Navigating without ?ui= keeps v2 for this tab via sessionStorage
    await page.goto('/');
    await waitForMapReady(page);
    await expect(page.locator('[data-ui-version]')).toHaveAttribute('data-ui-version', 'v2');

    // Explicit ?ui=v1 overrides sessionStorage and switches back to v1
    await page.goto('/?ui=v1');
    await waitForMapReady(page);
    await expect(page.locator('[data-ui-version]')).toHaveAttribute('data-ui-version', 'v1');
    await expect(page.getByTestId('map-hud-v2')).toHaveCount(0);
  });

  test('mobile <768px moves language and theme into the overflow popover; desktop panel updates map padding', async ({
    page,
  }) => {
    // Mobile overflow popover
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/?ui=v2');
    await waitForMapReady(page);

    await expect(page.getByTestId('app-overflow-toggle')).toBeVisible();
    await page.getByTestId('app-overflow-toggle').click();
    await expect(page.getByTestId('language-toggle')).toBeVisible();
    await expect(page.getByTestId('theme-toggle')).toBeVisible();

    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.getByTestId('app-overflow-toggle').click();
    await page.getByTestId('language-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');

    // Desktop panel padding
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(100);
    const pt = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      if (!map) throw new Error('Map missing');
      const rect = map.getCanvas().getBoundingClientRect();
      const p = map.project([90.41, 23.81]);
      return { x: rect.left + p.x, y: rect.top + p.y };
    });
    await page.mouse.click(pt.x, pt.y);
    await expect(page.getByTestId('district-drawer')).toContainText(/Dhaka|ঢাকা/);

    const openPadding = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return map?.getPadding() ?? {};
    });
    expect(openPadding.left ?? 0).toBeGreaterThanOrEqual(400);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const closedPadding = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return map?.getPadding() ?? {};
    });
    expect(closedPadding.left ?? 0).toBeLessThan(100);
  });

  test('no two [data-hud-zone] boxes intersect at 375/768/1024/1440 in EN and BN', async ({
    page,
  }) => {
    await page.goto('/?ui=v2');
    await waitForMapReady(page);

    for (const lang of ['en', 'bn'] as const) {
      await page.evaluate((targetLang) => {
        localStorage.setItem('ab.lang', targetLang);
      }, lang);
      await page.reload();
      await waitForMapReady(page);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(100);

        // 1. Plain map (default state)
        const plainBoxes = await getVisibleZoneBoxes(page);
        const plainNames = plainBoxes.map((b) => b.zone);
        expect(plainNames, `${vp.name}/${lang}/plain missing search`).toContain('search');
        expect(plainNames, `${vp.name}/${lang}/plain missing app`).toContain('app');
        expect(plainNames, `${vp.name}/${lang}/plain missing map-controls`).toContain(
          'map-controls'
        );
        expect(
          findCollisions(plainBoxes),
          `Collisions at ${vp.name}/${lang}/plain`
        ).toEqual([]);
        for (const box of plainBoxes) {
          expect(box.left, `${box.zone} left out of bounds at ${vp.name}`).toBeGreaterThanOrEqual(-1);
          expect(box.top, `${box.zone} top out of bounds at ${vp.name}`).toBeGreaterThanOrEqual(-1);
          expect(
            box.right,
            `${box.zone} right out of bounds at ${vp.name}`
          ).toBeLessThanOrEqual(vp.width + 1);
          expect(
            box.bottom,
            `${box.zone} bottom out of bounds at ${vp.name}`
          ).toBeLessThanOrEqual(vp.height + 1);
        }

        // 2. Food lens active (filters + key zones visible too)
        const foodToggle = page.getByTestId('layer-toggle-food');
        if ((await foodToggle.getAttribute('aria-pressed')) !== 'true') {
          await foodToggle.click();
        }
        await expect(page.getByTestId('food-filter-bar')).toBeVisible();
        await expect(page.getByTestId('map-legend')).toBeVisible();

        const foodBoxes = await getVisibleZoneBoxes(page);
        const foodNames = foodBoxes.map((b) => b.zone);
        expect(foodNames, `${vp.name}/${lang}/food missing filters`).toContain('filters');
        expect(foodNames, `${vp.name}/${lang}/food missing key`).toContain('key');
        expect(
          findCollisions(foodBoxes),
          `Collisions at ${vp.name}/${lang}/food`
        ).toEqual([]);
        for (const box of foodBoxes) {
          expect(box.left, `${box.zone} left out of bounds at ${vp.name}/food`).toBeGreaterThanOrEqual(-1);
          expect(box.top, `${box.zone} top out of bounds at ${vp.name}/food`).toBeGreaterThanOrEqual(-1);
          expect(
            box.right,
            `${box.zone} right out of bounds at ${vp.name}/food`
          ).toBeLessThanOrEqual(vp.width + 1);
          expect(
            box.bottom,
            `${box.zone} bottom out of bounds at ${vp.name}/food`
          ).toBeLessThanOrEqual(vp.height + 1);
        }

        // Turn food back off before next viewport
        await foodToggle.click();
      }
    }
  });
});
