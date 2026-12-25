import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { observeFirstEntry } from '@/components/home/motion/useReplayInView';
import { WeatherColorKey } from '@/components/map/WeatherTimeBar';
import { WEATHER_RAIN_SCALE } from '@/components/map/layers/weather';
import {
  formatBstHourLabel,
  formatWeatherOffsetLabel,
  isOutsideDhakaTime,
} from '@/lib/weatherUi';
import { useMapStore, useSiteTheme } from '@/store/useMapStore';

describe('weather offsets are said the way people say them (AUD-122)', () => {
  it('says Now at offset 0', () => {
    assert.equal(formatWeatherOffsetLabel(0, 4, 'en'), 'Now');
    assert.equal(formatWeatherOffsetLabel(0, 4, 'bn'), 'এখন');
  });

  it('names the wait and the clock hour for future hours', () => {
    assert.equal(formatWeatherOffsetLabel(3, 7, 'en'), 'In 3h · 7 AM');
    assert.equal(formatWeatherOffsetLabel(3, 7, 'bn'), '৩ ঘণ্টা পর · সকাল ৭টা');
    assert.equal(formatWeatherOffsetLabel(15, 19, 'en'), 'In 15h · 7 PM');
    assert.equal(formatWeatherOffsetLabel(12, 12, 'en'), 'In 12h · 12 PM');
    assert.equal(formatWeatherOffsetLabel(6, 0, 'en'), 'In 6h · 12 AM');
  });

  it('never shows a Latin digit in Bangla', () => {
    for (let offset = 0; offset < 24; offset++) {
      for (let hour = 0; hour < 24; hour++) {
        assert.doesNotMatch(formatWeatherOffsetLabel(offset, hour, 'bn'), /[0-9]/);
      }
    }
  });
});

describe('Dhaka time is named only to visitors elsewhere (AUD-014)', () => {
  it('treats only UTC+6 as Dhaka time', () => {
    assert.equal(isOutsideDhakaTime(-360), false);
    assert.equal(isOutsideDhakaTime(-330), true);
    assert.equal(isOutsideDhakaTime(0), true);
    assert.equal(isOutsideDhakaTime(300), true);
  });

  it('adds the note to hour labels outside Dhaka, never "BST"', () => {
    assert.equal(formatBstHourLabel(14, 'en', -360), '14:00');
    assert.equal(formatBstHourLabel(14, 'bn', -360), '১৪:০০');
    assert.equal(formatBstHourLabel(14, 'en', 0), '14:00 · Dhaka time');
    assert.equal(formatBstHourLabel(14, 'bn', 0), '১৪:০০ · ঢাকার সময়');
  });
});

describe('the time bar carries a colour key (AUD-116)', () => {
  const render = (props: Partial<Parameters<typeof WeatherColorKey>[0]>) =>
    renderToStaticMarkup(
      createElement(WeatherColorKey, {
        language: 'en',
        metric: 'rain',
        theme: 'light',
        timeLabel: null,
        ...props,
      })
    );
  const steps = (html: string) =>
    [...html.matchAll(/<li[^>]*>.*?<\/li>/g)].map((m) => m[0].replace(/<[^>]+>/g, ''));

  it('shows the five rain steps in the map colours of the theme', () => {
    for (const theme of ['light', 'dark'] as const) {
      const html = render({ theme });
      assert.deepEqual(steps(html), ['0', '2.5', '7.5', '15', '30+']);
      for (const stop of WEATHER_RAIN_SCALE[theme].filter((s) => s.value !== 0.2)) {
        assert.ok(html.includes(stop.color), `${theme} ${stop.color}`);
      }
    }
  });

  it('switches to the temperature ramp', () => {
    assert.deepEqual(steps(render({ metric: 'temp' })), ['≤12', '18', '25', '32', '38', '42+']);
  });

  it('uses Bangla digits and shows the time label it is given', () => {
    const html = render({ language: 'bn', timeLabel: '৩ ঘণ্টা পর · সকাল ৭টা' });
    assert.deepEqual(steps(html), ['০', '২.৫', '৭.৫', '১৫', '৩০+']);
    assert.match(html, /৩ ঘণ্টা পর · সকাল ৭টা/);
  });
});

