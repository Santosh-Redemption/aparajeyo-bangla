import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DISTRICT_OFFICE_NAMES_BN } from '../../src/lib/districtOfficeCoords';
import { moveCamera } from '../../src/lib/moveCamera';
import {
  MAP_COPY,
  formatCappedCount,
  formatDuration,
  localizeDigits,
  locateErrorKey,
  reportedByLabel,
  t,
} from '../../src/i18n/map';
import { YouTubeFacade } from '../../src/components/drawer/YouTubeFacade';

describe('AUD-004 district office pin names', () => {
  it('match the boundary file for all 64 districts', () => {
    const geo = JSON.parse(readFileSync('public/data/bangladesh-districts.geojson', 'utf8')) as {
      features: { properties: { district_code: string; district_name: string } }[];
    };
    assert.equal(geo.features.length, 64);
    assert.equal(Object.keys(DISTRICT_OFFICE_NAMES_BN).length, 64);
    for (const { properties } of geo.features) {
      assert.equal(
        DISTRICT_OFFICE_NAMES_BN[properties.district_code]?.en,
        properties.district_name,
        properties.district_code
      );
    }
  });
});

describe('AUD-007 moveCamera', () => {
  const camera = { center: [90.4, 23.7] as [number, number], zoom: 9, duration: 900 };
  const record = () => {
    const calls: { method: string; args: unknown[] }[] = [];
    return {
      calls,
      map: {
        jumpTo: (...args: unknown[]) => calls.push({ method: 'jumpTo', args }),
        flyTo: (...args: unknown[]) => calls.push({ method: 'flyTo', args }),
      },
    };
  };
  const withReducedMotion = (matches: boolean, run: () => void) => {
    const g = globalThis as { window?: unknown };
    const previous = g.window;
    g.window = { matchMedia: () => ({ matches }) };
    try {
      run();
    } finally {
      g.window = previous;
    }
  };

  it('jumps without a duration when reduced motion is on', () => {
    const { map, calls } = record();
    withReducedMotion(true, () => moveCamera(map, camera, { userMove: true }));
    assert.deepEqual(calls, [
      { method: 'jumpTo', args: [{ center: [90.4, 23.7], zoom: 9 }, { userMove: true }] },
    ]);
  });

  it('flies, never marked essential, otherwise', () => {
    const { map, calls } = record();
    withReducedMotion(false, () => moveCamera(map, camera));
    assert.deepEqual(calls, [{ method: 'flyTo', args: [camera, undefined] }]);
  });
});

describe('AUD-046 capped counts', () => {
  it('adds a plus only when the server cut the list short', () => {
    assert.equal(formatCappedCount(5000, true, 'en'), '5,000+');
    assert.equal(formatCappedCount(5000, true, 'bn'), '৫,০০০+');
    assert.equal(formatCappedCount(312, false, 'en'), '312');
    assert.equal(t('food.placesCount', 'en', { n: formatCappedCount(5000, true, 'en') }), '5,000+ places');
  });

  it('names the curated national set', () => {
    assert.equal(t('food.featuredCount', 'en', { n: 840 }), '840 featured places');
    assert.equal(t('food.featuredCount', 'bn', { n: 840 }), 'বাছাই করা ৮৪০টি জায়গা');
  });
});

describe('AUD-071 Bangla digits', () => {
  it('localizes helplines and video lengths in Bangla only', () => {
    assert.equal(localizeDigits('999', 'bn'), '৯৯৯');
    assert.equal(localizeDigits('16263', 'bn'), '১৬২৬৩');
    assert.equal(localizeDigits('1090', 'en'), '1090');
    assert.equal(formatDuration(22 * 60 + 49, 'bn'), '২২:৪৯');
    assert.equal(formatDuration(65, 'en'), '1:05');
  });
});

describe('AUD-059 YouTube facade', () => {
  const props = {
    videoId: 'dQw4w9WgXcQ',
    title: 'Kacchi tour',
    embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
  };

  it('renders a lazy thumbnail and no player before a tap', () => {
    const html = renderToStaticMarkup(createElement(YouTubeFacade, { ...props, language: 'en' }));
    assert.ok(!html.includes('<iframe'));
    assert.ok(!html.includes('youtube-nocookie.com'));
    assert.ok(html.includes('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'));
    assert.ok(html.includes('loading="lazy"'));
    assert.ok(html.includes('aria-label="Play video: Kacchi tour"'));
  });

  it('labels the play button in Bangla', () => {
    const html = renderToStaticMarkup(createElement(YouTubeFacade, { ...props, language: 'bn' }));
    assert.ok(html.includes('aria-label="ভিডিও চালান: Kacchi tour"'));
  });
});

describe('AUD-062 view label', () => {
  it('says the views come from YouTube', () => {
    assert.equal(MAP_COPY['food.viewsUnit'].en, 'YouTube video views');
    assert.equal(MAP_COPY['food.viewsUnit'].bn, 'ইউটিউব ভিউ');
    assert.equal(MAP_COPY['travel.viewsUnit'].en, 'YouTube video views');
  });
});

describe('AUD-008 pin hints and map key', () => {
  it('uses no in-house words and never says click', () => {
    for (const [key, copy] of Object.entries(MAP_COPY)) {
      if (!key.startsWith('tooltip.') && !key.startsWith('news.key.')) continue;
      assert.doesNotMatch(copy.en, /\b(click|bloom|fan|orbit|beats?)\b/i, key);
      assert.doesNotMatch(copy.bn, /ক্লিক|অরবিট/, key);
    }
  });
});

describe('AUD-080 / AUD-081 tour copy', () => {
  const tour = Object.entries(MAP_COPY).filter(([key]) => key.startsWith('onboarding.'));

  it('does not shout', () => {
    for (const [key, copy] of tour) {
      assert.doesNotMatch(copy.en, /!/, key);
      assert.doesNotMatch(copy.bn, /!/, key);
    }
  });

  it('never types the place count into the text', () => {
    for (const [key, copy] of Object.entries(MAP_COPY)) {
      assert.doesNotMatch(copy.en, /840/, key);
      assert.doesNotMatch(copy.bn, /৮৪০/, key);
    }
  });
});

describe('AUD-069 reported-by line', () => {
  it('counts each outlet once', () => {
    const sources = [{ outlet_id: 'a' }, { outlet_id: 'b' }, { outlet_id: 'a' }];
    assert.equal(reportedByLabel(sources, 'en'), 'Reported by 2 outlets');
    assert.equal(reportedByLabel(sources.slice(0, 1), 'en'), 'Reported by 1 outlet');
    assert.equal(reportedByLabel(sources, 'bn'), '২টি গণমাধ্যমে প্রকাশিত');
  });
});

describe('AUD-009 locate messages', () => {
  it('tells permission, timeout and other failures apart', () => {
    assert.equal(locateErrorKey(1), 'locate.denied');
    assert.equal(locateErrorKey(3), 'locate.timeout');
    assert.equal(locateErrorKey(2), 'locate.unavailable');
  });
});
