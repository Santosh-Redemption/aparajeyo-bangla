import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_CATEGORIES,
  ALERT_OVERLAY_SPEC,
  ALERT_SEVERITIES,
  DEFAULT_NEWS_PORTAL_BASE_URL,
  NEWS_CATEGORIES,
  NewsApiError,
  createNewsService,
  dispatchNewsStreamEvent,
  getAlertsDeepLink,
  getNewsApiBaseUrl,
  getNewsDeepLink,
  getNewsPortalBaseUrl,
  getPortalAlertsUrl,
  getPortalClusterUrl,
  isAlertsUnsupportedError,
  type AlertDetail,
  type AlertExpiredPayload,
  type AlertListResponse,
  type AlertOverlayFeatureCollection,
  type AlertUpsertedPayload,
  type ClusterRemovedPayload,
  type NewsPinDetail,
  type NewsPinFeature,
} from '../../src/features/news';
import {
  buildNewsPinShareUrl,
  formatCompactOutletCount,
  formatCoverageSummary,
  getEventTimeConfidenceMeta,
  normalizeCorroborationScore,
  shouldFlyToNewsDetailCoords,
  stripStoryQueryParams,
} from '../../src/components/drawer/NewsPinDrawer';

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers,
  });
}

function makeAlertDetail(overrides: Partial<AlertDetail> = {}): AlertDetail {
  return {
    id: 'a1b2c3d4-0001-4000-8000-000000000001',
    pin_type: 'alert',
    source_id: 'bmd-cap',
    external_id: 'bmd-cap-20261208-001',
    source_name_en: 'BMD Common Alerting Protocol (CAP)',
    source_name_bn: 'বিএমডি ক্যাপ',
    agency_en: 'Bangladesh Meteorological Department',
    agency_bn: 'বাংলাদেশ আবহাওয়া অধিদপ্তর',
    domain: 'bmd.gov.bd',
    priority_tier: 1,
    alert_category: 'weather_cyclone',
    severity: 'severe',
    urgency: 'immediate',
    certainty: 'observed',
    is_high_priority: true,
    headline_en: 'Local Cautionary Signal No. 3 hoisted',
    headline_bn: '৩ নম্বর স্থানীয় সতর্ক সংকেত',
    summary_en: 'Squally weather expected over coastal ports.',
    summary_bn: 'উপকূলীয় এলাকায় ঝোড়ো হাওয়া বয়ে যেতে পারে।',
    instruction_en: 'Fishing boats advised to stay close to coast.',
    instruction_bn: 'নৌকাগুলোকে উপকূলের কাছাকাছি থাকতে বলা হয়েছে।',
    source_url: 'https://bmd.gov.bd/cap/alert-1.xml',
    primary_district_id: 'BD2022',
    affected_district_ids: ['BD2022', 'BD2015'],
    location_precision: 'District-wide',
    coordinates: [91.973817, 21.443158],
    issued_at: '2026-12-08T10:00:00+06:00',
    issued_at_epoch: 1796702400,
    expires_at: '2026-12-09T10:00:00+06:00',
    is_active: true,
    updated_at: '2026-12-08T10:05:00+06:00',
    ...overrides,
  };
}

function makeAlertOverlay(
  overrides: Partial<AlertOverlayFeatureCollection> = {}
): AlertOverlayFeatureCollection {
  return {
    type: 'FeatureCollection',
    metadata: {
      overlay: 'alerts',
      timezone: 'Asia/Dhaka',
      high_priority_only: true,
      total_count: 1,
    },
    features: [
      {
        type: 'Feature',
        id: 'a1b2c3d4-0001-4000-8000-000000000001',
        geometry: { type: 'Point', coordinates: [91.973817, 21.443158] },
        properties: {
          id: 'a1b2c3d4-0001-4000-8000-000000000001',
          pin_type: 'alert',
          source_id: 'bmd-cap',
          agency_en: 'Bangladesh Meteorological Department',
          agency_bn: 'বাংলাদেশ আবহাওয়া অধিদপ্তর',
          alert_category: 'weather_cyclone',
          severity: 'severe',
          urgency: 'immediate',
          certainty: 'observed',
          is_high_priority: true,
          priority_tier: 1,
          district_id: 'BD2022',
          affected_district_ids: ['BD2022', 'BD2015'],
          location_precision: 'District-wide',
          issued_at: '2026-12-08T10:00:00+06:00',
          issued_at_epoch: 1796702400,
          expires_at: '2026-12-09T10:00:00+06:00',
          headline_en: 'Local Cautionary Signal No. 3 hoisted',
          headline_bn: '৩ নম্বর স্থানীয় সতর্ক সংকেত',
        },
      },
    ],
    ...overrides,
  };
}

