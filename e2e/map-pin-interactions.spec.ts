import { test, expect, type Page, type Route } from '@playwright/test';
import { prepareLegacyPage } from './support/legacy';

/**
 * NOTE: Build `.next` with `NEXT_PUBLIC_E2E=1` AND `NEXT_PUBLIC_NEWS_API_BASE_URL`
 * (e.g. `http://127.0.0.1:8001` mock origin) for live News / Travel-alerts / Alerts
 * client fetches to run. Alerts routes below also pass `?alertsStatus=live` so
 * alerts UI gates open even when `NEXT_PUBLIC_NEWS_API_BASE_URL` is not baked in.
 */

interface TestMapHandle {
  loaded: () => boolean;
  isStyleLoaded: () => boolean;
  isMoving: () => boolean;
  getSource: (id: string) => unknown;
  getLayer: (id: string) => unknown;
  getCenter: () => { lng: number; lat: number };
  getZoom: () => number;
  jumpTo: (opts: { center?: [number, number]; zoom?: number }) => void;
  project: (lngLat: [number, number]) => { x: number; y: number };
  queryRenderedFeatures: (
    point: [number, number] | [[number, number], [number, number]],
    options?: { layers?: string[] }
  ) => Array<{
    layer: { id: string };
    properties?: Record<string, unknown>;
    geometry?: { type: string; coordinates?: [number, number] };
  }>;
  getCanvas: () => HTMLCanvasElement;
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-expose-headers': 'ETag',
};

const BST_OFFSET_MS = 6 * 3600 * 1000;

