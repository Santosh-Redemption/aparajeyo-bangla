// The AlertsPort list cached for 60 s (CONTEXT: Ports): in the shared Valkey under chat:alerts:list,
// so every instance shares one fetch (ADR-0003), and in this instance's memory while Valkey is
// unreachable. Concurrent requests share one fetch; a failed fetch is not cached.
import type { ChatKv } from "../kv/valkey";
import type { AlertListResponse, AlertsPort } from "./port";

export const ALERTS_CACHE_TTL_MS = 60_000;
export const ALERTS_CACHE_KEY = "chat:alerts:list";

/** The list in Valkey first; on an outage, `fallback` (the in-memory cache). */
export function sharedCachedAlerts(port: AlertsPort, kv: ChatKv, fallback: AlertsPort): AlertsPort {
  return {
    async list() {
      const stored = await kv.getText(ALERTS_CACHE_KEY);
      if (stored === undefined) return fallback.list();
      if (stored !== null) {
        const cached = parseList(stored);
        if (cached) return cached;
      }
      const list = await port.list();
      await kv.setText(ALERTS_CACHE_KEY, JSON.stringify(list), ALERTS_CACHE_TTL_MS / 1000);
      return list;
    },
  };
}

/** Only this service writes the key; an unreadable entry is a miss. */
function parseList(text: string): AlertListResponse | null {
  try {
    const value = JSON.parse(text) as AlertListResponse;
    return Array.isArray(value?.items) ? value : null;
  } catch {
    return null;
  }
}

export function cachedAlerts(port: AlertsPort, now: () => Date, ttlMs = ALERTS_CACHE_TTL_MS): AlertsPort {
  let entry: { fetchedAt: number; list: Promise<AlertListResponse> } | null = null;
  return {
    list() {
      const t = now().getTime();
      if (!entry || t - entry.fetchedAt >= ttlMs) {
        const list = port.list();
        const fresh = { fetchedAt: t, list };
        entry = fresh;
        list.catch(() => {
          if (entry === fresh) entry = null;
        });
      }
      return entry.list;
    },
  };
}
