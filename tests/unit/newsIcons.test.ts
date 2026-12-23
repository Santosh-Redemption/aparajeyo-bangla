import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NEWS_CATEGORIES,
  NEWS_CATEGORY_STYLE,
  OUTLET_SCOPE_META,
  getCorroborationMeta,
} from '@/features/news';
import {
  NEWS_CATEGORY_PIN_FILL,
  NEWS_CATEGORY_SILHOUETTES,
  NEWS_HIGH_SIGNAL_CATEGORIES,
  NEWS_PIN_PALETTE,
  getNewsAlertPipImageId,
  getNewsDcOfficeImageId,
  getNewsOrbitBadgeImageId,
  getNewsPinImageId,
  getNewsStreetStackImageId,
  registerNewsMapIcons,
} from '@/components/map/newsIcons';
import {
  DISTRICT_OFFICE_COORDS,
  getDistrictOfficeCoord,
  getDistrictOfficeLabels,
} from '@/lib/districtOfficeCoords';
import { DISTRICT_SLUG_TO_PCODE } from '@/lib/districtPcodes';
import {
  NewsCategoryIcon,
  legacyCategoryToNewsCategory,
} from '@/components/news/NewsCategoryIcon';
import { t, type MapCopyKey } from '@/i18n/map';
import { renderSummaryWithCitations } from '@/lib/newsCitations';

const FORBIDDEN_NEON_COLORS = [
  '#ec4899',
  '#ef4444',
  '#38bdf8',
  '#f59e0b',
  '#10b981',
  '#8b5cf6',
  '#14b8a6',
  '#6366f1',
];

