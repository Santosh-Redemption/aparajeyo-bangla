import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { applyChatDeepLink, isSafeChatDeepLink } from '../../src/lib/chatNavigation';
import { isApplyingV2Popstate } from '../../src/lib/mapHistory';
import { useMapStore } from '../../src/store/useMapStore';

function resetStore() {
  useMapStore.setState({
    lens: 'map',
    overlays: { alerts: false, labels: 'auto' },
    selection: null,
    panel: { open: false, section: 'overview', detent: 'peek' },
    selectedDistrictCode: null,
    selectedDistrictPcode: null,
    selectedFoodPinId: null,
    foodFlyToCoordinates: null,
    foodCategories: [],
    foodHasVideoOnly: false,
    foodDistrictPcode: null,
    foodSort: 'default',
    isFoodListOpen: false,
    selectedNewsPinId: null,
    newsFlyToCoordinates: null,
    newsDate: '2026-12-12',
    newsScrubberMinute: null,
    selectedAlertId: null,
    alertFlyToCoordinates: null,
  });
}

describe('applyChatDeepLink (Ticket 0019 §5)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('accepts only relative /? URLs without backslashes', () => {
    assert.equal(isSafeChatDeepLink('/?lens=food&place=123'), true);
    assert.equal(isSafeChatDeepLink('/?alert=abc'), true);
    assert.equal(isSafeChatDeepLink('https://evil.example/?d=BD3026'), false);
    assert.equal(isSafeChatDeepLink('//evil.example/?d=BD3026'), false);
    assert.equal(isSafeChatDeepLink('javascript:alert(1)'), false);
    assert.equal(isSafeChatDeepLink('/?d=BD3026\\evil'), false);
    assert.equal(isSafeChatDeepLink('/other?d=BD3026'), false);
  });

  it('applies a Food place deep link without locking popstate', () => {
    let afterCalled = 0;
    const ok = applyChatDeepLink(
      '/?lens=food&place=f00d5001-0000-4000-8000-000000000001',
      {
        onAfterNavigate: () => {
          afterCalled += 1;
        },
      }
    );

    assert.equal(ok, true);
    assert.equal(afterCalled, 1);
    assert.equal(isApplyingV2Popstate(), false);

    const state = useMapStore.getState();
    assert.equal(state.lens, 'food');
    assert.deepEqual(state.selection, {
      kind: 'place',
      id: 'f00d5001-0000-4000-8000-000000000001',
    });
    assert.equal(state.panel.open, true);
    assert.equal(state.panel.section, 'food');
    assert.equal(state.selectedFoodPinId, 'f00d5001-0000-4000-8000-000000000001');
    assert.equal(state.selectedNewsPinId, null);
    assert.equal(state.selectedAlertId, null);
  });

  it('applies a News story deep link with date, time, and district P-code', () => {
    const ok = applyChatDeepLink(
      '/?lens=news&story=c1a7e8f0-4b2d-4c9a-9f1e-000000000001&date=2026-11-26&time=08:30&d=BD3093'
    );

    assert.equal(ok, true);
    const state = useMapStore.getState();
    assert.equal(state.lens, 'news');
    assert.deepEqual(state.selection, {
      kind: 'story',
      id: 'c1a7e8f0-4b2d-4c9a-9f1e-000000000001',
    });
    assert.equal(state.selectedNewsPinId, 'c1a7e8f0-4b2d-4c9a-9f1e-000000000001');
    assert.equal(state.newsDate, '2026-11-26');
    assert.equal(state.newsScrubberMinute, 8 * 60 + 30);
    assert.equal(state.selectedDistrictPcode, 'BD3093');
    assert.equal(state.selectedDistrictCode, 'tangail');
    assert.equal(state.panel.open, false);
  });

  it('applies a National News story deep link without a district parameter', () => {
    const ok = applyChatDeepLink(
      '/?lens=news&story=c1a7e8f0-4b2d-4c9a-9f1e-000000000002&date=2026-11-26&time=14:15'
    );

    assert.equal(ok, true);
    const state = useMapStore.getState();
    assert.equal(state.lens, 'news');
    assert.equal(state.selectedNewsPinId, 'c1a7e8f0-4b2d-4c9a-9f1e-000000000002');
    assert.equal(state.newsDate, '2026-11-26');
    assert.equal(state.newsScrubberMinute, 14 * 60 + 15);
    assert.equal(state.selectedDistrictPcode, null);
    assert.equal(state.selectedDistrictCode, null);
  });

  it('applies an Official Alert deep link and turns on the alerts overlay', () => {
    const ok = applyChatDeepLink('/?alert=a1e7c0de-0000-4000-8000-000000000007');

    assert.equal(ok, true);
    const state = useMapStore.getState();
    assert.equal(state.overlays.alerts, true);
    assert.equal(state.selectedAlertId, 'a1e7c0de-0000-4000-8000-000000000007');
    assert.equal(state.panel.open, false);
    assert.equal(state.selectedFoodPinId, null);
    assert.equal(state.selectedNewsPinId, null);
  });

  it('suppresses Official Alert deep links when alertsStatus=hidden without clearing weather', () => {
    useMapStore.setState({
      overlays: { alerts: false, weather: true, labels: 'auto' },
    });

    const ok = applyChatDeepLink(
      '/?alert=a1e7c0de-0000-4000-8000-000000000007&alertsStatus=hidden'
    );

    assert.equal(ok, true);
    const state = useMapStore.getState();
    assert.equal(state.overlays.alerts, false);
    assert.equal(state.selectedAlertId, null);
    assert.equal(state.overlays.weather, true);
  });

  it('applies a District Help card deep link with P-code and target section', () => {
    const ok = applyChatDeepLink('/?d=BD6091&s=alerts');

    assert.equal(ok, true);
    const state = useMapStore.getState();
    assert.equal(state.selectedDistrictPcode, 'BD6091');
    assert.equal(state.selectedDistrictCode, 'sylhet');
    assert.deepEqual(state.selection, { kind: 'district', slug: 'sylhet' });
    assert.equal(state.panel.open, true);
    assert.equal(state.panel.section, 'alerts');
  });

  it('drops unsafe or non-map URLs without mutating store or calling callback', () => {
    let afterCalled = 0;
    const unsafe = [
      'https://evil.example/?d=BD3026',
      '//evil.example/?d=BD3026',
      'javascript:alert(1)',
      '/\\evil',
      '/food?place=123',
    ];

    for (const url of unsafe) {
      const ok = applyChatDeepLink(url, {
        onAfterNavigate: () => {
          afterCalled += 1;
        },
      });
      assert.equal(ok, false, `Expected ${url} to be rejected`);
    }

    assert.equal(afterCalled, 0);
    const state = useMapStore.getState();
    assert.equal(state.lens, 'map');
    assert.equal(state.selectedDistrictPcode, null);
    assert.equal(state.panel.open, false);
  });
});
