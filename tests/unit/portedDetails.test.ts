import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getPhoneAlertLine } from '../../src/components/hud/CriticalAlertBanner';
import { formatBanglaTime, formatStoryTime } from '../../src/components/map/banglaTime';
import { buildCountryBorderCollection } from '../../src/components/map/layers/districts';
import { districts, getCivicInfo } from '../../src/data/mockData';
import { DISTRICT_CODES, getDistrictName, pcodeToSlug } from '../../src/lib/geo/districtCodes';
import { searchDistricts } from '../../src/lib/searchIndex';

const geojson = JSON.parse(
  readFileSync(new URL('../../public/data/bangladesh-districts.geojson', import.meta.url), 'utf8')
) as GeoJSON.FeatureCollection;

describe('emergency numbers', () => {
  it('lists the four verified national lines in every district, and nothing else', () => {
    assert.equal(districts.length, 64);
    for (const { districtCode } of districts) {
      assert.deepEqual(
        getCivicInfo(districtCode).emergencyNumbers.map((e) => e.number),
        ['999', '102', '1090', '16263'],
        districtCode
      );
    }
  });
});

describe('Bogura and Jashore', () => {
  it('show the official spelling everywhere, on unchanged slugs and P-codes', () => {
    for (const [slug, pcode, name, old] of [
      ['bogra', 'BD5010', 'Bogura', 'Bogra'],
      ['jessore', 'BD4041', 'Jashore', 'Jessore'],
    ]) {
      assert.equal(pcodeToSlug(pcode), slug);
      assert.equal(getDistrictName(slug, 'en'), name);
      assert.equal(districts.find((d) => d.districtCode === slug)?.nameEn, name);
      const feature = geojson.features.find((f) => f.properties?.district_code === slug);
      assert.equal(feature?.properties?.district_name, name);
      for (const query of [name, old]) {
        assert.equal(searchDistricts(query, 'en')[0]?.slug, slug, `search ${query}`);
      }
    }
  });

  it('keeps every map feature on a known slug', () => {
    const slugs = new Set(DISTRICT_CODES.map((d) => d.slug));
    assert.equal(geojson.features.length, 64);
    for (const f of geojson.features) assert.ok(slugs.has(f.properties?.district_code));
  });
});

describe('country border', () => {
  it('is one line along the land border, with none of the coast', () => {
    const { features } = buildCountryBorderCollection(geojson);
    assert.equal(features.length, 1);
    const geometry = features[0].geometry;
    assert.ok(geometry.type === 'LineString');
    const line = geometry.coordinates;
    // From the Sundarbans round the north to the Naf
    assert.ok(Math.hypot(line[0][0] - 89.04, line[0][1] - 22.22) < 0.2, String(line[0]));
    const end = line[line.length - 1];
    assert.ok(Math.hypot(end[0] - 92.33, end[1] - 20.75) < 0.2, String(end));
    assert.ok(Math.max(...line.map((p) => p[1])) > 26.5);
    // Nothing in the Meghna estuary or on the Sundarbans shore
    const coast = line.filter(([x, y]) => x > 89.3 && x < 91.4 && y < 22.8);
    assert.deepEqual(coast, []);
  });
});

describe('phone alert line', () => {
  it('leads with the signal and its grade, then the district', () => {
    assert.equal(
      getPhoneAlertLine('উপকূলীয় জেলাগুলোতে ১০ নম্বর মহাবিপদ সংকেত', 'ভোলা', 'bn'),
      'মহাবিপদ সংকেত ১০ · ভোলা'
    );
    assert.equal(
      getPhoneAlertLine('Great danger signal 10 for the coastal districts', 'Bhola', 'en'),
      'Great danger signal 10 · Bhola'
    );
  });

  it('keeps a headline it cannot read, and does not repeat the district', () => {
    assert.equal(getPhoneAlertLine('Flash flood in Sylhet', 'Sylhet', 'en'), 'Flash flood in Sylhet');
    assert.equal(getPhoneAlertLine('Flash flood', 'Sylhet', 'en'), 'Flash flood · Sylhet');
  });
});

describe('Bangla clock times', () => {
  it('names the part of the day', () => {
    assert.equal(formatBanglaTime(0), 'রাত ১২টা');
    assert.equal(formatBanglaTime(5, 5), 'ভোর ৫টা ৫ মিনিট');
    assert.equal(formatBanglaTime(12), 'দুপুর ১২টা');
    assert.equal(formatBanglaTime(18, 30), 'সন্ধ্যা ৬টা ৩০ মিনিট');
  });

  it('uses Bangladesh time and leaves English as it was', () => {
    assert.match(formatStoryTime('2026-11-19T02:47:00Z', 'bn'), /^১৯ .*, সকাল ৮টা ৪৭ মিনিট$/);
    // 19:30 UTC is already the next day in Dhaka
    assert.match(formatStoryTime('2026-11-19T19:30:00Z', 'bn'), /^২০ .*, রাত ১টা ৩০ মিনিট$/);
    assert.match(formatStoryTime('2026-11-19T02:47:00Z', 'en'), /19 Nov.*08:47.*BST$/i);
    assert.doesNotMatch(formatStoryTime('2026-11-19T02:47:00Z', 'en', { zone: false }), /BST/);
    assert.equal(formatStoryTime('not a date', 'bn'), 'not a date');
  });
});
