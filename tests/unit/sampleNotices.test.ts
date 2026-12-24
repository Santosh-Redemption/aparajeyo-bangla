import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DATA_STATUS } from '@/config/dataStatus';
import { civicInfoMap, districts, getCivicInfo } from '@/data/mockData';
import { getDistrictDetails } from '@/services/dataService';

describe('sample district facts never emit public notices (AUD-041)', () => {
  it('has no notices on any of the 64 districts while district facts are sample data', () => {
    assert.equal(DATA_STATUS.districtFacts, 'sample');
    assert.equal(districts.length, 64);
    for (const district of districts) {
      assert.deepEqual(getCivicInfo(district.districtCode).notices, [], district.districtCode);
    }
    for (const [code, info] of Object.entries(civicInfoMap)) {
      assert.deepEqual(info.notices, [], code);
    }
  });

  it('serves the District Card without notices for the formerly seeded districts', async () => {
    for (const code of ['dhaka', 'chattogram', 'sylhet']) {
      const detail = await getDistrictDetails(code);
      assert.ok(detail, code);
      assert.deepEqual(detail.civic.notices, [], code);
      assert.ok(detail.civic.emergencyNumbers.length > 0, `${code} keeps emergency numbers`);
    }
  });
});