describe('Contract v2.2/v2.3 constants & environment URL helpers', () => {
  it('exposes closed v2.3 enums and overlay specs', () => {
    assert.equal(NEWS_CATEGORIES.length, 9);
    assert.equal(ALERT_CATEGORIES.length, 12);
    assert.ok(ALERT_CATEGORIES.includes('unrest'));
    assert.ok(ALERT_CATEGORIES.includes('law_enforcement'));
    assert.deepEqual(ALERT_SEVERITIES, ['extreme', 'severe', 'moderate', 'minor']);
    assert.equal(ALERT_OVERLAY_SPEC.pin_type, 'alert');
    assert.equal(ALERT_OVERLAY_SPEC.promote_id, 'id');

    assert.equal(
      getNewsDeepLink('pin-1', { date: '2026-12-08', timeMinute: 90, districtId: 'BD3026' }),
      '/?overlay=news&date=2026-12-08&time=01%3A30&district=BD3026&pin=pin-1'
    );
    assert.equal(getAlertsDeepLink(), '/?overlay=alerts');
    assert.equal(getAlertsDeepLink({ districtId: 'BD3026' }), '/?overlay=alerts&district=BD3026');
  });

  it('resolves NEXT_PUBLIC_NEWS_API_BASE_URL and NEXT_PUBLIC_NEWS_PORTAL_BASE_URL cleanly', () => {
    const prevApi = process.env.NEXT_PUBLIC_NEWS_API_BASE_URL;
    const prevPortal = process.env.NEXT_PUBLIC_NEWS_PORTAL_BASE_URL;

    try {
      delete process.env.NEXT_PUBLIC_NEWS_API_BASE_URL;
      delete process.env.NEXT_PUBLIC_NEWS_PORTAL_BASE_URL;
      assert.equal(getNewsApiBaseUrl(), null);
      assert.equal(getNewsPortalBaseUrl(), DEFAULT_NEWS_PORTAL_BASE_URL);
      assert.equal(getPortalAlertsUrl(), `${DEFAULT_NEWS_PORTAL_BASE_URL}/alerts`);
      assert.equal(
        getPortalClusterUrl('abc-123'),
        `${DEFAULT_NEWS_PORTAL_BASE_URL}/cluster/abc-123`
      );

      process.env.NEXT_PUBLIC_NEWS_API_BASE_URL = 'https://news-api.example.com///';
      process.env.NEXT_PUBLIC_NEWS_PORTAL_BASE_URL = 'https://portal.example.com/';
      assert.equal(getNewsApiBaseUrl(), 'https://news-api.example.com');
      assert.equal(getNewsPortalBaseUrl(), 'https://portal.example.com');
      assert.equal(getPortalAlertsUrl(), 'https://portal.example.com/alerts');
      assert.equal(getPortalClusterUrl('id/1'), 'https://portal.example.com/cluster/id%2F1');
    } finally {
      if (prevApi === undefined) delete process.env.NEXT_PUBLIC_NEWS_API_BASE_URL;
      else process.env.NEXT_PUBLIC_NEWS_API_BASE_URL = prevApi;
      if (prevPortal === undefined) delete process.env.NEXT_PUBLIC_NEWS_PORTAL_BASE_URL;
      else process.env.NEXT_PUBLIC_NEWS_PORTAL_BASE_URL = prevPortal;
    }
  });
});