function getTodayBstDate(nowMs: number = Date.now()): string {
  const bst = new Date(nowMs + BST_OFFSET_MS);
  const year = bst.getUTCFullYear();
  const month = String(bst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bst.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return [
    dt.getUTCFullYear(),
    String(dt.getUTCMonth() + 1).padStart(2, '0'),
    String(dt.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function bstDateToEpoch(ymd: string, hour = 12, minute = 0): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d, hour - 6, minute, 0) / 1000);
}

function getIsoWeekKey(bstDate: string): string {
  const [y, m, d] = bstDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

const MISSING_FOOD_ID = '00000000-0000-4000-8000-000000000000';
const DHAKA_HUB_COORDS: [number, number] = [90.4125, 23.8103];
const CHATTOGRAM_COORDS: [number, number] = [91.8317, 22.3569];
const BARISHAL_COORDS: [number, number] = [90.35, 22.7];
const NEWS_ARCHIVE_DATE = '2026-12-23';

const FOOD_IDS = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000006',
  '10000000-0000-4000-8000-000000000007',
  '10000000-0000-4000-8000-000000000008',
] as const;

const FOOD_CATEGORIES_FIXTURE = [
  'restaurant',
  'cafe',
  'street_food',
  'fast_food',
  'tea_stall',
  'sweets_bakery',
  'dessert',
] as const;

const FOOD_FEATURES = [
  ...FOOD_IDS.slice(0, 7).map((id, i) => ({
    type: 'Feature' as const,
    id,
    geometry: { type: 'Point' as const, coordinates: DHAKA_HUB_COORDS },
    properties: {
      id,
      pin_type: 'food_poi' as const,
      district_id: 'BD3026',
      upazila_id: null,
      name_en: `Dhaka Spot ${i + 1}`,
      name_bn: `ঢাকা স্পট ${i + 1}`,
      category: FOOD_CATEGORIES_FIXTURE[i],
      has_video: i === 0,
      thumbnail_url: null,
      source: 'osm' as const,
      view_count: 5000 - i * 300,
      rating: 4.5,
    },
  })),
  {
    type: 'Feature' as const,
    id: FOOD_IDS[7],
    geometry: { type: 'Point' as const, coordinates: CHATTOGRAM_COORDS },
    properties: {
      id: FOOD_IDS[7],
      pin_type: 'food_poi' as const,
      district_id: 'BD2015',
      upazila_id: null,
      name_en: 'Chattogram Mezban House',
      name_bn: 'চট্টগ্রাম মেজবান হাউস',
      category: 'restaurant' as const,
      has_video: false,
      thumbnail_url: null,
      source: 'osm' as const,
      view_count: 3200,
      rating: 4.7,
    },
  },
];

function buildFoodDetail(feature: (typeof FOOD_FEATURES)[number]) {
  const isCtg = feature.properties.district_id === 'BD2015';
  return {
    id: feature.id,
    pin_type: 'food_poi',
    district_id: feature.properties.district_id,
    district_name_en: isCtg ? 'Chattogram' : 'Dhaka',
    district_name_bn: isCtg ? 'চট্টগ্রাম' : 'ঢাকা',
    upazila_id: null,
    upazila_name_en: null,
    upazila_name_bn: null,
    coordinates: feature.geometry.coordinates,
    name_en: feature.properties.name_en,
    name_bn: feature.properties.name_bn,
    category: feature.properties.category,
    cuisines: ['bangladeshi'],
    description_en: 'Popular local eatery.',
    description_bn: 'জনপ্রিয় স্থানীয় খাবারের দোকান।',
    address_en: isCtg ? 'Agrabad, Chattogram' : 'Motijheel, Dhaka',
    address_bn: isCtg ? 'আগ্রাবাদ, চট্টগ্রাম' : 'মতিঝিল, ঢাকা',
    opening_hours: '10:00-22:00',
    phone: null,
    website: null,
    photos: [],
    youtube_video_ids: [],
    videos: [],
    source: 'osm',
    source_id: `node/${feature.id.slice(-4)}`,
    osm_attribution: {
      text: '© OpenStreetMap contributors',
      url: 'https://www.openstreetmap.org/copyright',
      license: 'ODbL-1.0',
    },
    attributions: [
      {
        source: 'osm',
        text: '© OpenStreetMap contributors',
        url: 'https://www.openstreetmap.org/copyright',
        license: 'ODbL-1.0',
      },
    ],
    rating: feature.properties.rating,
    review_count: 12,
    view_count: feature.properties.view_count,
    updated_at: '2026-12-23T12:00:00+06:00',
    has_menu: false,
  };
}

const TRAVEL_IDS = [
  '20000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
] as const;

const TRAVEL_FEATURES = [
  {
    type: 'Feature' as const,
    id: TRAVEL_IDS[0],
    geometry: { type: 'Point' as const, coordinates: [90.388, 23.719] as [number, number] },
    properties: {
      id: TRAVEL_IDS[0],
      pin_type: 'travel_poi' as const,
      district_id: 'BD3026',
      upazila_id: null,
      name_en: 'Lalbagh Fort',
      name_bn: 'লালবাগ কেল্লা',
      category: 'heritage_historical' as const,
      has_video: false,
      thumbnail_url: null,
      source: 'osm' as const,
      view_count: 18500,
      rating: 4.6,
    },
  },
  {
    type: 'Feature' as const,
    id: TRAVEL_IDS[1],
    geometry: { type: 'Point' as const, coordinates: [91.9798, 21.4272] as [number, number] },
    properties: {
      id: TRAVEL_IDS[1],
      pin_type: 'travel_poi' as const,
      district_id: 'BD2022',
      upazila_id: null,
      name_en: "Cox's Bazar Beach",
      name_bn: 'কক্সবাজার সমুদ্র সৈকত',
      category: 'beach_coast' as const,
      has_video: false,
      thumbnail_url: null,
      source: 'osm' as const,
      view_count: 25000,
      rating: 4.8,
    },
  },
];

function buildTravelDetail(feature: (typeof TRAVEL_FEATURES)[number]) {
  const isCox = feature.properties.district_id === 'BD2022';
  return {
    id: feature.id,
    pin_type: 'travel_poi',
    district_id: feature.properties.district_id,
    district_name_en: isCox ? "Cox's Bazar" : 'Dhaka',
    district_name_bn: isCox ? 'কক্সবাজার' : 'ঢাকা',
    upazila_id: null,
    upazila_name_en: null,
    upazila_name_bn: null,
    coordinates: feature.geometry.coordinates,
    name_en: feature.properties.name_en,
    name_bn: feature.properties.name_bn,
    category: feature.properties.category,
    best_seasons: ['winter', 'year_round'],
    description_en: 'Notable destination in Bangladesh.',
    description_bn: 'বাংলাদেশের উল্লেখযোগ্য দর্শনীয় স্থান।',
    address_en: isCox ? 'Marine Drive' : 'Old Dhaka',
    address_bn: isCox ? 'মেরিন ড্রাইভ' : 'পুরান ঢাকা',
    opening_hours: '09:00-17:00',
    entry_fee_note: 'BDT 30',
    phone: null,
    website: null,
    photos: [],
    youtube_video_ids: [],
    videos: [],
    source: 'osm',
    source_id: `way/${feature.id.slice(-4)}`,
    osm_attribution: {
      text: '© OpenStreetMap contributors',
      url: 'https://www.openstreetmap.org/copyright',
      license: 'ODbL-1.0',
    },
    rating: feature.properties.rating,
    review_count: 42,
    view_count: feature.properties.view_count,
    updated_at: '2026-12-23T12:00:00+06:00',
  };
}

const NEWS_IDS = {
  travelAlert: '30000000-0000-4000-8000-000000000001',
  civicColocated: '30000000-0000-4000-8000-000000000002',
  national: '30000000-0000-4000-8000-000000000003',
} as const;

function buildNewsFeature(
  id: string,
  date: string,
  opts: {
    category: 'transport' | 'civic';
    isTravelAlert: boolean;
    headlineEn: string;
    headlineBn: string;
    coordinates: [number, number];
    hour?: number;
  }
) {
  const hour = opts.hour ?? 14;
  return {
    type: 'Feature' as const,
    id,
    geometry: { type: 'Point' as const, coordinates: opts.coordinates },
    properties: {
      id,
      pin_type: 'news' as const,
      district_id: 'BD3026',
      upazila_id: null,
      location_precision: 'Exact' as const,
      corroboration_index: 84,
      category: opts.category,
      is_travel_alert: opts.isTravelAlert,
      event_time: `${date}T${String(hour).padStart(2, '0')}:00:00+06:00`,
      event_time_epoch: bstDateToEpoch(date, hour, 0),
      headline_en: opts.headlineEn,
      headline_bn: opts.headlineBn,
    },
  };
}

function buildNewsDetail(
  id: string,
  date: string,
  opts: {
    category: 'transport' | 'civic';
    isTravelAlert: boolean;
    precision: 'Exact' | 'National';
    headlineEn: string;
    headlineBn: string;
    coordinates: [number, number] | null;
    hour?: number;
  }
) {
  const hour = opts.hour ?? 14;
  const iso = `${date}T${String(hour).padStart(2, '0')}:00:00+06:00`;
  return {
    id,
    pin_type: 'news',
    district_id: opts.precision === 'National' ? null : 'BD3026',
    district_name_en: opts.precision === 'National' ? null : 'Dhaka',
    district_name_bn: opts.precision === 'National' ? null : 'ঢাকা',
    upazila_id: null,
    upazila_name_en: null,
    upazila_name_bn: null,
    location_precision: opts.precision,
    resolved_landmark: opts.precision === 'National' ? null : 'Motijheel',
    coordinates: opts.coordinates,
    category: opts.category,
    is_travel_alert: opts.isTravelAlert,
    event_time: iso,
    event_time_epoch: bstDateToEpoch(date, hour, 0),
    event_time_confidence: 'high',
    published_time: iso,
    headline_en: opts.headlineEn,
    headline_bn: opts.headlineBn,
    summary_en: 'Verified report summary for regression coverage.',
    summary_bn: 'রিগ্রেশন পরীক্ষার জন্য যাচাইকৃত সংবাদের সারসংক্ষেপ।',
    corroboration_index: 84,
    coverage_breakdown: {
      international_count: 0,
      national_count: 2,
      local_count: 1,
      unique_original_count: 2,
      syndicated_duplicate_count: 1,
    },
    fact_attributions: [],
    sources: [
      {
        outlet_id: 'daily-star',
        outlet_name_en: 'The Daily Star',
        outlet_name_bn: 'দ্য ডেইলি স্টার',
        outlet_scope: 'national',
        language: 'en',
        is_wire_duplicate: false,
        title: opts.headlineEn,
        url: 'https://www.thedailystar.net/example',
        published_time: iso,
      },
    ],
    portal_url: `https://news.aparajeyo.com/cluster/${id}`,
  };
}

const ALERT_IDS = {
  moderate1: '40000000-0000-4000-8000-000000000001',
  moderate2: '40000000-0000-4000-8000-000000000002',
  extreme: '40000000-0000-4000-8000-000000000003',
} as const;

const ALERT_ISSUED_ISO = '2026-12-23T10:00:00+06:00';
const ALERT_ISSUED_EPOCH = bstDateToEpoch('2026-12-23', 10, 0);

const ALERT_DETAILS = [
  {
    id: ALERT_IDS.moderate1,
    pin_type: 'alert' as const,
    source_id: 'bmd-alerts',
    external_id: 'bmd:mod-1',
    source_name_en: 'Bangladesh Meteorological Department',
    source_name_bn: 'বাংলাদেশ আবহাওয়া অধিদপ্তর',
    agency_en: 'BMD',
    agency_bn: 'বিএমডি',
    domain: 'bmd.gov.bd',
    priority_tier: 2 as const,
    alert_category: 'weather_cyclone' as const,
    severity: 'moderate' as const,
    urgency: 'expected' as const,
    certainty: 'likely' as const,
    is_high_priority: false,
    headline_en: 'Dense fog advisory for Dhaka highways',
    headline_bn: 'ঢাকার মহাসড়কে ঘন কুয়াশার সতর্কতা',
    summary_en: 'Reduced visibility expected through morning hours.',
    summary_bn: 'সকাল পর্যন্ত দৃশ্যমানতা কম থাকতে পারে।',
    instruction_en: 'Drive with caution.',
    instruction_bn: 'সাবধানে গাড়ি চালান।',
    source_url: 'https://bmd.gov.bd/fog',
    primary_district_id: 'BD3026',
    affected_district_ids: ['BD3026'],
    location_precision: 'Exact' as const,
    coordinates: DHAKA_HUB_COORDS,
    issued_at: ALERT_ISSUED_ISO,
    issued_at_epoch: ALERT_ISSUED_EPOCH,
    expires_at: null,
    is_active: true,
    updated_at: ALERT_ISSUED_ISO,
  },
  {
    id: ALERT_IDS.moderate2,
    pin_type: 'alert' as const,
    source_id: 'dmp-alerts',
    external_id: 'dmp:mod-2',
    source_name_en: 'Dhaka Metropolitan Police',
    source_name_bn: 'ঢাকা মেট্রোপলিটন পুলিশ',
    agency_en: 'DMP',
    agency_bn: 'ডিএমপি',
    domain: 'dmp.gov.bd',
    priority_tier: 2 as const,
    alert_category: 'transport' as const,
    severity: 'moderate' as const,
    urgency: 'expected' as const,
    certainty: 'observed' as const,
    is_high_priority: false,
    headline_en: 'Traffic diversion near Motijheel corridor',
    headline_bn: 'মতিঝিল এলাকায় যানবাহন ডাইভারশন',
    summary_en: 'Expect slower movement on main arterial roads.',
    summary_bn: 'প্রধান সড়কে যানজটের সম্ভাবনা।',
    instruction_en: 'Use alternate routes.',
    instruction_bn: 'বিকল্প সড়ক ব্যবহার করুন।',
    source_url: 'https://dmp.gov.bd/traffic',
    primary_district_id: 'BD3026',
    affected_district_ids: ['BD3026'],
    location_precision: 'Exact' as const,
    coordinates: DHAKA_HUB_COORDS,
    issued_at: ALERT_ISSUED_ISO,
    issued_at_epoch: ALERT_ISSUED_EPOCH,
    expires_at: null,
    is_active: true,
    updated_at: ALERT_ISSUED_ISO,
  },
  {
    id: ALERT_IDS.extreme,
    pin_type: 'alert' as const,
    source_id: 'bmd-warnings',
    external_id: 'bmd:ext-1',
    source_name_en: 'Bangladesh Meteorological Department',
    source_name_bn: 'বাংলাদেশ আবহাওয়া অধিদপ্তর',
    agency_en: 'BMD',
    agency_bn: 'বিএমডি',
    domain: 'bmd.gov.bd',
    priority_tier: 1 as const,
    alert_category: 'weather_cyclone' as const,
    severity: 'extreme' as const,
    urgency: 'immediate' as const,
    certainty: 'observed' as const,
    is_high_priority: true,
    headline_en: 'Extreme cyclone warning for Barishal coast',
    headline_bn: 'বরিশাল উপকূলে চরম ঘূর্ণিঝড়ের সতর্কতা',
    summary_en: 'Move to designated cyclone shelters immediately.',
    summary_bn: 'দ্রুত নিকটস্থ আশ্রয়কেন্দ্রে যান।',
    instruction_en: 'Stay indoors away from windows.',
    instruction_bn: 'ঘরের ভেতরে নিরাপদে থাকুন।',
    source_url: 'https://bmd.gov.bd/cyclone',
    primary_district_id: 'BD1009',
    affected_district_ids: ['BD1009'],
    location_precision: 'District-wide' as const,
    coordinates: BARISHAL_COORDS,
    issued_at: ALERT_ISSUED_ISO,
    issued_at_epoch: ALERT_ISSUED_EPOCH,
    expires_at: null,
    is_active: true,
    updated_at: ALERT_ISSUED_ISO,
  },
];

function alertDetailToFeature(a: (typeof ALERT_DETAILS)[number]) {
  return {
    type: 'Feature' as const,
    id: a.id,
    geometry: { type: 'Point' as const, coordinates: a.coordinates },
    properties: {
      id: a.id,
      pin_type: 'alert' as const,
      source_id: a.source_id,
      agency_en: a.agency_en,
      agency_bn: a.agency_bn,
      alert_category: a.alert_category,
      severity: a.severity,
      urgency: a.urgency,
      certainty: a.certainty,
      is_high_priority: a.is_high_priority,
      priority_tier: a.priority_tier,
      district_id: a.primary_district_id,
      affected_district_ids: a.affected_district_ids,
      location_precision: a.location_precision,
      issued_at: a.issued_at,
      issued_at_epoch: a.issued_at_epoch,
      expires_at: a.expires_at,
      headline_en: a.headline_en,
      headline_bn: a.headline_bn,
    },
  };
}

interface MockStats {
  foodDetailRequests: string[];
  travelDetailRequests: string[];
  newsPinRequests: Array<{ url: string; date: string | null; travelAlertsOnly: string | null }>;
  newsDetailRequests: string[];
  alertDetailRequests: string[];
}

async function fulfillJsonWithEtag(route: Route, payload: unknown, etag: string) {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: CORS_HEADERS });
    return;
  }
  const ifNoneMatch = route.request().headers()['if-none-match'];
  if (ifNoneMatch && ifNoneMatch === etag) {
    await route.fulfill({
      status: 304,
      headers: { ...CORS_HEADERS, ETag: etag },
    });
    return;
  }
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { ...CORS_HEADERS, ETag: etag },
    body: JSON.stringify(payload),
  });
}

