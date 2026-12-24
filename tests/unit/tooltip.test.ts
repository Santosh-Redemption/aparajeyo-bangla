import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  computeClampedTooltipPosition,
  escapeHtml,
  renderAlertClusterTooltip,
  renderDistrictTooltip,
  renderNewsClusterTooltip,
  renderNewsPinTooltip,
  renderOverlayGroupTooltip,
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
    const badgeBn = nodesBn.find((n) => n.textContent === 'সহ-প্রতিবেদন ৭৬/১০০');
    assert.ok(badgeBn, 'must show localized Corroboration Index in Bangla digits');
    assert.ok(badgeBn.className.includes('text-emerald-300'));
    const alertBn = nodesBn.find((n) => n.textContent?.includes('ভ্রমণ সতর্কতা'));
    assert.ok(alertBn?.className.includes('text-red-300'), 'must use calm terracotta/red-300');
    assert.equal(alertBn?.className.includes('amber'), false, 'must not use amber');

    const rootBn82 = new FakeElement('div');
    renderNewsPinTooltip(
      rootBn82,
      {
        headline: 'সেতু সংস্কার',
        categoryLabel: 'পরিবহন',
        precisionLabel: 'সুনির্দিষ্ট স্থান',
        corroborationIndex: 82,
        isTravelAlert: false,
        language: 'bn',
      },
      fakeDoc
    );
    assert.ok(
      collectNodes(rootBn82).some((n) => n.textContent === 'সহ-প্রতিবেদন ৮২/১০০'),
      'must render Bengali digits ৮২/১০০'
    );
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
    assert.ok(dcEnNodes.some((n) => n.textContent === 'Click to bloom district beats'));

    const dcBn = new FakeElement('div');
    renderNewsClusterTooltip(
      dcBn,
      { count: 50, language: 'bn', kind: 'dc_office', title: 'জেলা প্রশাসকের কার্যালয় · ঢাকা' },
      fakeDoc
    );
    const dcBnNodes = collectNodes(dcBn);
    assert.ok(dcBnNodes.some((n) => n.textContent === 'জেলা প্রশাসকের কার্যালয় · ঢাকা'));
    assert.ok(dcBnNodes.some((n) => n.textContent === '৫০টি সংবাদ'));
    assert.ok(dcBnNodes.some((n) => n.textContent === 'বিভাগীয় সংবাদ খুলতে ক্লিক করুন'));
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

    const miniOrbitEn = new FakeElement('div');
    renderNewsClusterTooltip(
      miniOrbitEn,
      { count: 9, language: 'en', kind: 'mini_orbit', title: 'Mirpur' },
      fakeDoc
    );
    assert.ok(
      collectNodes(miniOrbitEn).some((n) => n.textContent === 'Click to bloom local beats')
    );

    const miniOrbitBn = new FakeElement('div');
    renderNewsClusterTooltip(
      miniOrbitBn,
      { count: 9, language: 'bn', kind: 'mini_orbit', title: 'মিরপুর' },
      fakeDoc
    );
    assert.ok(
      collectNodes(miniOrbitBn).some(
        (n) => n.textContent === 'এই এলাকার বিভাগীয় সংবাদ খুলতে ক্লিক করুন'
      )
    );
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

  it('renders overlay group tooltips for Food, Travel, and Alerts (street_stack & mini_orbit_center) in EN/BN', () => {
    const foodStackEn = new FakeElement('div');
    renderOverlayGroupTooltip(
      foodStackEn,
      {
        overlay: 'food',
        kind: 'street_stack',
        count: 4,
        language: 'en',
        title: 'Dhanmondi 27',
      },
      fakeDoc
    );
    const foodStackEnNodes = collectNodes(foodStackEn);
    assert.ok(foodStackEnNodes.some((n) => n.textContent === 'Dhanmondi 27'));
    assert.ok(foodStackEnNodes.some((n) => n.textContent === '4 food spots'));
    assert.ok(foodStackEnNodes.some((n) => n.textContent === 'Click to fan food spots'));

    const foodSingularEn = new FakeElement('div');
    renderOverlayGroupTooltip(
      foodSingularEn,
      { overlay: 'food', kind: 'street_stack', count: 1, language: 'en' },
      fakeDoc
    );
    assert.ok(collectNodes(foodSingularEn).some((n) => n.textContent === '1 food spot'));

    const foodOrbitBn = new FakeElement('div');
    renderOverlayGroupTooltip(
      foodOrbitBn,
      {
        overlay: 'food',
        kind: 'mini_orbit_center',
        count: 9,
        language: 'bn',
        title: 'ধানমন্ডি',
      },
      fakeDoc
    );
    const foodOrbitBnNodes = collectNodes(foodOrbitBn);
    assert.ok(foodOrbitBnNodes.some((n) => n.textContent === 'ধানমন্ডি'));
    assert.ok(foodOrbitBnNodes.some((n) => n.textContent === '৯টি খাবারের জায়গা'));
    assert.ok(
      foodOrbitBnNodes.some((n) => n.textContent === 'খাবারের ধরন খুলতে ক্লিক করুন')
    );
    assert.equal(
      foodOrbitBnNodes.some(
        (n) => n.className.includes('uppercase') || n.className.includes('tracking-')
      ),
      false,
      'must never apply uppercase or tracking to Bangla text'
    );

    const travelStackEn = new FakeElement('div');
    renderOverlayGroupTooltip(
      travelStackEn,
      { overlay: 'travel', kind: 'street_stack', count: 3, language: 'en' },
      fakeDoc
    );
    const travelStackEnNodes = collectNodes(travelStackEn);
    assert.ok(travelStackEnNodes.some((n) => n.textContent === '3 destinations'));
    assert.ok(travelStackEnNodes.some((n) => n.textContent === 'Click to fan destinations'));

    const travelSingularEn = new FakeElement('div');
    renderOverlayGroupTooltip(
      travelSingularEn,
      { overlay: 'travel', kind: 'street_stack', count: 1, language: 'en' },
      fakeDoc
    );
    assert.ok(collectNodes(travelSingularEn).some((n) => n.textContent === '1 destination'));

    const travelOrbitBn = new FakeElement('div');
    renderOverlayGroupTooltip(
      travelOrbitBn,
      { overlay: 'travel', kind: 'mini_orbit_center', count: 7, language: 'bn' },
      fakeDoc
    );
    const travelOrbitBnNodes = collectNodes(travelOrbitBn);
    assert.ok(travelOrbitBnNodes.some((n) => n.textContent === '৭টি ভ্রমণস্থান'));
    assert.ok(
      travelOrbitBnNodes.some((n) => n.textContent === 'ভ্রমণস্থানের ধরন খুলতে ক্লিক করুন')
    );

    const alertStackEn = new FakeElement('div');
    renderOverlayGroupTooltip(
      alertStackEn,
      {
        overlay: 'alerts',
        kind: 'street_stack',
        count: 3,
        language: 'en',
        hasSevere: true,
      },
      fakeDoc
    );
    const alertStackEnNodes = collectNodes(alertStackEn);
    assert.ok(alertStackEnNodes.some((n) => n.textContent === '3 active alerts'));
    assert.ok(
      alertStackEnNodes.some((n) => n.textContent?.includes('Includes extreme/severe alert'))
    );
    assert.ok(alertStackEnNodes.some((n) => n.textContent === 'Click to fan active alerts'));

    const alertOrbitBn = new FakeElement('div');
    renderOverlayGroupTooltip(
      alertOrbitBn,
      {
        overlay: 'alerts',
        kind: 'mini_orbit_center',
        count: 8,
        language: 'bn',
        title: 'জাতীয় সতর্কতা',
        hasSevere: false,
      },
      fakeDoc
    );
    const alertOrbitBnNodes = collectNodes(alertOrbitBn);
    assert.ok(alertOrbitBnNodes.some((n) => n.textContent === 'জাতীয় সতর্কতা'));
    assert.ok(alertOrbitBnNodes.some((n) => n.textContent === '৮টি চলমান সতর্কতা'));
    assert.ok(
      alertOrbitBnNodes.some((n) => n.textContent === 'সতর্কতার ধরন খুলতে ক্লিক করুন')
    );
    assert.equal(
      alertOrbitBnNodes.some((n) => n.textContent?.includes('জরুরি/গুরুতর সতর্কতা')),
      false
    );
  });

  it('renders XSS payload in overlay group tooltip title strictly as literal textContent', () => {
    const payload = '<img src=x onerror=alert(1)>';
    const root = new FakeElement('div');
    renderOverlayGroupTooltip(
      root,
      {
        overlay: 'food',
        kind: 'street_stack',
        count: 2,
        language: 'en',
        title: payload,
      },
      fakeDoc
    );
    const nodes = collectNodes(root);
    assert.equal(
      nodes.some((n) => n.tagName === 'img'),
      false,
      'must never create an <img> element from untrusted overlay group title'
    );
    const titleNode = nodes.find((n) => n.textContent === payload);
    assert.ok(titleNode, 'XSS payload must appear verbatim in textContent');
    assert.equal(titleNode.tagName, 'div');
  });

  it('renders alert cluster tooltip with count, high-severity indicator (EN/BN), and XSS safety', () => {
    const severeEn = new FakeElement('div');
    renderAlertClusterTooltip(
      severeEn,
      { count: 12, hasSevere: true, language: 'en' },
      fakeDoc
    );
    const severeEnNodes = collectNodes(severeEn);
    assert.ok(severeEnNodes.some((n) => n.textContent === '12 active alerts'));
    assert.ok(
      severeEnNodes.some(
        (n) =>
          n.textContent?.includes('Includes extreme/severe alert') &&
          n.className.includes('text-red-300')
      )
    );
    assert.ok(severeEnNodes.some((n) => n.textContent === 'Click to expand cluster'));

    const singleEn = new FakeElement('div');
    renderAlertClusterTooltip(
      singleEn,
      { count: 1, hasSevere: false, language: 'en' },
      fakeDoc
    );
    const singleEnNodes = collectNodes(singleEn);
    assert.ok(singleEnNodes.some((n) => n.textContent === '1 active alert'));
    assert.equal(
      singleEnNodes.some((n) => n.textContent?.includes('Includes extreme/severe alert')),
      false
    );

    const severeBn = new FakeElement('div');
    renderAlertClusterTooltip(
      severeBn,
      { count: 6, hasSevere: true, language: 'bn' },
      fakeDoc
    );
    const severeBnNodes = collectNodes(severeBn);
    assert.ok(severeBnNodes.some((n) => n.textContent === '৬টি চলমান সতর্কতা'));
    assert.ok(
      severeBnNodes.some((n) => n.textContent?.includes('জরুরি/গুরুতর সতর্কতা রয়েছে'))
    );
    assert.ok(severeBnNodes.some((n) => n.textContent === 'বিস্তারিত দেখতে ক্লিক করুন'));
    assert.equal(
      severeBnNodes.some(
        (n) => n.className.includes('uppercase') || n.className.includes('tracking-')
      ),
      false,
      'must never apply uppercase or tracking to Bangla text'
    );

    const payload = '<img src=x onerror=alert(1)>';
    const xssRoot = new FakeElement('div');
    renderAlertClusterTooltip(
      xssRoot,
      { count: 3, hasSevere: true, language: 'en', title: payload },
      fakeDoc
    );
    const xssNodes = collectNodes(xssRoot);
    assert.equal(
      xssNodes.some((n) => n.tagName === 'img'),
      false,
      'must never create an <img> element from untrusted alert cluster title'
    );
    assert.ok(
      xssNodes.some((n) => n.textContent === payload),
      'XSS payload must appear verbatim in textContent'
    );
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

describe('ALERT-9 tooltip severity label parity', () => {
  it('ALERT-9: alert tooltip severity labels match ALERT_SEVERITY_STYLE in Bengali', () => {
    const source = readFileSync(
      join(process.cwd(), 'src/components/map/hooks/useDistrictInteractions.ts'),
      'utf8'
    );
    assert.equal(source.includes("'জরুরি'"), false, "must not hardcode 'জরুরি'");
    assert.equal(source.includes("'গুরুতর'"), false, "must not hardcode 'গুরুতর'");
    assert.equal(source.includes("'সাধারণ'"), false, "must not hardcode 'সাধারণ'");
    assert.ok(
      source.includes('resolveAlertSeverityLabel('),
      'must delegate severity label lookup to resolveAlertSeverityLabel'
    );
  });
});
