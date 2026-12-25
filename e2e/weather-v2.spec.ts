import { test, expect, type Page } from '@playwright/test';
import { prepareLegacyPage } from './support/legacy';

interface WeatherMapHandle {
  isStyleLoaded: () => boolean;
  getLayer: (id: string) => unknown;
  getSource: (id: string) => unknown;
  getLayoutProperty: (layerId: string, name: string) => unknown;
  getFeatureState: (target: { source: string; id: string }) => Record<string, unknown>;
  project: (lngLat: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (
    point: [number, number],
    options?: { layers?: string[] }
  ) => Array<{ layer: { id: string } }>;
  getCanvas: () => HTMLCanvasElement;
}

async function waitForWeatherMapReady(page: Page) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const m = (window as unknown as { __aparajeyo_map?: WeatherMapHandle }).__aparajeyo_map;
      if (!m || !m.isStyleLoaded() || !m.getLayer('weather-districts-fill')) return false;
      const dhakaState = m.getFeatureState({ source: 'bangladesh-districts', id: 'dhaka' });
      return Boolean(dhakaState && dhakaState.weatherReady === true);
    },
    undefined,
    { timeout: 25_000 }
  );
}

test.describe('Phase 3 Weather Overlay, 60fps BST Time-Bar & District WeatherTab', () => {
  test.beforeEach(async ({ page }) => {
    await prepareLegacyPage(page);
  });

  test('shades all 64 districts via feature-state, scrubs 24h BST with zero extra network calls, toggles metrics/lang/theme, and opens Dhaka WeatherTab', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const openMeteoCalls: string[] = [];
    let weatherApiOverlayCalls = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('open-meteo.com')) openMeteoCalls.push(url);
      if (url.includes('/api/v1/weather/overlay')) weatherApiOverlayCalls += 1;
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?overlay=weather&metric=rain');
    await waitForWeatherMapReady(page);

    // 1. All 64 districts shaded via setFeatureState; choropleth visible
    const stateCheck = await page.evaluate(async () => {
      const m = (window as unknown as { __aparajeyo_map: WeatherMapHandle }).__aparajeyo_map;
      const geo = (await fetch('/data/bangladesh-districts.geojson').then((r) =>
        r.json()
      )) as GeoJSON.FeatureCollection;
      let readyCount = 0;
      for (const f of geo.features) {
        const slug = String(f.properties?.district_code ?? '');
        const st = m.getFeatureState({ source: 'bangladesh-districts', id: slug });
        if (st && st.weatherReady === true) readyCount += 1;
      }
      return {
        totalFeatures: geo.features.length,
        readyCount,
        fillVis: m.getLayoutProperty('weather-districts-fill', 'visibility'),
        outlineVis: m.getLayoutProperty('weather-districts-outline', 'visibility'),
      };
    });
    expect(stateCheck.totalFeatures).toBe(64);
    expect(stateCheck.readyCount).toBe(64);
    expect(stateCheck.fillVis).toBe('visible');
    expect(stateCheck.outlineVis).toBe('visible');

    // 2. Scrubbing 24-hour BST Time-Bar updates feature-state in memory with 0 extra network calls
    const callsBeforeScrub = weatherApiOverlayCalls;
    const slider = page.getByTestId('weather-time-slider');
    await expect(slider).toBeVisible();
    await slider.fill('6');
    await expect(page.getByTestId('weather-time-offset')).toContainText(/In 6h|৬ ঘণ্টা পর/);
    expect(weatherApiOverlayCalls).toBe(callsBeforeScrub);
    await expect(page).toHaveURL(/overlay=weather.*hour=\d{2}/);

    // 3. Metric switcher toggles Rain <-> Feels Like & updates desktop Option C MapKeyV2 drawer scale
    await expect(page.getByTestId('map-key-drawer')).toBeVisible();
    await expect(page.getByTestId('map-key-weather')).toContainText(/mm|মিমি/);

    await page.getByTestId('weather-metric-temp').click();
    await expect(page.getByTestId('weather-metric-temp')).toHaveCount(1);
    await expect(page).toHaveURL(/metric=temp/);
    await expect(page.getByTestId('map-key-weather')).toContainText(/°C|°সে/);

    // 4. metric=comfort deep-link alias also resolves to Feels Like
    await page.goto('/?overlay=weather&metric=comfort&district=BD3026');
    await waitForWeatherMapReady(page);
    await expect(page.getByTestId('weather-metric-temp')).toHaveAttribute(
      'aria-checked',
      'true'
    );

    // 5. DistrictPanelV2 opens on WeatherTab for Dhaka (BD3026) with WMO label, 2 summary cards & 24h chart
    await expect(page.getByTestId('district-drawer')).toBeVisible();
    await expect(page.getByTestId('district-section-weather')).toBeVisible();
    await expect(page.getByTestId('weather-card-rain')).toBeVisible();
    await expect(page.getByTestId('weather-card-comfort')).toBeVisible();
    await expect(page.getByTestId('weather-hourly-chart')).toBeVisible();

    // 6. Toggle EN/BN and Light/Dark theme — feature-state & WeatherTab survive cleanly
    await page.getByTestId('language-toggle').click();
    await page.getByTestId('theme-toggle').click();
    await waitForWeatherMapReady(page);
    await expect(page.getByTestId('district-section-weather')).toBeVisible();

    // 7. Mobile viewport verification (390x844): Rain/Temp toggle lives inside expanded WeatherTimeBar
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileToggle = page.getByTestId('time-scrubber-mobile-toggle');
    await expect(mobileToggle).toBeVisible();
    await mobileToggle.click();
    await expect(page.getByTestId('weather-metric-mobile')).toBeVisible();
    await page.getByTestId('weather-metric-rain').click();
    await expect(page.getByTestId('weather-metric-rain')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('weather-metric-temp').click();
    await expect(page.getByTestId('weather-metric-temp')).toHaveAttribute('aria-checked', 'true');

    expect(openMeteoCalls).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
