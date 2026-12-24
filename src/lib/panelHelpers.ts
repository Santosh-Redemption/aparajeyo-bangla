import { getDistrictName } from '@/lib/geo/districtCodes';
import type { Language } from '@/types';

export const FIRST_RUN_HINT_STORAGE_KEY = 'ab.firstRunHintDismissed';

const PLACEHOLDER_STRINGS = new Set([
  '',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  '-',
  '—',
]);

/** Returns true only when a display string contains real, non-placeholder content. */
export function isPresentValue(raw: string | null | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_STRINGS.has(trimmed.toLowerCase());
}

export interface AdminFactItem {
  labelEn: string;
  labelBn: string;
  value: string;
  valueBn: string;
}

/** Filters administrative facts so empty or placeholder ("N/A", "undefined") rows never render. */
export function filterPresentAdminFacts(
  items: readonly AdminFactItem[] | null | undefined,
  lang: Language
): Array<{ label: string; value: string }> {
  if (!items || items.length === 0) return [];
  const out: Array<{ label: string; value: string }> = [];
  for (const item of items) {
    const label = (lang === 'bn' ? item.labelBn : item.labelEn)?.trim() ?? '';
    const value = (lang === 'bn' ? item.valueBn : item.value)?.trim() ?? '';
    if (isPresentValue(label) && isPresentValue(value)) {
      out.push({ label, value });
    }
  }
  return out;
}

/** Formats `upazila · district` breadcrumb cleanly without raw codes or "undefined". */
export function formatPlaceBreadcrumb(
  input: {
    upazila_name_en?: string | null;
    upazila_name_bn?: string | null;
    district_name_en?: string | null;
    district_name_bn?: string | null;
    district_id?: string | null;
  },
  lang: Language
): string {
  const upazilaRaw =
    lang === 'bn'
      ? input.upazila_name_bn || input.upazila_name_en
      : input.upazila_name_en || input.upazila_name_bn;
  const districtRaw =
    lang === 'bn'
      ? input.district_name_bn ||
        input.district_name_en ||
        getDistrictName(input.district_id, 'bn')
      : input.district_name_en ||
        input.district_name_bn ||
        getDistrictName(input.district_id, 'en');

  const parts: string[] = [];
  if (isPresentValue(upazilaRaw)) parts.push(upazilaRaw.trim());
  if (isPresentValue(districtRaw)) parts.push(districtRaw.trim());
  return parts.join(' · ');
}

/**
 * A route link that works on iPhone, Android and desktop, opening the maps app where one is
 * installed. `geo:` URIs do nothing in Safari.
 */
export function buildDirectionsUrl(lat: number, lng: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** Formats coordinates for clipboard copy. */
export function formatCoordinates(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export interface SimpleStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function defaultLocalStorage(): SimpleStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    // Reading `window.localStorage` itself can throw SecurityError when site data is blocked.
    if (typeof window.localStorage === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function hasDismissedFirstRunHint(storage?: SimpleStorageLike | null): boolean {
  const store = storage === undefined ? defaultLocalStorage() : storage;
  if (!store) return false;
  try {
    return store.getItem(FIRST_RUN_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markFirstRunHintDismissed(storage?: SimpleStorageLike | null): void {
  const store = storage === undefined ? defaultLocalStorage() : storage;
  if (!store) return;
  try {
    store.setItem(FIRST_RUN_HINT_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}
