import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DISTRICT_CODES,
  getDistrictName,
  pcodeToSlug,
  slugToPcode,
} from '../../src/lib/geo/districtCodes';

describe('districtCodes (all 64 districts)', () => {
  it('contains all 64 districts with unique slugs and ADM2_PCODEs', () => {
    assert.equal(DISTRICT_CODES.length, 64);
    const slugs = new Set(DISTRICT_CODES.map((d) => d.slug));
    const pcodes = new Set(DISTRICT_CODES.map((d) => d.pcode));
    assert.equal(slugs.size, 64);
    assert.equal(pcodes.size, 64);
  });

  it('round-trips slug <-> pcode and returns non-empty EN and BN names for all 64 districts', () => {
    for (const d of DISTRICT_CODES) {
      const pcode = slugToPcode(d.slug);
      assert.equal(pcode, d.pcode, `slugToPcode failed for ${d.slug}`);
      assert.equal(pcodeToSlug(pcode), d.slug, `pcodeToSlug failed for ${d.pcode}`);

      const enFromSlug = getDistrictName(d.slug, 'en');
      const enFromPcode = getDistrictName(d.pcode, 'en');
      const bnFromSlug = getDistrictName(d.slug, 'bn');
      const bnFromPcode = getDistrictName(d.pcode, 'bn');

      assert.ok(enFromSlug && enFromSlug.trim().length > 0, `missing EN name for ${d.slug}`);
      assert.equal(enFromPcode, enFromSlug);
      assert.ok(bnFromSlug && bnFromSlug.trim().length > 0, `missing BN name for ${d.slug}`);
      assert.equal(bnFromPcode, bnFromSlug);
    }

    assert.equal(getDistrictName('BD3026', 'en'), 'Dhaka');
    assert.equal(getDistrictName('BD3026', 'bn'), 'ঢাকা');
    assert.equal(slugToPcode('unknown_district'), null);
    assert.equal(pcodeToSlug('BD9999'), null);
    assert.equal(getDistrictName('BD9999', 'en'), null);
  });
});
