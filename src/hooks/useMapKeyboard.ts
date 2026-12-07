'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { resolveEscapeAction } from '@/lib/mapSheet';

export interface UseMapKeyboardOptions {
  enabled: boolean;
  hasOpenPopover: boolean;
  hasOpenSearch: boolean;
  hasOpenPanel: boolean;
  onClosePopover: () => void;
  onCloseSearch: () => void;
  onClosePanel: () => void;
}

/**
 * Single page-level keyboard listener for Map UI v2 (Chunk 12 / SPEC.md §2.2).
 * Handles Escape in strict priority order: popover/menu → search results → panel.
 * Never changes the active lens.
 */
export function useMapKeyboard(options: UseMapKeyboardOptions): void {
  const optionsRef = useRef(options);

  useLayoutEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    if (!options.enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const current = optionsRef.current;
      const action = resolveEscapeAction({
        hasOpenPopover: current.hasOpenPopover,
        hasOpenSearch: current.hasOpenSearch,
        hasOpenPanel: current.hasOpenPanel,
      });

      if (action === 'none') return;
      e.preventDefault();

      if (action === 'popover') {
        current.onClosePopover();
      } else if (action === 'search') {
        current.onCloseSearch();
      } else if (action === 'panel') {
        current.onClosePanel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [options.enabled]);
}
