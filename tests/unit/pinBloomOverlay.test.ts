import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  alertGroupToBloomModel,
  foodGroupToBloomModel,
  shouldShowBloomHalo,
  travelGroupToBloomModel,
} from '@/components/map/PinBloomOverlay';
import {
  NATIVE_BLOOM_GUARD_EVENTS,
  advanceZoomWaterMark,
  attachNativeBloomEventGuards,
  dismissActiveBloomEscape,
  hasActiveBloomEscape,
  registerActiveBloomEscape,
  shouldDismissBloomOnZoom,
} from '@/components/map/bloomEventGuards';
import { FOOD_CATEGORY_PIN_FILL } from '@/components/map/foodIcons';
import { TRAVEL_CATEGORY_PIN_FILL } from '@/components/map/travelIcons';
import { ALERT_SEVERITY_PIN_FILL } from '@/components/map/alertIcons';
import type { FoodBloomGroup } from '@/components/map/layers/food';
import type { TravelBloomGroup } from '@/components/map/layers/travel';
import type { AlertBloomGroup } from '@/components/map/layers/alerts';

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function contrastAgainstWhite(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum =
    0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  return 1.05 / (lum + 0.05);
}

describe('shouldShowBloomHalo', () => {
  it('hides halo only for street_fan with itemCount <= 2', () => {
    assert.equal(shouldShowBloomHalo('street_fan', 0), false);
    assert.equal(shouldShowBloomHalo('street_fan', 1), false);
    assert.equal(shouldShowBloomHalo('street_fan', 2), false);
    assert.equal(shouldShowBloomHalo('street_fan', 3), true);
    assert.equal(shouldShowBloomHalo('street_fan', 6), true);
    assert.equal(shouldShowBloomHalo('mini_orbital', 1), true);
    assert.equal(shouldShowBloomHalo('mini_orbital', 2), true);
    assert.equal(shouldShowBloomHalo('mini_orbital', 8), true);
  });
});

describe('foodGroupToBloomModel', () => {
  it('preserves IDs, counts, WCAG hex fills, hasVideo, and non-empty silhouettes', () => {
    const group: FoodBloomGroup = {
      id: 'food-stack-1',
      kind: 'street_fan',
      coordinates: [90.4125, 23.8103],
      districtId: 'BD3026',
      labelEn: 'Dhanmondi Food Street',
      labelBn: 'ধানমন্ডি ফুড স্ট্রিট',
      totalCount: 2,
      hasVideo: true,
      memberIds: ['f1', 'f2'],
      items: [
        {
          id: 'f1',
          category: 'restaurant',
          nameEn: 'Star Kabab',
          nameBn: 'স্টার কাবাব',
          hasVideo: true,
          viewCount: 1200,
          rating: 4.5,
          coordinates: [90.4125, 23.8103],
        },
        {
          id: 'f2',
          category: 'tea_stall',
          nameEn: null,
          nameBn: 'মামার চা',
          hasVideo: false,
          viewCount: 300,
          rating: 4.1,
          coordinates: [90.4126, 23.8103],
        },
      ],
      categories: [
        {
          category: 'restaurant',
          count: 1,
          hasVideo: true,
          memberIds: ['f1'],
          items: [],
        },
        {
          category: 'tea_stall',
          count: 1,
          hasVideo: false,
          memberIds: ['f2'],
          items: [],
        },
      ],
    };

    const model = foodGroupToBloomModel(group);
    assert.equal(model.id, 'food-stack-1');
    assert.equal(model.overlay, 'food');
    assert.equal(model.kind, 'street_fan');
    assert.deepEqual(model.coordinates, [90.4125, 23.8103]);
    assert.equal(model.totalCount, 2);
    assert.deepEqual(model.memberIds, ['f1', 'f2']);

    assert.equal(model.items.length, 2);
    assert.equal(model.items[0].id, 'f1');
    assert.equal(model.items[0].hasVideo, true);
    assert.equal(model.items[0].fillLight, FOOD_CATEGORY_PIN_FILL.light.restaurant);
    assert.equal(model.items[0].fillDark, FOOD_CATEGORY_PIN_FILL.dark.restaurant);
    assert.ok(contrastAgainstWhite(model.items[0].fillLight) >= 4.5);
    assert.ok(contrastAgainstWhite(model.items[0].fillDark) >= 4.5);
    assert.ok(model.items[0].silhouette.paths.length > 0);

    assert.equal(model.items[1].id, 'f2');
    assert.equal(model.items[1].hasVideo, false);
    assert.equal(model.items[1].labelEn, 'মামার চা');
    assert.equal(model.items[1].fillLight, FOOD_CATEGORY_PIN_FILL.light.tea_stall);
    assert.equal(model.items[1].fillDark, FOOD_CATEGORY_PIN_FILL.dark.tea_stall);
    assert.ok(model.items[1].silhouette.paths.length > 0);

    assert.equal(model.categories.length, 2);
    assert.equal(model.categories[0].key, 'restaurant');
    assert.equal(model.categories[0].count, 1);
    assert.deepEqual(model.categories[0].memberIds, ['f1']);
    assert.ok(model.categories[0].silhouette.paths.length > 0);
  });
});

