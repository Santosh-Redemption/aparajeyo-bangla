import type { Language } from '@/types';
import { formatNumber, latinCaps, t } from '@/i18n/map';

export interface TooltipPoint {
  x: number;
  y: number;
}

export interface TooltipSize {
  width: number;
  height: number;
}

export interface TooltipPosition {
  left: number;
  top: number;
}

export interface DistrictTooltipData {
  nameEn: string;
  nameBn: string;
  division: string;
  alerts: number;
  news: number;
  language: Language;
}

export interface FoodClusterTooltipData {
  count: number;
  language: Language;
}

export interface FoodPinTooltipData {
  displayName: string;
  categoryLabel: string;
  categoryColor: string;
  hasVideo: boolean;
  viewCountLabel: string;
  ratingLabel: string | null;
  language: Language;
}

export interface TravelClusterTooltipData {
  count: number;
  language: Language;
}

export interface TravelPinTooltipData {
  displayName: string;
  categoryLabel: string;
  categoryColor: string;
  hasVideo: boolean;
  viewCountLabel: string;
  ratingLabel: string | null;
  language: Language;
}

export type OverlayGroupTooltipOverlay = 'food' | 'travel' | 'alerts';
export type OverlayGroupTooltipKind = 'street_stack' | 'mini_orbit_center';

export interface OverlayGroupTooltipData {
  overlay: OverlayGroupTooltipOverlay;
  kind: OverlayGroupTooltipKind;
  count: number;
  language: Language;
  title?: string;
  hasSevere?: boolean;
}

export interface AlertClusterTooltipData {
  count: number;
  hasSevere: boolean;
  language: Language;
  title?: string;
}

export interface NewsClusterTooltipData {
  count: number;
  language: Language;
  kind?: 'cluster' | 'colocated' | 'street_stack' | 'dc_office' | 'mini_orbit' | 'orbit_beat';
  title?: string;
}

export interface NewsPinTooltipData {
  headline: string;
  categoryLabel: string;
  categoryColor?: string;
  precisionLabel: string;
  corroborationIndex: number;
  isTravelAlert: boolean;
  language: Language;
}

/** Escapes HTML special characters so untrusted strings can never inject markup. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Computes tooltip coordinates that stay at least `margin` px inside the viewport,
 * flipping left near the right edge and upward near the bottom edge.
 */
export function computeClampedTooltipPosition(
  point: TooltipPoint,
  tooltipSize: TooltipSize,
  viewport: TooltipSize,
  offset = 16,
  margin = 16
): TooltipPosition {
  let left = point.x + offset;
  if (left + tooltipSize.width > viewport.width - margin) {
    left = point.x - offset - tooltipSize.width;
  }
  const maxLeft = Math.max(margin, viewport.width - margin - tooltipSize.width);
  left = Math.min(Math.max(margin, left), maxLeft);

  let top = point.y + offset;
  if (top + tooltipSize.height > viewport.height - margin) {
    top = point.y - offset - tooltipSize.height;
  }
  const maxTop = Math.max(margin, viewport.height - margin - tooltipSize.height);
  top = Math.min(Math.max(margin, top), maxTop);

  return { left, top };
}

/** Minimal element/document interface so tooltip DOM builders are unit-testable without jsdom. */
export interface TooltipElementLike<TNode = HTMLElement> {
  tagName: string;
  className: string;
  textContent: string | null;
  style: { backgroundColor?: string };
  appendChild(child: TNode): unknown;
  replaceChildren(...nodes: TNode[]): void;
}

export interface TooltipDocumentLike<TNode extends TooltipElementLike<TNode> = HTMLElement> {
  createElement(tagName: string): TNode;
}

