"use client";
// Render Free cold starts (ADR-0003): opening the panel sends GET /health. If it isn't warm within
// ~1.5 s, the panel shows "waking up". The Map never depends on /health (contract §6).
import { useEffect, useState } from "react";
import { joinUrl } from "./chatClient";

export type WarmupState = "checking" | "waking" | "ready" | "unreachable";

const RETRY_EVERY_MS = 3000;
const GIVE_UP_AFTER_MS = 90_000;

export function useWarmup(baseUrl: string, bannerDelayMs = 1500): WarmupState {
  const [state, setState] = useState<WarmupState>("checking");

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const started = Date.now();
    const banner = setTimeout(() => !cancelled && setState((s) => (s === "checking" ? "waking" : s)), bannerDelayMs);

    (async () => {
      while (!cancelled) {
        try {
          const res = await fetch(joinUrl(baseUrl, "/health"), { cache: "no-store", signal: controller.signal });
          if (res.ok) {
            if (!cancelled) setState("ready");
            return;
          }
        } catch {
          // Not up yet (or the network blipped): try again below.
        }
        if (cancelled) return;
        if (Date.now() - started > GIVE_UP_AFTER_MS) {
          setState("unreachable");
          return;
        }
        await new Promise((r) => setTimeout(r, RETRY_EVERY_MS));
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(banner);
      controller.abort();
    };
  }, [baseUrl, bannerDelayMs]);

  return state;
}