describe('travelGroupToBloomModel', () => {
  it('preserves IDs, counts, WCAG hex fills, hasVideo, and non-empty silhouettes', () => {
    const group: TravelBloomGroup = {
      id: 'travel-hub-1',
      kind: 'mini_orbital',
      coordinates: [91.9776, 21.4272],
      districtId: 'BD2022',
      labelEn: "Cox's Bazar Coast",
      labelBn: 'কক্সবাজার সৈকত',
      totalCount: 7,
      hasVideo: true,
      memberIds: ['t1', 't2', 't3', 't4', 't5', 't6', 't7'],
      items: [
        {
          id: 't1',
          category: 'beach_coast',
          nameEn: 'Inani Beach',
          nameBn: 'ইনানী সৈকত',
          hasVideo: true,
          viewCount: 5400,
          rating: 4.8,
          coordinates: [91.9776, 21.4272],
        },
        {
          id: 't2',
          category: 'island',
          nameEn: "Saint Martin's",
          nameBn: 'সেন্ট মার্টিন',
          hasVideo: false,
          viewCount: 4100,
          rating: 4.7,
          coordinates: [91.9777, 21.4272],
        },
      ],
      categories: [
        {
          category: 'beach_coast',
          count: 4,
          hasVideo: true,
          memberIds: ['t1', 't3', 't4', 't5'],
          items: [],
        },
        {
          category: 'island',
          count: 3,
          hasVideo: false,
          memberIds: ['t2', 't6', 't7'],
          items: [],
        },
      ],
    };

    const model = travelGroupToBloomModel(group);
    assert.equal(model.id, 'travel-hub-1');
    assert.equal(model.overlay, 'travel');
    assert.equal(model.kind, 'mini_orbital');
    assert.equal(model.totalCount, 7);
    assert.equal(model.memberIds.length, 7);

    assert.equal(model.items[0].hasVideo, true);
    assert.equal(model.items[0].fillLight, TRAVEL_CATEGORY_PIN_FILL.light.beach_coast);
    assert.equal(model.items[0].fillDark, TRAVEL_CATEGORY_PIN_FILL.dark.beach_coast);
    assert.ok(contrastAgainstWhite(model.items[0].fillLight) >= 4.5);
    assert.ok(contrastAgainstWhite(model.items[0].fillDark) >= 4.5);
    assert.ok(model.items[0].silhouette.paths.length > 0);

    assert.equal(model.categories[0].key, 'beach_coast');
    assert.equal(model.categories[0].count, 4);
    assert.equal(model.categories[1].key, 'island');
    assert.equal(model.categories[1].count, 3);
    assert.ok(model.categories[1].silhouette.paths.length > 0);
  });
});