describe('Contract v2.2 News & Alerts HTTP service (ETag/304, stale fallback, errors)', () => {
  it('getAlertsOverlay sends query params, revalidates ETag/304, and serves stale on 500', async () => {
    const requests: Array<{ url: string; ifNoneMatch: string | null }> = [];
    const staleEvents: Array<{ url: string; code: string }> = [];
    const payload = makeAlertOverlay();

    let call = 0;
    const svc = createNewsService({
      baseUrl: 'https://api.example.com/',
      onStale: ({ url, error }) => staleEvents.push({ url, code: String(error.code) }),
      fetch: async (req) => {
        call += 1;
        requests.push({ url: req.url, ifNoneMatch: req.headers.get('If-None-Match') });
        if (call === 1) {
          return jsonResponse(payload, { headers: { ETag: '"alerts-v1"' } });
        }
        if (call === 2) {
          return new Response(null, { status: 304 });
        }
        return jsonResponse(
          { error: { code: 'INTERNAL_ERROR', message: 'Upstream busy' } },
          { status: 503 }
        );
      },
    });

    const first = await svc.getAlertsOverlay({
      highPriorityOnly: false,
      districtId: 'BD2022',
      category: 'weather_cyclone',
      severity: 'severe',
    });
    assert.equal(first.features.length, 1);
    assert.equal(
      requests[0].url,
      'https://api.example.com/api/v1/pins?overlay=alerts&mode=day_slice&high_priority_only=false&district_id=BD2022&category=weather_cyclone&severity=severe'
    );
    assert.equal(requests[0].ifNoneMatch, null);

    // Second call sends If-None-Match and resolves 304 from cache
    const second = await svc.getAlertsOverlay({
      highPriorityOnly: false,
      districtId: 'BD2022',
      category: 'weather_cyclone',
      severity: 'severe',
    });
    assert.equal(requests[1].ifNoneMatch, '"alerts-v1"');
    assert.equal(second.features[0].id, payload.features[0].id);

    // Third call hits 503 and returns stale cached payload + fires onStale
    const third = await svc.getAlertsOverlay({
      highPriorityOnly: false,
      districtId: 'BD2022',
      category: 'weather_cyclone',
      severity: 'severe',
    });
    assert.equal(third.features.length, 1);
    assert.equal(staleEvents.length, 1);
  });

  it('getAlertsOverlay surfaces 400/404 cleanly via NewsApiError & isAlertsUnsupportedError', async () => {
    const svc = createNewsService({
      baseUrl: 'https://api.example.com',
      fetch: async () =>
        jsonResponse(
          {
            error: {
              code: 'INVALID_PARAMETER',
              message: "Unsupported overlay 'alerts'. Expected 'news'.",
            },
          },
          { status: 400 }
        ),
    });

    let caught: unknown;
    try {
      await svc.getAlertsOverlay();
    } catch (err) {
      caught = err;
    }
    assert.ok(caught instanceof NewsApiError);
    assert.equal(caught.status, 400);
    assert.equal(caught.code, 'INVALID_PARAMETER');
    assert.equal(isAlertsUnsupportedError(caught), true);
  });

  it('getAlertsList calls /api/v1/alerts with filters and handles 404 gracefully', async () => {
    const listResp: AlertListResponse = {
      timezone: 'Asia/Dhaka',
      total_count: 1,
      items: [makeAlertDetail({ primary_district_id: null, location_precision: 'National', coordinates: null })],
    };

    let seenUrl = '';
    const svc = createNewsService({
      baseUrl: 'https://api.example.com',
      fetch: async (req) => {
        seenUrl = req.url;
        if (seenUrl.includes('district_id=404')) {
          return new Response('Not Found', { status: 404 });
        }
        return jsonResponse(listResp, { headers: { ETag: '"list-1"' } });
      },
    });

    const ok = await svc.getAlertsList({ highPriorityOnly: true, limit: 25 });
    assert.equal(
      seenUrl,
      'https://api.example.com/api/v1/alerts?high_priority_only=true&limit=25'
    );
    assert.equal(ok.total_count, 1);
    assert.equal(ok.items[0].location_precision, 'National');

    await assert.rejects(
      () => svc.getAlertsList({ districtId: '404' }),
      (err: unknown) =>
        err instanceof NewsApiError &&
        err.status === 404 &&
        isAlertsUnsupportedError(err)
    );
  });

  it('getAlertDetail supports ETag/304, ALERT_NOT_FOUND, and INVALID_ID', async () => {
    const detail = makeAlertDetail();
    let hits = 0;

    const svc = createNewsService({
      baseUrl: 'https://api.example.com',
      fetch: async (req) => {
        if (req.url.endsWith('/bad-uuid')) {
          return jsonResponse(
            { error: { code: 'INVALID_ID', message: 'Invalid alert UUID.' } },
            { status: 400 }
          );
        }
        if (req.url.endsWith('/missing-id')) {
          return jsonResponse(
            { error: { code: 'ALERT_NOT_FOUND', message: 'Alert not found.' } },
            { status: 404 }
          );
        }
        hits += 1;
        if (hits === 1) {
          return jsonResponse(detail, { headers: { ETag: '"detail-1"' } });
        }
        assert.equal(req.headers.get('If-None-Match'), '"detail-1"');
        return new Response(null, { status: 304 });
      },
    });

    const first = await svc.getAlertDetail(detail.id);
    assert.equal(first.id, detail.id);
    const second = await svc.getAlertDetail(detail.id);
    assert.equal(second.headline_en, detail.headline_en);

    await assert.rejects(
      () => svc.getAlertDetail('bad-uuid'),
      (err: unknown) => err instanceof NewsApiError && err.status === 400 && err.code === 'INVALID_ID'
    );
    await assert.rejects(
      () => svc.getAlertDetail('missing-id'),
      (err: unknown) =>
        err instanceof NewsApiError && err.status === 404 && err.code === 'ALERT_NOT_FOUND'
    );
  });
});