async function setupDeterministicMocks(page: Page): Promise<MockStats> {
  const stats: MockStats = {
    foodDetailRequests: [],
    travelDetailRequests: [],
    newsPinRequests: [],
    newsDetailRequests: [],
    alertDetailRequests: [],
  };

  await prepareLegacyPage(page);

  // Skip onboarding deterministically via ab.progress.v1 and capture clipboard writes.
  const todayBst = getTodayBstDate();
  const progress = {
    version: 1,
    onboardingStatus: 'skipped',
    onboardingGoal: 'explore',
    completedStarterSteps: [],
    homeDistrictSlug: null,
    visitedDistricts: {},
    dailyQuests: {
      date: todayBst,
      exploreOutsideHome: false,
      weatherForecastChecked: false,
      spotsViewed: 0,
      reviewsToday: 0,
      livePulseAnswered: false,
      livePulseCorrect: false,
    },
    streak: {
      current: 0,
      longest: 0,
      lastActiveBstDate: null,
      freezesLeft: 2,
      lastFreezeWeek: getIsoWeekKey(todayBst),
    },
    xp: 0,
    totalReviewsSubmitted: 0,
    livePulseCorrectTotal: 0,
    soundEnabled: true,
    showExploredLayer: false,
  };

  await page.addInitScript((seed) => {
    try {
      window.localStorage.setItem('ab.lang', 'en');
      window.localStorage.setItem('ab.progress.v1', JSON.stringify(seed));
    } catch {
      // Ignore storage access errors.
    }
    const w = window as unknown as { __copiedText?: string };
    w.__copiedText = '';
    const clipboardStub = {
      writeText: async (text: string) => {
        w.__copiedText = text;
      },
      readText: async () => w.__copiedText ?? '',
    };
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: clipboardStub,
      });
    } catch {
      // Fallback if clipboard is non-configurable.
    }
  }, progress);

  // Generic OPTIONS/health/SSE handlers (port-independent).
  await page.route(/\/health(?:\?|$)/, (route) =>
    route.fulfill({ status: 200, headers: CORS_HEADERS, contentType: 'application/json', body: '{"status":"ok"}' })
  );
  await page.route(/\/api\/v1\/events\/stream(?:\?|$)/, (route) =>
    route.fulfill({ status: 204, headers: CORS_HEADERS })
  );
  await page.route(/\/api\/v1\/news\/events(?:\?|$)/, (route) =>
    fulfillJsonWithEtag(
      route,
      {
        timezone: 'Asia/Dhaka',
        generated_at: new Date().toISOString(),
        spotlight_event: null,
        other_active_events: [],
        recent_events: [],
      },
      'W/"events-empty-1"'
    )
  );

  // Food API (port-independent).
  await page.route(/\/api\/v1\/pins\/food\/([^/?]+)(?:\/([^/?]+))?(?:\?|$)/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const match = /\/api\/v1\/pins\/food\/([^/?]+)(?:\/([^/?]+))?/.exec(
      new URL(route.request().url()).pathname
    );
    const id = match?.[1] ?? '';
    const sub = match?.[2] ?? '';
    if (sub === 'reviews') {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ place_id: id, rating: null, review_count: null, total_count: 0, reviews: [] }),
      });
      return;
    }
    if (sub === 'menu') {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ place_id: id, menus: [] }),
      });
      return;
    }
    if (sub === 'view') {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ view_count: 1 }),
      });
      return;
    }
    stats.foodDetailRequests.push(id);
    if (id === MISSING_FOOD_ID) {
      await route.fulfill({
        status: 404,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'FOOD_PLACE_NOT_FOUND', message: 'Food place not found' },
        }),
      });
      return;
    }
    const found = FOOD_FEATURES.find((f) => f.id === id);
    if (!found) {
      await route.fulfill({
        status: 404,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'FOOD_PLACE_NOT_FOUND', message: 'Food place not found' },
        }),
      });
      return;
    }
    await fulfillJsonWithEtag(route, buildFoodDetail(found), `W/"food-${id}-v1"`);
  });

  // Travel API (port-independent, covers 127.0.0.1:8004 default).
  await page.route(/\/api\/v1\/pins\/travel\/([^/?]+)(?:\/([^/?]+))?(?:\?|$)/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const match = /\/api\/v1\/pins\/travel\/([^/?]+)(?:\/([^/?]+))?/.exec(
      new URL(route.request().url()).pathname
    );
    const id = match?.[1] ?? '';
    const sub = match?.[2] ?? '';
    if (sub === 'view') {
      await route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ view_count: 1 }),
      });
      return;
    }
    stats.travelDetailRequests.push(id);
    const found = TRAVEL_FEATURES.find((f) => f.id === id);
    if (!found) {
      await route.fulfill({
        status: 404,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'TRAVEL_PLACE_NOT_FOUND', message: 'Place not found' },
        }),
      });
      return;
    }
    await fulfillJsonWithEtag(route, buildTravelDetail(found), `W/"travel-${id}-v1"`);
  });

  // News detail & national clusters API.
  await page.route(/\/api\/v1\/pins\/news\/([^/?]+)(?:\?|$)/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const match = /\/api\/v1\/pins\/news\/([^/?]+)/.exec(new URL(route.request().url()).pathname);
    const id = match?.[1] ?? '';
    stats.newsDetailRequests.push(id);

    if (id === NEWS_IDS.travelAlert) {
      await fulfillJsonWithEtag(
        route,
        buildNewsDetail(id, NEWS_ARCHIVE_DATE, {
          category: 'transport',
          isTravelAlert: true,
          precision: 'Exact',
          headlineEn: 'Highway blockade disrupts Dhaka–Chattogram route',
          headlineBn: 'মহাসড়ক অবরোধে ঢাকা-চট্টগ্রাম যোগাযোগ ব্যাহত',
          coordinates: DHAKA_HUB_COORDS,
          hour: 14,
        }),
        `W/"news-${id}-v1"`
      );
      return;
    }
    if (id === NEWS_IDS.civicColocated) {
      await fulfillJsonWithEtag(
        route,
        buildNewsDetail(id, NEWS_ARCHIVE_DATE, {
          category: 'civic',
          isTravelAlert: false,
          precision: 'Exact',
          headlineEn: 'Water supply maintenance announced in Motijheel',
          headlineBn: 'মতিঝিলে পানি সরবরাহ রক্ষণাবেক্ষণ ঘোষণা',
          coordinates: DHAKA_HUB_COORDS,
          hour: 15,
        }),
        `W/"news-${id}-v1"`
      );
      return;
    }
    if (id === NEWS_IDS.national) {
      await fulfillJsonWithEtag(
        route,
        buildNewsDetail(id, NEWS_ARCHIVE_DATE, {
          category: 'civic',
          isTravelAlert: false,
          precision: 'National',
          headlineEn: 'Nationwide power grid upgrade begins',
          headlineBn: 'দেশব্যাপী বিদ্যুৎ গ্রিড উন্নয়ন কাজ শুরু',
          coordinates: null,
          hour: 11,
        }),
        `W/"news-${id}-v1"`
      );
      return;
    }
    await route.fulfill({
      status: 404,
      headers: CORS_HEADERS,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { code: 'CLUSTER_NOT_FOUND', message: 'News cluster not found' },
      }),
    });
  });

  await page.route(/\/api\/v1\/news\/clusters(?:\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    const date = url.searchParams.get('date') ?? NEWS_ARCHIVE_DATE;
    const isArchive = date === NEWS_ARCHIVE_DATE;
    const items = isArchive
      ? [
          buildNewsDetail(NEWS_IDS.national, date, {
            category: 'civic',
            isTravelAlert: false,
            precision: 'National',
            headlineEn: 'Nationwide power grid upgrade begins',
            headlineBn: 'দেশব্যাপী বিদ্যুৎ গ্রিড উন্নয়ন কাজ শুরু',
            coordinates: null,
            hour: 11,
          }),
        ]
      : [];
    await fulfillJsonWithEtag(
      route,
      {
        date,
        timezone: 'Asia/Dhaka',
        total_count: items.length,
        next_cursor: null,
        items,
      },
      `W/"clusters-${date}-v1"`
    );
  });

  // Alerts list & detail API.
  await page.route(/\/api\/v1\/alerts\/([^/?]+)(?:\?|$)/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const match = /\/api\/v1\/alerts\/([^/?]+)/.exec(new URL(route.request().url()).pathname);
    const id = match?.[1] ?? '';
    stats.alertDetailRequests.push(id);
    const found = ALERT_DETAILS.find((a) => a.id === id);
    if (!found) {
      await route.fulfill({
        status: 404,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'ALERT_NOT_FOUND', message: 'Alert not found' } }),
      });
      return;
    }
    await fulfillJsonWithEtag(route, found, `W/"alert-${id}-v1"`);
  });

  await page.route(/\/api\/v1\/alerts(?:\?|$)/, async (route) => {
    const url = new URL(route.request().url());
    const severity = url.searchParams.get('severity');
    const items = severity
      ? ALERT_DETAILS.filter((a) => a.severity === severity)
      : ALERT_DETAILS;
    await fulfillJsonWithEtag(
      route,
      { timezone: 'Asia/Dhaka', total_count: items.length, items },
      `W/"alerts-list-${severity ?? 'all'}-v1"`
    );
  });

  // Unified `/api/v1/pins?overlay=*` dispatcher (food, travel, news, alerts).
  await page.route(/\/api\/v1\/pins(?:\?|$)/, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = new URL(route.request().url());
    const overlay = url.searchParams.get('overlay');

    if (overlay === 'food') {
      const districtId = url.searchParams.get('district_id');
      const categories = url.searchParams
        .getAll('category')
        .flatMap((value) => value.split(','))
        .map((value) => value.trim())
        .filter(Boolean);
      let features = [...FOOD_FEATURES];
      if (districtId) {
        features = features.filter((f) => f.properties.district_id === districtId);
      }
      if (categories.length > 0) {
        features = features.filter((f) => categories.includes(f.properties.category));
      }
      await fulfillJsonWithEtag(
        route,
        {
          type: 'FeatureCollection',
          metadata: {
            overlay: 'food',
            district_id: districtId,
            total_count: features.length,
            truncated: false,
            dataset_version: '2026-12-23',
            attribution_text: '© OpenStreetMap contributors (ODbL-1.0)',
          },
          features,
        },
        `W/"food-pins-${districtId ?? 'all'}-${categories.join(',')}-v1"`
      );
      return;
    }

    if (overlay === 'travel') {
      const districtId = url.searchParams.get('district_id');
      let features = [...TRAVEL_FEATURES];
      if (districtId) {
        features = features.filter((f) => f.properties.district_id === districtId);
      }
      await fulfillJsonWithEtag(
        route,
        {
          type: 'FeatureCollection',
          metadata: {
            overlay: 'travel',
            district_id: districtId,
            total_count: features.length,
            truncated: false,
            dataset_version: '2026-12-23',
            attribution_text: '© OpenStreetMap contributors (ODbL-1.0)',
          },
          features,
        },
        `W/"travel-pins-${districtId ?? 'all'}-v1"`
      );
      return;
    }

    if (overlay === 'news') {
      const date = url.searchParams.get('date') ?? NEWS_ARCHIVE_DATE;
      const travelAlertsOnly = url.searchParams.get('travel_alerts_only');
      stats.newsPinRequests.push({
        url: route.request().url(),
        date,
        travelAlertsOnly,
      });

      const baseFeatures = [
        buildNewsFeature(NEWS_IDS.travelAlert, date, {
          category: 'transport',
          isTravelAlert: true,
          headlineEn: 'Highway blockade disrupts Dhaka–Chattogram route',
          headlineBn: 'মহাসড়ক অবরোধে ঢাকা-চট্টগ্রাম যোগাযোগ ব্যাহত',
          coordinates: DHAKA_HUB_COORDS,
          hour: 14,
        }),
        buildNewsFeature(NEWS_IDS.civicColocated, date, {
          category: 'civic',
          isTravelAlert: false,
          headlineEn: 'Water supply maintenance announced in Motijheel',
          headlineBn: 'মতিঝিলে পানি সরবরাহ রক্ষণাবেক্ষণ ঘোষণা',
          coordinates: DHAKA_HUB_COORDS,
          hour: 15,
        }),
      ];
      const features =
        travelAlertsOnly === 'true'
          ? baseFeatures.filter((f) => f.properties.is_travel_alert)
          : baseFeatures;
      await fulfillJsonWithEtag(
        route,
        {
          type: 'FeatureCollection',
          metadata: {
            overlay: 'news',
            date,
            timezone: 'Asia/Dhaka',
            window_default_minutes: 60,
            decay_tail_minutes: 60,
            lookback_start_epoch: bstDateToEpoch(addDaysYmd(date, -1), 22, 0),
          },
          features,
        },
        `W/"news-pins-${date}-${travelAlertsOnly ?? 'all'}-v1"`
      );
      return;
    }

    if (overlay === 'alerts') {
      const severity = url.searchParams.get('severity');
      const items = severity
        ? ALERT_DETAILS.filter((a) => a.severity === severity)
        : ALERT_DETAILS;
      const features = items.map(alertDetailToFeature);
      await fulfillJsonWithEtag(
        route,
        {
          type: 'FeatureCollection',
          metadata: {
            overlay: 'alerts',
            timezone: 'Asia/Dhaka',
            high_priority_only: false,
            total_count: features.length,
          },
          features,
        },
        `W/"alert-pins-${severity ?? 'all'}-v1"`
      );
      return;
    }

    await fulfillJsonWithEtag(
      route,
      { type: 'FeatureCollection', features: [] },
      'W/"pins-empty-v1"'
    );
  });

  return stats;
}

