import { formatNumber } from '@/i18n/map';
import type { Language } from '@/types';

/** Badge text, capped so a three-digit count never grows over its icon: `99+` / `৯৯+`. */
export function formatBadgeCount(count: number, language: Language): string {
  return count > 99 ? `${formatNumber(99, language)}+` : formatNumber(count, language);
}

const SEEN_ALERTS_KEY = 'ab.seenAlerts';
/** Oldest ids drop out first, so the stored list cannot grow without end. */
const SEEN_ALERTS_LIMIT = 1000;

type SeenStorage = Pick<Storage, 'getItem' | 'setItem'>;

function getStorage(): SeenStorage | null {
  try {
    // Reading `window.localStorage` itself throws when site data is blocked
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Ids of the alerts the reader has already had in front of them in the bell popover. */
export function readSeenAlertIds(storage: SeenStorage | null = getStorage()): Set<string> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(SEEN_ALERTS_KEY) ?? '[]');
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
    );
  } catch {
    return new Set();
  }
}

/** Adds `ids` to the seen ids and stores them. Returns `seen` itself when nothing is new. */
export function addSeenAlertIds(
  seen: ReadonlySet<string>,
  ids: readonly string[],
  storage: SeenStorage | null = getStorage()
): ReadonlySet<string> {
  if (ids.every((id) => seen.has(id))) return seen;
  // Loaded ids go last, so the limit never drops an alert that is still listed
  const loaded = new Set(ids);
  const next = new Set(
    [...[...seen].filter((id) => !loaded.has(id)), ...loaded].slice(
      -Math.max(SEEN_ALERTS_LIMIT, loaded.size)
    )
  );
  try {
    storage?.setItem(SEEN_ALERTS_KEY, JSON.stringify([...next]));
  } catch {
    // Storage is full or blocked: the ids stay seen until the page reloads
  }
  return next;
}

// One in-memory copy for the page, so the badge clears even when storage is blocked
let seenIds: ReadonlySet<string> | null = null;
const NONE_SEEN: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

export function subscribeSeenAlerts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSeenAlerts(): ReadonlySet<string> {
  seenIds ??= readSeenAlertIds();
  return seenIds;
}

export function getServerSeenAlerts(): ReadonlySet<string> {
  return NONE_SEEN;
}

export function markAlertsSeen(ids: readonly string[]): void {
  const next = addSeenAlertIds(getSeenAlerts(), ids);
  if (next === seenIds) return;
  seenIds = next;
  listeners.forEach((listener) => listener());
}
