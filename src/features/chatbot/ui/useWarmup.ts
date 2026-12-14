"use client";
// Render Free cold starts (ADR-0003): the panel joins the shared GET /health warm-up (see
// warmup.ts). If the API is already warm, no banner ever shows; if the warm-up is still in flight,
// the "waking up" banner waits ~1.5 s so warm opens never flicker. The Map never depends on
// /health (contract §6).
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { rewarmChatbot, subscribeWarmup, warmChatbot, warmupPhase, type WarmupResult, type WarmupTiming } from "./warmup";

export type WarmupState = "checking" | "waking" | "ready" | "unreachable";

export interface Warmup {
  state: WarmupState;
  /** The shared in-flight warm-up result (starts one if none). */
  whenReady: () => Promise<WarmupResult>;
  /** A fresh warm-up if the last one gave up, else the current one. */
  rewarm: () => Promise<WarmupResult>;
}

export function useWarmup(baseUrl: string, bannerDelayMs = 1500, timing: WarmupTiming = {}): Warmup {
  const phase = useSyncExternalStore(
    useCallback((l: () => void) => subscribeWarmup(baseUrl, l), [baseUrl]),
    () => warmupPhase(baseUrl),
    () => "checking" as const,
  );
  const [bannerDue, setBannerDue] = useState(false);

  // Joining is idempotent, so StrictMode's double effect and reopening reuse one request.
  // The warm-up outlives the panel on purpose: closing it must not abort a waking container.
  useEffect(() => { void warmChatbot(baseUrl, timing); }, [baseUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== "checking" || bannerDue) return;
    const t = setTimeout(() => setBannerDue(true), bannerDelayMs);
    return () => clearTimeout(t);
  }, [phase, bannerDue, bannerDelayMs]);

  return {
    state: phase === "checking" ? (bannerDue ? "waking" : "checking") : phase,
    whenReady: useCallback(() => warmChatbot(baseUrl, timing), [baseUrl]), // eslint-disable-line react-hooks/exhaustive-deps
    rewarm: useCallback(() => rewarmChatbot(baseUrl, timing), [baseUrl]), // eslint-disable-line react-hooks/exhaustive-deps
  };
}