describe('alertGroupToBloomModel', () => {
  it('preserves IDs, counts, severityGlyph, WCAG hex fills, and non-empty silhouettes', () => {
    const group: AlertBloomGroup = {
      id: 'alert-stack-1',
      kind: 'street_fan',
      coordinates: [91.8325, 22.3569],
      districtId: 'BD2015',
      labelEn: 'Chattogram Alerts',
      labelBn: 'চট্টগ্রাম সতর্কতা',
      totalCount: 3,
      highestSeverity: 'extreme',
      memberIds: ['a1', 'a2', 'a3'],
      items: [
        {
          id: 'a1',
          category: 'weather_cyclone',
          severity: 'extreme',
          precision: 'Exact',
          agencyEn: 'BMD',
          agencyBn: 'বিএমডি',
          headlineEn: 'Great Danger Signal 10',
          headlineBn: 'মহাবিপদ সংকেত ১০',
          coordinates: [91.8325, 22.3569],
        },
        {
          id: 'a2',
          category: 'flood',
          severity: 'moderate',
          precision: 'District-wide',
          agencyEn: 'FFWC',
          agencyBn: 'এফএফডব্লিউসি',
          headlineEn: 'River level rising',
          headlineBn: 'নদীর পানি বাড়ছে',
          coordinates: [91.8326, 22.3569],
        },
        {
          id: 'a3',
          category: 'cyber',
          severity: 'minor',
          precision: 'National',
          agencyEn: 'BGD e-GOV CIRT',
          agencyBn: 'সিআইআরটি',
          headlineEn: 'Phishing advisory',
          headlineBn: 'ফিশিং সতর্কতা',
          coordinates: [91.8327, 22.3569],
        },
      ],
      categories: [
        {
          category: 'weather_cyclone',
          highestSeverity: 'extreme',
          count: 1,
          memberIds: ['a1'],
          items: [],
        },
        {
          category: 'flood',
          highestSeverity: 'moderate',
          count: 1,
          memberIds: ['a2'],
          items: [],
        },
        {
          category: 'cyber',
          highestSeverity: 'minor',
          count: 1,
          memberIds: ['a3'],
          items: [],
        },
      ],
    };

    const model = alertGroupToBloomModel(group);
    assert.equal(model.id, 'alert-stack-1');
    assert.equal(model.overlay, 'alerts');
    assert.equal(model.kind, 'street_fan');
    assert.equal(model.totalCount, 3);
    assert.deepEqual(model.memberIds, ['a1', 'a2', 'a3']);

    assert.equal(model.items[0].severityGlyph, '!');
    assert.equal(model.items[0].fillLight, ALERT_SEVERITY_PIN_FILL.light.extreme);
    assert.equal(model.items[0].fillDark, ALERT_SEVERITY_PIN_FILL.dark.extreme);
    assert.equal(model.items[0].severityColorLight, ALERT_SEVERITY_PIN_FILL.light.extreme);
    assert.equal(model.items[0].severityColorDark, ALERT_SEVERITY_PIN_FILL.dark.extreme);
    assert.ok(contrastAgainstWhite(model.items[0].fillLight) >= 4.5);
    assert.ok(contrastAgainstWhite(model.items[0].fillDark) >= 4.5);
    assert.ok(model.items[0].silhouette.paths.length > 0);

    assert.equal(model.items[1].severityGlyph, '▲');
    assert.equal(model.items[1].fillLight, ALERT_SEVERITY_PIN_FILL.light.moderate);
    assert.equal(model.items[1].fillDark, ALERT_SEVERITY_PIN_FILL.dark.moderate);
    assert.ok(contrastAgainstWhite(model.items[1].fillDark) >= 4.5);
    assert.ok(model.items[1].silhouette.paths.length > 0);

    assert.equal(model.items[2].severityGlyph, 'i');
    assert.equal(model.items[2].fillLight, ALERT_SEVERITY_PIN_FILL.light.minor);
    assert.equal(model.items[2].fillDark, ALERT_SEVERITY_PIN_FILL.dark.minor);
    assert.ok(model.items[2].silhouette.paths.length > 0);

    assert.equal(model.categories[0].key, 'weather_cyclone');
    assert.equal(model.categories[0].fillLight, ALERT_SEVERITY_PIN_FILL.light.extreme);
    assert.ok(model.categories[0].silhouette.paths.length > 0);
  });

  it('normalizes unknown categories and severities safely', () => {
    const group = {
      id: 'alert-unknown',
      kind: 'mini_orbital' as const,
      coordinates: [90.4, 23.8] as [number, number],
      districtId: null,
      labelEn: 'Unknown',
      labelBn: 'অজানা',
      totalCount: 1,
      highestSeverity: 'unknown_sev' as never,
      memberIds: ['u1'],
      items: [
        {
          id: 'u1',
          category: 'unknown_cat' as never,
          severity: 'unknown_sev' as never,
          precision: 'District-wide' as const,
          agencyEn: 'Agency',
          agencyBn: 'সংস্থা',
          headlineEn: '',
          headlineBn: '',
          coordinates: [90.4, 23.8] as [number, number],
        },
      ],
      categories: [
        {
          category: 'unknown_cat' as never,
          highestSeverity: 'unknown_sev' as never,
          count: 1,
          memberIds: ['u1'],
          items: [],
        },
      ],
    };

    const model = alertGroupToBloomModel(group);
    assert.equal(model.items[0].severityGlyph, '▲');
    assert.equal(model.items[0].fillLight, ALERT_SEVERITY_PIN_FILL.light.moderate);
    assert.equal(model.items[0].labelEn, 'Multi-Hazard');
    assert.ok(model.items[0].silhouette.paths.length > 0);
    assert.equal(model.categories[0].key, 'multi_hazard');
    assert.ok(model.categories[0].silhouette.paths.length > 0);
  });
});

