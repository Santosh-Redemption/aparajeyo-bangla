import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA_STATUS,
  canAlertsEscalate,
  getDataStatus,
} from '../../src/config/dataStatus';
import {
  DEFAULT_ALERT_FILTERS,
  NATIONAL_ALERT_ANCHOR,
  SEVERITY_GLYPH,
  alertDetailToFeature,
  alertUpsertedToDetail,
  alertUpsertedToFeature,
  computeNationalAlertCoordinates,
  countAlertsByCategory,
  dismissAlertId,
  filterAlertOverlayFeatures,
  filterAlertsList,
  formatAlertBadgeLabel,
  getEscalatedCriticalAlert,
  getEscalatedOfficialAlert,
  getHighestAlertSeverity,
  getHighestOfficialAlertSeverity,
  hasActiveAlertFilters,
  matchesAlertFilters,
  mergeAlertsOverlayWithNational,
  readDismissedAlertIds,
  sortAlertsBySeverityAndRecency,
  sortOfficialAlerts,
  type StorageLike,
} from '../../src/lib/alerts';
import type { AlertDetail, AlertUpsertedPayload } from '../../src/features/news';
import {
  ALERT_PIN_FILTER,
  buildDistrictBaseLayers,
  buildPriorityLayers,
  resolveV2AlertOutlineState,
} from '../../src/components/map/layers';
import type { PriorityIssue } from '../../src/types';
import {
  buildAlertShareRelativeUrl,
  shouldFetchAlertDetail,
  shouldFlyToAlertCoords,
} from '../../src/components/drawer/AlertDetailDrawer';

function makeIssue(overrides: Partial<PriorityIssue> = {}): PriorityIssue {
  return {
    id: 'p-1',
    districtCode: 'dhaka',
    title: 'Alert title',
    titleBn: 'সতর্কতা শিরোনাম',
    description: 'Details',
    descriptionBn: 'বিস্তারিত',
    severity: 'Advisory',
    source: 'Test Source',
    timestamp: '2026-12-01T10:00:00Z',
    isActive: true,
    category: 'Disaster',
    ...overrides,
  };
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Data source status & escalation rules (Chunk 9)', () => {
  it('initializes mock sources as sample and food as live', () => {
    assert.equal(DATA_STATUS.food, 'live');
    assert.equal(DATA_STATUS.alerts, 'hidden');
    assert.equal(DATA_STATUS.news, 'sample');
    assert.equal(DATA_STATUS.districtFacts, 'sample');
    assert.equal(getDataStatus('alerts', { alerts: 'live' }), 'live');
  });

  it('only allows live alert sources to escalate', () => {
    assert.equal(canAlertsEscalate('live'), true);
    assert.equal(canAlertsEscalate('sample'), false);
    assert.equal(canAlertsEscalate('hidden'), false);
  });
});

