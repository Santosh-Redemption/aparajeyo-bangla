// The in-process LRU in front of Food and News search (ADR-0003): at most 200 entries, 5 minutes
// each. It is never put in the shared 25 MB Valkey, which holds only chat:* rate-limit counters and
// the alerts list. Concurrent identical searches share one request; a failure is not cached.
import type { FoodSearchPort } from "../food/port";
import type { NewsSearchPort } from "../news/port";

export const SEARCH_CACHE_MAX_ENTRIES = 200;
export const SEARCH_CACHE_TTL_MS = 5 * 60_000;

export interface SearchCacheOptions {
  now?: () => Date;
  maxEntries?: number;
  ttlMs?: number;
}

/** The parameters as a key that doesn't depend on property order. */
function keyOf(params: object): string {
  const entries = Object.entries(params as Record<string, unknown>).filter(([, v]) => v !== undefined);
  return JSON.stringify(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
}

function lru<P extends object, R>(fetch: (params: P) => Promise<R>, options: SearchCacheOptions) {
  const now = options.now ?? (() => new Date());
  const maxEntries = options.maxEntries ?? SEARCH_CACHE_MAX_ENTRIES;
  const ttlMs = options.ttlMs ?? SEARCH_CACHE_TTL_MS;
  // A Map iterates in insertion order: re-inserting on a hit makes the first key the least recently used.
  const entries = new Map<string, { at: number; value: Promise<R> }>();

  return (params: P): Promise<R> => {
    const key = keyOf(params);
    const t = now().getTime();
    const hit = entries.get(key);
    entries.delete(key);
    if (hit && t - hit.at < ttlMs) {
      entries.set(key, hit);
      return hit.value;
    }
    const entry = { at: t, value: fetch(params) };
    entries.set(key, entry);
    entry.value.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    return entry.value;
  };
}

export function cachedFoodSearch(port: FoodSearchPort, options: SearchCacheOptions = {}): FoodSearchPort {
  return { search: lru((params) => port.search(params), options) };
}

export function cachedNewsSearch(port: NewsSearchPort, options: SearchCacheOptions = {}): NewsSearchPort {
  return { search: lru((params) => port.search(params), options) };
}