describe('PinBloomOverlay source safety', () => {
  it('contains zero innerHTML or dangerouslySetInnerHTML usage', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/components/map/PinBloomOverlay.tsx'),
      'utf8'
    );
    assert.equal(/innerHTML/.test(src), false);
    assert.equal(/dangerouslySetInnerHTML/.test(src), false);
    assert.equal(/outerHTML/.test(src), false);
  });

  it('keys activeContainer on stable ID and resets openForBloomId on cleanup in both bloom overlays', () => {
    for (const file of [
      'src/components/map/NewsBloomOverlay.tsx',
      'src/components/map/PinBloomOverlay.tsx',
    ]) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      assert.ok(
        /const activeContainer = useMemo\([\s\S]*?\[map, activeId\]\);/.test(src),
        `${file} activeContainer must depend on [map, activeId]`
      );
      assert.ok(
        src.includes('attachNativeBloomEventGuards(activeContainer)'),
        `${file} must attach native bloom event guards`
      );
      assert.ok(
        src.includes('setOpenForBloomId(null)'),
        `${file} must reset openForBloomId to null on cleanup`
      );
      assert.ok(
        src.includes('activeMarkerRef.current?.setLngLat'),
        `${file} must sync marker coordinates via setLngLat`
      );
    }
  });
});

describe('attachNativeBloomEventGuards', () => {
  it('stops propagation for all native guard events and removes listeners on cleanup', () => {
    const listeners = new Map<string, Set<(e: Event) => void>>();
    const el = {
      addEventListener(type: string, fn: EventListenerOrEventListenerObject) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn as (e: Event) => void);
      },
      removeEventListener(type: string, fn: EventListenerOrEventListenerObject) {
        listeners.get(type)?.delete(fn as (e: Event) => void);
      },
    } as unknown as HTMLElement;

    const detach = attachNativeBloomEventGuards(el);

    for (const eventName of NATIVE_BLOOM_GUARD_EVENTS) {
      let stopped = false;
      const fakeEvent = {
        stopPropagation() {
          stopped = true;
        },
      } as unknown as Event;
      const set = listeners.get(eventName);
      assert.ok(set && set.size === 1, `expected listener registered for ${eventName}`);
      for (const fn of set) fn(fakeEvent);
      assert.equal(stopped, true, `expected stopPropagation called for ${eventName}`);
    }

    detach();
    for (const eventName of NATIVE_BLOOM_GUARD_EVENTS) {
      assert.equal(
        listeners.get(eventName)?.size ?? 0,
        0,
        `expected listener removed for ${eventName}`
      );
    }
  });
});

describe('shouldDismissBloomOnZoom', () => {
  it('dismisses only when zooming out across or below the threshold', () => {
    assert.equal(shouldDismissBloomOnZoom(8.0, 8.5, 10.05), false);
    assert.equal(shouldDismissBloomOnZoom(9.0, 11.5, 10.05), false);
    assert.equal(shouldDismissBloomOnZoom(11.5, 10.0, 10.05), true);
    assert.equal(shouldDismissBloomOnZoom(13.0, 12.0, 10.05), false);
    assert.equal(shouldDismissBloomOnZoom(10.0, 10.0, 10.05), false);
  });

  it('dismisses on slow zoom-out using advanceZoomWaterMark and never on zoom-in (CORE-4)', () => {
    let wm = 11.2;
    let dismissedAt: number | null = null;
    for (let i = 1; i <= 200; i++) {
      const z = 11.2 - i * 0.006;
      wm = advanceZoomWaterMark(wm, z);
      if (shouldDismissBloomOnZoom(wm, z, 10.05)) {
        dismissedAt = z;
        break;
      }
    }
    assert.ok(dismissedAt !== null, 'expected slow zoom-out to dismiss bloom');
    assert.ok(dismissedAt <= 10.05, `expected dismissal at <= 10.05, got ${dismissedAt}`);

    let zoomInWm = 8.5;
    for (let i = 1; i <= 50; i++) {
      const z = 8.5 + i * 0.06;
      zoomInWm = advanceZoomWaterMark(zoomInWm, z);
      assert.equal(shouldDismissBloomOnZoom(zoomInWm, z, 10.05), false);
    }
  });
});

