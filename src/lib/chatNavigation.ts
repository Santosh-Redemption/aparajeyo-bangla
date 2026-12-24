import { getDataStatus } from '@/config/dataStatus';
import { applyParsedV2UrlToStore } from '@/lib/mapHistory';
import { parseV2UrlState } from '@/lib/mapUrlState';
import { applyV2NewsAndAlertsUrlState } from '@/hooks/useMapUrlSync';

/**
 * Returns true only for safe relative Map deep-link URLs (`/?...` with no backslashes).
 * Defense-in-depth alongside the chatbot feature's own link filter (Ticket 0019 §5.3).
 */
export function isSafeChatDeepLink(url: string): boolean {
  return url.startsWith('/?') && !url.includes('\\');
}

/**
 * Applies a relative Aparajeyo Assistant deep link (`/?...`) to the Map store
 * without `runWithPopstateLock`, so `useMapUrlSync` pushes a browser history entry
 * and Browser Back returns to the prior view (Ticket 0019 §5.2).
 */
export function applyChatDeepLink(
  url: string,
  options?: { onAfterNavigate?: () => void }
): boolean {
  if (!isSafeChatDeepLink(url)) return false;

  let search: string;
  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    const parsedUrl = new URL(url, base);
    if (parsedUrl.pathname !== '/') return false;
    search = parsedUrl.search;
  } catch {
    return false;
  }

  const hasAlertsStatusParam = new URLSearchParams(search).has('alertsStatus');
  const urlOptions =
    typeof window !== 'undefined' || hasAlertsStatusParam
      ? {
          alertsStatus: getDataStatus(
            'alerts',
            undefined,
            hasAlertsStatusParam ? search : window.location.search
          ),
        }
      : undefined;
  const parsed = parseV2UrlState(search, urlOptions);
  applyParsedV2UrlToStore(parsed);
  applyV2NewsAndAlertsUrlState(parsed, urlOptions);
  options?.onAfterNavigate?.();
  return true;
}