describe('Broadsheet Ink News icons and category metadata', () => {
  it('covers all 9 NEWS_CATEGORIES with monochrome #172026 color and matching silhouette', () => {
    for (const cat of NEWS_CATEGORIES) {
      const style = NEWS_CATEGORY_STYLE[cat];
      assert.ok(style, `missing style for ${cat}`);
      assert.equal(style.color, '#172026', `${cat} must use #172026`);
      assert.ok(style.icon && style.icon.length > 0, `${cat} must declare icon`);
      assert.ok(
        NEWS_CATEGORY_SILHOUETTES[cat],
        `${cat} must have silhouette geometry`
      );
      assert.equal(
        FORBIDDEN_NEON_COLORS.includes(style.color.toLowerCase()),
        false,
        `${cat} must not use forbidden neon color`
      );
    }
  });

  it('uses slate (not sky) for corroboration 50-69 and emerald for >=70', () => {
    const mid = getCorroborationMeta(60);
    assert.ok(mid.textClass.includes('slate'), '50-69 must use slate textClass');
    assert.equal(mid.textClass.includes('sky'), false, '50-69 must not use sky');

    const high = getCorroborationMeta(75);
    assert.ok(high.textClass.includes('emerald'), '>=70 must use emerald');
  });

  it('uses monochrome slate badges for OUTLET_SCOPE_META', () => {
    for (const [scope, meta] of Object.entries(OUTLET_SCOPE_META)) {
      assert.equal(meta.badgeClass.includes('indigo'), false, `${scope} must not use indigo`);
      assert.equal(meta.badgeClass.includes('sky'), false, `${scope} must not use sky`);
      assert.equal(meta.badgeClass.includes('amber'), false, `${scope} must not use amber`);
    }
  });

  it('defines Direction 3 Signal Hierarchy palette, high-contrast fills, and soft frosted clusters', () => {
    assert.equal(NEWS_PIN_PALETTE.light.rim, '#ffffff');
    assert.equal(NEWS_PIN_PALETTE.dark.rim, '#f1f5f9');
    assert.equal(NEWS_PIN_PALETTE.light.clusterFill, '#f8fafc');
    assert.equal(NEWS_PIN_PALETTE.dark.clusterFill, '#161e27');
    assert.equal(NEWS_PIN_PALETTE.light.clusterRing, '#1e293b');
    assert.equal(NEWS_PIN_PALETTE.dark.clusterRing, '#cbd5e1');
    for (const theme of ['light', 'dark'] as const) {
      const keys = Object.keys(NEWS_PIN_PALETTE[theme]);
      for (const removed of ['ink', 'paper', 'glyphOnInk', 'glyphOnPaper']) {
        assert.equal(
          keys.includes(removed),
          false,
          `NEWS_PIN_PALETTE.${theme} must not contain unused Direction 1/2 key '${removed}'`
        );
      }
    }
    assert.ok(NEWS_HIGH_SIGNAL_CATEGORIES.includes('crime'));
    assert.ok(NEWS_HIGH_SIGNAL_CATEGORIES.includes('weather_disaster'));
    for (const theme of ['light', 'dark'] as const) {
      for (const cat of NEWS_CATEGORIES) {
        const fill = NEWS_CATEGORY_PIN_FILL[theme][cat];
        assert.match(fill, /^#[0-9a-f]{6}$/i, `${theme}.${cat} fill must be hex`);
      }
    }
  });

  it('builds deterministic theme-aware news pin image IDs across all 3 precisions', () => {
    assert.equal(
      getNewsPinImageId('Exact', 'politics', 'light'),
      'news-pin-exact-politics-light'
    );
    assert.equal(
      getNewsPinImageId('Upazila', 'crime', 'dark'),
      'news-pin-upazila-crime-dark'
    );
    assert.equal(
      getNewsPinImageId('District-wide', 'transport', 'light'),
      'news-pin-district-transport-light'
    );
    assert.equal(getNewsAlertPipImageId('dark'), 'news-alert-pip-dark');
  });

  it('keeps registerNewsMapIcons a safe no-op when document is undefined', () => {
    const stubMap = {
      hasImage: () => false,
      addImage: () => {
        throw new Error('should not call addImage without document');
      },
    };
    assert.doesNotThrow(() => {
      registerNewsMapIcons(stubMap as never, 'light');
    });
  });

  it('generates distinct SVG mask IDs for simultaneous HeartPulse icons', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        'div',
        null,
        React.createElement(NewsCategoryIcon, { category: 'health', size: 16 }),
        React.createElement(NewsCategoryIcon, { category: 'health', size: 16 })
      )
    );
    const ids = Array.from(markup.matchAll(/<mask id="([^"]+)"/g), (m) => m[1]);
    assert.equal(ids.length, 2, 'expected 2 mask definitions');
    assert.notEqual(ids[0], ids[1], 'mask IDs must be unique per instance');
  });

  it('falls back unknown category slugs to other (Newspaper)', () => {
    const unknownMarkup = renderToStaticMarkup(
      React.createElement(NewsCategoryIcon, { category: 'future_unknown_cat', size: 16 })
    );
    const otherMarkup = renderToStaticMarkup(
      React.createElement(NewsCategoryIcon, { category: 'other', size: 16 })
    );
    const extractPaths = (html: string) =>
      Array.from(html.matchAll(/d="([^"]+)"/g), (m) => m[1]);
    assert.deepEqual(extractPaths(unknownMarkup), extractPaths(otherMarkup));
  });

  it('maps legacy NewsCategory labels cleanly to Contract NewsCategory slugs', () => {
    assert.equal(legacyCategoryToNewsCategory('Disaster'), 'weather_disaster');
    assert.equal(legacyCategoryToNewsCategory('Infrastructure'), 'civic');
    assert.equal(legacyCategoryToNewsCategory('Politics'), 'politics');
    assert.equal(legacyCategoryToNewsCategory('Economy'), 'economy');
    assert.equal(legacyCategoryToNewsCategory('Crime'), 'crime');
    assert.equal(legacyCategoryToNewsCategory('Local'), 'other');
    assert.equal(legacyCategoryToNewsCategory('All'), 'other');
  });

  it('defines bilingual EN and BN news.key.* strings for MapKeyV2', () => {
    const keys: MapCopyKey[] = [
      'news.key.exact' as MapCopyKey,
      'news.key.upazila' as MapCopyKey,
      'news.key.district' as MapCopyKey,
      'news.key.cluster' as MapCopyKey,
      'news.key.travelAlert' as MapCopyKey,
    ];
    for (const key of keys) {
      const en = t(key, 'en');
      const bn = t(key, 'bn');
      assert.ok(en && en !== key, `${key} missing EN copy`);
      assert.ok(bn && bn !== key, `${key} missing BN copy`);
    }
  });

  it('renders summary [Outlet] citation chips in monochrome slate (no sky classes)', () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        'p',
        null,
        renderSummaryWithCitations(
          'Traffic stalled near Farmgate [Prothom Alo].',
          [
            {
              outlet_id: 'prothom-alo',
              outlet_name_en: 'Prothom Alo',
              outlet_name_bn: 'প্রথম আলো',
              outlet_scope: 'national',
              language: 'en',
              is_wire_duplicate: false,
              title: 'Traffic report',
              url: 'https://www.prothomalo.com/example',
              published_time: '2026-12-24T12:00:00+06:00',
            },
          ],
          false
        )
      )
    );
    assert.ok(markup.includes('Prothom Alo'));
    assert.equal(markup.includes('sky-'), false, 'citation chips must not use sky classes');
  });
});

