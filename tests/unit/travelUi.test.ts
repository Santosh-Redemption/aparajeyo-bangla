import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { LngLatBounds } from 'maplibre-gl';
import {
  TRAVEL_CATEGORIES,
  TRAVEL_SEASONS,
  getTravelDeepLink,
  getTravelDisplayName,
  getTravelYouTubeEmbedUrl,
} from '../../src/features/travel';
import {
  categoryToTravelGlyph,
  computeValidTravelBbox,
  getTopTravelCategories,
  getTravelCategoryLabel,
  getTravelSeasonLabel,
  isTravelCategory,
  isTravelPinSort,
  isTravelSeason,
  resolveTravelStatusSlot,
} from '../../src/lib/travelMeta';
import { getNewsLayerFilters } from '../../src/components/map/layers/news';
import { buildTravelLayers } from '../../src/components/map/layers/travel';
import {
  renderTravelClusterTooltip,
  renderTravelPinTooltip,
  type TooltipDocumentLike,
  type TooltipElementLike,
} from '../../src/lib/mapTooltip';
import {
  areTravelCoordsEqual,
  shouldTriggerTravelFlyTo,
} from '../../src/components/map/hooks/useTravelPinsSync';

interface FakeNode extends TooltipElementLike<FakeNode> {
  children: FakeNode[];
}

function makeFakeDoc(): { doc: TooltipDocumentLike<FakeNode>; makeNode: (tag: string) => FakeNode } {
  const makeNode = (tagName: string): FakeNode => ({
    tagName,
    className: '',
    textContent: null,
    style: {},
    children: [],
    appendChild(child: FakeNode) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...nodes: FakeNode[]) {
      this.children = [...nodes];
    },
  });
  return {
    doc: { createElement: makeNode },
    makeNode,
  };
}

function collectText(node: FakeNode): string {
  const own = node.textContent ?? '';
  return [own, ...node.children.map(collectText)].filter(Boolean).join(' ');
}

function fakeBounds(minLng: number, minLat: number, maxLng: number, maxLat: number): LngLatBounds {
  return {
    getSouthWest: () => ({ lng: minLng, lat: minLat }),
    getNorthEast: () => ({ lng: maxLng, lat: maxLat }),
  } as unknown as LngLatBounds;
}

describe('Travel Frontend UI helpers, layers, tooltips, and co-rendering rules (v0.1)', () => {
  it('maps all 10 TravelCategories and 4 TravelSeasons to bilingual labels and SDF glyphs', () => {
    for (const cat of TRAVEL_CATEGORIES) {
      assert.equal(isTravelCategory(cat), true);
      assert.ok(getTravelCategoryLabel(cat, 'en').length > 0);
      assert.ok(getTravelCategoryLabel(cat, 'bn').length > 0);
      assert.ok(categoryToTravelGlyph(cat).length > 0);
    }
    for (const season of TRAVEL_SEASONS) {
      assert.equal(isTravelSeason(season), true);
      assert.ok(getTravelSeasonLabel(season, 'en').length > 0);
      assert.ok(getTravelSeasonLabel(season, 'bn').length > 0);
    }
    assert.equal(isTravelPinSort('most_popular'), true);
    assert.equal(isTravelPinSort('invalid_sort'), false);
  });

  it('validates Bangladesh Travel bbox span <= 2.0 deg and resolves status slot priority', () => {
    assert.equal(
      computeValidTravelBbox(fakeBounds(91.5, 21.0, 92.3, 21.8)),
      '91.50000,21.00000,92.30000,21.80000'
    );
    // Span > 2.0 deg returns null (triggers national featured set)
    assert.equal(computeValidTravelBbox(fakeBounds(88.0, 20.5, 92.5, 26.5)), null);
    // Outside BD returns null
    assert.equal(computeValidTravelBbox(fakeBounds(70.0, 10.0, 71.0, 11.0)), null);

    // Priority: error -> stale -> truncated -> empty
    assert.equal(
      resolveTravelStatusSlot({
        loading: false,
        totalCount: 0,
        truncated: true,
        staleCode: 'UPSTREAM_UNAVAILABLE',
        error: { code: 'INTERNAL_ERROR', message: 'fail' },
      }),
      'error'
    );
    assert.equal(
      resolveTravelStatusSlot({
        loading: false,
        totalCount: 10,
        truncated: true,
        staleCode: 'UPSTREAM_UNAVAILABLE',
        error: null,
      }),
      'stale'
    );
    assert.equal(
      resolveTravelStatusSlot({
        loading: false,
        totalCount: 2000,
        truncated: true,
        staleCode: null,
        error: null,
      }),
      'truncated'
    );
    assert.equal(
      resolveTravelStatusSlot({
        loading: false,
        totalCount: 0,
        truncated: false,
        staleCode: null,
        error: null,
      }),
      'empty'
    );
    assert.equal(
      resolveTravelStatusSlot({
        loading: true,
        totalCount: 0,
        truncated: false,
        staleCode: null,
        error: null,
      }),
      null
    );
  });

  it('computes top travel categories and builds contract-compliant deep links & youtube-nocookie URLs', () => {
    const top = getTopTravelCategories([
      { properties: { category: 'beach_coast' } } as never,
      { properties: { category: 'beach_coast' } } as never,
      { properties: { category: 'island' } } as never,
    ]);
    assert.deepEqual(top, [
      { category: 'beach_coast', count: 2 },
      { category: 'island', count: 1 },
    ]);

    assert.equal(
      getTravelDisplayName({ name_en: "Cox's Bazar", name_bn: 'কক্সবাজার' }, 'bn'),
      'কক্সবাজার'
    );
    assert.equal(
      getTravelDeepLink({ districtId: 'BD2022', pinId: 'abc-123' }),
      '/?overlay=travel&district=BD2022&pin=abc-123'
    );
    assert.equal(
      getTravelYouTubeEmbedUrl('dQw4w9WgXcQ', 45),
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=45'
    );
  });

  it('builds 10 Travel MapLibre layers and filters co-rendered News pins to is_travel_alert === true', () => {
    const travelLayers = buildTravelLayers({
      theme: 'light',
      language: 'bn',
      lens: 'travel',
      overlays: { alerts: false, weather: false, labels: 'auto' },
      hoveredDistrictCode: null,
      selectedDistrictCode: null,
    });
    assert.equal(travelLayers.length, 10);
    assert.ok(travelLayers.every((l) => l.layout?.visibility === 'visible'));

    const coRenderFilters = getNewsLayerFilters(['politics'], null, true);
    assert.ok(
      JSON.stringify(coRenderFilters.exact).includes('["==",["get","is_travel_alert"],true]'),
      'Travel co-rendering must filter News pins to is_travel_alert === true'
    );
    assert.ok(
      !JSON.stringify(coRenderFilters.exact).includes('politics'),
      'Travel co-rendering must not apply News-lens topic filters'
    );
  });

  it('renders XSS-safe Travel cluster and POI tooltips via textContent', () => {
    const { doc, makeNode } = makeFakeDoc();
    const container = makeNode('div');

    renderTravelClusterTooltip(container, { count: 18, language: 'en' }, doc);
    assert.ok(collectText(container).includes('18 destinations'));

    renderTravelPinTooltip(
      container,
      {
        displayName: '<img src=x onerror=alert(1)>Ratargul',
        categoryLabel: 'Forest & Wildlife',
        categoryColor: '#15803d',
        hasVideo: true,
        viewCountLabel: '4.2K views',
        ratingLabel: null,
        language: 'en',
      },
      doc
    );
    const text = collectText(container);
    assert.ok(text.includes('<img src=x onerror=alert(1)>Ratargul'));
    assert.ok(text.includes('Forest & Wildlife'));
    assert.ok(text.includes('Travel vlog'));
  });
});