function makeEl<TNode extends TooltipElementLike<TNode>>(
  doc: TooltipDocumentLike<TNode>,
  tag: string,
  className: string,
  text?: string
): TNode {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * Renders the district hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderDistrictTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: DistrictTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const { nameEn, nameBn, division, alerts, news, language } = data;
  const isBn = language === 'bn';

  const headerRow = makeEl(doc, 'div', 'flex items-center justify-between gap-3');
  const titleWrap = makeEl(doc, 'div', '');

  titleWrap.appendChild(
    makeEl(
      doc,
      'span',
      `font-bold text-sm text-slate-100 ${latinCaps(language, 'tracking-wide')}`.trim(),
      isBn ? nameBn : nameEn
    )
  );

  if (nameBn && !isBn) {
    titleWrap.appendChild(
      makeEl(doc, 'span', 'text-xs text-slate-400 font-bangla ml-1.5 font-normal', `(${nameBn})`)
    );
  } else if (nameEn && isBn) {
    titleWrap.appendChild(
      makeEl(doc, 'span', 'text-xs text-slate-400 ml-1.5 font-normal', `(${nameEn})`)
    );
  }

  headerRow.appendChild(titleWrap);
  headerRow.appendChild(
    makeEl(
      doc,
      'span',
      `text-[10px] text-slate-400 font-semibold ${latinCaps(language)}`.trim(),
      division
    )
  );

  const metaRow = makeEl(doc, 'div', 'text-xs text-slate-300 mt-1.5 flex items-center gap-2');
  const alertText = t(
    alerts === 1 ? 'tooltip.alertSingular' : 'tooltip.alertPlural',
    language,
    { n: alerts }
  );
  metaRow.appendChild(
    makeEl(doc, 'span', alerts > 0 ? 'text-red-400 font-bold' : 'text-slate-400', alertText)
  );
  metaRow.appendChild(makeEl(doc, 'span', 'text-slate-600', '·'));
  const newsText = t('tooltip.newsCount', language, { n: news });
  metaRow.appendChild(
    makeEl(doc, 'span', news > 0 ? 'text-slate-100 font-medium' : 'text-slate-400', newsText)
  );

  container.replaceChildren(headerRow, metaRow);
}