describe('Contract v2.2 SSE stream parsing & connectStream channels', () => {
  it('dispatches all 5 v2.2 SSE events and ignores malformed payloads', () => {
    const received: string[] = [];
    const callbacks = {
      onUpserted: (f: NewsPinFeature) => received.push(`upserted:${f.id}`),
      onNationalUpserted: (d: NewsPinDetail) => received.push(`national:${d.id}`),
      onRemoved: (r: ClusterRemovedPayload) => received.push(`removed:${r.id}:${r.merged_into_id}`),
      onAlertUpserted: (a: AlertUpsertedPayload) => received.push(`alert_upserted:${a.id}`),
      onAlertExpired: (e: AlertExpiredPayload) => received.push(`alert_expired:${e.id}`),
    };

    assert.equal(
      dispatchNewsStreamEvent(
        'cluster_upserted',
        JSON.stringify({ type: 'Feature', id: 'c1', geometry: { type: 'Point', coordinates: [90.4, 23.8] }, properties: {} }),
        callbacks
      ),
      true
    );
    assert.equal(
      dispatchNewsStreamEvent(
        'national_cluster_upserted',
        JSON.stringify({ id: 'n1' }),
        callbacks
      ),
      true
    );
    assert.equal(
      dispatchNewsStreamEvent(
        'cluster_removed',
        JSON.stringify({ id: 'c2', merged_into_id: 'c1', date: '2026-12-08' }),
        callbacks
      ),
      true
    );
    assert.equal(
      dispatchNewsStreamEvent(
        'alert_upserted',
        JSON.stringify({ id: 'a1', source_id: 'bmd-cap' }),
        callbacks
      ),
      true
    );
    assert.equal(
      dispatchNewsStreamEvent(
        'alert_expired',
        JSON.stringify({ id: 'a2', source_id: 'bmd-cap' }),
        callbacks
      ),
      true
    );

    assert.equal(dispatchNewsStreamEvent('alert_upserted', '{bad json', callbacks), false);
    assert.equal(dispatchNewsStreamEvent('unknown_event', '{"id":"x"}', callbacks), false);

    assert.deepEqual(received, [
      'upserted:c1',
      'national:n1',
      'removed:c2:c1',
      'alert_upserted:a1',
      'alert_expired:a2',
    ]);
  });

  it('connectStream subscribes to alerts:high / alerts:all / news:breaking and cleans up listeners', () => {
    const prevWindow = globalThis.window;
    const prevEventSource = globalThis.EventSource;
    let lastUrl = '';
    let closed = false;
    const listeners = new Map<string, Set<EventListener>>();

    class MockEventSource {
      constructor(url: string) {
        lastUrl = url;
      }
      addEventListener(type: string, fn: EventListener) {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        set.add(fn);
      }
      removeEventListener(type: string, fn: EventListener) {
        listeners.get(type)?.delete(fn);
      }
      close() {
        closed = true;
      }
    }

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {},
    });
    Object.defineProperty(globalThis, 'EventSource', {
      configurable: true,
      writable: true,
      value: MockEventSource,
    });

    try {
      const svc = createNewsService({ baseUrl: 'https://api.example.com' });
      const statuses: boolean[] = [];
      const upsertedAlerts: string[] = [];
      const expiredAlerts: string[] = [];

      const stop = svc.connectStream({
        channels: ['news:breaking', 'alerts:high', 'alerts:all'],
        onStatusChange: (c) => statuses.push(c),
        onAlertUpserted: (p) => upsertedAlerts.push(p.id),
        onAlertExpired: (p) => expiredAlerts.push(p.id),
      });

      assert.equal(
        lastUrl,
        'https://api.example.com/api/v1/events/stream?channels=news%3Abreaking%2Calerts%3Ahigh%2Calerts%3Aall'
      );

      for (const fn of listeners.get('open') ?? []) fn(new Event('open'));
      for (const fn of listeners.get('alert_upserted') ?? []) {
        fn({ data: JSON.stringify({ id: 'a-live-1' }) } as MessageEvent);
      }
      for (const fn of listeners.get('alert_expired') ?? []) {
        fn({ data: JSON.stringify({ id: 'a-live-2' }) } as MessageEvent);
      }

      assert.deepEqual(statuses, [true]);
      assert.deepEqual(upsertedAlerts, ['a-live-1']);
      assert.deepEqual(expiredAlerts, ['a-live-2']);

      stop();
      assert.equal(closed, true);
      assert.deepEqual(statuses, [true, false]);
      assert.equal(listeners.get('alert_upserted')?.size ?? 0, 0);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: prevWindow,
      });
      Object.defineProperty(globalThis, 'EventSource', {
        configurable: true,
        writable: true,
        value: prevEventSource,
      });
    }
  });
});

