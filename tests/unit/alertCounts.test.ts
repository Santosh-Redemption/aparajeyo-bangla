import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERTS_FETCH_LIMIT,
  countActiveAlerts,
  formatAlertCount,
  formatAlertCountLabel,
  formatDistrictCountLabel,
  isAlertListTruncated,
} from '../../src/lib/alertCounts';

const alerts = (n: number) => Array.from({ length: n }, () => ({ is_active: true }));
const loaded = { unsupported: false, truncated: false, reportedTotal: null };

describe('one alert count for the whole HUD (AUD-017)', () => {
  it('calls a full page of the fetch cap truncated, and a short one not', () => {
    assert.equal(ALERTS_FETCH_LIMIT, 100);
    assert.equal(isAlertListTruncated(100, 100), true);
    assert.equal(isAlertListTruncated(100, undefined), true);
    assert.equal(isAlertListTruncated(40, 250), true);
    assert.equal(isAlertListTruncated(99, 99), false);
  });

  it('counts active alerts, and marks a capped list', () => {
    assert.deepEqual(countActiveAlerts([...alerts(3), { is_active: false }], loaded), {
      count: 3,
      capped: false,
    });
    assert.deepEqual(countActiveAlerts(alerts(100), { ...loaded, truncated: true }), {
      count: 100,
      capped: true,
    });
    assert.deepEqual(countActiveAlerts(alerts(5), { ...loaded, unsupported: true }), {
      count: 0,
      capped: false,
    });
  });

  it('prefers an exact total from the server to a floor', () => {
    assert.deepEqual(
      countActiveAlerts(alerts(100), { unsupported: false, truncated: true, reportedTotal: 137 }),
      { count: 137, capped: false }
    );
  });

  it('writes the number with its unit in both languages', () => {
    assert.equal(formatAlertCount(100, true, 'en'), '100+');
    assert.equal(formatAlertCount(100, true, 'bn'), '১০০+');
    assert.equal(formatAlertCountLabel(100, true, 'en'), '100+ alerts');
    assert.equal(formatAlertCountLabel(100, true, 'bn'), '১০০+ সতর্কতা');
    assert.equal(formatAlertCountLabel(1, false, 'en'), '1 alert');
    assert.equal(formatDistrictCountLabel(60, 'en'), '60 districts');
    assert.equal(formatDistrictCountLabel(60, 'bn'), '৬০ জেলা');
    assert.equal(formatDistrictCountLabel(1, 'en'), '1 district');
  });
});
