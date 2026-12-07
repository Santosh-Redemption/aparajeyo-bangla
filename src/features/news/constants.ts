import type { LocationPrecision, NewsCategory } from './contract/types';
import { formatBstMinute } from './bst';

export const NEWS_OVERLAY_SPEC = {
  id: 'news' as const,
  pin_type: 'news' as const,
  promote_id: 'id' as const,
  window_minutes: 60,
  decay_minutes: 60,
} as const;

export const NEWS_CATEGORIES: readonly NewsCategory[] = [
  'transport',
  'weather_disaster',
  'civic',
  'crime',
  'economy',
  'politics',
  'health',
  'education',
  'other',
] as const;

export interface NewsCategoryMeta {
  label_en: string;
  label_bn: string;
  color: string;
}

export const NEWS_CATEGORY_STYLE: Record<NewsCategory, NewsCategoryMeta> = {
  transport: { label_en: 'Transport', label_bn: 'পরিবহন', color: '#38bdf8' },
  weather_disaster: { label_en: 'Weather & Disaster', label_bn: 'আবহাওয়া ও দুর্যোগ', color: '#f59e0b' },
  civic: { label_en: 'Civic', label_bn: 'নাগরিক সেবা', color: '#10b981' },
  crime: { label_en: 'Crime', label_bn: 'অপরাধ', color: '#ef4444' },
  economy: { label_en: 'Economy', label_bn: 'অর্থনীতি', color: '#8b5cf6' },
  politics: { label_en: 'Politics', label_bn: 'রাজনীতি', color: '#ec4899' },
  health: { label_en: 'Health', label_bn: 'স্বাস্থ্য', color: '#14b8a6' },
  education: { label_en: 'Education', label_bn: 'শিক্ষা', color: '#6366f1' },
  other: { label_en: 'Other', label_bn: 'অন্যান্য', color: '#94a3b8' },
};

export const NEWS_LOCATION_PRECISION_META: Record<
  LocationPrecision,
  { label_en: string; label_bn: string; hint_en: string; hint_bn: string }
> = {
  Exact: {
    label_en: 'Exact Location',
    label_bn: 'সুনির্দিষ্ট স্থান',
    hint_en: 'Resolved to a specific landmark or road',
    hint_bn: 'নির্দিষ্ট স্থাপনা বা সড়কে চিহ্নিত',
  },
  Upazila: {
    label_en: 'Upazila Area',
    label_bn: 'উপজেলা এলাকা',
    hint_en: 'Resolved to upazila or thana center',
    hint_bn: 'উপজেলা বা থানা কেন্দ্রে চিহ্নিত',
  },
  'District-wide': {
    label_en: 'District-wide',
    label_bn: 'জেলা-ব্যাপী',
    hint_en: 'Approximate district-level placement',
    hint_bn: 'জেলা পর্যায়ে আনুমানিক অবস্থান',
  },
  National: {
    label_en: 'National',
    label_bn: 'জাতীয়',
    hint_en: 'Nationwide or macro news',
    hint_bn: 'সারা দেশের জাতীয় সংবাদ',
  },
};

/** Builds a Map deep-link URL matching Contract §3. */
export function getNewsDeepLink(
  pinId: string,
  opts?: {
    date?: string | null;
    timeMinute?: number | null;
    districtId?: string | null;
  }
): string {
  const params = new URLSearchParams({ overlay: 'news' });
  if (opts?.date) params.set('date', opts.date);
  if (opts?.timeMinute !== null && opts?.timeMinute !== undefined) {
    params.set('time', formatBstMinute(opts.timeMinute));
  }
  if (opts?.districtId) params.set('district', opts.districtId);
  params.set('pin', pinId);
  return `/?${params.toString()}`;
}
