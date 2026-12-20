'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getDataStatus } from '@/config/dataStatus';
import { getEscalatedOfficialAlert } from '@/lib/alerts';
import { useMapStore } from '@/store/useMapStore';
import { cn } from '@/lib/utils';
import { TigerCompanion } from './TigerCompanion';
import {
  COMPANION_NAME,
  COMPANION_STATES,
  COMPANION_STATE_META,
  type CompanionState,
} from './types';

export interface CompanionDockProps {
  chatOpen: boolean;
  onToggleChat: () => void;
  isMobile: boolean;
  /** True while a mobile sheet is at peek, so the launcher sits above it instead of the dock. */
  aboveSheet: boolean;
  /** Removes the launcher, e.g. while a mobile sheet is at half or full. Chat always hides it. */
  hidden: boolean;
}

export interface CompanionStateInputs {
  debugOverride: CompanionState | null;
  minimized: boolean;
  hasCriticalAlert: boolean;
  chatHasError: boolean;
  chatWarming: boolean;
  chatWaitingFirstToken: boolean;
  dataLoading: boolean;
  chatStreaming: boolean;
  hudProcessing: boolean;
  chatWriting: boolean;
  inputWriting: boolean;
  notifyPulse: boolean;
}

/**
 * Pure priority resolver for Ora's 7 animation states:
 * debugOverride -> minimized -> critical -> loading -> processing -> writing -> notify -> idle.
 */
export function resolveCompanionState(input: CompanionStateInputs): CompanionState {
  if (input.debugOverride !== null) return input.debugOverride;
  if (input.minimized) return 'minimized';
  if (input.hasCriticalAlert || input.chatHasError) return 'critical';
  if (input.chatWarming || input.chatWaitingFirstToken || input.dataLoading) {
    return 'loading';
  }
  if (input.chatStreaming || input.hudProcessing) return 'processing';
  if (input.chatWriting || input.inputWriting) return 'writing';
  if (input.notifyPulse) return 'notify';
  return 'idle';
}

interface ChatDomSnapshot {
  warming: boolean;
  waitingFirstToken: boolean;
  streaming: boolean;
  hasError: boolean;
  doneCount: number;
}

const EMPTY_CHAT_DOM: ChatDomSnapshot = {
  warming: false,
  waitingFirstToken: false,
  streaming: false,
  hasError: false,
  doneCount: 0,
};

function readChatDomSnapshot(): ChatDomSnapshot {
  if (typeof document === 'undefined') return EMPTY_CHAT_DOM;
  const chatRoot = document.querySelector('[data-hud-zone="chat"]');
  if (!chatRoot) return EMPTY_CHAT_DOM;

  const warmupBanner = chatRoot.querySelector('[data-testid="warmup-banner"]');
  const submitBtn = chatRoot.querySelector<HTMLButtonElement>('button[type="submit"]');
  const warming = Boolean(warmupBanner && submitBtn?.disabled);

  const bubbles = chatRoot.querySelectorAll('[data-testid="assistant-bubble"]');
  const lastBubble = bubbles.length > 0 ? bubbles[bubbles.length - 1] : null;
  const phase = lastBubble?.getAttribute('data-phase');

  let waitingFirstToken = false;
  let streaming = false;
  if (phase === 'streaming' && lastBubble) {
    // Before first delta arrives, ChatPanel renders a single status <span> without AnswerText <p>/<ul>
    const hasAnswerContent = Boolean(
      lastBubble.querySelector('p, div:not([class*="mt-2"])')
    );
    if (hasAnswerContent) {
      streaming = true;
    } else {
      waitingFirstToken = true;
    }
  }

  const hasError = phase === 'failed';
  let doneCount = 0;
  bubbles.forEach((b) => {
    if (b.getAttribute('data-phase') === 'done') doneCount += 1;
  });

  return { warming, waitingFirstToken, streaming, hasError, doneCount };
}

function isWritingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('[data-hud-zone="chat"] textarea')) return true;
  if (target.matches('[data-testid="search-input"]')) return true;
  if (target.closest('[data-testid="place-panel"] input, [data-testid="place-panel"] textarea')) {
    return true;
  }
  return false;
}