describe('Alert severity ordering, glyphs, and escalation (Chunk 9)', () => {
  it('orders active alerts by severity descending then recency descending', () => {
    const issues: PriorityIssue[] = [
      makeIssue({ id: 'adv-new', severity: 'Advisory', timestamp: '2026-12-07T12:00:00Z' }),
      makeIssue({ id: 'crit-old', severity: 'Critical', timestamp: '2026-12-05T12:00:00Z' }),
      makeIssue({ id: 'high-new', severity: 'High', timestamp: '2026-12-07T09:00:00Z' }),
      makeIssue({ id: 'crit-new', severity: 'Critical', timestamp: '2026-12-07T08:00:00Z' }),
      makeIssue({ id: 'high-old', severity: 'High', timestamp: '2026-12-04T09:00:00Z' }),
      makeIssue({ id: 'inactive', severity: 'Critical', isActive: false }),
    ];

    const sorted = sortAlertsBySeverityAndRecency(issues);
    assert.deepEqual(
      sorted.map((i) => i.id),
      ['crit-new', 'crit-old', 'high-new', 'high-old', 'adv-new']
    );
    assert.equal(getHighestAlertSeverity(issues), 'Critical');
  });

  it('uses distinct non-colour glyphs and localized digits for badge labels', () => {
    assert.equal(SEVERITY_GLYPH.Critical, '!');
    assert.equal(SEVERITY_GLYPH.High, '▲');
    assert.equal(SEVERITY_GLYPH.Advisory, 'i');

    assert.equal(formatAlertBadgeLabel('Critical', 2, 'en'), '! 2');
    assert.equal(formatAlertBadgeLabel('High', 1, 'en'), '▲ 1');
    assert.equal(formatAlertBadgeLabel('Advisory', 3, 'en'), 'i 3');

    assert.equal(formatAlertBadgeLabel('Critical', 2, 'bn'), '! ২');
    assert.equal(formatAlertBadgeLabel('High', 1, 'bn'), '▲ ১');
    assert.equal(formatAlertBadgeLabel('Advisory', 3, 'bn'), 'i ৩');
    assert.equal(formatAlertBadgeLabel(null, 2, 'en'), '');
  });

  it('only escalates live critical alerts and persists dismissals per alert id', () => {
    const criticalIssues = [
      makeIssue({
        id: 'crit-1',
        districtCode: 'sylhet',
        severity: 'Critical',
        timestamp: '2026-12-07T10:00:00Z',
      }),
      makeIssue({
        id: 'crit-2',
        districtCode: 'sunamganj',
        severity: 'Critical',
        timestamp: '2026-12-06T10:00:00Z',
      }),
    ];

    // Sample & hidden sources never escalate
    assert.equal(getEscalatedCriticalAlert(criticalIssues, 'sample'), null);
    assert.equal(getEscalatedCriticalAlert(criticalIssues, 'hidden'), null);

    // Non-critical live alerts never escalate
    assert.equal(
      getEscalatedCriticalAlert(
        [makeIssue({ severity: 'High' }), makeIssue({ severity: 'Advisory' })],
        'live'
      ),
      null
    );

    // Live critical alerts escalate with newest lead alert & deduplicated districts
    const escalated = getEscalatedCriticalAlert(criticalIssues, 'live');
    assert.ok(escalated);
    assert.equal(escalated.leadAlert.id, 'crit-1');
    assert.equal(escalated.districtCount, 2);
    assert.deepEqual(escalated.affectedDistricts, ['sylhet', 'sunamganj']);

    // Session dismissal persists per alert ID
    const storage = createMemoryStorage();
    assert.equal(readDismissedAlertIds(storage).has('crit-1'), false);
    dismissAlertId('crit-1', storage);
    assert.equal(readDismissedAlertIds(storage).has('crit-1'), true);
    assert.equal(readDismissedAlertIds(storage).has('crit-2'), false);
  });
});

describe('Map alert layer specs', () => {
  it('emits alert outlines without v1 districts-fill, priority-beacons, or district alert badge layers', () => {
    const baseCtx = {
      theme: 'light' as const,
      language: 'en' as const,
      lens: 'map' as const,
      overlays: { alerts: false, labels: 'auto' as const },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    };

    const districts = buildDistrictBaseLayers(baseCtx);
    const priority = buildPriorityLayers({ ...baseCtx, alertsStatus: 'sample' });
    assert.equal(districts.some((l) => l.id === 'districts-fill'), false);
    assert.deepEqual(
      priority.map((l) => l.id),
      ['districts-alert-outline']
    );
    assert.equal(
      priority.some((l) => l.id === 'districts-alert-badge'),
      false
    );

    // Sample + alerts OFF -> outline hidden
    assert.equal(
      resolveV2AlertOutlineState({ ...baseCtx, alertsStatus: 'sample' }).visibility,
      'none'
    );

    // Live + alerts OFF -> unrequested outline stays hidden on calm map (16210e7)
    const liveOff = resolveV2AlertOutlineState({
      ...baseCtx,
      alertsStatus: 'live',
    });
    assert.equal(liveOff.visibility, 'none');

    // Alerts ON -> outline visible for all districts with alerts
    const alertsOn = resolveV2AlertOutlineState({
      ...baseCtx,
      overlays: { alerts: true, labels: 'auto' as const },
      alertsStatus: 'sample',
    });
    assert.equal(alertsOn.visibility, 'visible');
    assert.deepEqual(alertsOn.filter, ['>', ['get', 'alertCount'], 0]);
  });
});