async function dismissOnboardingIfPresent(page: Page) {
  const skipBtn = page.getByRole('button', { name: /Skip for now/i });
  if (await skipBtn.isVisible().catch(() => false)) {
    await skipBtn.click();
  }
}

async function waitForMapReady(
  page: Page,
  { requireDistrictsHit = true }: { requireDistrictsHit?: boolean } = {}
) {
  await page.waitForFunction(
    (checkDistrictsHit) => {
      const canvas = document.querySelector('.maplibregl-canvas');
      if (!canvas) return false;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      if (!map || !map.isStyleLoaded()) return false;
      if (!map.getLayer('districts-hit') || !map.getSource('bangladesh-districts')) {
        return false;
      }
      if (!checkDistrictsHit) return true;
      const pt = map.project([90.41, 23.81]);
      return map.queryRenderedFeatures([pt.x, pt.y], { layers: ['districts-hit'] }).length > 0;
    },
    requireDistrictsHit,
    { timeout: 15_000 }
  );
  await dismissOnboardingIfPresent(page);
}

async function jumpToAndWaitForLayer(
  page: Page,
  center: [number, number],
  zoom: number,
  layerId: string
): Promise<{ x: number; y: number }> {
  await page.evaluate(
    ([c, z]) => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      map?.jumpTo({ center: c, zoom: z });
    },
    [center, zoom] as [[number, number], number]
  );

  await page.waitForFunction(
    ([c, lid]) => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      if (!map || !map.getLayer(lid)) return false;
      const pt = map.project(c);
      const bbox: [[number, number], [number, number]] = [
        [pt.x - 24, pt.y - 24],
        [pt.x + 24, pt.y + 24],
      ];
      return map.queryRenderedFeatures(bbox, { layers: [lid] }).length > 0;
    },
    [center, layerId] as [[number, number], string],
    { timeout: 20_000 }
  );

  return page.evaluate(
    ([c, lid]) => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      if (!map) throw new Error('Map handle missing');
      const rect = map.getCanvas().getBoundingClientRect();
      const pt = map.project(c);
      const bbox: [[number, number], [number, number]] = [
        [pt.x - 24, pt.y - 24],
        [pt.x + 24, pt.y + 24],
      ];
      const hit = map.queryRenderedFeatures(bbox, { layers: [lid] })[0];
      const coords =
        hit?.geometry?.type === 'Point' && Array.isArray(hit.geometry.coordinates)
          ? (hit.geometry.coordinates as [number, number])
          : c;
      const finalPt = map.project(coords);
      return { x: rect.left + finalPt.x, y: rect.top + finalPt.y };
    },
    [center, layerId] as [[number, number], string]
  );
}

