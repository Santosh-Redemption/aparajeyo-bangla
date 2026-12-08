import type {
  AlertCategory,
  AlertSeverity,
  LocationPrecision,
  NewsCategory,
} from './contract/types';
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

export const ALERT_OVERLAY_SPEC = {
  id: 'alerts' as const,
  pin_type: 'alert' as const,
  promote_id: 'id' as const,
} as const;

export const ALERT_CATEGORIES: readonly AlertCategory[] = [
  'weather_cyclone',
  'flood',
  'earthquake',
  'agriculture',
  'health',
  'cyber',
  'power',
  'transport',
  'fact_check',
  'unrest',
  'law_enforcement',
  'multi_hazard',
] as const;

export const ALERT_SEVERITIES: readonly AlertSeverity[] = [
  'extreme',
  'severe',
  'moderate',
  'minor',
] as const;

export interface AlertCategoryMeta {
  label_en: string;
  label_bn: string;
  color: string;
}

export const ALERT_CATEGORY_STYLE: Record<AlertCategory, AlertCategoryMeta> = {
  weather_cyclone: { label_en: 'Cyclone & Weather', label_bn: 'ঘূর্ণিঝড় ও আবহাওয়া', color: '#dc2626' },
  flood: { label_en: 'Flood', label_bn: 'বন্যা', color: '#2563eb' },
  earthquake: { label_en: 'Earthquake', label_bn: 'ভূমিকম্প', color: '#b91c1c' },
  agriculture: { label_en: 'Agriculture', label_bn: 'কৃষি', color: '#16a34a' },
  health: { label_en: 'Public Health', label_bn: 'জনস্বাস্থ্য', color: '#0d9488' },
  cyber: { label_en: 'Cyber Advisory', label_bn: 'সাইবার সতর্কতা', color: '#7c3aed' },
  power: { label_en: 'Power & Grid', label_bn: 'বিদ্যুৎ ও গ্রিড', color: '#d97706' },
  transport: { label_en: 'Transport', label_bn: 'পরিবহন', color: '#0284c7' },
  fact_check: { label_en: 'Fact Check', label_bn: 'ফ্যাক্ট-চেক', color: '#4f46e5' },
  unrest: { label_en: 'Unrest & Protests', label_bn: 'অস্থিরতা ও অবরোধ', color: '#e11d48' },
  law_enforcement: { label_en: 'Law Enforcement', label_bn: 'আইনশৃঙ্খলা ও অভিযান', color: '#1d4ed8' },
  multi_hazard: { label_en: 'Multi-Hazard', label_bn: 'বহুমুখী দুর্যোগ', color: '#ea580c' },
};

export interface AlertSeverityMeta {
  label_en: string;
  label_bn: string;
  glyph: string;
  color: string;
}

export const ALERT_SEVERITY_STYLE: Record<AlertSeverity, AlertSeverityMeta> = {
  extreme: { label_en: 'Extreme', label_bn: 'চরম', glyph: '!', color: '#dc2626' },
  severe: { label_en: 'Severe', label_bn: 'তীব্র', glyph: '!', color: '#ea580c' },
  moderate: { label_en: 'Moderate', label_bn: 'মাঝারি', glyph: '▲', color: '#d97706' },
  minor: { label_en: 'Minor', label_bn: 'সামান্য', glyph: 'i', color: '#0284c7' },
};

/** Builds an Official Alerts Map deep-link URL matching Contract §3. */
export function getAlertsDeepLink(opts?: { districtId?: string | null }): string {
  const params = new URLSearchParams({ overlay: 'alerts' });
  if (opts?.districtId) {
    params.set('district', opts.districtId);
  }
  return `/?${params.toString()}`;
}
