import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AlertDetailBody } from '@/components/drawer/AlertDetailDrawer';
import { ALERT_CATEGORY_STYLE, ALERT_SEVERITY_STYLE, type AlertDetail } from '@/features/news';
import { visibleAlertDistricts } from '@/lib/alertDetail';
import { alertPillStyle, contrastRatio, severityBadgeStyle } from '@/lib/contrast';
import { useMapStore } from '@/store/useMapStore';

const districts = Array.from({ length: 59 }, (_, i) => ({ pcode: `BD${i}`, label: `District ${i}` }));

const detail = {
  id: 'a1',
  summary_en: 'SUMMARY TEXT',
  summary_bn: 'সারাংশ',
  instruction_en: 'INSTRUCTION TEXT',
  instruction_bn: 'নির্দেশনা',
  issued_at: '2026-12-20T03:00:00Z',
  expires_at: '2026-12-21T03:00:00Z',
  urgency: 'immediate',
  certainty: 'likely',
  primary_district_id: null,
  affected_district_ids: ['BD1004', 'BD1006', 'BD1009', 'BD1010', 'BD1012', 'BD1013', 'BD1015', 'BD1018'],
} as unknown as AlertDetail;

const render = (language: 'en' | 'bn', selectedDistrictPcode: string | null) =>
  renderToStaticMarkup(
    createElement(AlertDetailBody, {
      detail,
      language,
      isDark: false,
      selectedDistrictPcode,
      sourceHref: null,
      portalAlertsHref: null,
    })
  );

describe('alert drawer reading order (AUD-166)', () => {
  it('puts instructions and summary first, then timing, then affected districts', () => {
    const html = render('en', null);
    const order = ['INSTRUCTION TEXT', 'SUMMARY TEXT', 'Issued:', 'Affected Areas'].map((s) =>
      html.indexOf(s)
    );
    assert.ok(order.every((i) => i >= 0), `missing section: ${order}`);
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
  });

  it('shows five districts and offers the rest behind a toggle, in both languages', () => {
    assert.equal(render('en', null).split('data-alert-district').length - 1, 5);
    assert.match(render('en', null), /Show all 8 districts/);
    assert.match(render('bn', null), /সব ৮টি জেলা দেখুন/);
  });

  it("lists the reader's own district first when the alert covers it", () => {
    const html = render('en', 'BD1018');
    assert.equal(html.split('data-alert-district').length - 1, 6);
    assert.match(html, /data-alert-district="BD1018"[\s\S]*data-alert-district="BD1004"/);
  });

  it('picks the selected district plus the first five, or all when expanded', () => {
    const picked = visibleAlertDistricts(districts, 'BD40', false);
    assert.deepEqual(picked.map((d) => d.pcode), ['BD40', 'BD0', 'BD1', 'BD2', 'BD3', 'BD4']);
    assert.equal(visibleAlertDistricts(districts, 'BD40', true).length, 59);
    assert.equal(visibleAlertDistricts(districts, 'BD99', false).length, 5);
  });

  it("remembers the district the reader had open, which opening an alert clears", () => {
    useMapStore.setState({ selectedDistrictPcode: 'BD3026', selectedAlertId: null });
    useMapStore.getState().openAlertDetail('a1');
    useMapStore.getState().openAlertDetail('a2');
    assert.equal(useMapStore.getState().alertReaderDistrictPcode, 'BD3026');
    useMapStore.getState().closeAlertDetail();
    useMapStore.getState().openAlertDetail('a3');
    assert.equal(useMapStore.getState().alertReaderDistrictPcode, null);
  });
});

describe('alert badge contrast (AUD-178)', () => {
  it('measures contrast as WCAG does', () => {
    assert.equal(Math.round(contrastRatio('#ffffff', '#000000')), 21);
    assert.equal(contrastRatio('#ffffff', '#ea580c').toFixed(2), '3.56');
  });

  it('gives every severity badge and type pill at least 4.5:1 in light and dark', () => {
    for (const { color } of Object.values(ALERT_SEVERITY_STYLE)) {
      const style = severityBadgeStyle(color);
      assert.ok(contrastRatio(style.color, style.backgroundColor) >= 4.5, color);
    }
    for (const { color } of Object.values(ALERT_CATEGORY_STYLE)) {
      for (const isDark of [false, true]) {
        const style = alertPillStyle(color, isDark);
        assert.ok(contrastRatio(style.color, style.backgroundColor) >= 4.5, `${color} ${isDark}`);
      }
    }
  });
});