describe('scroll reveals play once (AUD-136)', () => {
  type Entry = {
    isIntersecting: boolean;
    intersectionRatio: number;
    boundingClientRect: { height: number };
    intersectionRect: { height: number };
  };
  const entry = (ratio: number): Entry => ({
    isIntersecting: ratio > 0,
    intersectionRatio: ratio,
    boundingClientRect: { height: 200 },
    intersectionRect: { height: 200 * ratio },
  });

  it('enters once, then stops watching, whatever scrolling follows', () => {
    let notify: (entries: Entry[]) => void = () => {};
    let disconnected = 0;
    const globals = globalThis as Record<string, unknown>;
    const prevObserver = globals.IntersectionObserver;
    const prevWindow = globals.window;
    globals.window = { innerHeight: 800 };
    globals.IntersectionObserver = class {
      constructor(callback: (entries: Entry[]) => void) {
        notify = callback;
      }
      observe() {}
      disconnect() {
        disconnected++;
      }
    };

    try {
      let entered = 0;
      observeFirstEntry({} as Element, 0.25, () => entered++);
      notify([entry(0.1)]);
      assert.equal(entered, 0);
      notify([entry(0.6)]);
      notify([entry(0)]);
      notify([entry(0.9)]);
      assert.equal(entered, 1);
      assert.equal(disconnected, 1);
    } finally {
      globals.IntersectionObserver = prevObserver;
      globals.window = prevWindow;
    }
  });

  it('passes stepped thresholds and fires tallEnough fallback on short viewports', () => {
    let notify: (entries: Entry[]) => void = () => {};
    let receivedThresholds: number[] = [];
    const globals = globalThis as Record<string, unknown>;
    const prevObserver = globals.IntersectionObserver;
    const prevWindow = globals.window;
    globals.window = { innerHeight: 375 };
    globals.IntersectionObserver = class {
      constructor(
        callback: (entries: Entry[]) => void,
        options?: { threshold?: number | number[] }
      ) {
        notify = callback;
        receivedThresholds = Array.isArray(options?.threshold) ? options.threshold : [];
      }
      observe() {}
      disconnect() {}
    };

    try {
      let entered = 0;
      observeFirstEntry({} as Element, 0.22, () => entered++);
      assert.ok(receivedThresholds.length > 2, 'expected intermediate thresholds');
      assert.equal(receivedThresholds[receivedThresholds.length - 1], 0.22);
      // Tall section (1850px) inside 375px viewport max ratio ~0.20 < 0.22, intersectionRect >= 375 * 0.22 = 82.5
      notify([
        {
          isIntersecting: true,
          intersectionRatio: 0.05,
          boundingClientRect: { height: 1850 },
          intersectionRect: { height: 95 },
        },
      ]);
      assert.equal(entered, 1);
    } finally {
      globals.IntersectionObserver = prevObserver;
      globals.window = prevWindow;
    }
  });
});

describe('/home follows the saved site theme (AUD-143)', () => {
  it('renders light on the server even when the saved theme is dark', () => {
    const prev = useMapStore.getState().theme;
    useMapStore.setState({ theme: 'dark' });
    try {
      const Probe = () => createElement('i', null, useSiteTheme());
      assert.equal(renderToStaticMarkup(createElement(Probe)), '<i>light</i>');
    } finally {
      useMapStore.setState({ theme: prev });
    }
  });

  it('keeps no second theme setting on /home', () => {
    const files = ['src/app/home', 'src/components/home'].flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.tsx?$/.test(name))
        .map((name) => join(dir, name))
    );
    const readers = files.filter((file) => /homeTheme|toggleHomeTheme/i.test(readFileSync(file, 'utf8')));
    assert.deepEqual(readers, []);
  });
});
