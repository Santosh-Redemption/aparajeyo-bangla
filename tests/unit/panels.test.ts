import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { districts, getCivicInfo } from '../../src/data/mockData';
import {
  buildGeoDirectionsUri,
  filterPresentAdminFacts,
  formatCoordinates,
  formatPlaceBreadcrumb,
  hasDismissedFirstRunHint,
  isPresentValue,
  markFirstRunHintDismissed,
  type SimpleStorageLike,
} from '../../src/lib/panelHelpers';
import { buildDistrictBaseLayers } from '../../src/components/map/layers';
import { MAP_TOKENS } from '../../src/styles/mapTokens';

function createMemStorage(): SimpleStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Panel data sanitization and formatting (Chunk 11)', () => {
  it('filters out N/A, empty, and undefined administrative facts across all 64 districts', () => {
    assert.equal(isPresentValue('N/A'), false);
    assert.equal(isPresentValue('undefined'), false);
    assert.equal(isPresentValue('   '), false);
    assert.equal(isPresentValue('1,463 km²'), true);

    for (const d of districts) {
      const civic = getCivicInfo(d.districtCode);
      for (const lang of ['en', 'bn'] as const) {
        const facts = filterPresentAdminFacts(civic.adminInfo, lang);
        for (const fact of facts) {
          assert.ok(fact.label.length > 0);
          assert.ok(fact.value.length > 0);
          assert.notEqual(fact.value.toUpperCase(), 'N/A');
          assert.equal(fact.value.includes('undefined'), false);
        }
      }
    }
  });

  it('formats place breadcrumbs without raw pcodes or undefined', () => {
    assert.equal(
      formatPlaceBreadcrumb(
        {
          upazila_name_en: 'Dhanmondi',
          district_name_en: 'Dhaka',
          district_id: 'BD3026',
        },
        'en'
      ),
      'Dhanmondi · Dhaka'
    );
    assert.equal(
      formatPlaceBreadcrumb(
        {
          upazila_name_en: null,
          district_name_en: null,
          district_id: 'BD3026',
        },
        'bn'
      ),
      'ঢাকা'
    );
    assert.equal(
      formatPlaceBreadcrumb({ upazila_name_en: undefined, district_name_en: undefined }, 'en'),
      ''
    );
  });

  it('builds standards-compliant geo: URIs (never Google Maps links) and persists first-run hint dismissal', () => {
    const uri = buildGeoDirectionsUri(23.8103, 90.4125);
    assert.equal(uri, 'geo:23.810300,90.412500');
    assert.equal(uri?.includes('google'), false);
    assert.equal(formatCoordinates(23.8103, 90.4125), '23.81030, 90.41250');

    const storage = createMemStorage();
    assert.equal(hasDismissedFirstRunHint(storage), false);
    markFirstRunHintDismissed(storage);
    assert.equal(hasDismissedFirstRunHint(storage), true);
  });

  it('adds 0.10 selected-district fill tint and 2.5px selection ring in v2 while leaving v1 unchanged', () => {
    const baseCtx = {
      theme: 'light' as const,
      language: 'en' as const,
      activeLayers: new Set<'priority'>(),
      hoveredDistrictCode: null,
      selectedDistrictCode: 'dhaka',
    };

    const v1 = buildDistrictBaseLayers({ ...baseCtx, uiVersion: 'v1' });
    assert.equal(v1.some((l) => l.id === 'districts-selected-fill'), false);

    const v2 = buildDistrictBaseLayers({ ...baseCtx, uiVersion: 'v2' });
    const fill = v2.find((l) => l.id === 'districts-selected-fill') as {
      paint?: Record<string, unknown>;
    };
    const outline = v2.find((l) => l.id === 'districts-selected-outline') as {
      paint?: Record<string, unknown>;
    };
    assert.equal(fill?.paint?.['fill-opacity'], 0.1);
    assert.equal(fill?.paint?.['fill-color'], MAP_TOKENS.light.selectionRing);
    assert.equal(outline?.paint?.['line-width'], 2.5);
    assert.equal(outline?.paint?.['line-color'], MAP_TOKENS.light.selectionRing);
  });
});
