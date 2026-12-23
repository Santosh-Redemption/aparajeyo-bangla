import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeClampedTooltipPosition,
  escapeHtml,
  renderDistrictTooltip,
  renderNewsClusterTooltip,
  renderNewsPinTooltip,
  type TooltipDocumentLike,
  type TooltipElementLike,
} from '../../src/lib/mapTooltip';
import { parseColocatedMemberIds } from '../../src/components/map/layers/news';

class FakeElement implements TooltipElementLike<FakeElement> {
  tagName: string;
  className = '';
  textContent: string | null = null;
  style: { backgroundColor?: string } = {};
  children: FakeElement[] = [];

  constructor(tagName: string) {
    this.tagName = tagName.toLowerCase();
  }

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = nodes;
  }
}

function collectNodes(root: FakeElement): FakeElement[] {
  const all: FakeElement[] = [];
  const walk = (node: FakeElement) => {
    all.push(node);
    for (const c of node.children) walk(c);
  };
  walk(root);
  return all;
}

const fakeDoc: TooltipDocumentLike<FakeElement> = {
  createElement: (tagName: string) => new FakeElement(tagName),
};

describe('mapTooltip escaping & safe DOM rendering', () => {
  it('escapes HTML injection payloads in escapeHtml', () => {
    const payload = '<img src=x onerror=alert(1)>';
    assert.equal(escapeHtml(payload), '&lt;img src=x onerror=alert(1)&gt;');
  });

  it('renders a district name containing <img src=x onerror=alert(1)> as literal text with no img element', () => {
    const payload = '<img src=x onerror=alert(1)>';
    const root = new FakeElement('div');

    renderDistrictTooltip(
      root,
      {
        nameEn: payload,
        nameBn: 'ঢাকা',
        division: 'Dhaka',
        alerts: 2,
        news: 5,
        language: 'en',
      },
      fakeDoc
    );

    const nodes = collectNodes(root);
    assert.equal(
      nodes.some((n) => n.tagName === 'img'),
      false,
      'must never create an <img> element from untrusted text'
    );
    const titleNode = nodes.find((n) => n.textContent === payload);
    assert.ok(titleNode, 'payload must appear verbatim in textContent');
    assert.equal(titleNode.tagName, 'span');
  });

  it('renders NewsPinTooltip with Corroboration Index, monochrome label, slate 50-69, and calm travel alert', () => {
    const rootEn = new FakeElement('div');
    renderNewsPinTooltip(
      rootEn,
      {
        headline: 'Local bridge repair begins',
        categoryLabel: 'Transport',
        precisionLabel: 'Exact Location',
        corroborationIndex: 30,
        isTravelAlert: false,
        language: 'en',
      },
      fakeDoc
    );
    const nodesEn = collectNodes(rootEn);
    assert.equal(
      nodesEn.some((n) => Boolean(n.style.backgroundColor)),
      false,
      'must not render inline colored dot'
    );
    const badgeEn = nodesEn.find((n) => n.textContent === 'Corroboration 30/100');
    assert.ok(badgeEn, 'must show Corroboration 30/100');
    assert.ok(badgeEn.className.includes('text-slate-300'), 'must use calm slate for < 50');
    assert.equal(badgeEn.className.includes('rose'), false);
    assert.equal(badgeEn.className.includes('red'), false);

    const rootMid = new FakeElement('div');
    renderNewsPinTooltip(
      rootMid,
      {
        headline: 'Commuter corridor update',
        categoryLabel: 'Transport',
        precisionLabel: 'Upazila Area',
        corroborationIndex: 60,
        isTravelAlert: false,
        language: 'en',
      },
      fakeDoc
    );
    const midBadge = collectNodes(rootMid).find((n) => n.textContent === 'Corroboration 60/100');
    assert.ok(midBadge?.className.includes('text-slate-300'), 'must use slate for 50-69');
    assert.equal(midBadge?.className.includes('sky'), false, 'must not use sky for 50-69');

    const rootBn = new FakeElement('div');
    renderNewsPinTooltip(
      rootBn,
      {
        headline: 'স্থানীয় সেতু মেরামত শুরু',
        categoryLabel: 'পরিবহন',
        precisionLabel: 'সুনির্দিষ্ট স্থান',
        corroborationIndex: 76,
        isTravelAlert: true,
        language: 'bn',
      },
      fakeDoc
    );
    const nodesBn = collectNodes(rootBn);
    const badgeBn = nodesBn.find((n) => n.textContent === 'সহ-প্রতিবেদন 76/100');
    assert.ok(badgeBn, 'must show localized Corroboration Index in Bangla');
    assert.ok(badgeBn.className.includes('text-emerald-300'));
    const alertBn = nodesBn.find((n) => n.textContent?.includes('ভ্রমণ সতর্কতা'));
    assert.ok(alertBn?.className.includes('text-red-300'), 'must use calm terracotta/red-300');
    assert.equal(alertBn?.className.includes('amber'), false, 'must not use amber');
  });

  it('uses crisp monochrome slate-100 (no sky-300) for news cluster and district news count tooltips', () => {
    const clusterRoot = new FakeElement('div');
    renderNewsClusterTooltip(clusterRoot, { count: 14, language: 'en' }, fakeDoc);
    const clusterNodes = collectNodes(clusterRoot);
    assert.ok(
      clusterNodes.some((n) => n.className.includes('text-slate-100')),
      'cluster heading must use text-slate-100'
    );
    assert.equal(
      clusterNodes.some((n) => n.className.includes('text-sky-300')),
      false,
      'cluster heading must not use text-sky-300'
    );

    const districtRoot = new FakeElement('div');
    renderDistrictTooltip(
      districtRoot,
      {
        nameEn: 'Dhaka',
        nameBn: 'ঢাকা',
        division: 'Dhaka',
        alerts: 0,
        news: 5,
        language: 'en',
      },
      fakeDoc
    );
    const distNodes = collectNodes(districtRoot);
    assert.equal(
      distNodes.some((n) => n.className.includes('text-sky-300')),
      false,
      'district news count must not use text-sky-300'
    );
    assert.ok(
      distNodes.some((n) => n.textContent?.includes('5') && n.className.includes('text-slate-100')),
      'district news count must use text-slate-100'
    );
  });

  it('renders colocated hint copy for kind=colocated (EN/BN) and keeps cluster copy by default', () => {
    const colocatedEn = new FakeElement('div');
    renderNewsClusterTooltip(
      colocatedEn,
      { count: 3, language: 'en', kind: 'colocated' },
      fakeDoc
    );
    assert.ok(
      collectNodes(colocatedEn).some(
        (n) => n.textContent === 'Click to view stories at this location'
      )
    );

    const colocatedBn = new FakeElement('div');
    renderNewsClusterTooltip(
      colocatedBn,
      { count: 3, language: 'bn', kind: 'colocated' },
      fakeDoc
    );
    assert.ok(
      collectNodes(colocatedBn).some(
        (n) => n.textContent === 'এই স্থানের সংবাদগুলো দেখতে ক্লিক করুন'
      )
    );

    const clusterDefault = new FakeElement('div');
    renderNewsClusterTooltip(clusterDefault, { count: 4, language: 'en' }, fakeDoc);
    assert.ok(
      collectNodes(clusterDefault).some((n) => n.textContent === 'Click to expand cluster')
    );

    const clusterExplicit = new FakeElement('div');
    renderNewsClusterTooltip(
      clusterExplicit,
      { count: 4, language: 'en', kind: 'cluster' },
      fakeDoc
    );
    assert.ok(
      collectNodes(clusterExplicit).some((n) => n.textContent === 'Click to expand cluster')
    );
  });

  it('renders BN colocated count without "ক্লাস্টার" and renders dc_office & orbit_beat tooltips (EN/BN)', () => {
    const colocatedBn = new FakeElement('div');
    renderNewsClusterTooltip(
      colocatedBn,
      { count: 5, language: 'bn', kind: 'colocated' },
      fakeDoc
    );
    const colocatedBnTexts = collectNodes(colocatedBn)
      .map((n) => n.textContent ?? '')
      .join(' ');
    assert.equal(colocatedBnTexts.includes('ক্লাস্টার'), false);
    assert.ok(collectNodes(colocatedBn).some((n) => n.textContent === '৫টি সংবাদ'));

    const dcEn = new FakeElement('div');
    renderNewsClusterTooltip(
      dcEn,
      { count: 50, language: 'en', kind: 'dc_office', title: 'DC Office · Dhaka' },
      fakeDoc
    );
    const dcEnNodes = collectNodes(dcEn);
    assert.ok(dcEnNodes.some((n) => n.textContent === 'DC Office · Dhaka'));
    assert.ok(dcEnNodes.some((n) => n.textContent === '50 news stories'));
    assert.ok(dcEnNodes.some((n) => n.textContent === 'Click to view District-wide stories'));

    const dcBn = new FakeElement('div');
    renderNewsClusterTooltip(
      dcBn,
      { count: 50, language: 'bn', kind: 'dc_office', title: 'জেলা প্রশাসকের কার্যালয় · ঢাকা' },
      fakeDoc
    );
    const dcBnNodes = collectNodes(dcBn);
    assert.ok(dcBnNodes.some((n) => n.textContent === 'জেলা প্রশাসকের কার্যালয় · ঢাকা'));
    assert.ok(dcBnNodes.some((n) => n.textContent === '৫০টি সংবাদ'));
    assert.ok(dcBnNodes.some((n) => n.textContent === 'জেলা-ব্যাপী সংবাদ দেখতে ক্লিক করুন'));
    assert.equal(
      dcBnNodes.some((n) => n.className.includes('uppercase') || n.className.includes('tracking-')),
      false,
      'must never apply uppercase or tracking to Bangla text'
    );

    const beatEn = new FakeElement('div');
    renderNewsClusterTooltip(
      beatEn,
      { count: 4, language: 'en', kind: 'orbit_beat', title: 'Dhaka · Crime' },
      fakeDoc
    );
    const beatEnNodes = collectNodes(beatEn);
    assert.ok(beatEnNodes.some((n) => n.textContent === 'Dhaka · Crime'));
    assert.ok(beatEnNodes.some((n) => n.textContent === '4 news stories'));
    assert.ok(beatEnNodes.some((n) => n.textContent === 'Click to view this beat'));

    const beatBn = new FakeElement('div');
    renderNewsClusterTooltip(
      beatBn,
      { count: 4, language: 'bn', kind: 'orbit_beat', title: 'ঢাকা · অপরাধ' },
      fakeDoc
    );
    const beatBnNodes = collectNodes(beatBn);
    assert.ok(beatBnNodes.some((n) => n.textContent === 'ঢাকা · অপরাধ'));
    assert.ok(beatBnNodes.some((n) => n.textContent === '৪টি সংবাদ'));
    assert.ok(beatBnNodes.some((n) => n.textContent === 'এই ক্যাটাগরির সংবাদ দেখতে ক্লিক করুন'));

    const beatSingular = new FakeElement('div');
    renderNewsClusterTooltip(
      beatSingular,
      { count: 1, language: 'en', kind: 'orbit_beat', title: 'Dhaka · Economy' },
      fakeDoc
    );
    assert.ok(collectNodes(beatSingular).some((n) => n.textContent === '1 news story'));
  });

  it('parses colocated_member_ids from arrays, JSON strings, and invalid values safely', () => {
    assert.deepEqual(parseColocatedMemberIds('["id-1","id-2"]'), ['id-1', 'id-2']);
    assert.deepEqual(parseColocatedMemberIds(['id-1']), ['id-1']);
    assert.deepEqual(parseColocatedMemberIds('{not-valid-json', 'fallback-id'), ['fallback-id']);
    assert.deepEqual(parseColocatedMemberIds(null, 'fallback-id'), ['fallback-id']);
    assert.deepEqual(parseColocatedMemberIds('[]', 'fallback-id'), ['fallback-id']);
    assert.deepEqual(parseColocatedMemberIds('{"a":1}', 'fallback-id'), ['fallback-id']);
    assert.deepEqual(parseColocatedMemberIds(undefined), []);
  });
});

