// `chat_visitor_id` (CONTEXT: Visitor ID): a random token in localStorage, used only for rate
// limits. Not PII and not linked to the Food reviewer token.

export const VISITOR_ID_KEY = "chat_visitor_id";
const VALID = /^[A-Za-z0-9_-]{16,128}$/;
let memoryFallback: string | undefined; // private mode / storage disabled

export function getVisitorId(): string {
  try {
    const stored = localStorage.getItem(VISITOR_ID_KEY);
    if (stored && VALID.test(stored)) return stored;
    const fresh = newVisitorId();
    localStorage.setItem(VISITOR_ID_KEY, fresh);
    return fresh;
  } catch {
    return (memoryFallback ??= newVisitorId());
  }
}

function newVisitorId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
  return "v_" + Array.from(bytes, (b) => alphabet[b & 63]).join("");
}