describe('NewsPinDrawer URL and fly-to helpers', () => {
  it('stripStoryQueryParams removes story and pin while preserving other params', () => {
    assert.equal(
      stripStoryQueryParams(
        'https://example.com/?lens=news&date=2026-12-23&story=s-1&pin=p-1'
      ),
      '/?lens=news&date=2026-12-23'
    );
    assert.equal(
      stripStoryQueryParams('https://example.com/?story=s-1'),
      '/'
    );
    assert.equal(
      stripStoryQueryParams('https://example.com/?lens=news&date=2026-12-23'),
      null
    );
  });

  it('buildNewsPinShareUrl emits canonical lens, story, district slug, and omits null time', () => {
    assert.equal(
      buildNewsPinShareUrl('https://example.com', {
        pinId: 'story-42',
        lens: 'travel',
        date: '2026-12-23',
        timeMinute: null,
        districtId: 'BD3026',
      }),
      'https://example.com/?lens=travel&story=story-42&d=dhaka&date=2026-12-23'
    );
    assert.equal(
      buildNewsPinShareUrl('https://example.com/', {
        pinId: 'story-99',
        lens: 'news',
        date: '2026-12-23',
        timeMinute: 90,
        districtId: null,
      }),
      'https://example.com/?lens=news&story=story-99&date=2026-12-23&time=01%3A30'
    );
  });

  it('shouldFlyToNewsDetailCoords rejects National stories and null coordinates', () => {
    assert.equal(
      shouldFlyToNewsDetailCoords({
        location_precision: 'National',
        coordinates: [90.41, 23.81],
      }),
      false
    );
    assert.equal(
      shouldFlyToNewsDetailCoords({
        location_precision: 'Exact',
        coordinates: null,
      }),
      false
    );
    assert.equal(
      shouldFlyToNewsDetailCoords({
        location_precision: 'Exact',
        coordinates: [90.41, 23.81],
      }),
      true
    );
    assert.equal(
      shouldFlyToNewsDetailCoords({
        location_precision: 'District-wide',
        coordinates: [91.97, 21.44],
      }),
      true
    );
  });

  it('formatCompactOutletCount deduplicates outlets and formats en/bn counts', () => {
    const one = [{ outlet_id: 'dhaka-post' }];
    const deduped = [
      { outlet_id: 'prothom-alo' },
      { outlet_id: 'daily-star' },
      { outlet_id: 'prothom-alo' },
    ];
    assert.equal(formatCompactOutletCount(one, 'en'), '1 outlet');
    assert.equal(formatCompactOutletCount(deduped, 'en'), '2 outlets');
    assert.equal(formatCompactOutletCount(one, 'bn'), '১ সূত্র');
    assert.equal(formatCompactOutletCount(deduped, 'bn'), '২ সূত্র');
  });

  it('formatCoverageSummary formats single-scope, multi-scope with wire duplicates, and bn digits', () => {
    assert.equal(
      formatCoverageSummary(
        {
          international_count: 0,
          national_count: 1,
          local_count: 0,
          unique_original_count: 1,
          syndicated_duplicate_count: 0,
        },
        'en'
      ),
      'National: 1 · 1 original'
    );
    assert.equal(
      formatCoverageSummary(
        {
          international_count: 1,
          national_count: 3,
          local_count: 2,
          unique_original_count: 5,
          syndicated_duplicate_count: 1,
        },
        'en'
      ),
      'Intl: 1 · National: 3 · Local: 2 · 5 original · +1 syndicated'
    );
    assert.equal(
      formatCoverageSummary(
        {
          international_count: 0,
          national_count: 2,
          local_count: 1,
          unique_original_count: 3,
          syndicated_duplicate_count: 1,
        },
        'bn'
      ),
      'জাতীয়: ২ · স্থানীয়: ১ · ৩ মূল · +১ সিন্ডিকেটেড'
    );
  });

  it('getEventTimeConfidenceMeta flags medium and fallback as uncertain with bilingual labels', () => {
    const highEn = getEventTimeConfidenceMeta('high', 'en');
    const medEn = getEventTimeConfidenceMeta('medium', 'en');
    const fbEn = getEventTimeConfidenceMeta('fallback', 'en');
    const fbBn = getEventTimeConfidenceMeta('fallback', 'bn');

    assert.equal(highEn.isUncertain, false);
    assert.equal(highEn.label, 'High');
    assert.equal(medEn.isUncertain, true);
    assert.equal(medEn.label, 'Medium');
    assert.equal(fbEn.isUncertain, true);
    assert.equal(fbEn.label, 'Fallback');
    assert.equal(fbBn.isUncertain, true);
    assert.equal(fbBn.label, 'আনুমানিক');
  });

  it('normalizeCorroborationScore rounds, clamps, and guards non-finite values', () => {
    assert.equal(normalizeCorroborationScore(49.6), 50);
    assert.equal(normalizeCorroborationScore(69.5), 70);
    assert.equal(normalizeCorroborationScore(84.5), 85);
    assert.equal(normalizeCorroborationScore(-12), 0);
    assert.equal(normalizeCorroborationScore(130), 100);
    assert.equal(normalizeCorroborationScore(Number.NaN), 0);
  });
});
