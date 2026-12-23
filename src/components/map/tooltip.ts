import type { Language } from '@/types';
import {
  formatComfortTier,
  formatRainLevel,
  formatWeatherNumber,
  formatWmoWeatherCode,
  type ComfortTier,
  type RainLevel,
} from '@/features/weather';
import { formatBstHourLabel, type WeatherUiMetric } from '@/lib/weatherUi';
import { formatNumber } from '@/i18n/map';

export {
  computeClampedTooltipPosition,
  escapeHtml,
  renderAlertClusterTooltip,
  renderDistrictTooltip,
  renderFoodClusterTooltip,
  renderFoodPinTooltip,
  renderNewsClusterTooltip,
  renderNewsPinTooltip,
  renderOverlayGroupTooltip,
  renderTravelClusterTooltip,
  renderTravelPinTooltip,
  showClampedTooltip,
  type AlertClusterTooltipData,
  type DistrictTooltipData,
  type FoodClusterTooltipData,
  type FoodPinTooltipData,
  type NewsClusterTooltipData,
  type NewsPinTooltipData,
  type OverlayGroupTooltipData,
  type OverlayGroupTooltipKind,
  type OverlayGroupTooltipOverlay,
  type TooltipDocumentLike,
  type TooltipElementLike,
  type TooltipPoint,
  type TooltipPosition,
  type TooltipSize,
  type TravelClusterTooltipData,
  type TravelPinTooltipData,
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

export interface DevelopingEventStepTooltipData {
  stepNo: number;
  dayNumber: number;
  headline: string;
  precisionLabel: string;
  corroborationIndex: number;
  accentColor: string;
  language: Language;
}

/**
 * Renders the Event Story Mode numbered step marker tooltip strictly via `textContent`.
 */
export function renderDevelopingEventStepTooltip(
  container: HTMLElement,
  data: DevelopingEventStepTooltipData
): void {
  const isBn = data.language === 'bn';
  const headerRow = document.createElement('div');
  headerRow.className = 'flex items-center justify-between gap-2 mb-1';

  const stepBadge = document.createElement('span');
  stepBadge.className =
    'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums';
  stepBadge.style.backgroundColor = data.accentColor;
  stepBadge.textContent = isBn
    ? `ধাপ ${formatNumber(data.stepNo, 'bn')} · দিন ${formatNumber(data.dayNumber, 'bn')}`
    : `Step ${data.stepNo} · Day ${data.dayNumber}`;
  headerRow.appendChild(stepBadge);

  const scoreEl = document.createElement('span');
  scoreEl.className = 'text-[10px] font-semibold text-slate-300 tabular-nums';
  scoreEl.textContent = isBn
    ? `সহ-প্রতিবেদন ${formatNumber(data.corroborationIndex, 'bn')}`
    : `Corroboration ${data.corroborationIndex}`;
  headerRow.appendChild(scoreEl);

  const headlineEl = document.createElement('div');
  headlineEl.className = 'font-semibold text-xs leading-snug text-slate-100 line-clamp-2';
  headlineEl.textContent = data.headline;

  const metaEl = document.createElement('div');
  metaEl.className = 'text-[10px] text-slate-400 mt-1 truncate';
  metaEl.textContent = data.precisionLabel;

  container.replaceChildren(headerRow, headlineEl, metaEl);
}

export interface WeatherDistrictTooltipData {
  nameEn: string;
  nameBn: string;
  bstHour: number;
  metric: WeatherUiMetric;
  precipMm: number;
  precipProb: number;
  tempC: number;
  apparentC: number;
  weatherCode: number;
  rainLevel24h: RainLevel;
  comfortTier: ComfortTier;
  language: Language;
  isDark?: boolean;
}

/**
 * Renders the 64-district Weather choropleth hover tooltip strictly via `textContent`
 * with Bengal Editorial hierarchy and localized EN/BN numbers.
 */
export function renderWeatherDistrictTooltip<
  TNode extends import('@/lib/mapTooltip').TooltipElementLike<TNode> = HTMLElement,
>(
  container: TNode,
  data: WeatherDistrictTooltipData,
  doc: import('@/lib/mapTooltip').TooltipDocumentLike<TNode> =
    document as unknown as import('@/lib/mapTooltip').TooltipDocumentLike<TNode>
): void {
  const isBn = data.language === 'bn';
  const primaryText = data.isDark === false ? 'text-slate-900' : 'text-slate-100';
  const mutedText = data.isDark === false ? 'text-slate-600' : 'text-slate-400';

  const headerRow = doc.createElement('div');
  headerRow.className = 'flex items-baseline justify-between gap-3';

  const titleEl = doc.createElement('span');
  titleEl.className = `font-bold text-sm ${primaryText}`;
  titleEl.textContent = isBn ? data.nameBn || data.nameEn : data.nameEn || data.nameBn;
  headerRow.appendChild(titleEl);

  const hourEl = doc.createElement('span');
  hourEl.className = `text-[11px] font-mono font-semibold tabular-nums ${mutedText}`;
  hourEl.textContent = formatBstHourLabel(data.bstHour, data.language);
  headerRow.appendChild(hourEl);

  const conditionRow = doc.createElement('div');
  conditionRow.className = `text-xs font-medium mt-1 ${mutedText}`;
  conditionRow.textContent = formatWmoWeatherCode(data.weatherCode, data.language);

  const valueRow = doc.createElement('div');
  valueRow.className = `text-xs font-semibold tabular-nums mt-1.5 flex items-center justify-between gap-2 ${primaryText}`;

  if (data.metric === 'temp') {
    const appStr = formatWeatherNumber(data.apparentC, data.language, 1);
    const tempStr = formatWeatherNumber(data.tempC, data.language, 1);
    const unit = isBn ? '°সে' : '°C';
    const mainEl = doc.createElement('span');
    mainEl.textContent = isBn
      ? `অনুভূত ${appStr}${unit} (${tempStr}${unit})`
      : `Feels ${appStr}${unit} (${tempStr}${unit})`;
    valueRow.appendChild(mainEl);

    const tierEl = doc.createElement('span');
    tierEl.className =
      data.isDark === false
        ? 'rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800'
        : 'rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200';
    tierEl.textContent = formatComfortTier(data.comfortTier, data.language);
    valueRow.appendChild(tierEl);
  } else {
    const mmStr = formatWeatherNumber(data.precipMm, data.language, 1);
    const probStr = formatWeatherNumber(data.precipProb, data.language, 0);
    const mainEl = doc.createElement('span');
    mainEl.textContent = isBn
      ? `${mmStr} মিমি · ${probStr}% সম্ভাবনা`
      : `${mmStr} mm · ${probStr}% chance`;
    valueRow.appendChild(mainEl);

    const levelEl = doc.createElement('span');
    levelEl.className =
      data.isDark === false
        ? 'rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800'
        : 'rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200';
    levelEl.textContent = formatRainLevel(data.rainLevel24h, data.language);
    valueRow.appendChild(levelEl);
  }

  container.replaceChildren(headerRow, conditionRow, valueRow);
}