describe('Dynamic dataStatus resolution & Official Alerts v2.2 helpers', () => {
  it('resolves news and alerts to live when NEXT_PUBLIC_NEWS_API_BASE_URL is configured and preserves E2E overrides', () => {
    const prev = process.env.NEXT_PUBLIC_NEWS_API_BASE_URL;
    try {
      delete process.env.NEXT_PUBLIC_NEWS_API_BASE_URL;
      assert.equal(getDataStatus('news'), 'sample');
      assert.equal(getDataStatus('alerts'), 'hidden');
      assert.equal(getDataStatus('alerts', undefined, '?alertsStatus=live'), 'live');

      process.env.NEXT_PUBLIC_NEWS_API_BASE_URL = 'https://news-api.example.com';
      assert.equal(getDataStatus('news'), 'live');
      assert.equal(getDataStatus('alerts'), 'live');
      assert.equal(getDataStatus('alerts', undefined, '?alertsStatus=sample'), 'sample');
      assert.equal(getDataStatus('alerts', { alerts: 'hidden' }), 'hidden');
      assert.equal(getDataStatus('travel'), 'live');
      assert.equal(getDataStatus('travel', undefined, '?travelStatus=hidden'), 'hidden');
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_NEWS_API_BASE_URL;
      else process.env.NEXT_PUBLIC_NEWS_API_BASE_URL = prev;
    }
  });

  it('sorts official alerts, escalates high-priority severe/extreme alerts, and converts National/localized payloads', () => {
    const makeOfficial = (overrides: Partial<AlertDetail> = {}): AlertDetail => ({
      id: 'a-1',
      pin_type: 'alert',
      source_id: 'bmd-cap',
      external_id: 'ext-1',
      source_name_en: 'BMD CAP',
      source_name_bn: 'বিএমডি',
      agency_en: 'BMD',
      agency_bn: 'আবহাওয়া অধিদপ্তর',
      domain: 'bmd.gov.bd',
      priority_tier: 1,
      alert_category: 'weather_cyclone',
      severity: 'severe',
      urgency: 'immediate',
      certainty: 'observed',
      is_high_priority: true,
      headline_en: 'Signal 3',
      headline_bn: '৩ নম্বর সংকেত',
      summary_en: 'Coastal squall',
      summary_bn: 'ঝোড়ো হাওয়া',
      instruction_en: null,
      instruction_bn: null,
      source_url: null,
      primary_district_id: 'BD2022',
      affected_district_ids: ['BD2022', 'BD2015'],
      location_precision: 'District-wide',
      coordinates: [91.97, 21.44],
      issued_at: '2026-12-08T10:00:00+06:00',
      issued_at_epoch: 1796702400,
      expires_at: null,
      is_active: true,
      updated_at: '2026-12-08T10:00:00+06:00',
      ...overrides,
    });

    const items = [
      makeOfficial({ id: 'mod', severity: 'moderate', is_high_priority: false, issued_at_epoch: 1796709000 }),
      makeOfficial({ id: 'sev-old', severity: 'severe', is_high_priority: true, issued_at_epoch: 1796700000 }),
      makeOfficial({ id: 'ext-new', severity: 'extreme', is_high_priority: true, issued_at_epoch: 1796705000 }),
      makeOfficial({ id: 'inactive', severity: 'extreme', is_active: false }),
    ];

    assert.deepEqual(
      sortOfficialAlerts(items).map((a) => a.id),
      ['ext-new', 'sev-old', 'mod']
    );
    assert.equal(getHighestOfficialAlertSeverity(items), 'extreme');
    assert.equal(getEscalatedOfficialAlert(items, 'sample'), null);

    const escalated = getEscalatedOfficialAlert(items, 'live');
    assert.ok(escalated);
    assert.equal(escalated.leadAlert.id, 'ext-new');
    assert.equal(escalated.districtCount, 2);

    const nationalPayload: AlertUpsertedPayload = {
      id: 'a-nat',
      source_id: 'bamis',
      external_id: 'bamis-1',
      alert_category: 'agriculture',
      severity: 'moderate',
      urgency: 'expected',
      certainty: 'likely',
      is_high_priority: false,
      headline_en: 'Fog advisory',
      headline_bn: 'কুয়াশা সতর্কতা',
      summary_en: 'Fog nationwide',
      summary_bn: 'সারা দেশে কুয়াশা',
      instruction_en: null,
      instruction_bn: null,
      source_url: null,
      district_id: null,
      affected_district_ids: [],
      location_precision: 'National',
      coordinates: null,
      issued_at: '2026-12-08T08:30:00+06:00',
      expires_at: null,
      is_active: true,
    };

    const natDetail = alertUpsertedToDetail(nationalPayload);
    assert.equal(natDetail.primary_district_id, null);
    assert.equal(alertDetailToFeature(natDetail), null);
    assert.equal(alertUpsertedToFeature(nationalPayload), null);

    const localizedFeature = alertDetailToFeature(items[0]);
    assert.ok(localizedFeature);
    assert.equal(localizedFeature.properties.pin_type, 'alert');

    assert.deepEqual(computeNationalAlertCoordinates(0, 1), NATIONAL_ALERT_ANCHOR);
    const natCoordA = computeNationalAlertCoordinates(0, 2);
    const natCoordB = computeNationalAlertCoordinates(1, 2);
    assert.notDeepEqual(natCoordA, natCoordB);
    assert.ok(natCoordA[0] > 88 && natCoordA[0] < 93);
    assert.ok(natCoordA[1] > 20.5 && natCoordA[1] < 26.8);

    const nationalActive = makeOfficial({
      id: 'nat-active',
      location_precision: 'National',
      primary_district_id: null,
      affected_district_ids: [],
      coordinates: null,
    });
    const nationalInactive = makeOfficial({
      id: 'nat-inactive',
      location_precision: 'National',
      primary_district_id: null,
      affected_district_ids: [],
      coordinates: null,
      is_active: false,
    });
    const merged = mergeAlertsOverlayWithNational(
      {
        type: 'FeatureCollection',
        metadata: {
          overlay: 'alerts',
          timezone: 'Asia/Dhaka',
          high_priority_only: false,
          total_count: 1,
        },
        features: [localizedFeature],
      },
      [items[0], nationalActive, nationalInactive]
    );
    assert.ok(merged);
    assert.equal(merged.metadata.total_count, 2);
    assert.deepEqual(
      merged.features.map((f) => f.id),
      [localizedFeature.id, 'nat-active']
    );
    assert.equal(merged.features[1].properties.location_precision, 'National');
    assert.equal(merged.features[1].properties.district_id, null);
    assert.ok(!JSON.stringify(ALERT_PIN_FILTER).includes('National'));

    const unrestItem = makeOfficial({
      id: 'unrest-1',
      alert_category: 'unrest',
      severity: 'severe',
      is_high_priority: true,
    });
    const weatherMinor = makeOfficial({
      id: 'weather-minor',
      alert_category: 'weather_cyclone',
      severity: 'minor',
      is_high_priority: false,
    });
    const allAlerts = [unrestItem, weatherMinor, nationalActive];

    assert.equal(hasActiveAlertFilters(DEFAULT_ALERT_FILTERS), false);
    assert.equal(filterAlertsList(allAlerts, DEFAULT_ALERT_FILTERS).length, 3);
    assert.deepEqual(countAlertsByCategory(allAlerts), {
      unrest: 1,
      weather_cyclone: 2,
    });

    const catFiltered = filterAlertsList(allAlerts, {
      ...DEFAULT_ALERT_FILTERS,
      categories: ['unrest'],
    });
    assert.deepEqual(
      catFiltered.map((a) => a.id),
      ['unrest-1']
    );
    assert.equal(
      hasActiveAlertFilters({ ...DEFAULT_ALERT_FILTERS, categories: ['unrest'] }),
      true
    );

    const noNational = filterAlertOverlayFeatures(merged, {
      ...DEFAULT_ALERT_FILTERS,
      showNational: false,
    });
    assert.ok(noNational);
    assert.deepEqual(
      noNational.features.map((f) => f.id),
      [localizedFeature.id]
    );
    assert.equal(
      matchesAlertFilters(weatherMinor, {
        ...DEFAULT_ALERT_FILTERS,
        highPriorityOnly: true,
      }),
      false
    );
  });
});

