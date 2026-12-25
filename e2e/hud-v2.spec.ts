import { test, expect, type Page } from '@playwright/test';
import { mockLiveCriticalAlert, prepareLegacyPage } from './support/legacy';

interface ZoneBox {
  zone: string;
  /** Indexes of the zones whose element contains this one. */
  within: number[];
  index: number;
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
  hasImage: (id: string) => boolean;
  getZoom: () => number;
  getLayoutProperty: (layerId: string, name: string) => unknown;
  getPadding: () => { left?: number; right?: number; top?: number; bottom?: number };
  project: (lngLat: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (
    point: [number, number],
    options?: { layers?: string[] }
  ) => Array<{ layer: { id: string } }>;
  getCanvas: () => HTMLCanvasElement;
}

async function waitForMapReady(
  page: Page,
  probeLngLat: [number, number] = [90.41, 23.81]
) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    ([lng, lat]) => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      if (!map) return false;
      if (!map.isStyleLoaded() || !map.getLayer('districts-hit') || !map.getSource('bangladesh-districts')) {
        return false;
      }
      const pt = map.project([lng, lat]);
      return map.queryRenderedFeatures([pt.x, pt.y], { layers: ['districts-hit'] }).length > 0;
    },
    probeLngLat,
    { timeout: 25_000 }
  );
}

