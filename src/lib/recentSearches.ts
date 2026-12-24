/** The last few searches that led somewhere, offered again when the empty search box is focused. */
const KEY = 'ab.recentSearches';
export const RECENT_SEARCHES_MAX = 3;

type RecentStorage = Pick<Storage, 'getItem' | 'setItem'>;

function getStorage(): RecentStorage | null {
  try {
    // Reading `window.localStorage` itself throws when site data is blocked
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readRecentSearches(storage: RecentStorage | null = getStorage()): string[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((q): q is string => typeof q === 'string').slice(0, RECENT_SEARCHES_MAX)
      : [];
  } catch {
    return [];
  }
}

/** Newest first; the same words in another case replace the older entry. */
export function addRecentSearch(
  query: string,
  storage: RecentStorage | null = getStorage()
): void {
  const value = query.trim().slice(0, 100);
  if (!value) return;
  const older = readRecentSearches(storage).filter((q) => q.toLowerCase() !== value.toLowerCase());
  try {
    storage?.setItem(KEY, JSON.stringify([value, ...older].slice(0, RECENT_SEARCHES_MAX)));
  } catch {
    // Storage is full or blocked: nothing to offer next time
  }
}
