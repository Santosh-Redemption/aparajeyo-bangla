import { test, expect, type Page } from '@playwright/test';

interface TestMapHandle {
  loaded: () => boolean;
  isStyleLoaded: () => boolean;
  getStyle: () => { layers?: Array<{ id: string }> };
  getSource: (id: string) => unknown;
  getLayer: (id: string) => unknown;
  project: (lngLat: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (
    point: [number, number],
    options?: { layers?: string[] }
  ) => Array<{ layer: { id: string }; properties?: Record<string, unknown> }>;
  getCanvas: () => HTMLCanvasElement;
}

async function waitForMapReady(page: Page) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      if (!map) return false;
      const distLayer = map.getLayer('districts-hit');
      const distSrc = map.getSource('bangladesh-districts');
      return Boolean(map.isStyleLoaded() && distLayer && distSrc);
    },
    undefined,
    { timeout: 25_000 }
  );
  // Wait for district GeoJSON features to be rendered in the canvas
  await page.waitForFunction(
    () => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      if (!map) return false;
      const pt = map.project([90.41, 23.81]);
      const hits = map.queryRenderedFeatures([pt.x, pt.y], {
        layers: ['districts-hit'],
      });
      return hits.length > 0;
    },
    undefined,
    { timeout: 25_000 }
  );
}

/**
 * Projects a coordinate inside Dhaka (`[90.41, 23.81]`) to viewport coordinates,
 * verifying it lands inside Dhaka's polygon and not on a circle/beacon overlay.
 */
async function getDhakaClickPoint(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
      .__aparajeyo_map;
    if (!map) throw new Error('Map instance not found on window.__aparajeyo_map');
    const rect = map.getCanvas().getBoundingClientRect();

    // Candidate points inside Dhaka district (starting with [90.41, 23.81])
    const candidates: [number, number][] = [
      [90.41, 23.81],
      [90.26, 23.91],
      [90.35, 23.86],
      [90.22, 23.79],
    ];
    const overlayLayers = [
      'priority-beacons-circle',
      'priority-beacons-halo',
      'news-density-circles',
      'food-pois-circle',
      'food-clusters',
    ].filter((id) => Boolean(map.getLayer(id)));

    for (const lngLat of candidates) {
      const pt = map.project(lngLat);
      const overlayHits =
        overlayLayers.length > 0
          ? map.queryRenderedFeatures([pt.x, pt.y], { layers: overlayLayers })
          : [];
      if (overlayHits.length === 0) {
        return { x: rect.left + pt.x, y: rect.top + pt.y };
      }
    }

    const fallback = map.project([90.41, 23.81]);
    return { x: rect.left + fallback.x, y: rect.top + fallback.y };
  });
}

test.describe('Map smoke suite', () => {
  test('a & b: "/" loads, map canvas is visible, reaches ready state with no console errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/');
    await waitForMapReady(page);

    const canvas = page.locator('.maplibregl-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.width ?? 0) > 200 && (box?.height ?? 0) > 200).toBe(true);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);

    // Basemap/OSM attribution control is visible regardless of active layers
    await expect(page.locator('.maplibregl-ctrl-attrib')).toBeVisible();
  });

  test('c: Priority layer ON — clicking inside Dhaka opens the district drawer', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    const priorityToggle = page.getByTestId('layer-toggle-priority');
    await expect(priorityToggle).toHaveAttribute('aria-pressed', 'true');

    const pt = await getDhakaClickPoint(page);
    await page.mouse.click(pt.x, pt.y);

    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
  });

  test('d: All layers OFF — hovering shows tooltip and clicking inside Dhaka still opens the district drawer', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    for (const id of ['priority', 'news', 'civic'] as const) {
      const toggle = page.getByTestId(`layer-toggle-${id}`);
      if ((await toggle.getAttribute('aria-pressed')) === 'true') {
        await toggle.click();
      }
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    }

    const pt = await getDhakaClickPoint(page);
    await page.mouse.move(pt.x, pt.y);
    const tooltip = page.getByTestId('map-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(/Dhaka|ঢাকা/);

    await page.mouse.click(pt.x, pt.y);

    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
  });

  test('e: Turning food on shows the food filter bar', async ({ page }) => {
    await page.goto('/');
    await waitForMapReady(page);

    await expect(page.getByTestId('food-filter-bar')).toHaveCount(0);

    const foodToggle = page.getByTestId('layer-toggle-food');
    await foodToggle.click();
    await expect(foodToggle).toHaveAttribute('aria-pressed', 'true');

    await expect(page.getByTestId('food-filter-bar')).toBeVisible();
  });

  test('f: Theme toggle switches theme and language toggle changes a known label', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    const html = page.locator('html');
    const initialTheme = await html.getAttribute('data-theme');
    expect(initialTheme === 'dark' || initialTheme === 'light').toBe(true);

    await page.getByTestId('theme-toggle').click();
    const expectedTheme = initialTheme === 'dark' ? 'light' : 'dark';
    await expect(html).toHaveAttribute('data-theme', expectedTheme);

    const searchInput = page.getByTestId('search-input');
    const initialPlaceholder = await searchInput.getAttribute('placeholder');
    await page.getByTestId('language-toggle').click();
    await expect(searchInput).not.toHaveAttribute(
      'placeholder',
      initialPlaceholder ?? ''
    );
  });

  test('g: Switching theme twice preserves all custom layer IDs and district clicks', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    const getCustomLayerIds = () =>
      page.evaluate(() => {
        const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
          .__aparajeyo_map;
        if (!map) return [];
        const customPrefixes = [
          'districts-',
          'priority-beacons-',
          'news-density-',
          'civic-',
          'food-',
        ];
        return (map.getStyle().layers ?? [])
          .map((l) => l.id)
          .filter((id) => customPrefixes.some((p) => id.startsWith(p)));
      });

    const initialLayers = await getCustomLayerIds();
    expect(initialLayers.length).toBeGreaterThanOrEqual(15);

    const html = page.locator('html');
    const themeToggle = page.getByTestId('theme-toggle');

    // Switch 1: dark -> light
    await themeToggle.click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await waitForMapReady(page);

    // Switch 2: light -> dark
    await themeToggle.click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await waitForMapReady(page);

    const afterLayers = await getCustomLayerIds();
    expect(afterLayers).toEqual(initialLayers);

    // District click still opens the drawer after double theme swap
    const pt = await getDhakaClickPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
  });
});