describe('DC Office coordinates, labels, and orbit sprite icons', () => {
  it('returns Dhaka DC Office coordinates and copies fallback for unknown pcode', () => {
    assert.deepEqual(getDistrictOfficeCoord('BD3026', [90, 23]), [90.4111, 23.7104]);
    const fallback: readonly [number, number] = [90, 23];
    const resolved = getDistrictOfficeCoord('BD9999', fallback);
    assert.deepEqual(resolved, [90, 23]);
    assert.notEqual(resolved, fallback, 'fallback must be returned as a new array copy');
  });

  it('returns bilingual DC Office labels and falls back cleanly for unknown pcode', () => {
    const dhaka = getDistrictOfficeLabels('BD3026');
    assert.equal(dhaka.en, 'DC OFFICE · DHAKA');
    assert.equal(dhaka.bn, 'জেলা প্রশাসকের কার্যালয় · ঢাকা');
    assert.equal(dhaka.shortEn, 'Dhaka DC Office');
    assert.equal(dhaka.shortBn, 'ঢাকা জেলা প্রশাসকের কার্যালয়');

    const fallback = getDistrictOfficeLabels('BD9999');
    assert.equal(fallback.en, 'DC OFFICE');
    assert.equal(fallback.bn, 'জেলা প্রশাসকের কার্যালয়');
    assert.ok(fallback.shortEn.length > 0);
    assert.ok(fallback.shortBn.length > 0);
  });

  it('keeps every DISTRICT_OFFICE_COORDS key in DISTRICT_SLUG_TO_PCODE within Bangladesh bounds', () => {
    const slugs = Object.keys(DISTRICT_OFFICE_COORDS);
    assert.ok(slugs.length >= 22, 'expected DC Office coords for major districts');
    for (const slug of slugs) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(DISTRICT_SLUG_TO_PCODE, slug),
        `unknown district slug '${slug}'`
      );
      const [lng, lat] = DISTRICT_OFFICE_COORDS[slug];
      assert.ok(lng >= 88 && lng <= 93, `${slug} lng ${lng} out of Bangladesh bounds`);
      assert.ok(lat >= 20.5 && lat <= 26.8, `${slug} lat ${lat} out of Bangladesh bounds`);
    }
  });

  it('builds deterministic theme-aware DC Office crest and orbit badge image IDs', () => {
    assert.equal(getNewsDcOfficeImageId('light'), 'news-dc-office-light');
    assert.equal(getNewsDcOfficeImageId('dark'), 'news-dc-office-dark');
    assert.equal(getNewsOrbitBadgeImageId('light'), 'news-orbit-badge-light');
    assert.equal(getNewsOrbitBadgeImageId('dark'), 'news-orbit-badge-dark');
    assert.equal(getNewsStreetStackImageId('crime', 'light'), 'news-street-stack-crime-light');
    assert.equal(getNewsStreetStackImageId('politics', 'dark'), 'news-street-stack-politics-dark');
  });

  it('registers news-dc-office-light and news-orbit-badge-light at pixelRatio 2 when canvas is available', () => {
    const prevDocument = globalThis.document;
    const prevPath2D = globalThis.Path2D;
    const added = new Map<string, { data: ImageData; options: { pixelRatio?: number } | undefined }>();
    const noop = () => {};
    const makeCtx = (w: number, h: number) => ({
      clearRect: noop,
      save: noop,
      restore: noop,
      scale: noop,
      translate: noop,
      rotate: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      arc: noop,
      rect: noop,
      fillRect: noop,
      fill: noop,
      stroke: noop,
      drawImage: noop,
      getImageData: () => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineJoin: 'round',
      lineCap: 'round',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
    });

    try {
      (globalThis as Record<string, unknown>).Path2D = class MockPath2D {};
      (globalThis as Record<string, unknown>).document = {
        createElement: () => {
          const canvas = {
            width: 0,
            height: 0,
            getContext: () => makeCtx(canvas.width, canvas.height),
          };
          return canvas;
        },
      };

      const stubMap = {
        hasImage: (id: string) => added.has(id),
        addImage: (id: string, data: ImageData, options?: { pixelRatio?: number }) => {
          added.set(id, { data, options });
        },
      };

      registerNewsMapIcons(stubMap as never, 'light');

      const dcOffice = added.get('news-dc-office-light');
      const badge = added.get('news-orbit-badge-light');
      assert.ok(dcOffice, 'expected news-dc-office-light to be registered');
      assert.equal(dcOffice.data.width, 88);
      assert.equal(dcOffice.data.height, 88);
      assert.equal(dcOffice.options?.pixelRatio, 2);

      assert.ok(badge, 'expected news-orbit-badge-light to be registered');
      assert.equal(badge.data.width, 48);
      assert.equal(badge.data.height, 30);
      assert.equal(badge.options?.pixelRatio, 2);

      const crimeStack = added.get('news-street-stack-crime-light');
      assert.ok(crimeStack, 'expected news-street-stack-crime-light to be registered');
      assert.equal(crimeStack.data.width, 88);
      assert.equal(crimeStack.data.height, 88);
      assert.equal(crimeStack.options?.pixelRatio, 2);
    } finally {
      (globalThis as Record<string, unknown>).document = prevDocument;
      (globalThis as Record<string, unknown>).Path2D = prevPath2D;
    }
  });
});
