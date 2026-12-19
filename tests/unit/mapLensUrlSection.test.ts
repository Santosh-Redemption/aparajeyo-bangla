import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseV2UrlState, serializeV2UrlSearch } from '../../src/lib/mapUrlState';
import { applyParsedV2UrlToStore } from '../../src/lib/mapHistory';
import { sectionForLens, useMapStore, type MapLens } from '../../src/store/useMapStore';

const LENSES: MapLens[] = ['food', 'news', 'travel'];

describe('lens + district deep links settle on the lens tab, never Alerts', () => {
  it('?lens=food&district=dhaka parses to the Food section', () => {
    const parsed = parseV2UrlState('?lens=food&district=dhaka');
    assert.equal(parsed.lens, 'food');
    assert.equal(parsed.panelOpen, true);
    assert.deepEqual(parsed.selection, { kind: 'district', slug: 'dhaka' });
    assert.equal(parsed.panelSection, 'food');
  });

  for (const lens of LENSES) {
    for (const param of ['district', 'd']) {
      it(`?lens=${lens}&${param}=dhaka -> ${sectionForLens(lens)} and no s= in URL`, () => {
        const search = `?lens=${lens}&${param}=dhaka`;
        const parsed = parseV2UrlState(search);
        assert.equal(parsed.panelSection, sectionForLens(lens));

        applyParsedV2UrlToStore(parsed);
        const st = useMapStore.getState();
        assert.equal(st.lens, lens);
        assert.equal(st.panel.section, sectionForLens(lens));

        const out = serializeV2UrlSearch(
          {
            lens: st.lens,
            selection: st.selection,
            panel: { open: st.panel.open, section: st.panel.section },
            selectedDistrictCode: st.selectedDistrictCode,
            foodCategories: st.foodCategories,
            foodHasVideoOnly: st.foodHasVideoOnly,
            foodDistrictPcode: st.foodDistrictPcode,
            travelCategories: st.travelCategories,
            travelSeasons: st.travelSeasons,
            travelHasVideoOnly: st.travelHasVideoOnly,
            travelShowNewsAlerts: st.travelShowNewsAlerts,
            travelDistrictPcode: st.travelDistrictPcode,
            travelSort: st.travelSort,
            alertsOn: st.overlays.alerts,
            weatherOn: Boolean(st.overlays.weather),
            weatherMetric: st.weatherMetric,
            weatherHour: st.weatherHour,
            selectedNewsPinId: st.selectedNewsPinId,
            selectedAlertId: st.selectedAlertId,
            newsDate: st.newsDate,
            newsScrubberMinute: st.newsScrubberMinute,
            developingEventId: st.activeDevelopingEventId,
            developingEventDate: st.selectedEventBstDate,
          },
          '',
          null
        );
        assert.ok(!out.includes('s=alerts'), out);
        assert.ok(!/[?&]s=/.test(out), out);
      });
    }
  }

  it('legacy bare ?district= and explicit s=/overlay= still open the requested tab', () => {
    assert.equal(parseV2UrlState('?district=dhaka').panelSection, 'alerts');
    assert.equal(parseV2UrlState('?lens=food&d=dhaka&s=alerts').panelSection, 'alerts');
    assert.equal(parseV2UrlState('?overlay=alerts&district=dhaka').panelSection, 'alerts');
    assert.equal(parseV2UrlState('?overlay=weather&district=dhaka').panelSection, 'weather');
  });
});