/**
 * Renders the food cluster hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderFoodClusterTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: FoodClusterTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const countRow = makeEl(
    doc,
    'div',
    'text-xs font-bold text-emerald-300',
    t('tooltip.foodSpots', data.language, { n: data.count })
  );
  const hintRow = makeEl(
    doc,
    'div',
    'text-[11px] text-slate-400 mt-0.5',
    t('tooltip.expandCluster', data.language)
  );
  container.replaceChildren(countRow, hintRow);
}

/**
 * Renders the food POI hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderFoodPinTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: FoodPinTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const titleRow = makeEl(doc, 'div', 'flex items-center gap-2');
  const dot = makeEl(doc, 'span', 'inline-block w-2.5 h-2.5 rounded-full shrink-0');
  dot.style.backgroundColor = data.categoryColor;
  titleRow.appendChild(dot);
  titleRow.appendChild(
    makeEl(
      doc,
      'span',
      `font-bold text-sm text-slate-100 truncate ${latinCaps(data.language, 'tracking-wide')}`.trim(),
      data.displayName
    )
  );

  const subRow = makeEl(
    doc,
    'div',
    'text-[11px] text-slate-300 mt-1 flex items-center gap-2 flex-wrap'
  );
  subRow.appendChild(makeEl(doc, 'span', '', data.categoryLabel));
  if (data.hasVideo) {
    subRow.appendChild(
      makeEl(doc, 'span', 'text-rose-400 font-semibold', `· ${t('food.hasVideoBadge', data.language)}`)
    );
  }

  const statsRow = makeEl(
    doc,
    'div',
    'text-[11px] text-slate-400 mt-1 flex items-center gap-2 tabular-nums'
  );
  if (data.viewCountLabel) statsRow.appendChild(makeEl(doc, 'span', '', data.viewCountLabel));
  if (data.ratingLabel) {
    if (data.viewCountLabel) statsRow.appendChild(makeEl(doc, 'span', 'text-slate-600', '·'));
    statsRow.appendChild(
      makeEl(doc, 'span', 'text-amber-400 font-semibold tabular-nums', `★ ${data.ratingLabel}`)
    );
  }

  container.replaceChildren(titleRow, subRow, statsRow);
}

/**
 * Renders the travel cluster hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderTravelClusterTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: TravelClusterTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const countRow = makeEl(
    doc,
    'div',
    'text-xs font-bold text-violet-300',
    t('tooltip.travelSpots', data.language, { n: data.count })
  );
  const hintRow = makeEl(
    doc,
    'div',
    'text-[11px] text-slate-400 mt-0.5',
    t('tooltip.expandCluster', data.language)
  );
  container.replaceChildren(countRow, hintRow);
}

/**
 * Renders the travel POI hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderTravelPinTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: TravelPinTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const titleRow = makeEl(doc, 'div', 'flex items-center gap-2');
  const dot = makeEl(doc, 'span', 'inline-block w-2.5 h-2.5 rounded-full shrink-0');
  dot.style.backgroundColor = data.categoryColor;
  titleRow.appendChild(dot);
  titleRow.appendChild(
    makeEl(
      doc,
      'span',
      `font-bold text-sm text-slate-100 truncate ${latinCaps(data.language, 'tracking-wide')}`.trim(),
      data.displayName
    )
  );

  const subRow = makeEl(
    doc,
    'div',
    'text-[11px] text-slate-300 mt-1 flex items-center gap-2 flex-wrap'
  );
  subRow.appendChild(makeEl(doc, 'span', '', data.categoryLabel));
  if (data.hasVideo) {
    subRow.appendChild(
      makeEl(
        doc,
        'span',
        'text-violet-300 font-semibold',
        `· ${t('travel.hasVideoBadge', data.language)}`
      )
    );
  }

  const statsRow = makeEl(
    doc,
    'div',
    'text-[11px] text-slate-400 mt-1 flex items-center gap-2 tabular-nums'
  );
  if (data.viewCountLabel) statsRow.appendChild(makeEl(doc, 'span', '', data.viewCountLabel));
  if (data.ratingLabel) {
    if (data.viewCountLabel) statsRow.appendChild(makeEl(doc, 'span', 'text-slate-600', '·'));
    statsRow.appendChild(
      makeEl(doc, 'span', 'text-amber-400 font-semibold tabular-nums', `★ ${data.ratingLabel}`)
    );
  }

  container.replaceChildren(titleRow, subRow, statsRow);
}

/**
 * Renders the news cluster hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderNewsClusterTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: NewsClusterTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const isBn = data.language === 'bn';
  const kind = data.kind ?? 'cluster';
  const rows: TNode[] = [];

  if (data.title) {
    rows.push(
      makeEl(
        doc,
        'div',
        `text-[11px] font-bold text-slate-200 ${latinCaps(data.language, 'tracking-wide')}`.trim(),
        data.title
      )
    );
  }

  const countText = isBn
    ? kind === 'cluster'
      ? `${formatNumber(data.count, 'bn')}টি সংবাদ ক্লাস্টার`
      : `${formatNumber(data.count, 'bn')}টি সংবাদ`
    : data.count === 1
      ? '1 news story'
      : `${data.count} news stories`;

  rows.push(makeEl(doc, 'div', 'text-xs font-bold text-slate-100', countText));

  const hintKey =
    kind === 'dc_office'
      ? 'tooltip.dcOfficeHint'
      : kind === 'mini_orbit'
        ? 'tooltip.miniOrbitHint'
        : kind === 'street_stack'
          ? 'tooltip.streetStackHint'
          : kind === 'orbit_beat'
            ? 'tooltip.orbitBeatHint'
            : kind === 'colocated'
              ? 'tooltip.colocatedStories'
              : 'tooltip.expandCluster';

  rows.push(makeEl(doc, 'div', 'text-[11px] text-slate-400 mt-0.5', t(hintKey, data.language)));
  container.replaceChildren(...rows);
}

/**
 * Renders the news pin hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderNewsPinTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: NewsPinTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const isBn = data.language === 'bn';
  const headerRow = makeEl(doc, 'div', 'flex items-center justify-between gap-2 mb-1');
  const catWrap = makeEl(
    doc,
    'span',
    `inline-flex items-center text-[10px] font-bold text-slate-200 ${latinCaps(data.language, 'tracking-wider')}`.trim(),
    data.categoryLabel
  );
  headerRow.appendChild(catWrap);
  const toneClass =
    data.corroborationIndex >= 70
      ? 'text-emerald-300'
      : 'text-slate-300';
  headerRow.appendChild(
    makeEl(
      doc,
      'span',
      `text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 ${toneClass} tabular-nums`,
      isBn
        ? `সহ-প্রতিবেদন ${formatNumber(data.corroborationIndex, 'bn')}/${formatNumber(100, 'bn')}`
        : `Corroboration ${data.corroborationIndex}/100`
    )
  );

  const headlineRow = makeEl(
    doc,
    'div',
    'font-semibold text-xs leading-snug text-slate-100 line-clamp-2',
    data.headline
  );

  const metaRow = makeEl(
    doc,
    'div',
    'text-[10px] text-slate-400 mt-1 flex items-center gap-2 flex-wrap'
  );
  metaRow.appendChild(makeEl(doc, 'span', '', data.precisionLabel));
  if (data.isTravelAlert) {
    metaRow.appendChild(
      makeEl(
        doc,
        'span',
        'text-red-300 font-semibold',
        isBn ? '· ভ্রমণ সতর্কতা' : '· Travel Alert'
      )
    );
  }

  container.replaceChildren(headerRow, headlineRow, metaRow);
}

/**
 * Renders a resting overlay group (`street_stack` or `mini_orbit_center`) hover tooltip
 * for Food, Travel, or Alerts strictly via `textContent` (never `innerHTML`).
 */