describe('active bloom Escape registry', () => {
  it('registers, dismisses once, disposes cleanly, and guards against stale disposers', () => {
    assert.equal(hasActiveBloomEscape(), false);
    assert.equal(dismissActiveBloomEscape(), false);

    let closedA = 0;
    const disposeA = registerActiveBloomEscape(() => {
      closedA += 1;
    });
    assert.equal(hasActiveBloomEscape(), true);
    assert.equal(dismissActiveBloomEscape(), true);
    assert.equal(closedA, 1);
    assert.equal(hasActiveBloomEscape(), false);
    assert.equal(dismissActiveBloomEscape(), false);
    assert.equal(closedA, 1);

    const disposeA2 = registerActiveBloomEscape(() => {
      closedA += 1;
    });
    assert.equal(hasActiveBloomEscape(), true);
    disposeA2();
    assert.equal(hasActiveBloomEscape(), false);

    let closedB = 0;
    const staleDisposeA = registerActiveBloomEscape(() => {
      closedA += 1;
    });
    const disposeB = registerActiveBloomEscape(() => {
      closedB += 1;
    });
    staleDisposeA();
    assert.equal(hasActiveBloomEscape(), true);
    assert.equal(dismissActiveBloomEscape(), true);
    assert.equal(closedA, 1);
    assert.equal(closedB, 1);
    disposeB();
    assert.equal(hasActiveBloomEscape(), false);
  });

  it('does not attach window keydown listeners directly inside bloom overlays', () => {
    for (const file of [
      'src/components/map/NewsBloomOverlay.tsx',
      'src/components/map/PinBloomOverlay.tsx',
    ]) {
      const src = readFileSync(resolve(process.cwd(), file), 'utf8');
      assert.equal(
        /window\.addEventListener\(\s*['"]keydown['"]/.test(src),
        false,
        `${file} must delegate Escape handling via registerActiveBloomEscape instead of window.addEventListener('keydown')`
      );
      assert.ok(
        src.includes('registerActiveBloomEscape'),
        `${file} must register Escape dismissal via registerActiveBloomEscape`
      );
    }
  });
});

describe('pinBloom.css regression checks', () => {
  it('defines high-specificity open close hover, reduced-motion pill, and visible focus-visible outlines', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'src/components/map/pinBloom.css'),
      'utf8'
    );
    assert.ok(
      css.includes('.news-bloom-root.is-open .news-bloom-close:hover'),
      'close hover selector must include .news-bloom-root.is-open'
    );

    const reducedMotionBlocks = css.match(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/g
    );
    assert.ok(
      reducedMotionBlocks &&
        reducedMotionBlocks.some((block) => block.includes('.news-bloom-pill')),
      '.news-bloom-pill must appear inside @media (prefers-reduced-motion: reduce)'
    );

    for (const selector of [
      '.news-bloom-root.is-open .news-bloom-pin:focus-visible',
      '.news-bloom-root.is-open .news-bloom-beat:focus-visible',
      '.news-bloom-root.is-open .news-bloom-close:focus-visible',
      '.pin-bloom-hub-label:focus-visible',
    ]) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matches = [
        ...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g')),
      ];
      assert.ok(matches.length > 0, `expected rule for ${selector}`);
      assert.ok(
        matches.some((m) => /outline:\s*2px solid/.test(m[1])),
        `${selector} must define a visible outline`
      );
      assert.ok(
        matches.every((m) => !/outline:\s*none/.test(m[1])),
        `${selector} must not set outline: none`
      );
    }
  });
});
