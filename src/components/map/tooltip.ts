import type { Language } from '@/types';

export {
  computeClampedTooltipPosition,
  escapeHtml,
  renderDistrictTooltip,
  renderFoodClusterTooltip,
  renderFoodPinTooltip,
  renderNewsClusterTooltip,
  renderNewsPinTooltip,
  showClampedTooltip,
  type DistrictTooltipData,
  type FoodClusterTooltipData,
  type FoodPinTooltipData,
  type NewsClusterTooltipData,
  type NewsPinTooltipData,
  type TooltipDocumentLike,
  type TooltipElementLike,
  type TooltipPoint,
  type TooltipPosition,
  type TooltipSize,
} from '@/lib/mapTooltip';

export interface AlertPinTooltipData {
  headline: string;
  agency: string;
  severityLabel: string;
  severityGlyph: string;
  severityColor: string;
  categoryLabel: string;
  precisionLabel: string;
  language: Language;
}

/**
 * Renders the Official Public-Safety Alert pin hover tooltip strictly via `textContent`.
 */
export function renderAlertPinTooltip(
  container: HTMLElement,
  data: AlertPinTooltipData
): void {
  const headerRow = document.createElement('div');
  headerRow.className = 'flex items-center justify-between gap-2 mb-1';

  const sevWrap = document.createElement('span');
  sevWrap.className =
    'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white';
  sevWrap.style.backgroundColor = data.severityColor;
  sevWrap.textContent = `${data.severityGlyph} ${data.severityLabel}`;
  headerRow.appendChild(sevWrap);

  const catEl = document.createElement('span');
  catEl.className = 'text-[10px] font-semibold text-slate-300 truncate';
  catEl.textContent = data.categoryLabel;
  headerRow.appendChild(catEl);

  const headlineEl = document.createElement('div');
  headlineEl.className = 'font-semibold text-xs leading-snug text-slate-100 line-clamp-2';
  headlineEl.textContent = data.headline;

  const metaEl = document.createElement('div');
  metaEl.className = 'text-[10px] text-slate-400 mt-1 flex items-center gap-1.5 truncate';
  metaEl.textContent = data.agency
    ? `${data.agency} · ${data.precisionLabel}`
    : data.precisionLabel;

  container.replaceChildren(headerRow, headlineEl, metaEl);
}
