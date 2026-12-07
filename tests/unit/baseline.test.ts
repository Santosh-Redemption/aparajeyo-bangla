import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { districtPcodeToSlug, districtSlugToPcode } from '../../src/lib/districtPcodes';

describe('baseline smoke unit checks', () => {
  it('maps Dhaka slug and ADM2_PCODE symmetrically', () => {
    assert.equal(districtSlugToPcode('dhaka'), 'BD3026');
    assert.equal(districtPcodeToSlug('BD3026'), 'dhaka');
  });
});
