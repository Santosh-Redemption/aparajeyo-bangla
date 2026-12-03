const REVIEWER_TOKEN_KEY = 'food.reviewer_token';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * One random reviewer token per device (REVIEW_FRONTEND_HANDOFF.md §1), so a
 * second submission from the same browser updates the earlier review.
 * Returns `undefined` when storage or `crypto.randomUUID` is unavailable; the
 * server then falls back to the client's IP.
 */
export function getReviewerToken(): string | undefined {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
    const existing = window.localStorage.getItem(REVIEWER_TOKEN_KEY);
    if (existing && TOKEN_PATTERN.test(existing)) return existing;
    if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') return undefined;
    const token = crypto.randomUUID();
    window.localStorage.setItem(REVIEWER_TOKEN_KEY, token);
    return token;
  } catch {
    return undefined;
  }
}