describe('AlertDetailDrawer URL, fly-to, and hidden-status helpers', () => {
  it('buildAlertShareRelativeUrl returns canonical alert query URL with encoding', () => {
    assert.equal(buildAlertShareRelativeUrl('abc-123'), '/?alert=abc-123');
    assert.equal(
      buildAlertShareRelativeUrl('id/with spaces&x=1'),
      '/?alert=id%2Fwith%20spaces%26x%3D1'
    );
  });

  it('shouldFlyToAlertCoords skips null and duplicate coords within 1e-6', () => {
    assert.equal(shouldFlyToAlertCoords(null, null), false);
    assert.equal(shouldFlyToAlertCoords([90.4, 23.8], null), false);
    assert.equal(shouldFlyToAlertCoords(null, [90.4, 23.8]), true);
    assert.equal(shouldFlyToAlertCoords([90.4, 23.8], [90.4 + 5e-7, 23.8 - 5e-7]), false);
    assert.equal(shouldFlyToAlertCoords([90.4, 23.8], [90.4001, 23.8]), true);
  });

  it('shouldFetchAlertDetail blocks null alert IDs and hidden status', () => {
    assert.equal(shouldFetchAlertDetail('alert-1', 'hidden'), false);
    assert.equal(shouldFetchAlertDetail('alert-1', 'live'), true);
    assert.equal(shouldFetchAlertDetail('alert-1', 'sample'), true);
    assert.equal(shouldFetchAlertDetail(null, 'live'), false);
  });
});