export function renderOverlayGroupTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: OverlayGroupTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const safeCount = Number.isFinite(data.count) ? Math.max(0, Math.floor(data.count)) : 0;
  const rows: TNode[] = [];

  if (data.title) {
    rows.push(
      makeEl(
        doc,
        'div',
        `text-[11px] font-bold text-slate-200 ${latinCaps(data.language, 'tracking-wide')}`.trim(),
        data.title
      )
    );
  }

  let countText: string;
  let countClass: string;
  if (data.overlay === 'food') {
    countText = t(
      safeCount === 1 ? 'tooltip.foodSpotSingular' : 'tooltip.foodSpots',
      data.language,
      { n: safeCount }
    );
    countClass = 'text-xs font-bold text-emerald-300';
  } else if (data.overlay === 'travel') {
    countText = t(
      safeCount === 1 ? 'tooltip.travelSpotSingular' : 'tooltip.travelSpots',
      data.language,
      { n: safeCount }
    );
    countClass = 'text-xs font-bold text-violet-300';
  } else {
    countText = t(
      safeCount === 1 ? 'tooltip.alertClusterSingular' : 'tooltip.alertClusterPlural',
      data.language,
      { n: safeCount }
    );
    countClass = data.hasSevere ? 'text-xs font-bold text-red-300' : 'text-xs font-bold text-slate-100';
  }
  rows.push(makeEl(doc, 'div', countClass, countText));

  if (data.overlay === 'alerts' && data.hasSevere) {
    rows.push(
      makeEl(
        doc,
        'div',
        'text-[11px] font-semibold text-red-300 mt-0.5',
        `! ${t('tooltip.alertClusterSevere', data.language)}`
      )
    );
  }

  const hintKey =
    data.kind === 'mini_orbit_center'
      ? (`tooltip.overlayMiniOrbitHint.${data.overlay}` as const)
      : (`tooltip.overlayStreetStackHint.${data.overlay}` as const);
  rows.push(makeEl(doc, 'div', 'text-[11px] text-slate-400 mt-0.5', t(hintKey, data.language)));

  container.replaceChildren(...rows);
}

/**
 * Renders the frosted Alert cluster hover tooltip strictly via `textContent` (never `innerHTML`).
 */
export function renderAlertClusterTooltip<TNode extends TooltipElementLike<TNode> = HTMLElement>(
  container: TNode,
  data: AlertClusterTooltipData,
  doc: TooltipDocumentLike<TNode> = document as unknown as TooltipDocumentLike<TNode>
): void {
  const safeCount = Number.isFinite(data.count) ? Math.max(0, Math.floor(data.count)) : 0;
  const rows: TNode[] = [];

  if (data.title) {
    rows.push(
      makeEl(
        doc,
        'div',
        `text-[11px] font-bold text-slate-200 ${latinCaps(data.language, 'tracking-wide')}`.trim(),
        data.title
      )
    );
  }

  rows.push(
    makeEl(
      doc,
      'div',
      data.hasSevere ? 'text-xs font-bold text-red-300' : 'text-xs font-bold text-slate-100',
      t(
        safeCount === 1 ? 'tooltip.alertClusterSingular' : 'tooltip.alertClusterPlural',
        data.language,
        { n: safeCount }
      )
    )
  );

  if (data.hasSevere) {
    rows.push(
      makeEl(
        doc,
        'div',
        'text-[11px] font-semibold text-red-300 mt-0.5',
        `! ${t('tooltip.alertClusterSevere', data.language)}`
      )
    );
  }

  rows.push(
    makeEl(
      doc,
      'div',
      'text-[11px] text-slate-400 mt-0.5',
      t('tooltip.expandCluster', data.language)
    )
  );

  container.replaceChildren(...rows);
}

/**
 * Shows and positions a fixed tooltip element clamped >= 16px inside the viewport.
 */
export function showClampedTooltip(el: HTMLDivElement, point: TooltipPoint): void {
  el.style.visibility = 'hidden';
  el.style.display = 'block';

  const width = el.offsetWidth || 200;
  const height = el.offsetHeight || 64;
  const viewport = {
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  };

  const pos = computeClampedTooltipPosition(point, { width, height }, viewport, 16, 16);
  el.style.left = `${pos.left}px`;
  el.style.top = `${pos.top}px`;
  el.style.visibility = 'visible';
}