/** Bangladesh flag: bottle green field, crimson disc nudged toward the hoist as on the flag. */
const BANGLADESH_FLAG_STYLE = {
  backgroundColor: '#006A4E',
  backgroundImage: 'radial-gradient(circle 15px at 45% 50%, #F42A41 0 14.5px, transparent 15px)',
} as const;

/**
 * "Ora" ("অরা") — Chatbot HUD Companion & Launcher mounted in `MapHudV2`.
 * Replaces the static launcher button with an expressive Royal Bengal Tiger companion
 * wired to live Chatbot activity (`ChatPanel` DOM/focus) and `useMapStore` / SSE states.
 */
export function CompanionDock({
  chatOpen,
  onToggleChat,
  isMobile,
  aboveSheet,
  hidden,
}: CompanionDockProps) {
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const lens = useMapStore((s) => s.lens);
  const alertsOverlayOn = useMapStore((s) => s.overlays.alerts);
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const newsDate = useMapStore((s) => s.newsDate);

  const foodLoading = useMapStore((s) => s.foodPinsStatus.loading);
  const newsLoading = useMapStore((s) => s.newsStatus.loading);
  const alertsLoading = useMapStore((s) => s.alertsStatus.loading);
  const newsSseConnected = useMapStore((s) => s.newsStatus.sseConnected);
  const alertsSseConnected = useMapStore((s) => s.alertsStatus.sseConnected);

  const newsDaySlice = useMapStore((s) => s.newsDaySlice);
  const alertsList = useMapStore((s) => s.alertsList);
  const alertsUnsupported = useMapStore((s) => s.alertsStatus.unsupported);
  const developingEvents = useMapStore((s) => s.developingEvents);

  const [inputWriting, setInputWriting] = useState(false);
  const [chatWriting, setChatWriting] = useState(false);
  const [hudProcessing, setHudProcessing] = useState(false);
  const [notifyPulse, setNotifyPulse] = useState(false);
  const [chatDom, setChatDom] = useState<ChatDomSnapshot>(EMPTY_CHAT_DOM);

  // Dev-only state preview (`?debugCompanion=1`)
  const [debugMode, setDebugMode] = useState(false);
  const [debugOverride, setDebugOverride] = useState<CompanionState | null>(null);
  const [demoPlaying, setDemoPlaying] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('debugCompanion') === '1') {
      queueMicrotask(() => setDebugMode(true));
    }
  }, []);

  // Full Demo Sequence playback (`?debugCompanion=1`)
  useEffect(() => {
    if (!demoPlaying) return;
    const sequence: { state: CompanionState; holdMs: number }[] = [
      { state: 'idle', holdMs: 1100 },
      { state: 'loading', holdMs: 1500 },
      { state: 'writing', holdMs: 1400 },
      { state: 'notify', holdMs: 1500 },
      { state: 'critical', holdMs: 1500 },
      { state: 'processing', holdMs: 2600 },
      { state: 'minimized', holdMs: 1100 },
      { state: 'idle', holdMs: 900 },
    ];
    const timers: number[] = [];
    let elapsed = 0;
    for (const step of sequence) {
      timers.push(
        window.setTimeout(() => {
          setDebugOverride(step.state);
        }, elapsed)
      );
      elapsed += step.holdMs;
    }
    timers.push(
      window.setTimeout(() => {
        setDemoPlaying(false);
        setDebugOverride(null);
      }, elapsed)
    );
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [demoPlaying]);

  // Track focus in SearchComboboxV2, FoodReviewsSection, and ChatPanel textarea
  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('[data-hud-zone="chat"] textarea')) {
        setChatWriting(true);
        setInputWriting(false);
        return;
      }
      if (isWritingTarget(e.target)) {
        setInputWriting(true);
      }
    };
    const handleFocusOut = () => {
      queueMicrotask(() => {
        const active = document.activeElement;
        const inChatTextarea =
          active instanceof HTMLElement &&
          Boolean(active.closest('[data-hud-zone="chat"] textarea'));
        setChatWriting(inChatTextarea);
        setInputWriting(!inChatTextarea && isWritingTarget(active));
      });
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  // Observe live ChatPanel DOM state (warmup, streaming, done, errors) without modifying src/features/chatbot/
  const prevChatDoneRef = useRef(0);
  useEffect(() => {
    if (!chatOpen) {
      queueMicrotask(() => {
        setChatDom(EMPTY_CHAT_DOM);
        setChatWriting(false);
      });
      prevChatDoneRef.current = 0;
      return;
    }

    const sync = () => {
      const next = readChatDomSnapshot();
      setChatDom(next);
      if (next.doneCount > prevChatDoneRef.current) {
        prevChatDoneRef.current = next.doneCount;
        setNotifyPulse(true);
      }
    };

    sync();
    const chatEl = document.querySelector('[data-hud-zone="chat"]');
    if (!chatEl || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(sync);
    observer.observe(chatEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-phase', 'disabled'],
    });
    return () => observer.disconnect();
  }, [chatOpen]);

  // Brief swirling orbit animation when switching LensDock / Alerts / NewsTimeBar scrubber
  const didMountLensRef = useRef(false);
  useEffect(() => {
    if (!didMountLensRef.current) {
      didMountLensRef.current = true;
      return;
    }
    const startTimer = window.setTimeout(() => setHudProcessing(true), 0);
    const endTimer = window.setTimeout(() => setHudProcessing(false), 1100);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
    };
  }, [lens, alertsOverlayOn, newsScrubberMinute, newsDate]);

  // Notify pulse when SSE events deliver new news/alerts/developing updates
  const prevSseSignalRef = useRef<{
    newsLen: number;
    alertsLen: number;
    spotlightEpoch: number | null;
  } | null>(null);
  useEffect(() => {
    const newsLen = newsDaySlice?.features.length ?? 0;
    const alertsLen = alertsList.length;
    const spotlightEpoch = developingEvents.spotlight?.last_development_at_epoch ?? null;

    if (!prevSseSignalRef.current) {
      prevSseSignalRef.current = { newsLen, alertsLen, spotlightEpoch };
      return;
    }

    const prev = prevSseSignalRef.current;
    const changed =
      (newsSseConnected && newsLen !== prev.newsLen) ||
      (alertsSseConnected && alertsLen !== prev.alertsLen) ||
      (prev.spotlightEpoch !== null &&
        spotlightEpoch !== null &&
        spotlightEpoch !== prev.spotlightEpoch);

    prevSseSignalRef.current = { newsLen, alertsLen, spotlightEpoch };
    if (changed) {
      const timer = window.setTimeout(() => setNotifyPulse(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, [
    newsDaySlice,
    alertsList,
    developingEvents.spotlight,
    newsSseConnected,
    alertsSseConnected,
  ]);

  // Auto-clear transient notify pulse
  useEffect(() => {
    if (!notifyPulse) return;
    const timer = window.setTimeout(() => setNotifyPulse(false), 2600);
    return () => window.clearTimeout(timer);
  }, [notifyPulse]);

  const liveAlertsStatus = getDataStatus('alerts');
  const hasCriticalAlert = useMemo(() => {
    if (!alertsOverlayOn || liveAlertsStatus !== 'live' || alertsUnsupported) return false;
    return getEscalatedOfficialAlert(alertsList, liveAlertsStatus) !== null;
  }, [alertsOverlayOn, liveAlertsStatus, alertsUnsupported, alertsList]);

  const effectiveState = resolveCompanionState({
    debugOverride: debugMode ? debugOverride : null,
    minimized: false,
    hasCriticalAlert,
    chatHasError: chatDom.hasError,
    chatWarming: chatDom.warming,
    chatWaitingFirstToken: chatDom.waitingFirstToken,
    dataLoading: foodLoading || newsLoading || alertsLoading,
    chatStreaming: chatDom.streaming,
    hudProcessing,
    chatWriting,
    inputWriting,
    notifyPulse,
  });

  const isBn = language === 'bn';
  const isDark = theme === 'dark';
  const stateMeta = COMPANION_STATE_META[effectiveState];
  const oraName = isBn ? COMPANION_NAME.bn : COMPANION_NAME.en;

  // Position styles (outer wrapper is always pointer-events-none)
  const positionStyle: React.CSSProperties = {
    right: isMobile
      ? 'max(12px, env(safe-area-inset-right, 0px))'
      : 'calc(var(--panel-inset-right, 0px) + 16px)',
    // Dock and sheet heights already include the bottom safe area
    bottom: aboveSheet
      ? 'calc(var(--sheet-inset-bottom, 0px) + 8px)'
      : 'calc(var(--hud-dock-top, 75px) + 8px)',
  };

  // Chat covers the launcher's job; only the dev preview bar stays while it is open
  if (chatOpen ? !debugMode : hidden) return null;

  return (
    <div
      data-testid="companion-dock"
      data-hud-zone="companion"
      data-companion-name="ora"
      data-companion-state={effectiveState}
      className={cn(
        'pointer-events-none fixed flex flex-col items-end gap-2',
        chatOpen ? 'z-[36]' : 'z-[35]'
      )}
      style={positionStyle}
    >
      {/* Dev-only state preview switcher (`?debugCompanion=1`) */}
      {debugMode && (
        <div
          data-testid="companion-debug-bar"
          className={cn(
            'pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border p-1.5 shadow-sm max-w-[320px]',
            isDark
              ? 'border-slate-700 bg-slate-950/95 text-slate-100'
              : 'border-slate-300 bg-white/95 text-slate-900'
          )}
        >
          <button
            type="button"
            onClick={() => {
              setDemoPlaying(false);
              setDebugOverride(null);
            }}
            className={cn(
              'rounded-md px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer',
              debugOverride === null && !demoPlaying
                ? 'bg-emerald-700 text-white'
                : 'hover:bg-slate-500/15'
            )}
          >
            Auto
          </button>
          {COMPANION_STATES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setDemoPlaying(false);
                setDebugOverride(st);
              }}
              className={cn(
                'rounded-md px-1.5 py-0.5 text-[10px] font-medium cursor-pointer',
                debugOverride === st
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                  : 'hover:bg-slate-500/15'
              )}
            >
              {st}
            </button>
          ))}
          <button
            type="button"
            data-testid="companion-play-demo"
            onClick={() => setDemoPlaying((prev) => !prev)}
            className={cn(
              'w-full rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer mt-0.5',
              demoPlaying
                ? 'bg-[#b91c1c] text-white'
                : 'bg-[#1d4ed8] text-white hover:bg-[#1e40af]'
            )}
          >
            {demoPlaying ? 'Stop Demo Sequence' : 'Play Full Demo Sequence'}
          </button>
        </div>
      )}

      {!chatOpen && (
        <button
          type="button"
          data-testid="chat-launcher"
          onClick={onToggleChat}
          aria-label={
            isBn ? `${oraName} — অপরাজেয় সহকারী খুলুন` : `Ask ${oraName} — Aparajeyo Assistant`
          }
          title={isBn ? `${oraName} — ${stateMeta.status_bn}` : `${oraName} — ${stateMeta.status_en}`}
          className={cn(
            'pointer-events-auto relative inline-flex h-11 w-11 items-center justify-center overflow-visible border-[1.5px] border-white p-0 cursor-pointer',
            'shadow-[0_2px_8px_rgba(2,6,23,0.35)] transition-[transform,box-shadow] duration-150 hover:scale-[1.04] hover:shadow-[0_3px_12px_rgba(2,6,23,0.45)] active:scale-95 motion-reduce:transition-none',
            'dark:border-slate-100/90 dark:shadow-[0_2px_10px_rgba(0,0,0,0.6)]',
            'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#DF6B0E] dark:focus-visible:outline-[#F08218] rounded-full'
          )}
          style={BANGLADESH_FLAG_STYLE}
        >
          {/* White halo keeps the orange mascot clear of the red disc */}
          <span
            className="inline-flex -translate-x-px"
            style={{ filter: 'drop-shadow(0 0 1px #fff) drop-shadow(0 0 1.5px rgba(255,255,255,0.9))' }}
          >
            <TigerCompanion state={effectiveState} theme={theme} size={30} />
          </span>
        </button>
      )}
    </div>
  );
}
