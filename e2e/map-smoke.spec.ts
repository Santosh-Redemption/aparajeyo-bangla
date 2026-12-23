import { test, expect, type Page } from '@playwright/test';
import { prepareLegacyPage } from './support/legacy';

interface TestMapHandle {
  loaded: () => boolean;
  isStyleLoaded: () => boolean;
  getStyle: () => { layers?: Array<{ id: string }> };
  getLayoutProperty: (layerId: string, name: string) => unknown;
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
 * verifying it lands inside Dhaka's polygon and not on a pin/cluster overlay.
 */
async function getDhakaClickPoint(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
      .__aparajeyo_map;
    if (!map) throw new Error('Map instance not found on window.__aparajeyo_map');
    const rect = map.getCanvas().getBoundingClientRect();

    const candidates: [number, number][] = [
      [90.41, 23.81],
      [90.26, 23.91],
      [90.35, 23.86],
      [90.22, 23.79],
    ];
    const overlayLayers = [
      'districts-alert-badge',
      'news-pins-exact',
      'news-pins-upazila',
      'news-pins-district',
      'news-pins-dc-office',
      'news-pins-dc-office-count',
      'news-pins-street-stack',
      'news-pins-street-stack-count',
      'news-pins-mini-orbit-center',
      'news-pins-mini-orbit-center-count',
      'news-pins-alert-pip',
      'news-clusters',
      'food-pois-pin',
      'food-pois-video-badge',
      'food-pois-street-stack',
      'food-pois-street-stack-count',
      'food-pois-mini-orbit-center',
      'food-pois-mini-orbit-center-count',
      'food-clusters',
      'travel-pois-pin',
      'travel-pois-video-badge',
      'travel-pois-street-stack',
      'travel-pois-street-stack-count',
      'travel-pois-mini-orbit-center',
      'travel-pois-mini-orbit-center-count',
      'travel-clusters',
      'alert-pins-exact',
      'alert-pins-district',
      'alert-pins-national',
      'alert-pins-severity-pip',
      'alert-pins-street-stack',
      'alert-pins-street-stack-count',
      'alert-pins-mini-orbit-center',
      'alert-pins-mini-orbit-center-count',
      'alert-clusters',
      'alert-cluster-pip',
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

async function setAlertsOverlay(page: Page, enabled: boolean) {
  const layersBtn = page.getByTestId('layers-menu-toggle');
  await layersBtn.click();
  const alertsSwitch = page.getByTestId('layers-alerts-switch');
  await expect(alertsSwitch).toBeVisible();
  if ((await alertsSwitch.getAttribute('aria-checked')) !== String(enabled)) {
    await alertsSwitch.click();
  }
  await expect(alertsSwitch).toHaveAttribute('aria-checked', String(enabled));
  await page.keyboard.press('Escape');
}

async function turnAllLayersOff(page: Page) {
  const foodOpt = page.getByTestId('lens-option-food');
  if ((await foodOpt.getAttribute('aria-checked')) === 'true') {
    await foodOpt.click();
  }
  const newsOpt = page.getByTestId('lens-option-news');
  if ((await newsOpt.getAttribute('aria-checked')) === 'true') {
    await newsOpt.click();
  }
  await expect(foodOpt).toHaveAttribute('aria-checked', 'false');
  await expect(newsOpt).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('layers-menu-toggle').click();
  const alertsSwitch = page.getByTestId('layers-alerts-switch');
  if ((await alertsSwitch.count()) > 0 && (await alertsSwitch.getAttribute('aria-checked')) === 'true') {
    await alertsSwitch.click();
  }
  const weatherSwitch = page.getByTestId('layers-weather-switch');
  if ((await weatherSwitch.count()) > 0 && (await weatherSwitch.getAttribute('aria-checked')) === 'true') {
    await weatherSwitch.click();
  }
  await page.getByTestId('layers-labels-off').click();
  await expect(page.getByTestId('layers-labels-off')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
}

test.describe('Map smoke suite', () => {
  test.beforeEach(async ({ page }) => {
    await prepareLegacyPage(page);
  });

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
    await expect(page.getByTestId('map-hud-v2')).toBeVisible();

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

  test('c: Alerts overlay ON — clicking inside Dhaka opens the district panel', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    await setAlertsOverlay(page, true);

    const pt = await getDhakaClickPoint(page);
    await page.mouse.click(pt.x, pt.y);

    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
  });

  test('d: All overlays OFF — hovering shows tooltip and clicking inside Dhaka opens the district panel', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    await turnAllLayersOff(page);

    const pt = await getDhakaClickPoint(page);
    await page.mouse.move(pt.x, pt.y);
    const tooltip = page.getByTestId('map-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(/Dhaka|ঢাকা/);

    await page.mouse.click(pt.x, pt.y);

    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
  });

  test('e: Turning food lens on shows the food filter bar', async ({ page }) => {
    await page.goto('/');
    await waitForMapReady(page);

    await expect(page.getByTestId('food-filter-bar')).toHaveCount(0);

    const foodRadio = page.getByTestId('lens-option-food');
    await foodRadio.click();
    await expect(foodRadio).toHaveAttribute('aria-checked', 'true');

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
    await expect(html).toHaveAttribute('lang', 'bn');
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
          'news-pins-',
          'news-clusters',
          'civic-',
          'food-',
          'travel-',
          'alert-',
        ];
        return (map.getStyle().layers ?? [])
          .map((l) => l.id)
          .filter((id) => customPrefixes.some((p) => id.startsWith(p)));
      });

    const initialLayers = await getCustomLayerIds();
    expect(initialLayers).toContain('districts-alert-outline');
    expect(initialLayers).toContain('districts-alert-badge');
    expect(initialLayers).not.toContain('districts-fill');
    expect(initialLayers).not.toContain('priority-beacons-circle');
    expect(initialLayers).toContain('food-pois-pin');
    expect(initialLayers).toContain('food-clusters');
    expect(initialLayers).not.toContain('food-pois-circle');

    const html = page.locator('html');
    const themeToggle = page.getByTestId('theme-toggle');
    const initialTheme = (await html.getAttribute('data-theme')) ?? 'light';
    const toggledTheme = initialTheme === 'dark' ? 'light' : 'dark';

    // Switch 1: initial -> opposite
    await themeToggle.click();
    await expect(html).toHaveAttribute('data-theme', toggledTheme);
    await waitForMapReady(page);

    // Switch 2: opposite -> initial
    await themeToggle.click();
    await expect(html).toHaveAttribute('data-theme', initialTheme);
    await waitForMapReady(page);

    const afterLayers = await getCustomLayerIds();
    expect(afterLayers).toEqual(initialLayers);

    // District click still opens the panel after double theme swap
    const pt = await getDhakaClickPoint(page);
    await page.mouse.click(pt.x, pt.y);
    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
  });

  test('h: Cleared storage loads calm light map, no alert outlines/news circles, no legacy stubs; stored dark loads dark', async ({
    page,
  }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await waitForMapReady(page);

    // Light theme by default
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // No alert outlines/badges and no news circles visible on first load
    const visibilities = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      return {
        districtsFill: map?.getLayer('districts-fill')
          ? map.getLayoutProperty('districts-fill', 'visibility')
          : null,
        alertOutline: map?.getLayer('districts-alert-outline')
          ? map.getLayoutProperty('districts-alert-outline', 'visibility')
          : null,
        alertBadge: map?.getLayer('districts-alert-badge')
          ? map.getLayoutProperty('districts-alert-badge', 'visibility')
          : null,
        newsDensityLegacy: map?.getLayer('news-density-circles')
          ? map.getLayoutProperty('news-density-circles', 'visibility')
          : null,
        newsClusters: map?.getLayer('news-clusters')
          ? map.getLayoutProperty('news-clusters', 'visibility')
          : null,
        newsExactPins: map?.getLayer('news-pins-exact')
          ? map.getLayoutProperty('news-pins-exact', 'visibility')
          : null,
      };
    });
    expect(visibilities.districtsFill).toBeNull();
    expect(visibilities.alertOutline).toBe('none');
    expect(visibilities.alertBadge).toBe('none');
    expect(visibilities.newsDensityLegacy).toBeNull();
    expect(visibilities.newsClusters).toBe('none');
    expect(visibilities.newsExactPins).toBe('none');

    // Legend hidden (nothing needs a key), no legacy rail/ticker stubs
    await expect(page.getByTestId('map-legend')).toHaveCount(0);
    await expect(page.getByTestId('priority-ticker')).toHaveCount(0);
    await expect(page.getByTestId('layer-toggle-flood')).toHaveCount(0);
    await expect(page.getByTestId('layer-toggle-citizen')).toHaveCount(0);

    // Districts are clickable on first load
    const pt = await getDhakaClickPoint(page);
    await page.mouse.click(pt.x, pt.y);
    await expect(page.getByTestId('district-drawer')).toContainText(/Dhaka|ঢাকা/);

    // Turning Alerts overlay ON puts its key in the Layers menu, and nothing on the canvas
    await page.keyboard.press('Escape');
    await setAlertsOverlay(page, true);
    await expect(page.getByTestId('map-legend')).toHaveCount(0);
    await page.getByTestId('layers-menu-toggle').click();
    await page.getByTestId('map-key-toggle').click();
    await expect(page.getByTestId('map-key-alerts')).toBeVisible();
    await page.keyboard.press('Escape');

    // Stored dark preference loads dark after reload
    await page.evaluate(() => localStorage.setItem('ab.theme', 'dark'));
    await page.reload();
    await waitForMapReady(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});
