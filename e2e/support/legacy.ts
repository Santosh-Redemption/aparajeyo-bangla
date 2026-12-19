import type { Page } from '@playwright/test';

/**
 * Setup shared by the older suites, which were written for an English-first app
 * with every backend mocked.
 *
 * - The app now starts in Bangla. These suites assert English copy, so the language
 *   is stored as `en` unless the test (or the app) has already stored one.
 * - Nothing listens on the placeholder API ports the build is pointed at. Unmocked
 *   calls would end as `ERR_CONNECTION_REFUSED` console errors, so answer them with
 *   empty JSON. Registered first, so a test's own routes still win.
 */
export async function prepareLegacyPage(page: Page, { lang = 'en' }: { lang?: 'en' | 'bn' } = {}) {
  await page.addInitScript((initial) => {
    try {
      if (window.localStorage.getItem('ab.lang') === null) {
        window.localStorage.setItem('ab.lang', initial);
      }
    } catch {
      // Storage blocked: the app falls back to its default.
    }
  }, lang);
  await page.route(/127\.0\.0\.1:(8001|8002|8005)\//, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: '{"items":[],"features":[],"results":[]}',
    })
  );
  // The live stream is an EventSource: JSON is a MIME error, so answer it with "no content".
  await page.route(/\/api\/v1\/events\/stream/, (route) => route.fulfill({ status: 204 }));
}

/** One live, extreme-severity cyclone alert for Barishal (`BD1009`), in the News API's shape. */
export const LIVE_CRITICAL_ALERT = {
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

/** Answers `GET /api/v1/alerts` with {@link LIVE_CRITICAL_ALERT}, for tests that load `?alertsStatus=live`. */
export async function mockLiveCriticalAlert(page: Page) {
  await page.route(/\/api\/v1\/alerts(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ timezone: 'Asia/Dhaka', total_count: 1, items: [LIVE_CRITICAL_ALERT] }),
    })
  );
}
