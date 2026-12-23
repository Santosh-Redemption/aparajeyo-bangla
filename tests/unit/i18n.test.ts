import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP_COPY,
  formatCompactNumber,
  formatDecimal,
  formatNumber,
  latinCaps,
  severityLabel,
  t,
  type MapCopyKey,
} from '../../src/i18n/map';

describe('src/i18n/map dictionary & formatting', () => {
  it('has non-empty EN and BN values for every key', () => {
    const keys = Object.keys(MAP_COPY) as MapCopyKey[];
    assert.ok(keys.length > 50, 'expected full map copy dictionary');

    for (const key of keys) {
      const entry = MAP_COPY[key];
      assert.equal(typeof entry.en, 'string', `${key}.en must be a string`);
      assert.equal(typeof entry.bn, 'string', `${key}.bn must be a string`);
      assert.ok(entry.en.trim().length > 0, `${key}.en must be non-empty`);
      assert.ok(entry.bn.trim().length > 0, `${key}.bn must be non-empty`);
    }
  });

  it('formats integers, decimals, and compact counts with Bengali digits in bn', () => {
    assert.equal(formatNumber(662, 'en'), '662');
    assert.equal(formatNumber(662, 'bn'), '৬৬২');
    assert.equal(formatDecimal(4.5, 'en', 1), '4.5');
    assert.equal(formatDecimal(4.5, 'bn', 1), '৪.৫');
    assert.equal(formatCompactNumber(3_800_000, 'en'), '3.8M');
    // Bangla counts in thousands, lakhs and crores
    assert.equal(formatCompactNumber(15_400, 'bn'), '১৫.৪ হাজার');
    assert.equal(formatCompactNumber(99_990, 'bn'), '১ লাখ');
    assert.equal(formatCompactNumber(3_800_000, 'bn'), '৩৮ লাখ');
    assert.equal(formatCompactNumber(12_000_000, 'bn'), '১.২ কোটি');
    assert.equal(formatCompactNumber(999_960, 'en'), '1M');
  });

  it('interpolates placeholders and localizes numeric variables', () => {
    assert.equal(t('alerts.bellLabel', 'en', { n: 8 }), 'Alerts, 8 active');
    assert.equal(t('alerts.bellLabel', 'bn', { n: 8 }), 'সতর্কতা, ৮টি চলমান');
    assert.equal(
      t('panel.loadingDistrict', 'bn', { district: 'ঢাকা' }),
      'ঢাকা লোড হচ্ছে…'
    );
    assert.equal(
      t('panel.showFoodInDistrict', 'bn', { district: 'সিলেট' }),
      'সিলেট — খাবার দেখুন'
    );
  });

  it('maps severity labels cleanly and never applies uppercase/tracking to Bangla', () => {
    assert.equal(severityLabel('Critical', 'bn'), 'জরুরি');
    assert.equal(severityLabel('High', 'bn'), 'উচ্চ');
    assert.equal(severityLabel('Advisory', 'bn'), 'পরামর্শ');
    assert.equal(latinCaps('bn'), '');
    assert.equal(latinCaps('bn', 'tracking-wide'), '');
    assert.equal(latinCaps('en'), 'uppercase tracking-wider');
  });
});