async function openFoodRankedList(page: Page) {
  const list = page.getByTestId('food-ranked-list');
  if (await list.isVisible().catch(() => false)) return list;
  await page.getByTestId('food-more-toggle').click();
  await expect(page.getByTestId('food-more-popover')).toBeVisible();
  await page.getByTestId('food-more-popover').getByRole('button', { name: /List/i }).click();
  await expect(list).toBeVisible();
  return list;
}

async function openTravelRankedList(page: Page) {
  const list = page.getByTestId('travel-ranked-list');
  if (await list.isVisible().catch(() => false)) return list;
  await page.getByTestId('travel-more-toggle').click();
  await expect(page.getByTestId('travel-more-popover')).toBeVisible();
  await page.getByTestId('travel-list-toggle').click();
  await expect(list).toBeVisible();
  return list;
}

async function getVisibleLanguageToggle(page: Page) {
  return page.locator('[data-testid="language-toggle"]:visible').first();
}

test.describe('Map pin interactions regression suite', () => {
  test('LIVE-1: food and travel ranked lists receive pointer events and open place panels on click', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);

    // Food ranked list
    await page.goto('/?lens=food');
    await waitForMapReady(page);
    const foodList = await openFoodRankedList(page);
    const foodHit = await foodList.evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 80);
      return {
        pointerEvents: style.pointerEvents,
        hitsList: Boolean(topEl && (topEl === el || el.contains(topEl))),
        hitsCanvas: Boolean(topEl?.classList.contains('maplibregl-canvas')),
      };
    });
    expect(foodHit.pointerEvents).toBe('auto');
    expect(foodHit.hitsList).toBe(true);
    expect(foodHit.hitsCanvas).toBe(false);

    await foodList.locator('ol > li button').first().click();
    await expect(page.getByRole('heading', { name: /Dhaka Spot|Chattogram Mezban/i })).toBeVisible();

    // Travel ranked list
    await page.goto('/?lens=travel');
    await waitForMapReady(page);
    const travelList = await openTravelRankedList(page);
    const travelHit = await travelList.evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 80);
      return {
        pointerEvents: style.pointerEvents,
        hitsList: Boolean(topEl && (topEl === el || el.contains(topEl))),
        hitsCanvas: Boolean(topEl?.classList.contains('maplibregl-canvas')),
      };
    });
    expect(travelHit.pointerEvents).toBe('auto');
    expect(travelHit.hitsList).toBe(true);
    expect(travelHit.hitsCanvas).toBe(false);

    await travelList.locator('ol > li button').first().click();
    await expect(page.getByTestId('travel-place-panel-body')).toBeVisible();
  });

  test('LIVE-2: food-more-popover keeps cafe and fast_food checkboxes scrollable and unoccluded at 1440x900', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupDeterministicMocks(page);
    await page.goto('/?lens=food');
    await waitForMapReady(page, { requireDistrictsHit: false });

    await page.getByTestId('food-more-toggle').click();
    const popover = page.getByTestId('food-more-popover');
    await expect(popover).toBeVisible();

    const sortHeading = popover.getByText('Sort food places');
    await expect(sortHeading).toBeVisible();

    for (const testId of ['food-cat-checkbox-cafe', 'food-cat-checkbox-fast_food']) {
      const checkbox = popover.getByTestId(testId);
      await checkbox.scrollIntoViewIfNeeded();
      await expect(checkbox).toBeVisible();

      const check = await page.evaluate(
        ([tid, sortText]) => {
          const pop = document.querySelector('[data-testid="food-more-popover"]') as HTMLElement;
          const cb = pop.querySelector(`[data-testid="${tid}"]`) as HTMLElement;
          const cbRect = cb.getBoundingClientRect();
          const hit = document.elementFromPoint(
            cbRect.left + cbRect.width / 2,
            cbRect.top + cbRect.height / 2
          );
          const sortEl = Array.from(pop.querySelectorAll('span')).find(
            (el) => el.textContent?.trim() === sortText
          );
          const sortRect = sortEl?.getBoundingClientRect();
          const overlapsSort = sortRect
            ? !(
                cbRect.bottom <= sortRect.top ||
                cbRect.top >= sortRect.bottom ||
                cbRect.right <= sortRect.left ||
                cbRect.left >= sortRect.right
              )
            : false;
          const popStyle = getComputedStyle(pop);
          return {
            scrollable:
              popStyle.overflowY === 'auto' || popStyle.overflowY === 'scroll',
            hitMatches: Boolean(hit && (hit === cb || cb.contains(hit) || hit.closest('label')?.contains(cb))),
            overlapsSort,
          };
        },
        [testId, 'Sort food places'] as const
      );
      expect(check.scrollable).toBe(true);
      expect(check.hitMatches).toBe(true);
      expect(check.overlapsSort).toBe(false);
    }
  });

  test('FOOD-1: 404 FOOD_PLACE_NOT_FOUND shows Place not found heading and zero Retry buttons', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto(`/?lens=food&place=${MISSING_FOOD_ID}`);
    await waitForMapReady(page, { requireDistrictsHit: false });

    await expect(page.getByRole('heading', { name: 'Place not found' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Retry|Try again/i })).toHaveCount(0);
  });

  test('FOOD-3: fd=dhaka shows Dhaka badge in food ranked list; ?d=dhaka switched to Food shows no Dhaka badge', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);

    await page.goto('/?lens=food&fd=dhaka&v=1');
    await waitForMapReady(page);
    const scopedList = await openFoodRankedList(page);
    const scopedHeader = scopedList.locator('> div').first();
    await expect(scopedHeader).toContainText(/Dhaka|ঢাকা/);

    await page.goto('/?d=dhaka');
    await waitForMapReady(page);
    await page.getByTestId('lens-option-food').click();
    await expect(page.getByTestId('food-filter-bar')).toBeVisible();
    const unscopedList = await openFoodRankedList(page);
    const unscopedHeader = unscopedList.locator('> div').first();
    await expect(unscopedHeader).not.toContainText(/Dhaka|ঢাকা/);
  });

  test('FOOD-5: clicking Dhaka mini-orbit hub then hub label scopes FoodRankedList to N hub members', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto('/?lens=food');
    await waitForMapReady(page);

    const hubPt = await jumpToAndWaitForLayer(
      page,
      DHAKA_HUB_COORDS,
      13,
      'food-pois-mini-orbit-center'
    );
    await page.mouse.click(hubPt.x, hubPt.y);

    await expect(page.getByTestId('pin-bloom-active')).toBeVisible();
    const hubLabel = page.getByTestId('pin-bloom-hub-label');
    await expect(hubLabel).toBeVisible();
    await hubLabel.click();

    const list = page.getByTestId('food-ranked-list');
    await expect(list).toBeVisible();
    await expect(list.locator('ol > li')).toHaveCount(7);
  });

  test('TRAVEL-1: toggling EN/BN after panning keeps camera center unchanged and skips extra detail fetch', async ({
    page,
  }) => {
    const stats = await setupDeterministicMocks(page);
    const travelId = TRAVEL_IDS[0];
    await page.goto(`/?lens=travel&place=${travelId}`);
    await waitForMapReady(page);
    await expect(page.getByTestId('travel-place-panel-body')).toBeVisible();

    const targetCenter: [number, number] = [89.5, 24.5];
    await page.evaluate((center) => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      map?.jumpTo({ center, zoom: 11 });
    }, targetCenter);
    await page.waitForTimeout(250);

    const beforeCenter = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      return map?.getCenter() ?? { lng: 0, lat: 0 };
    });
    const detailCountBefore = stats.travelDetailRequests.length;

    await (await getVisibleLanguageToggle(page)).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await page.waitForTimeout(500);

    const afterCenter = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      return map?.getCenter() ?? { lng: 0, lat: 0 };
    });

    expect(stats.travelDetailRequests.length).toBe(detailCountBefore);
    expect(Math.abs(afterCenter.lng - beforeCenter.lng)).toBeLessThan(0.001);
    expect(Math.abs(afterCenter.lat - beforeCenter.lat)).toBeLessThan(0.001);
  });

  test('TRAVEL-7: switching from archived News date to Travel resets travel_alerts_only fetch to today BST date', async ({
    page,
  }) => {
    const stats = await setupDeterministicMocks(page);
    const todayBst = getTodayBstDate();

    await page.goto(`/?lens=news&date=${NEWS_ARCHIVE_DATE}&alertsStatus=live`);
    await waitForMapReady(page);
    await expect
      .poll(() => stats.newsPinRequests.some((r) => r.date === NEWS_ARCHIVE_DATE))
      .toBe(true);

    stats.newsPinRequests.length = 0;

    await page.getByTestId('lens-option-travel').click();
    await expect(page.getByTestId('travel-news-alerts-toggle')).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    await expect
      .poll(() =>
        stats.newsPinRequests.find((r) => r.travelAlertsOnly === 'true')
      )
      .toMatchObject({
        date: todayBst,
        travelAlertsOnly: 'true',
      });
  });

  test('NEWS-1 / CORE-2: reloading ?lens=travel&story=<id>&date=2026-12-23 keeps Travel lens active and hides NewsTimeBar', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto(
      `/?lens=travel&story=${NEWS_IDS.travelAlert}&date=${NEWS_ARCHIVE_DATE}&alertsStatus=live`
    );
    await waitForMapReady(page);

    await expect(page.getByTestId('lens-option-travel')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('slider', { name: /24h BST time scrubber/i })).toHaveCount(0);
    await expect(page.getByLabel(/News date \(BST\)/i)).toHaveCount(0);

    await page.reload();
    await waitForMapReady(page);

    await expect(page.getByTestId('lens-option-travel')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('slider', { name: /24h BST time scrubber/i })).toHaveCount(0);
    await expect(page.getByLabel(/News date \(BST\)/i)).toHaveCount(0);
  });

  test('NEWS-4: invalid ?story=missing-id strips story param; copy link from Travel alert story emits lens=travel&story=<id>', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);

    await page.goto('/?lens=news&story=missing-id&alertsStatus=live');
    await waitForMapReady(page);
    await expect
      .poll(() => new URL(page.url()).searchParams.has('story'))
      .toBe(false);

    await page.goto(`/?lens=travel&story=${NEWS_IDS.travelAlert}&alertsStatus=live`);
    await waitForMapReady(page);
    const shareBtn = page.getByRole('button', { name: /Copy share link/i });
    await expect(shareBtn).toBeVisible();
    await shareBtn.click();

    const copied = await page.evaluate(
      () => (window as unknown as { __copiedText?: string }).__copiedText ?? ''
    );
    const copiedUrl = new URL(copied);
    expect(copiedUrl.searchParams.get('lens')).toBe('travel');
    expect(copiedUrl.searchParams.get('story')).toBe(NEWS_IDS.travelAlert);
  });

  test('NEWS-6: excluding an open story via category filter closes drawer and clears ?story=', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto(
      `/?lens=news&date=${NEWS_ARCHIVE_DATE}&story=${NEWS_IDS.travelAlert}&alertsStatus=live`
    );
    await waitForMapReady(page);

    const drawer = page.getByRole('complementary', { name: /News cluster details/i });
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`story=${NEWS_IDS.travelAlert}`));

    await page.getByRole('button', { name: 'Topics' }).click();
    await page.getByRole('button', { name: 'Crime' }).click();

    await expect(drawer).toHaveCount(0);
    await expect
      .poll(() => new URL(page.url()).searchParams.has('story'))
      .toBe(false);
  });

  test('NEWS-11: dispatching change with tomorrow BST date leaves URL date unchanged and skips tomorrow fetch', async ({
    page,
  }) => {
    const stats = await setupDeterministicMocks(page);
    const todayBst = getTodayBstDate();
    const tomorrowBst = addDaysYmd(todayBst, 1);

    await page.goto(`/?lens=news&date=${NEWS_ARCHIVE_DATE}&alertsStatus=live`);
    await waitForMapReady(page);

    stats.newsPinRequests.length = 0;

    await page.evaluate((nextDate) => {
      const input = document.querySelector(
        'input[type="date"][aria-label="News date (BST)"]'
      ) as HTMLInputElement | null;
      if (!input) throw new Error('News date input not found');
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(input, nextDate);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, tomorrowBst);

    await page.waitForTimeout(400);
    expect(new URL(page.url()).searchParams.get('date')).toBe(NEWS_ARCHIVE_DATE);
    expect(stats.newsPinRequests.some((r) => r.date === tomorrowBst)).toBe(false);
  });

  test('ALERT-2 / CORE-1: Escape closes alert drawer first while preserving pin-bloom-active, then closes bloom on second Escape', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto('/?overlay=alerts&alertsStatus=live');
    await waitForMapReady(page);

    const stackPt = await jumpToAndWaitForLayer(
      page,
      DHAKA_HUB_COORDS,
      13,
      'alert-pins-street-stack'
    );
    await page.mouse.click(stackPt.x, stackPt.y);

    const bloom = page.getByTestId('pin-bloom-active');
    await expect(bloom).toBeVisible();
    await bloom.getByTestId('pin-bloom-item-btn').first().click();

    const drawer = page.getByTestId('alert-detail-drawer');
    await expect(drawer).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(bloom).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(bloom).toHaveCount(0);
  });

  test('ALERT-3: copying alert link emits ?alert=<id> and navigating to it reopens AlertDetailDrawer', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto(`/?overlay=alerts&alert=${ALERT_IDS.moderate1}&alertsStatus=live`);
    await waitForMapReady(page);

    const drawer = page.getByTestId('alert-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Dense fog advisory for Dhaka highways');

    await drawer.getByRole('button', { name: /Copy alert link/i }).click();
    const copied = await page.evaluate(
      () => (window as unknown as { __copiedText?: string }).__copiedText ?? ''
    );
    const copiedUrl = new URL(copied);
    expect(copiedUrl.searchParams.get('alert')).toBe(ALERT_IDS.moderate1);

    copiedUrl.searchParams.set('alertsStatus', 'live');
    await page.goto(`${copiedUrl.pathname}${copiedUrl.search}`);
    await waitForMapReady(page);
    await expect(page.getByTestId('alert-detail-drawer')).toBeVisible();
    await expect(page.getByTestId('alert-detail-drawer')).toContainText(
      'Dense fog advisory for Dhaka highways'
    );
  });

  test('ALERT-4: opening a Moderate alert then clicking the Extreme chip closes AlertDetailDrawer', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto(`/?overlay=alerts&alert=${ALERT_IDS.moderate1}&alertsStatus=live`);
    await waitForMapReady(page);

    const drawer = page.getByTestId('alert-detail-drawer');
    await expect(drawer).toBeVisible();

    await page.getByTestId('alerts-more-toggle').click();
    await page.getByTestId('alerts-sev-chip-extreme').click();

    await expect(drawer).toHaveCount(0);
  });

  test('ALERT-6: toggling EN/BN after panning keeps camera center unchanged and skips extra /alerts/:id fetch', async ({
    page,
  }) => {
    const stats = await setupDeterministicMocks(page);
    await page.goto(`/?overlay=alerts&alert=${ALERT_IDS.moderate1}&alertsStatus=live`);
    await waitForMapReady(page);

    const drawer = page.getByTestId('alert-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Dense fog advisory for Dhaka highways');

    const targetCenter: [number, number] = [89.4, 24.4];
    await page.evaluate((center) => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      map?.jumpTo({ center, zoom: 11 });
    }, targetCenter);
    await page.waitForTimeout(250);

    const beforeCenter = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      return map?.getCenter() ?? { lng: 0, lat: 0 };
    });
    const detailCountBefore = stats.alertDetailRequests.length;

    await (await getVisibleLanguageToggle(page)).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await page.waitForTimeout(500);

    const afterCenter = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      return map?.getCenter() ?? { lng: 0, lat: 0 };
    });

    expect(stats.alertDetailRequests.length).toBe(detailCountBefore);
    expect(Math.abs(afterCenter.lng - beforeCenter.lng)).toBeLessThan(0.001);
    expect(Math.abs(afterCenter.lat - beforeCenter.lat)).toBeLessThan(0.001);
  });

  test('CORE-3: clicking a district on /?overlay=alerts keeps overlay=alerts and d=<slug>, and reload preserves Alerts overlay', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto('/?overlay=alerts&alertsStatus=live');
    await waitForMapReady(page);

    // Click inside Sylhet polygon where there are no alert pins in the fixture.
    const pt = await page.evaluate(() => {
      const map = (window as unknown as { __aparajeyo_map?: TestMapHandle })
        .__aparajeyo_map;
      if (!map) throw new Error('Map handle missing');
      const rect = map.getCanvas().getBoundingClientRect();
      const proj = map.project([91.87, 24.89]);
      return { x: rect.left + proj.x, y: rect.top + proj.y };
    });
    await page.mouse.click(pt.x, pt.y);

    await expect(page.getByTestId('district-drawer')).toContainText(/Sylhet|সিলেট/);
    await expect
      .poll(() => {
        const params = new URL(page.url()).searchParams;
        return {
          overlay: params.get('overlay'),
          d: params.get('d'),
        };
      })
      .toEqual({ overlay: 'alerts', d: 'sylhet' });

    await page.reload();
    await waitForMapReady(page);

    await expect(page.getByTestId('alerts-filter-bar')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('overlay')).toBe('alerts');
  });

  test('CORE-6: hovering inactive lens-option-news and moving off keeps pin-bloom-active visible', async ({
    page,
  }) => {
    await setupDeterministicMocks(page);
    await page.goto('/?lens=food');
    await waitForMapReady(page);

    const hubPt = await jumpToAndWaitForLayer(
      page,
      DHAKA_HUB_COORDS,
      13,
      'food-pois-mini-orbit-center'
    );
    await page.mouse.click(hubPt.x, hubPt.y);

    const bloom = page.getByTestId('pin-bloom-active');
    await expect(bloom).toBeVisible();

    const newsBtn = page.getByTestId('lens-option-news');
    await expect(newsBtn).toHaveAttribute('aria-checked', 'false');
    await newsBtn.hover();
    await page.waitForTimeout(200);
    await page.mouse.move(720, 450);
    await page.waitForTimeout(200);

    await expect(bloom).toBeVisible();
  });
});
