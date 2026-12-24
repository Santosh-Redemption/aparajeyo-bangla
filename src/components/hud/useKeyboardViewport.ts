'use client';

import { useCallback, useSyncExternalStore, type CSSProperties } from 'react';
import { resolveViewport, type ViewportState } from './sheetPhysics';

const SERVER_VIEWPORT: ViewportState = {
  width: 1280,
  height: 800,
  restingHeight: 800,
  isShort: false,
};
let cached: ViewportState | null = null;

/** Input types that open no keyboard. */
const NO_KEYBOARD = new Set([
  'button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit',
]);

function isTextEntryFocused(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NO_KEYBOARD.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

function measure(): ViewportState {
  const next = resolveViewport(
    cached,
    { width: window.innerWidth, height: window.innerHeight },
    isTextEntryFocused()
  );
  if (
    !cached ||
    cached.width !== next.width ||
    cached.height !== next.height ||
    cached.restingHeight !== next.restingHeight ||
    cached.isShort !== next.isShort
  ) {
    cached = next;
  }
  return cached;
}

/** A blur is often the first half of a tap on Send: wait before reading the screen again. */
const BLUR_SETTLE_MS = 350;

function subscribeViewport(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const update = () => {
    measure();
    onChange();
  };
  let timer: number | undefined;
  const onBlur = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(update, BLUR_SETTLE_MS);
  };
  // The window may have changed while nobody was listening
  measure();
  window.addEventListener('resize', update, { passive: true });
  document.addEventListener('focusin', update);
  document.addEventListener('focusout', onBlur);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('resize', update);
    document.removeEventListener('focusin', update);
    document.removeEventListener('focusout', onBlur);
  };
}

/** The window size, and whether it is short for a reason other than the on-screen keyboard. */
export function useViewportSize(): ViewportState {
  return useSyncExternalStore(
    subscribeViewport,
    () => cached ?? measure(),
    () => SERVER_VIEWPORT
  );
}

/** `top:height` of what the keyboard leaves in view, or '' while nothing covers the page. */
function visibleBox(): string {
  const view = window.visualViewport;
  // Pinch zoom also shrinks the visual viewport, and must not resize the chat
  if (!view || view.scale > 1.01 || window.innerHeight - view.height <= 1) return '';
  return `${Math.round(view.offsetTop)}:${Math.round(view.height)}`;
}

/**
 * For a full-screen layer on phones: keeps it inside what the keyboard leaves visible. iOS Safari
 * lays the keyboard over the page, so `100dvh` alone leaves the header or the input out of view.
 */
export function useKeyboardViewportStyle(active: boolean): CSSProperties | undefined {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const view = active ? window.visualViewport : null;
      if (!view) return () => {};
      view.addEventListener('resize', onChange);
      view.addEventListener('scroll', onChange);
      return () => {
        view.removeEventListener('resize', onChange);
        view.removeEventListener('scroll', onChange);
      };
    },
    [active]
  );
  const box = useSyncExternalStore(
    subscribe,
    () => (active ? visibleBox() : ''),
    () => ''
  );
  if (!box) return undefined;
  const [top, height] = box.split(':').map(Number);
  return { top, height, bottom: 'auto' };
}
