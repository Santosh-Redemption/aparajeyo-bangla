// Shared, module-level pre-warm state (ADR-0003, Render Free cold starts). One in-flight
// GET /health per Chatbot base URL, however often the panel mounts: React StrictMode's double
// mount and close/reopen reuse it instead of firing again. The Food pre-warm is fire-and-forget
// and never gates the Chatbot. The Map never depends on either (contract §6).
import { joinUrl } from "./chatClient";

export type WarmupResult = "ready" | "unreachable";
export type WarmupPhase = "checking" | WarmupResult;

export interface WarmupTiming {
  /** Pause between /health attempts while the container boots. */
  retryEveryMs?: number;
  /** Give up (→ "unreachable") after this long, including a request the server holds open. */
  giveUpAfterMs?: number;
}

export const DEFAULT_RETRY_EVERY_MS = 3000;
export const DEFAULT_GIVE_UP_AFTER_MS = 90_000;

interface Entry {
  phase: WarmupPhase;
  promise: Promise<WarmupResult>;
  controller: AbortController;
}

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const foodWarmed = new Set<string>();

function notify(baseUrl: string): void {
  listeners.get(baseUrl)?.forEach((l) => l());
}

async function poll(baseUrl: string, timing: WarmupTiming, signal: AbortSignal): Promise<WarmupResult> {
  const retryEveryMs = timing.retryEveryMs ?? DEFAULT_RETRY_EVERY_MS;
  const giveUpAfterMs = timing.giveUpAfterMs ?? DEFAULT_GIVE_UP_AFTER_MS;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), giveUpAfterMs);
  const stop = () => deadline.abort();
  signal.addEventListener("abort", stop);
  try {
    while (!deadline.signal.aborted) {
      try {
        const res = await fetch(joinUrl(baseUrl, "/health"), { cache: "no-store", signal: deadline.signal });
        if (res.ok) return "ready";
        // 502/503/404 while Render boots the container: try again below.
      } catch {
        // Network fault, or the deadline aborted a request the server held open.
      }
      if (deadline.signal.aborted) break;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, retryEveryMs);
        deadline.signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
      });
    }
    return "unreachable";
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

function start(baseUrl: string, timing: WarmupTiming): Entry {
  const controller = new AbortController();
  const entry = { phase: "checking", controller } as Entry;
  entry.promise = poll(baseUrl, timing, controller.signal).then((result) => {
    if (entries.get(baseUrl) === entry) {
      entry.phase = result;
      notify(baseUrl);
    }
    return result;
  });
  entries.set(baseUrl, entry);
  notify(baseUrl);
  return entry;
}

/** Starts the Chatbot warm-up once and returns its shared result. Safe to call any number of times. */
export function warmChatbot(baseUrl: string, timing: WarmupTiming = {}): Promise<WarmupResult> {
  return (entries.get(baseUrl) ?? start(baseUrl, timing)).promise;
}

/** Like warmChatbot, but starts a fresh attempt if the last one gave up (for Retry). */
export function rewarmChatbot(baseUrl: string, timing: WarmupTiming = {}): Promise<WarmupResult> {
  const entry = entries.get(baseUrl);
  if (entry && entry.phase !== "unreachable") return entry.promise;
  return start(baseUrl, timing).promise;
}

/** The current phase, or "checking" if no warm-up has started yet. */
export function warmupPhase(baseUrl: string): WarmupPhase {
  return entries.get(baseUrl)?.phase ?? "checking";
}

export function subscribeWarmup(baseUrl: string, listener: () => void): () => void {
  let set = listeners.get(baseUrl);
  if (!set) listeners.set(baseUrl, (set = new Set()));
  set.add(listener);
  return () => { set.delete(listener); };
}

/** One silent GET to wake the Food API. Opaque (`no-cors`), errors swallowed, never awaited. */
export function prewarmFood(foodBaseUrl: string | undefined): void {
  const base = foodBaseUrl?.trim();
  if (!base || foodWarmed.has(base)) return;
  foodWarmed.add(base);
  try {
    fetch(joinUrl(base, "/api/v1/food/health"), { mode: "no-cors", cache: "no-store" }).catch(() => {});
  } catch {
    // A synchronous fetch failure must not reach the panel either.
  }
}

/**
 * Wakes both APIs as soon as the client loads the panel's module, before the panel ever opens:
 * the host mounts <ChatPanel> only while it is open, so a mount-time warm-up alone would start
 * too late. Without a Chatbot base URL there is nothing to wake (the panel would fall back to a
 * same-origin /health), so only Food is warmed then.
 */
export function prewarmOnClientLoad(chatBaseUrl: string | undefined, foodBaseUrl: string | undefined): void {
  if (chatBaseUrl?.trim()) void warmChatbot(chatBaseUrl);
  prewarmFood(foodBaseUrl);
}

/** Test-only: forget all warm-ups and stop any polling loops. */
export function __resetWarmupForTests(): void {
  for (const e of entries.values()) e.controller.abort();
  entries.clear();
  listeners.clear();
  foodWarmed.clear();
}
