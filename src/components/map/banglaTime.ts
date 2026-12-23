import { formatBstDateTime } from '@/features/news';
import { formatNumber } from '@/i18n/map';
import type { Language } from '@/types';

/** First hour of each part of the Bangla day; the hours before 4 still belong to the night. */
const DAY_PARTS: readonly (readonly [number, string])[] = [
  [20, 'রাত'],
  [18, 'সন্ধ্যা'],
  [15, 'বিকেল'],
  [12, 'দুপুর'],
  [6, 'সকাল'],
  [4, 'ভোর'],
  [0, 'রাত'],
];

const BST_OFFSET_MS = 6 * 60 * 60 * 1000;

/** A clock time the way it is said in Bangla: "দুপুর ২টা", "সকাল ৭টা ৩০ মিনিট". */
export function formatBanglaTime(hour: number, minute = 0): string {
  const part = DAY_PARTS.find(([from]) => hour >= from)?.[1] ?? 'রাত';
  const clock = `${part} ${formatNumber(hour % 12 || 12, 'bn')}টা`;
  return minute > 0 ? `${clock} ${formatNumber(minute, 'bn')} মিনিট` : clock;
}

/**
 * Date and time in Bangladesh: "১৯ নভেম্বর, সকাল ৮টা ৪৭ মিনিট", or "19 Nov, 08:47 am BST". Pass
 * `zone: false` to leave "BST" off the English one.
 */
export function formatStoryTime(iso: string, language: Language, { zone = true } = {}): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  if (language === 'en') return `${formatBstDateTime(iso, 'en')}${zone ? ' BST' : ''}`;
  const day = new Intl.DateTimeFormat('bn-BD', {
    timeZone: 'Asia/Dhaka',
    day: 'numeric',
    month: 'short',
  }).format(ms);
  // Bangladesh has kept UTC+6 all year since 2010
  const local = new Date(ms + BST_OFFSET_MS);
  return `${day}, ${formatBanglaTime(local.getUTCHours(), local.getUTCMinutes())}`;
}
