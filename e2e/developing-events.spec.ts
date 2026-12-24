import { test, expect, type Page } from '@playwright/test';
import { prepareLegacyPage } from './support/legacy';
import {
  MOCK_DEVELOPING_EVENT_DETAIL,
  MOCK_DEVELOPING_EVENTS_LIST,
} from '../src/data/developingEventsMock';

const SPOTLIGHT = MOCK_DEVELOPING_EVENTS_LIST.spotlight_event!;
const SPOTLIGHT_ID = SPOTLIGHT.id;

async function waitForMapReady(page: Page) {
  await page.waitForSelector('.maplibregl-canvas', { state: 'visible' });
  await page.waitForFunction(
    () => {
      const m = (window as unknown as {
        __aparajeyo_map?: {
          isStyleLoaded: () => boolean;
          getLayer: (id: string) => unknown;
          getSource: (id: string) => unknown;
        };
      }).__aparajeyo_map;
      return Boolean(
        m &&
          m.isStyleLoaded() &&
          m.getLayer('districts-hit') &&
          m.getSource('developing-event-pins')
      );
    },
    undefined,
    { timeout: 25_000 }
  );
}

test.describe('Contract v2.5 Developing Events & Event Story Mode', () => {
  test.beforeEach(async ({ page }) => {
    await prepareLegacyPage(page);
    const corsHeaders = { 'access-control-allow-origin': '*' };
    await page.route(/\/api\/v1\/news\/events(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_DEVELOPING_EVENTS_LIST),
      })
    );
    await page.route(new RegExp(`/api/v1/news/events/${SPOTLIGHT_ID}(?:\\?|$)`), (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_DEVELOPING_EVENT_DETAIL),
      })
    );
  });

  test('banner visibility, Track Event -> Story Mode, day filter, inline step, National guard, Exit & Food auto-exit', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForMapReady(page);

    // 1. The spotlight event is in the Layers menu, with nothing on the canvas
    await expect(page.getByTestId('developing-event-banner')).toHaveCount(0);
    await expect(page.getByTestId('layers-developing-dot')).toBeVisible();
    const section = page.getByTestId('layers-developing');
    await page.getByTestId('layers-menu-toggle').click();
    await page.getByTestId('layers-developing-toggle').click();
    await expect(section).toContainText(SPOTLIGHT.title_en);
    await page.keyboard.press('Escape');

    // 2. It is there in the Food lens too
    await page.getByTestId('lens-option-food').click();
    await page.getByTestId('layers-menu-toggle').click();
    await page.getByTestId('layers-developing-toggle').click();
    await expect(section).toContainText(SPOTLIGHT.title_en);
    await page.keyboard.press('Escape');
    await page.getByTestId('lens-option-food').click();

    // 3. Track Event enters Event Story Mode and closes the menu
    await page.getByTestId('layers-menu-toggle').click();
    await page.getByTestId('layers-developing-toggle').click();
    await page.getByTestId('developing-event-track').click();
    await expect(section).toHaveCount(0);

    const drawer = page.getByTestId('developing-event-drawer');
    const stepper = page.getByTestId('developing-event-stepper');
    await expect(drawer).toBeVisible();
    await expect(stepper).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`lens=news.*event=${SPOTLIGHT_ID}`));

    // MapLibre sources populated with 2 localized steps (National step 3 excluded)
    const mapLayerInfo = await page.evaluate(() => {
      const map = (window as unknown as {
        __aparajeyo_map?: {
          getLayoutProperty: (id: string, prop: string) => unknown;
          getSource: (id: string) => { serialize?: () => { data?: GeoJSON.FeatureCollection } } | undefined;
        };
      }).__aparajeyo_map;
      const pinsData = map?.getSource('developing-event-pins')?.serialize?.().data;
      const trajData = map?.getSource('developing-event-trajectory')?.serialize?.().data;
      return {
        pinsVis: map?.getLayoutProperty('developing-event-pins-circle', 'visibility'),
        trajVis: map?.getLayoutProperty('developing-event-trajectory-line', 'visibility'),
        pinCount: pinsData?.features?.length ?? -1,
        hasNationalPin:
          pinsData?.features?.some(
            (f) => f.properties?.location_precision === 'National'
          ) ?? false,
        trajCount: trajData?.features?.length ?? -1,
      };
    });
    expect(mapLayerInfo.pinsVis).toBe('visible');
    expect(mapLayerInfo.trajVis).toBe('visible');
    expect(mapLayerInfo.pinCount).toBe(2);
    expect(mapLayerInfo.hasNationalPin).toBe(false);
    expect(mapLayerInfo.trajCount).toBe(1);

    // 4. National step has National badge in drawer
    await expect(drawer.getByTestId('event-step-national-badge')).toBeVisible();

    // 5. Clicking a step row expands inline evidence card and never opens NewsPinDrawer
    const step1Id = MOCK_DEVELOPING_EVENT_DETAIL.developments[0].cluster.id;
    await page.getByTestId('event-step-toggle-1').click();
    await expect(page.getByTestId(`event-step-evidence-${step1Id}`)).toBeVisible();
    await expect(page.locator('[aria-label="News cluster details"]')).toHaveCount(0);

    // 6. Stepper day filter filters drawer & map pins
    await page.getByTestId('event-day-2026-12-10').click();
    await expect(page).toHaveURL(/eday=2026-12-10/);
    await expect(page.getByTestId('event-step-toggle-2')).toHaveCount(0);

    // Day 3 (National only) shows 0 map pins
    await page.getByTestId('event-day-2026-12-12').click();
    const day3PinCount = await page.evaluate(() => {
      const map = (window as unknown as {
        __aparajeyo_map?: {
          getSource: (id: string) => { serialize?: () => { data?: GeoJSON.FeatureCollection } } | undefined;
        };
      }).__aparajeyo_map;
      return map?.getSource('developing-event-pins')?.serialize?.().data?.features?.length ?? -1;
    });
    expect(day3PinCount).toBe(0);

    await page.getByTestId('event-day-all').click();
    await expect(page.getByTestId('event-step-toggle-1')).toBeVisible();

    // 7. "Back to all news" restores NewsTimeBar
    await page.getByTestId('exit-event-mode').click();
    await expect(drawer).toHaveCount(0);
    await expect(stepper).toHaveCount(0);

    // 8. Re-enter and switch to Food lens -> auto-exits Event Story Mode
    await page.getByTestId('layers-menu-toggle').click();
    await page.getByTestId('layers-developing-toggle').click();
    await page.getByTestId('developing-event-track').click();
    await expect(drawer).toBeVisible();
    await page.getByTestId('lens-option-food').click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('food-filter-bar')).toBeVisible();
  });

  test('legacy /?overlay=news&event=<uuid> deep link auto-opens Event Story Mode', async ({
    page,
  }) => {
    await page.goto(`/?overlay=news&event=${SPOTLIGHT_ID}`);
    await waitForMapReady(page);
    await expect(page.getByTestId('developing-event-drawer')).toBeVisible();
    await expect(page.getByTestId('developing-event-stepper')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`(?:lens|overlay)=news.*event=${SPOTLIGHT_ID}`));
  });

  test('CriticalAlertBanner shows an alert that matches the event:<uuid> spotlight, and opens Event Story Mode', async ({
    page,
  }) => {
    const corsHeaders = { 'access-control-allow-origin': '*' };
    await page.route(/\/api\/v1\/news\/events(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_DEVELOPING_EVENTS_LIST),
      })
    );
    await page.route(new RegExp(`/api/v1/news/events/${SPOTLIGHT_ID}(?:\\?|$)`), (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_DEVELOPING_EVENT_DETAIL),
      })
    );
    await page.route(/\/api\/v1\/alerts(?:\?|$)/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify({
          timezone: 'Asia/Dhaka',
          total_count: 1,
          items: [
            {
              id: 'a1e7c0de-0000-4000-8000-000000000099',
              pin_type: 'alert',
              source_id: 'news-incident-alerts',
              external_id: `event:${SPOTLIGHT_ID}`,
              source_name_en: 'Aparajeyo News Alerts',
              source_name_bn: 'অপরাজেয় সংবাদ সতর্কতা',
              agency_en: 'Joint Security Desk',
              agency_bn: 'যৌথ নিরাপত্তা ডেস্ক',
              domain: 'news.aparajeyo.com',
              priority_tier: 1,
              alert_category: 'law_enforcement',
              severity: 'extreme',
              urgency: 'immediate',
              certainty: 'observed',
              is_high_priority: true,
              headline_en: SPOTLIGHT.title_en,
              headline_bn: SPOTLIGHT.title_bn,
              summary_en: SPOTLIGHT.situation_summary_en,
              summary_bn: SPOTLIGHT.situation_summary_bn,
              instruction_en: null,
              instruction_bn: null,
              source_url: `https://news.aparajeyo.com/events/${SPOTLIGHT_ID}`,
              primary_district_id: 'BD2003',
              affected_district_ids: ['BD2003', 'BD2084'],
              location_precision: 'District-wide',
              coordinates: [92.218377, 22.195328],
              issued_at: '2026-12-12T16:45:00+06:00',
              issued_at_epoch: 1797072300,
              expires_at: null,
              is_active: true,
              updated_at: '2026-12-12T16:45:00+06:00',
            },
          ],
        }),
      })
    );
    await page.route(/\/api\/v1\/pins\?overlay=alerts/, (route) =>
      route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'FeatureCollection',
          metadata: {
            overlay: 'alerts',
            timezone: 'Asia/Dhaka',
            high_priority_only: false,
            total_count: 0,
          },
          features: [],
        }),
      })
    );

    await page.goto('/?alertsStatus=live');
    await waitForMapReady(page);

    // The event has no card on the canvas any more, so the matching alert must stay visible on the
    // plain map and in the Food lens
    const banner = page
      .getByTestId('critical-alert-banner')
      .filter({ hasText: SPOTLIGHT.title_en });
    await expect(banner).toBeVisible();
    await page.getByTestId('lens-option-food').click();
    await expect(banner).toBeVisible();
    await banner.getByTestId('critical-alert-view').click();
    await expect(page.getByTestId('developing-event-drawer')).toBeVisible();
    await expect(page.getByTestId('alert-detail-drawer')).toHaveCount(0);
  });
});