describe('Travel PlacePanel & fly-to guards (TRAVEL-1, TRAVEL-6)', () => {
  it('TRAVEL-1: areTravelCoordsEqual and shouldTriggerTravelFlyTo skip duplicate coords and null pin', () => {
    const coords = [91.9812, 21.4272] as const;

    assert.equal(areTravelCoordsEqual(coords, [91.9812, 21.4272]), true);
    assert.equal(areTravelCoordsEqual(coords, [91.9812 + 5e-7, 21.4272 - 5e-7]), true);
    assert.equal(areTravelCoordsEqual(coords, [91.9813, 21.4272]), false);
    assert.equal(areTravelCoordsEqual(null, coords), false);
    assert.equal(areTravelCoordsEqual(coords, null), false);
    assert.equal(areTravelCoordsEqual(null, null), false);
    assert.equal(areTravelCoordsEqual([Number.NaN, 21.4272], coords), false);
    assert.equal(areTravelCoordsEqual(coords, [91.9812, Number.POSITIVE_INFINITY]), false);
    assert.equal(
      areTravelCoordsEqual([Number.NaN, Number.NaN], [Number.NaN, Number.NaN]),
      false
    );

    assert.equal(shouldTriggerTravelFlyTo('p1', coords, null), true);
    assert.equal(shouldTriggerTravelFlyTo('p1', coords, [91.9812, 21.4272]), false);
    assert.equal(shouldTriggerTravelFlyTo('p1', [91.9813, 21.4272], coords), true);
    assert.equal(shouldTriggerTravelFlyTo(null, coords, null), false);
    assert.equal(shouldTriggerTravelFlyTo('p1', null, null), false);
    assert.equal(shouldTriggerTravelFlyTo('p1', [Number.NaN, 21.4272], null), false);
    assert.equal(
      shouldTriggerTravelFlyTo('p1', [91.9812, Number.POSITIVE_INFINITY], coords),
      false
    );
    // Switching from pin p1 to co-located pin p2 after panning away still triggers flyTo
    assert.equal(shouldTriggerTravelFlyTo('p2', coords, coords, 'p1'), true);
    assert.equal(shouldTriggerTravelFlyTo('p1', coords, coords, 'p1'), false);
  });

  it('TRAVEL-1 & TRAVEL-6: TravelPlacePanelV2 fetch deps exclude language, clears copiedTimerRef, and MapHudV2 keys TravelPlacePanelV2', () => {
    const travelPanelSrc = readFileSync(
      new URL('../../src/components/drawer/TravelPlacePanelV2.tsx', import.meta.url),
      'utf8'
    );
    const mapHudSrc = readFileSync(
      new URL('../../src/components/hud/MapHudV2.tsx', import.meta.url),
      'utf8'
    );

    assert.equal(travelPanelSrc.includes('languageRef.current'), true);
    const fetchEffectMatch = travelPanelSrc.match(
      /getTravelPinDetail\(selectedTravelPinId\)[\s\S]*?\},\s*\[([^\]]*)\]\);/
    );
    assert.ok(fetchEffectMatch, 'TravelPlacePanelV2 must have getTravelPinDetail useEffect deps');
    assert.equal(
      /\blanguage\b/.test(fetchEffectMatch[1]),
      false,
      'TravelPlacePanelV2 fetch useEffect deps must exclude language'
    );

    assert.equal(travelPanelSrc.includes('copiedTimerRef'), true);
    assert.match(travelPanelSrc, /clearTimeout\(copiedTimerRef\.current\)/);
    assert.match(mapHudSrc, /<TravelPlacePanelV2\b[\s\S]*?key=\{selectedTravelPinId\}/);
  });
});
