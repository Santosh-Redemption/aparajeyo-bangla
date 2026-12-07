import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA_STATUS,
  canAlertsEscalate,
  getDataStatus,
} from '../../src/config/dataStatus';
import {
  SEVERITY_GLYPH,
  dismissAlertId,
  formatAlertBadgeLabel,
  getEscalatedCriticalAlert,
  getHighestAlertSeverity,
  readDismissedAlertIds,
  sortAlertsBySeverityAndRecency,
  type StorageLike,
} from '../../src/lib/alerts';
import {
  buildDistrictBaseLayers,
  buildPriorityLayers,
  resolveV2AlertOutlineState,
} from '../../src/components/map/layers';
import type { PriorityIssue } from '../../src/types';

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
    assert.equal(DATA_STATUS.alerts, 'sample');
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

describe('Map UI v2 alert layer specs (Chunk 9)', () => {
  it('replaces districts-fill and priority-beacons with alert outlines and badges in v2 while keeping v1 intact', () => {
    const baseCtx = {
      theme: 'light' as const,
      language: 'en' as const,
      activeLayers: new Set<'priority'>(),
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    };

    const v1Districts = buildDistrictBaseLayers({ ...baseCtx, uiVersion: 'v1' });
    const v1Priority = buildPriorityLayers({ ...baseCtx, uiVersion: 'v1' });
    assert.ok(v1Districts.some((l) => l.id === 'districts-fill'));
    assert.ok(v1Priority.some((l) => l.id === 'priority-beacons-circle'));

    const v2Districts = buildDistrictBaseLayers({ ...baseCtx, uiVersion: 'v2' });
    const v2Priority = buildPriorityLayers({ ...baseCtx, uiVersion: 'v2', alertsStatus: 'sample' });
    assert.equal(v2Districts.some((l) => l.id === 'districts-fill'), false);
    assert.deepEqual(
      v2Priority.map((l) => l.id),
      ['districts-alert-outline', 'districts-alert-badge']
    );

    // Sample + alerts OFF -> outline hidden
    assert.equal(
      resolveV2AlertOutlineState({ ...baseCtx, uiVersion: 'v2', alertsStatus: 'sample' }).visibility,
      'none'
    );

    // Live + alerts OFF -> outline visible for Critical districts only
    const liveOff = resolveV2AlertOutlineState({
      ...baseCtx,
      uiVersion: 'v2',
      alertsStatus: 'live',
    });
    assert.equal(liveOff.visibility, 'visible');
    assert.deepEqual(liveOff.filter, ['==', ['get', 'highestSeverity'], 'Critical']);

    // Alerts ON -> outline visible for all districts with alerts
    const alertsOn = resolveV2AlertOutlineState({
      ...baseCtx,
      activeLayers: new Set(['priority']),
      uiVersion: 'v2',
      alertsStatus: 'sample',
    });
    assert.equal(alertsOn.visibility, 'visible');
    assert.deepEqual(alertsOn.filter, ['>', ['get', 'alertCount'], 0]);
  });
});