describe('computeClampedTooltipPosition', () => {
  it('places tooltip bottom-right of pointer when plenty of room', () => {
    const pos = computeClampedTooltipPosition(
      { x: 200, y: 200 },
      { width: 220, height: 70 },
      { width: 1440, height: 900 }
    );
    assert.deepEqual(pos, { left: 216, top: 216 });
  });

  it('flips left and keeps >= 16px margin near right edge', () => {
    const pos = computeClampedTooltipPosition(
      { x: 1410, y: 200 },
      { width: 220, height: 70 },
      { width: 1440, height: 900 }
    );
    assert.ok(pos.left >= 16);
    assert.ok(pos.left + 220 <= 1440 - 16);
    assert.equal(pos.left, 1410 - 16 - 220);
  });

  it('flips upward and keeps >= 16px margin near bottom edge', () => {
    const pos = computeClampedTooltipPosition(
      { x: 400, y: 880 },
      { width: 220, height: 80 },
      { width: 1440, height: 900 }
    );
    assert.ok(pos.top >= 16);
    assert.ok(pos.top + 80 <= 900 - 16);
    assert.equal(pos.top, 880 - 16 - 80);
  });

  it('clamps to >= 16px margin near top-left corner even if flipped', () => {
    const pos = computeClampedTooltipPosition(
      { x: 2, y: 2 },
      { width: 220, height: 80 },
      { width: 260, height: 120 }
    );
    assert.ok(pos.left >= 16);
    assert.ok(pos.top >= 16);
  });
});