async function getVisibleZoneBoxes(page: Page): Promise<ZoneBox[]> {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-hud-zone]'));
    const out: ZoneBox[] = [];
    for (const [index, el] of nodes.entries()) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      out.push({
        zone: el.getAttribute('data-hud-zone') ?? 'unknown',
        index,
        within: nodes.flatMap((other, i) => (other !== el && other.contains(el) ? [i] : [])),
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
      // A zone nested inside another (a banner inside `banners`) is not a collision.
      if (a.within.includes(b.index) || b.within.includes(a.index)) continue;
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

test.describe('Map UI zones and collision matrix (Chunk 7)', () => {
  test.beforeEach(async ({ page }) => {
    await prepareLegacyPage(page);
  });

  test('mobile <768px moves language and theme into the overflow popover; desktop panel updates map padding', async ({
    page,
  }) => {
    // Mobile overflow popover
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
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

    // The district fly carries the padding, so it grows with the animation.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
              .__aparajeyo_map;
            return map?.getPadding().right ?? 0;
          }),
        { timeout: 5000 }
      )
      .toBeGreaterThanOrEqual(400);

    await page.keyboard.press('Escape');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
              .__aparajeyo_map;
            return map?.getPadding().right ?? 0;
          }),
        { timeout: 5000 }
      )
      .toBeLessThan(100);
  });

  test('no two [data-hud-zone] boxes intersect at 375/768/1024/1440 in EN and BN', async ({
    page,
  }) => {
    await page.goto('/');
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
        expect(plainNames, `${vp.name}/${lang}/plain missing dock`).toContain('dock');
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

        // 2. Food lens active (filters + key + dock zones visible too)
        await page.getByTestId('lens-option-food').click();
        if (vp.width >= 768) {
          await expect(page.getByTestId('food-filter-bar')).toBeVisible();
        } else {
          await expect(page.getByTestId('food-filter-bar')).toHaveCount(0);
        }
        if (vp.width >= 1024) {
          // Desktop keeps the collapsible bottom-left map key
          await expect(page.getByTestId('map-legend')).toBeVisible();
        } else {
          // Phone/tablet keeps the key inside the Layers menu, not on the canvas
          await expect(page.getByTestId('map-legend')).toHaveCount(0);
        }
        const foodBoxes = await getVisibleZoneBoxes(page);
        const foodNames = foodBoxes.map((b) => b.zone);
        if (vp.width >= 768) {
          expect(foodNames, `${vp.name}/${lang}/food missing filters`).toContain('filters');
        } else {
          expect(foodNames, `${vp.name}/${lang}/food mobile filters on canvas`).not.toContain('filters');
        }
        if (vp.width >= 1024) {
          expect(foodNames, `${vp.name}/${lang}/food missing key`).toContain('map-key');
        } else {
          expect(foodNames, `${vp.name}/${lang}/food key on the canvas`).not.toContain('map-key');
        }
        expect(foodNames, `${vp.name}/${lang}/food missing dock`).toContain('dock');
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

        // Return to plain map in 1 action before next viewport
        await page.getByTestId('lens-option-food').click();
      }
    }
  });

  test('Chunk 8: LensDock radiogroup keyboard nav, LayersMenu overlays, no rail, and responsive dock rules', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    // Legacy layer rail toggles are removed
    await expect(page.getByTestId('layer-toggle-priority')).toHaveCount(0);
    await expect(page.getByTestId('layer-toggle-food')).toHaveCount(0);

    // Dock contains a WAI-ARIA radiogroup with Food, News, and Travel (Map removed from dock)
    const dock = page.getByTestId('lens-dock');
    const radios = dock.locator('[role="radio"]');
    await expect(radios).toHaveCount(3);
    await expect(page.getByTestId('lens-option-map')).toHaveCount(0);
    await expect(dock.locator('[role="radio"][aria-checked="true"]')).toHaveCount(0);

    const foodOpt = page.getByTestId('lens-option-food');
    const newsOpt = page.getByTestId('lens-option-news');
    const travelOpt = page.getByTestId('lens-option-travel');

    // Hovering Food reveals label and previews food layer on the map
    await foodOpt.hover();
    await expect(foodOpt).toContainText(/Food|খাবার/);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
            .__aparajeyo_map;
          return map?.getLayoutProperty('food-pois-pin', 'visibility');
        })
      )
      .toBe('visible');

    // Moving mouse away clears the preview
    await page.mouse.move(10, 10);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
            .__aparajeyo_map;
          return map?.getLayoutProperty('food-pois-pin', 'visibility');
        })
      )
      .toBe('none');

    // Arrow key cycling: Food -> News -> Travel -> Food
    await foodOpt.focus();
    await page.keyboard.press('ArrowRight');
    await expect(newsOpt).toHaveAttribute('aria-checked', 'true');
    await expect(dock.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    await expect(page.getByTestId('food-filter-bar')).toHaveCount(0);

    await page.keyboard.press('ArrowRight');
    await expect(travelOpt).toHaveAttribute('aria-checked', 'true');
    await expect(dock.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    await expect(page.getByTestId('travel-filter-bar')).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(foodOpt).toHaveAttribute('aria-checked', 'true');
    await expect(dock.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    await expect(page.getByTestId('food-filter-bar')).toBeVisible();

    // Clicking active Food toggles back to plain Map
    await foodOpt.click();
    await expect(foodOpt).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('food-filter-bar')).toHaveCount(0);

    // LayersMenu now holds only Explored districts (Alerts & Weather live in LensDock); no stubs
    await page.getByTestId('layers-menu-toggle').click();
    const layersPopover = page.getByTestId('layers-menu-popover');
    await expect(layersPopover).toBeVisible();
    await expect(layersPopover.locator('button:disabled')).toHaveCount(0);
    await expect(layersPopover).not.toContainText(/Coming soon|শীঘ্রই আসছে/i);
    await expect(page.getByTestId('layers-explored-switch')).toBeVisible();
    await expect(page.getByTestId('layers-alerts-switch')).toHaveCount(0);
    await expect(page.getByTestId('layers-alerts-count')).toHaveCount(0);
    await expect(page.getByTestId('layers-weather-switch')).toHaveCount(0);

    // Alerts overlay toggles from the bottom LensDock
    const alertsSwitch = page.getByTestId('overlay-option-alerts');
    await expect(alertsSwitch).toHaveAttribute('role', 'switch');
    await expect(alertsSwitch).toHaveAttribute('aria-checked', 'false');
    await alertsSwitch.click();
    await expect(alertsSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('map-legend')).toBeVisible();

    const alertLayersState = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return {
        hasFill: Boolean(map?.getLayer('districts-fill')),
        outlineVis: map?.getLayoutProperty('districts-alert-outline', 'visibility'),
        hasBadge: Boolean(map?.getLayer('districts-alert-badge')),
      };
    });
    expect(alertLayersState.hasFill).toBe(false);
    expect(alertLayersState.outlineVis).toBe('visible');
    expect(alertLayersState.hasBadge).toBe(false);

    // Place names toggle was removed from LayersMenu; verify civic-labels remains visible
    const labelsOnVis = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return map?.getLayoutProperty('civic-labels', 'visibility');
    });
    expect(labelsOnVis).toBe('visible');

    // Switching lens closes open popovers
    await foodOpt.click();
    await expect(layersPopover).toHaveCount(0);
    // Plain map is 1 action away from any lens
    await foodOpt.click();
    await expect(foodOpt).toHaveAttribute('aria-checked', 'false');

    // Short viewport (<500px height): dock shows icons only with aria-labels
    await page.setViewportSize({ width: 800, height: 460 });
    await page.waitForTimeout(100);
    await expect(foodOpt).toHaveAttribute('aria-label', 'Food');
    await foodOpt.hover();
    await expect(foodOpt).toHaveText('');

    // Mobile (<768px): dock hides when a panel is open and reappears on close
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(100);
    await expect(dock).toBeVisible();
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
    await expect(dock).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(dock).toBeVisible();
  });

  test('Chunk 9: AlertBell severity ordering & glyphs, sample tagging, live critical banner + dismissal, and theme switch', async ({
    page,
  }) => {
    // 1. Sample alerts: quiet on map, no critical banner, sample tag shown in bell.
    // The News API URL is set in this build, which makes alerts live, so ask for sample explicitly.
    await page.goto('/?alertsStatus=sample');
    await waitForMapReady(page);

    await expect(page.getByTestId('critical-alert-banner')).toHaveCount(0);
    await expect(page.getByTestId('priority-ticker')).toHaveCount(0);
    await expect(page.locator('.animate-ping')).toHaveCount(0);

    const quietMap = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return {
        outlineVis: map?.getLayoutProperty('districts-alert-outline', 'visibility'),
        hasBadge: Boolean(map?.getLayer('districts-alert-badge')),
      };
    });
    expect(quietMap.outlineVis).toBe('none');
    expect(quietMap.hasBadge).toBe(false);

    // Open AlertBell popover
    const bellBtn = page.getByTestId('alert-bell-toggle');
    await expect(bellBtn).toBeVisible();
    await expect(bellBtn).toHaveAttribute('aria-label', /Alerts, \d+ active/);
    await bellBtn.click();

    const bellPopover = page.getByTestId('alert-bell-popover');
    await expect(bellPopover).toBeVisible();
    await expect(page.getByTestId('alerts-sample-tag')).toBeVisible();

    // Verify severity ordering (Critical -> High -> Advisory) & non-colour glyphs
    const severities = await bellPopover
      .locator('[data-severity]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-severity')));
    expect(severities.length).toBeGreaterThan(0);
    const rank: Record<string, number> = { Critical: 3, High: 2, Advisory: 1 };
    for (let i = 1; i < severities.length; i++) {
      const prev = rank[severities[i - 1] ?? ''] ?? 0;
      const curr = rank[severities[i] ?? ''] ?? 0;
      expect(prev).toBeGreaterThanOrEqual(curr);
    }
    await expect(bellPopover).toContainText('!');
    await expect(bellPopover).toContainText('▲');

    // Clicking first alert row turns alerts ON, closes popover, and opens district drawer on Alerts
    await bellPopover.locator('[data-severity]').first().click();
    await expect(bellPopover).toHaveCount(0);
    await expect(page.getByTestId('district-drawer')).toBeVisible();
    const afterSelectVis = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return {
        outlineVis: map?.getLayoutProperty('districts-alert-outline', 'visibility'),
        hasBadge: Boolean(map?.getLayer('districts-alert-badge')),
      };
    });
    expect(afterSelectVis.outlineVis).toBe('visible');
    expect(afterSelectVis.hasBadge).toBe(false);

    // 2. Live critical fixture: the banner appears even with the alerts overlay OFF
    await mockLiveCriticalAlert(page);
    await page.goto('/?alertsStatus=live');
    await waitForMapReady(page);

    const banner = page.getByTestId('critical-alert-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute('aria-live', 'polite');

    const liveOffState = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return {
        outlineVis: map?.getLayoutProperty('districts-alert-outline', 'visibility'),
        hasBadge: Boolean(map?.getLayer('districts-alert-badge')),
      };
    });
    // An unrequested outline stays off on a calm map (16210e7, tests/unit/alerts.test.ts): the banner is the signal.
    expect(liveOffState.outlineVis).toBe('none');
    expect(liveOffState.hasBadge).toBe(false);

    // Dismissing banner persists across reloads for the session
    await page.getByTestId('critical-alert-dismiss').click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await waitForMapReady(page);
    await expect(page.getByTestId('critical-alert-banner')).toHaveCount(0);

    // Alert layers survive theme switch
    await page.getByTestId('theme-toggle').click();
    await waitForMapReady(page);
    const afterThemeSwitch = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return {
        hasOutline: Boolean(map?.getLayer('districts-alert-outline')),
        hasBadge: Boolean(map?.getLayer('districts-alert-badge')),
      };
    });
    expect(afterThemeSwitch.hasOutline).toBe(true);
    expect(afterThemeSwitch.hasBadge).toBe(false);
  });

  test('Chunk 10: grouped food filters, synced More popover, single status slot, contextual key, and food icons across theme switch', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    // Switch to Food lens: only Video reviews + More dropdown on strip
    await page.getByTestId('lens-option-food').click();
    await expect(page.getByTestId('food-filter-bar')).toBeVisible();
    await expect(page.getByTestId('food-video-filter')).toBeVisible();
    await expect(page.getByTestId('food-group-restaurants')).toHaveCount(0);

    // At most one status message rendered at any time
    expect(await page.getByTestId('food-status-slot').count()).toBeLessThanOrEqual(1);

    // Category filters live inside More popover and sync checkboxes + count
    await page.getByTestId('food-more-toggle').click();
    await expect(page.getByTestId('food-more-popover')).toBeVisible();
    await page.getByTestId('food-more-group-restaurants').click();
    await expect(page.getByTestId('food-cat-checkbox-restaurant')).toBeChecked();
    await expect(page.getByTestId('food-cat-checkbox-food_court')).toBeChecked();
    await expect(page.getByTestId('food-more-count')).toContainText('2');

    // Unchecking one sub-category updates More count
    await page.getByTestId('food-cat-checkbox-food_court').click();
    await expect(page.getByTestId('food-more-count')).toContainText('1');

    // Selecting Street food & tea inside More + Video reviews
    await page.getByTestId('food-more-group-street_tea').click();
    await expect(page.getByTestId('food-cat-checkbox-street_food')).toBeChecked();
    await expect(page.getByTestId('food-cat-checkbox-tea_stall')).toBeChecked();

    // Clear categories via All inside popover, then close
    await page.getByTestId('food-group-all').click();
    await expect(page.getByTestId('food-more-count')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await page.getByTestId('food-video-filter').click();
    await expect(page.getByTestId('food-video-filter')).toHaveAttribute('aria-pressed', 'true');

    // Contextual Map key drawer is expanded by default on desktop Food lens (Alerts is off) and folds/unfolds cleanly
    await expect(page.getByTestId('map-key-drawer')).toBeVisible();
    await expect(page.getByTestId('map-key-food')).toBeVisible();
    await expect(page.getByTestId('map-key-alerts')).toHaveCount(0);
    await page.getByTestId('map-key-toggle').click();
    await expect(page.getByTestId('map-key-content')).toHaveCount(0);
    await page.getByTestId('map-key-toggle').click();
    await expect(page.getByTestId('map-key-food')).toBeVisible();

    // Theme switch preserves Direction 3 food layers and pin/video sprites
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.waitForFunction(
      () => {
        const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
          .__aparajeyo_map;
        return Boolean(map && map.hasImage('food-video-pip-dark'));
      },
      undefined,
      { timeout: 25_000 }
    );
    await waitForMapReady(page);
    const foodMapState = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return {
        hasPinLayer: Boolean(map?.getLayer('food-pois-pin')),
        hasVideoBadgeLayer: Boolean(map?.getLayer('food-pois-video-badge')),
        hasVideoRing: Boolean(map?.getLayer('food-pois-video-ring')),
        hasRestPin: Boolean(map?.hasImage('food-pin-restaurant-dark')),
        hasStreetPin: Boolean(map?.hasImage('food-pin-street_food-dark')),
        hasVideoPipIcon: Boolean(map?.hasImage('food-video-pip-dark')),
      };
    });
    expect(foodMapState.hasPinLayer).toBe(true);
    expect(foodMapState.hasVideoBadgeLayer).toBe(true);
    expect(foodMapState.hasVideoRing).toBe(false);
    expect(foodMapState.hasRestPin).toBe(true);
    expect(foodMapState.hasStreetPin).toBe(true);
    expect(foodMapState.hasVideoPipIcon).toBe(true);

    // District filter deep link displays localized name (no raw BD3026) and clears cleanly
    await page.goto('/?overlay=food&district=BD3026');
    await waitForMapReady(page);
    const districtChip = page.getByTestId('food-district-chip');
    await expect(districtChip).toBeVisible();
    await expect(districtChip).toContainText(/Dhaka|ঢাকা/);
    await expect(districtChip).not.toContainText('BD3026');
    await page.getByTestId('food-district-clear').click();
    await expect(districtChip).toHaveCount(0);
  });

  test('Chunk 11: context-aware DistrictPanel section routing, tap rule, food tab auto-shows district pins, and first-run hint', async ({
    page,
  }) => {
    await page.goto('/?alertsStatus=sample');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await waitForMapReady(page);

    // 1. First-run hint visible above dock on cleared storage
    await expect(page.getByTestId('first-run-hint')).toBeVisible();

    const clickDhaka = async () => {
      const pt = await page.evaluate(() => {
        const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
          .__aparajeyo_map;
        if (!map) throw new Error('Map missing');
        const rect = map.getCanvas().getBoundingClientRect();
        const p = map.project([90.41, 23.81]);
        return { x: rect.left + p.x, y: rect.top + p.y };
      });
      await page.mouse.click(pt.x, pt.y);
    };

    const mapZoom = () =>
      page.evaluate(() => {
        const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
          .__aparajeyo_map;
        return map?.getZoom() ?? 0;
      });

    // 2. Plain map -> Dhaka opens Overview, dismisses first-run hint forever, no "N/A" / "undefined"
    await clickDhaka();
    const drawer = page.getByTestId('district-drawer');
    await expect(drawer).toContainText(/Dhaka|ঢাকা/);
    await expect(page.getByTestId('district-tab-overview')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('district-section-overview')).toBeVisible();
    await expect(drawer).not.toContainText(/\bundefined\b|\bN\/A\b/);
    await expect(page.getByTestId('first-run-hint')).toHaveCount(0);

    // Selected-district fill tint layer exists in v2
    const hasSelectedFill = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
        .__aparajeyo_map;
      return Boolean(map?.getLayer('districts-selected-fill'));
    });
    expect(hasSelectedFill).toBe(true);

    // 3. AlertBell row -> opens DistrictPanel on Alerts section
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await page.getByTestId('alert-bell-toggle').click();
    await page.getByTestId('alert-bell-popover').locator('[data-severity]').first().click();
    await expect(page.getByTestId('district-tab-alerts')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('district-section-alerts')).toBeVisible();

    // 4. Food lens + district tap -> opens Food section and NEVER filters automatically (tap rule)
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await page.getByTestId('lens-option-food').click();
    // The alert flew the map to its own district, so bring Dhaka back on screen first.
    await page.getByTestId('map-controls').getByRole('button', { name: /reset/i }).click();
    await waitForMapReady(page);
    // Reset fits the whole country in the canvas the HUD leaves free, once the map stops moving.
    await page.waitForFunction(() => {
      const map = (window as unknown as {
        __aparajeyo_map: {
          isMoving: () => boolean;
          getBounds: () => { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
        };
      }).__aparajeyo_map;
      if (map.isMoving()) return false;
      const b = map.getBounds();
      return b.getWest() <= 88 && b.getSouth() <= 20.55 && b.getEast() >= 92.7 && b.getNorth() >= 26.65;
    });
    await clickDhaka();
    await expect(page.getByTestId('district-tab-food')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByTestId('district-section-food')).toBeVisible();
    await expect(page.getByTestId('food-district-chip')).toHaveCount(0);

    // The click flies to the district (zoom 8.8), panel padding included
    await expect.poll(mapZoom, { timeout: 10_000 }).toBeGreaterThan(8.7);

    // 5. Selecting the Food tab sets Food lens, district filter, and fits bounds. No CTA button.
    await expect(page.getByTestId('district-show-food-btn')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Show food in/ })).toHaveCount(0);
    await page.getByTestId('district-tab-food').click();
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    const chip = page.getByTestId('food-district-chip');
    await expect(chip).toBeVisible();
    await expect(chip).toContainText(/Dhaka|ঢাকা/);
    await expect(chip).not.toContainText('BD3026');

    // Fitting the district zooms closer than the click did.
    await expect.poll(mapZoom, { timeout: 10_000 }).toBeGreaterThan(9);

    // 6. First-run hint stays permanently hidden after reload
    await page.reload();
    await waitForMapReady(page);
    await expect(page.getByTestId('first-run-hint')).toHaveCount(0);
  });

  test('Chunk 12: MapPanel left column & mobile sheet detents, focus in/return, Escape priority, and panel-open collisions', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    const clickDhaka = async () => {
      const pt = await page.evaluate(() => {
        const map = (window as unknown as { __aparajeyo_map?: PaddingHandle })
          .__aparajeyo_map;
        if (!map) throw new Error('Map missing');
        const rect = map.getCanvas().getBoundingClientRect();
        const p = map.project([90.41, 23.81]);
        return { x: rect.left + p.x, y: rect.top + p.y };
      });
      await page.mouse.click(pt.x, pt.y);
    };

    // 1. Desktop (1440x900): non-modal left column under search, 400px wide, focus moves to heading
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('lens-option-food').click();
    await clickDhaka();

    const panel = page.getByTestId('district-drawer');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('role', 'complementary');
    await expect(panel).toHaveAttribute('aria-labelledby', 'map-panel-heading');
    const panelBox = await panel.boundingBox();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.x).toBeGreaterThan(900);
    expect(Math.round(panelBox!.width)).toBe(400);

    // Focus moved to panel heading
    await expect(page.locator('#map-panel-heading')).toBeFocused();

    // 2. Escape order: popover -> search -> panel (never changes lens)
    await page.getByTestId('layers-menu-toggle').click();
    await expect(page.getByTestId('layers-menu-popover')).toBeVisible();

    // Escape #1: closes popover only
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('layers-menu-popover')).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');

    // Open search results dropdown, then Escape #2 closes search dropdown only
    const searchInput = page.getByTestId('search-input');
    await searchInput.click();
    await searchInput.fill('Dhaka');
    await expect(page.getByTestId('search-results-dropdown')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('search-results-dropdown')).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');

    // Escape #3: closes panel, keeps Food lens active, and returns focus to search input
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(searchInput).toBeFocused();

    // 3. Collision test with panel open at ALL 4 viewport sizes (EN)
    await page.getByTestId('lens-option-food').click();
    await clickDhaka();
    await expect(panel).toBeVisible();

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const boxes = await getVisibleZoneBoxes(page);
      expect(boxes.map((b) => b.zone), `panel missing at ${vp.name}`).toContain('panel');
      expect(
        findCollisions(boxes),
        `Panel-open collisions at ${vp.name}`
      ).toEqual([]);
    }

    // 4. Mobile (375x812): bottom sheet detents by button & keyboard, dock hidden, full modal + inert
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    await expect(page.getByTestId('lens-dock')).toHaveCount(0);
    await expect(panel).toHaveAttribute('data-detent', 'peek');
    await expect(panel).toHaveAttribute('role', 'complementary');
    await expect(page.getByTestId('map-controls')).toBeVisible();

    const handle = page.getByTestId('sheet-detent-handle');
    await expect(handle).toHaveAttribute('aria-label', 'Expand');

    // Click -> half (non-modal, map-controls hidden)
    await handle.click();
    await expect(panel).toHaveAttribute('data-detent', 'half');
    await expect(panel).toHaveAttribute('role', 'complementary');
    await expect(page.getByTestId('map-controls')).toHaveCount(0);

    // Keyboard Enter -> full (modal dialog + backdrop + label flips to Collapse)
    await handle.focus();
    await page.keyboard.press('Enter');
    await expect(panel).toHaveAttribute('data-detent', 'full');
    await expect(panel).toHaveAttribute('role', 'dialog');
    await expect(panel).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('sheet-modal-backdrop')).toBeVisible();
    await expect(handle).toHaveAttribute('aria-label', 'Collapse');

    // Keyboard Space -> peek (map-controls returns)
    await page.keyboard.press('Space');
    await expect(panel).toHaveAttribute('data-detent', 'peek');
    await expect(page.getByTestId('map-controls')).toBeVisible();

    // 5. Short landscape viewport (667x375): the sheet still reaches full (AUD-162)
    await page.setViewportSize({ width: 667, height: 375 });
    await page.waitForTimeout(150);
    await handle.click();
    await expect(panel).toHaveAttribute('data-detent', 'half');
    await expect(handle).toHaveAttribute('aria-label', 'Expand');
    await handle.click();
    await expect(panel).toHaveAttribute('data-detent', 'full');
    await handle.click();
    await expect(panel).toHaveAttribute('data-detent', 'peek');
  });

  test('Chunk 13: WAI-ARIA combobox search, EN/BN matching, keyboard nav, and selection routing', async ({
    page,
  }) => {
    const mockPlaceId = '11111111-1111-4111-8111-111111111111';
    const mockPinCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: mockPlaceId,
          geometry: { type: 'Point', coordinates: [90.4125, 23.8103] },
          properties: {
            id: mockPlaceId,
            pin_type: 'food_poi',
            district_id: 'BD3026',
            upazila_id: null,
            name_en: 'Star Kabab & Restaurant',
            name_bn: 'স্টার কাবাব',
            category: 'restaurant',
            has_video: false,
            thumbnail_url: null,
            source: 'osm',
            view_count: 42,
            rating: 4.5,
            review_count: 3,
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
    };
    const mockPlaceDetail = {
      id: mockPlaceId,
      pin_type: 'food_poi',
      district_id: 'BD3026',
      district_name_en: 'Dhaka',
      district_name_bn: 'ঢাকা',
      upazila_id: null,
      upazila_name_en: 'Dhanmondi',
      upazila_name_bn: 'ধানমন্ডি',
      coordinates: [90.4125, 23.8103],
      name_en: 'Star Kabab & Restaurant',
      name_bn: 'স্টার কাবাব',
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
      source_id: 'node/123456',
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
      review_count: 3,
      view_count: 42,
      updated_at: '2026-12-01T12:00:00+06:00',
      has_menu: false,
    };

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
          review_count: 3,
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
        body: JSON.stringify(mockPlaceDetail),
      })
    );
    await page.route(/\/api\/v1\/pins(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify(mockPinCollection),
      })
    );

    await page.goto('/');
    await waitForMapReady(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const input = page.getByTestId('search-input');
    const live = page.getByTestId('search-live-region');

    // 1. WAI-ARIA combobox attributes and lens-aware placeholder
    await expect(input).toHaveAttribute('role', 'combobox');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toHaveAttribute('placeholder', 'Search districts or places');
    const listboxId = await input.getAttribute('aria-controls');
    expect(listboxId).toBeTruthy();

    // Load food pins once so loaded places are searchable across lenses
    await page.getByTestId('lens-option-food').click();
    await expect(input).toHaveAttribute('placeholder', 'Search food spots or districts');
    await input.click();
    await input.fill('Star Kabab');
    await expect(page.getByTestId('search-option-food').first()).toBeVisible();

    // Clear and check Map lens ordering & Bengali query "ঢাকা"
    await page.getByTestId('lens-option-food').click();
    await expect(input).toHaveAttribute('placeholder', 'Search districts or places');
    await input.click();
    await input.fill('ঢাকা');
    await expect(page.getByTestId('search-results-dropdown')).toBeVisible();
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    const firstOption = page.locator('[role="option"]').first();
    await expect(firstOption).toHaveAttribute('data-result-id', 'dhaka');

    // Wait for debounced polite live region announcement
    await expect(live).toContainText(/result/);

    // 2. Latin "dhaka" also finds Dhaka; "sylhet" matches Districts & News on Map lens (districts first)
    await input.fill('dhaka');
    await expect(page.locator('[role="option"]').first()).toHaveAttribute('data-result-id', 'dhaka');

    await input.fill('sylhet');
    const groupIdsMap = await page
      .locator('[role="group"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(groupIdsMap[0]).toBe('search-group-districts');
    expect(groupIdsMap).toContain('search-group-news');
    // With the News API URL set, news is live: the group lists the story without a "Sample data" tag.
    await expect(page.getByTestId('search-group-news')).toContainText('Sylhet');
    await expect(page.getByTestId('search-group-news')).not.toContainText('Sample data');

    await page.keyboard.press('ArrowDown');
    const firstActivedesc = await input.getAttribute('aria-activedescendant');
    expect(firstActivedesc).toBeTruthy();
    await expect(page.locator(`#${firstActivedesc}`)).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('End');
    const lastOpt = page.locator('[role="option"]').last();
    await expect(lastOpt).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(page.locator('[role="option"]').first()).toHaveAttribute('aria-selected', 'true');

    // Select Sylhet by Enter -> opens district-drawer and focuses heading
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('district-drawer')).toBeVisible();
    await expect(page.locator('#map-panel-heading')).toHaveText('Sylhet');
    await expect(page.locator('#map-panel-heading')).toBeFocused();

    // 3. Place selection from Map lens switches to Food lens and opens PlacePanelV2
    await input.click();
    await input.fill('Star Kabab');
    await expect(page.getByTestId('search-option-food').first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('place-panel')).toBeVisible();
    await expect(page.locator('#map-panel-heading')).toContainText('Star Kabab');

    // 4. News lens placeholder & news story selection switches to News lens + News tab
    await page.getByTestId('lens-option-news').click();
    await expect(input).toHaveAttribute('placeholder', 'Search news or districts');
    await input.click();
    await input.fill('sylhet');
    const groupIdsNews = await page
      .locator('[role="group"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(groupIdsNews[0]).toBe('search-group-news');
    await input.fill('Flood Relief');
    await expect(page.getByTestId('search-option-news').first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('lens-option-news')).toHaveAttribute('aria-checked', 'true');
    const districtPanel = page.getByTestId('district-drawer');
    await expect(districtPanel).toBeVisible();
    await expect(page.locator('#map-panel-heading')).toHaveText('Sylhet');
    await expect(districtPanel.getByRole('tab', { name: /News/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );

    // 5. Plain empty state for unmatched query, and plain error note when food fails
    await input.click();
    await input.fill('xyznonexistent');
    await expect(page.getByTestId('search-empty')).toBeVisible();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('search-results-dropdown')).toHaveCount(0);

    await page.unroute(/\/api\/v1\/pins(?:\?|$)/);
    await page.route(/\/api\/v1\/pins(?:\?|$)/, (route) => route.abort());
    await page.getByTestId('lens-option-food').click();
    await expect(page.getByTestId('food-status-slot')).toBeVisible();
    await input.click();
    await input.fill('xyznonexistent');
    await expect(page.getByTestId('search-food-error')).toBeVisible();
  });

  test('Chunk 14: canonical URL sync, deep links, Share link, invalid params, and Back navigation', async ({
    page,
  }) => {
    const mockPlaceId = '22222222-2222-4222-8222-222222222222';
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
          rating: 4.7,
          review_count: 5,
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
          name_en: 'Pach Bhai Restaurant',
          name_bn: 'পাঁচ ভাই রেস্টুরেন্ট',
          category: 'restaurant',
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
          source_id: 'node/998877',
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
          rating: 4.7,
          review_count: 5,
          view_count: 88,
          updated_at: '2026-12-01T12:00:00+06:00',
          has_menu: false,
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
                name_en: 'Pach Bhai Restaurant',
                name_bn: 'পাঁচ ভাই রেস্টুরেন্ট',
                category: 'restaurant',
                has_video: false,
                thumbnail_url: null,
                source: 'osm',
                view_count: 88,
                rating: 4.7,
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

    // 1. Deep link opens PlacePanel directly in Food lens with filters & viewport
    await page.goto(
      `/?lens=food&g=sweets&v=1&fd=sylhet&place=${mockPlaceId}&ll=24.8949,91.8710&z=13`
    );
    await waitForMapReady(page, [91.871, 24.8949]);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('place-panel')).toBeVisible();
    await expect(page.locator('#map-panel-heading')).toHaveText('Pach Bhai Restaurant');
    await expect(page.getByTestId('food-more-count')).toContainText('2');
    await expect(page.getByTestId('food-video-filter')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('food-district-chip')).toContainText('Sylhet');

    // Share copies canonical URL (?lens=food&place=...) and never injects theme/lang
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByTestId('place-action-share').click();
    const shared = await page.evaluate(() => navigator.clipboard.readText());
    const sharedUrl = new URL(shared);
    expect(sharedUrl.searchParams.get('lens')).toBe('food');
    expect(sharedUrl.searchParams.get('place')).toBe(mockPlaceId);
    expect(sharedUrl.searchParams.has('theme')).toBe(false);
    expect(sharedUrl.searchParams.has('lang')).toBe(false);

    // 2. Navigate from /home -> /, open Dhaka, Back closes panel on '/', second Back leaves to /home
    await page.goto('/home');
    await page.goto('/');
    await waitForMapReady(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const dhakaPt = await page.evaluate(() => {
      const m = (window as unknown as { __aparajeyo_map: PaddingHandle }).__aparajeyo_map;
      const pt = m.project([90.41, 23.81]);
      return { x: pt.x, y: pt.y };
    });
    await page.mouse.click(dhakaPt.x, dhakaPt.y);
    await expect(page.getByTestId('district-drawer')).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get('d')).toBe('dhaka');

    // Back #1 closes panel and stays on '/'
    await page.goBack();
    await expect(page.getByTestId('district-drawer')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/');
    expect(new URL(page.url()).searchParams.get('d')).toBeNull();

    // Back #2 leaves '/' back to '/home'
    await page.goBack();
    expect(new URL(page.url()).pathname).toBe('/home');

    // 3. Reload keeps lens & filters
    await page.goto('/');
    await waitForMapReady(page);
    await page.getByTestId('lens-option-food').click();
    await page.getByTestId('food-more-toggle').click();
    await page.getByTestId('food-more-group-restaurants').click();
    await page.keyboard.press('Escape');
    await page.getByTestId('food-video-filter').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('g')).toBe('restaurants');

    await page.reload();
    await waitForMapReady(page);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('food-more-count')).toContainText('2');
    await expect(page.getByTestId('food-video-filter')).toHaveAttribute('aria-pressed', 'true');

    // 4. Invalid params yield default calm Map view with no panel
    await page.goto('/?lens=bogus&d=not_real&g=nope&ll=nan,200&z=99');
    await waitForMapReady(page);
    await expect(page.getByTestId('lens-option-food')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('lens-option-news')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('district-drawer')).toHaveCount(0);
    await expect(page.getByTestId('place-panel')).toHaveCount(0);
  });

  test('Chunk 17: hidden registry entries (Travel) never render, Weather overlay renders, and analytics captures clean events', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const captured: Array<{ event: string; props: Record<string, unknown> }> = [];
      (window as unknown as {
        __capturedAnalytics?: Array<{ event: string; props: Record<string, unknown> }>;
        aparajeyoAnalytics?: {
          track: (event: string, props: Record<string, unknown>) => void;
        };
      }).__capturedAnalytics = captured;
      (window as unknown as {
        aparajeyoAnalytics: {
          track: (event: string, props: Record<string, unknown>) => void;
        };
      }).aparajeyoAnalytics = {
        track(event, props) {
          captured.push({ event, props });
        },
      };
    });

    await page.goto('/?travelStatus=hidden');
    await waitForMapReady(page);

    // Hidden registry entries (Travel when overridden to hidden) must not render in dock, layers, or panel
    await expect(page.getByTestId('lens-option-travel')).toHaveCount(0);
    await expect(page.getByTestId('lens-dock')).not.toContainText(/Travel|ভ্রমণ/);
    await expect(page.getByTestId('overlay-option-weather')).toBeVisible();

    await page.getByTestId('layers-menu-toggle').click();
    await expect(page.getByTestId('layers-menu-popover')).not.toContainText(/Travel|ভ্রমণ/);
    await expect(page.getByTestId('layers-weather-switch')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByTestId('overlay-option-weather').click();

    await page.getByTestId('lens-option-food').click();

    const searchInput = page.getByTestId('search-input');
    await searchInput.fill('Dhaka');
    await page.getByTestId('search-results-dropdown').locator('[role="option"]').first().click();
    await expect(page.getByTestId('district-drawer')).toBeVisible();
    await expect(page.getByRole('tablist')).not.toContainText(/Travel|ভ্রমণ/);

    const captured = await page.evaluate(
      () =>
        (
          window as unknown as {
            __capturedAnalytics?: Array<{ event: string; props: Record<string, unknown> }>;
          }
        ).__capturedAnalytics ?? []
    );

    const names = captured.map((e) => e.event);
    expect(names).toContain('ui_version');
    expect(names).toContain('overlay_toggled');
    expect(names).toContain('lens_changed');
    expect(names).toContain('search_selected');
    expect(names).toContain('district_opened');

    // No free-text query or PII in any captured payload
    for (const evt of captured) {
      expect(Object.keys(evt.props)).not.toContain('query');
      expect(JSON.stringify(evt.props)).not.toContain('Dhaka');
    }
  });

  test('Travel v0.1: activates Travel lens, renders filter strip & co-rendered News alerts toggle, and hydrates deep-linked POI detail with attributions & youtube-nocookie', async ({
    page,
  }) => {
    const pinId = '11111111-1111-4111-8111-111111111111';
    let viewRecorded = false;

    await page.route('**/api/v1/pins?overlay=travel*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          ETag: 'W/"travel-pins-1"',
          'Access-Control-Expose-Headers': 'ETag',
        },
        body: JSON.stringify({
          type: 'FeatureCollection',
          metadata: {
            overlay: 'travel',
            district_id: 'BD2022',
            total_count: 1,
            truncated: false,
            dataset_version: '2026-12-15',
            attribution_text: '© OpenStreetMap contributors (ODbL-1.0)',
          },
          features: [
            {
              type: 'Feature',
              id: pinId,
              geometry: { type: 'Point', coordinates: [91.9798, 21.4272] },
              properties: {
                id: pinId,
                pin_type: 'travel_poi',
                district_id: 'BD2022',
                upazila_id: 'BD20220024',
                name_en: "Cox's Bazar Sea Beach",
                name_bn: 'কক্সবাজার সমুদ্র সৈকত',
                category: 'beach_coast',
                has_video: true,
                thumbnail_url: 'http://localhost:8081/sig/320/beach.webp',
                source: 'osm',
                view_count: 15400,
                rating: null,
              },
            },
          ],
        }),
      });
    });

    await page.route(`**/api/v1/pins/travel/${pinId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          ETag: 'W/"travel-detail-1"',
          'Access-Control-Expose-Headers': 'ETag',
        },
        body: JSON.stringify({
          id: pinId,
          pin_type: 'travel_poi',
          district_id: 'BD2022',
          district_name_en: "Cox's Bazar",
          district_name_bn: 'কক্সবাজার',
          upazila_id: 'BD20220024',
          upazila_name_en: "Cox's Bazar Sadar",
          upazila_name_bn: 'কক্সবাজার সদর',
          coordinates: [91.9798, 21.4272],
          name_en: "Cox's Bazar Sea Beach",
          name_bn: 'কক্সবাজার সমুদ্র সৈকত',
          category: 'beach_coast',
          best_seasons: ['winter', 'year_round'],
          description_en: 'Longest natural unbroken sea beach in the world.',
          description_bn: 'বিশ্বের দীর্ঘতম অখণ্ড প্রাকৃতিক সমুদ্র সৈকত।',
          address_en: 'Marine Drive, Laboni Point',
          address_bn: 'মেরিন ড্রাইভ, লাবণী পয়েন্ট',
          opening_hours: '24/7',
          entry_fee_note: 'Free public access',
          phone: null,
          website: null,
          photos: [
            {
              thumb_url: 'http://localhost:8081/sig/320/beach.webp',
              url: 'http://localhost:8081/sig/1280/beach.webp',
              width: 1920,
              height: 1080,
              source: 'wikimedia',
              credit: {
                author: 'Rahim Photographer',
                license: 'CC BY-SA 4.0',
                license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
                source_page_url: 'https://commons.wikimedia.org/wiki/File:Coxs_Bazar.jpg',
              },
            },
          ],
          youtube_video_ids: ['dQw4w9WgXcQ'],
          videos: [
            {
              video_id: 'dQw4w9WgXcQ',
              title: "Cox's Bazar Winter Travel Guide",
              channel_id: 'UC1234567890123456789012',
              channel_title: 'Bengal Trails',
              published_at: '2026-11-20T10:00:00+06:00',
              duration_seconds: 620,
              start_seconds: 45,
            },
          ],
          source: 'osm',
          source_id: 'way/123456',
          osm_attribution: {
            text: '© OpenStreetMap contributors',
            url: 'https://www.openstreetmap.org/copyright',
            license: 'ODbL-1.0',
          },
          rating: null,
          review_count: null,
          view_count: 15400,
          updated_at: '2026-12-15T08:00:00+06:00',
        }),
      });
    });

    await page.route(`**/api/v1/pins/travel/${pinId}/view`, async (route) => {
      viewRecorded = true;
      await route.fulfill({ status: 204 });
    });

    await page.goto(`/?overlay=travel&district=BD2022&pin=${pinId}`);
    await waitForMapReady(page, [91.9798, 21.4272]);

    await expect(page.getByTestId('lens-option-travel')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('travel-filter-bar')).toBeVisible();
    await expect(page.getByTestId('travel-news-alerts-toggle')).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    const placePanel = page.getByTestId('place-panel');
    await expect(placePanel).toBeVisible();
    await expect(placePanel).toContainText(/Cox's Bazar Sea Beach|কক্সবাজার সমুদ্র সৈকত/);
    await expect(placePanel).toContainText('Rahim Photographer');
    await expect(placePanel).toContainText('CC BY-SA 4.0');
    await expect(placePanel).toContainText('ODbL-1.0');
    // The player loads only when asked for
    await expect(placePanel.locator('iframe')).toHaveCount(0);
    await placePanel.getByTestId('video-facade').click();
    await expect(placePanel.locator('iframe')).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=45&autoplay=1'
    );
    await expect.poll(() => viewRecorded).toBe(true);
  });
});
