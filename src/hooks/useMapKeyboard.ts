'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  dismissActiveBloomEscape,
  hasActiveBloomEscape,
} from '@/components/map/bloomEventGuards';
import { resolveEscapeAction } from '@/lib/mapSheet';

export interface UseMapKeyboardOptions {
  enabled: boolean;
  hasOpenPopover: boolean;
  hasOpenSearch: boolean;
  hasOpenPanel: boolean;
  hasOpenBloom?: boolean;
  onClosePopover: () => void;
  onCloseSearch: () => void;
  onClosePanel: () => void;
  onCloseBloom?: () => void;
}

/**
 * Single page-level keyboard listener for Map UI v2 (Chunk 12 / SPEC.md §2.2).
 * Handles Escape in strict priority order: popover/menu → search results → panel → bloom.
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
        hasOpenBloom: current.hasOpenBloom ?? hasActiveBloomEscape(),
      });

      if (action === 'none') return;
      e.preventDefault();

      if (action === 'popover') {
        current.onClosePopover();
      } else if (action === 'search') {
        current.onCloseSearch();
      } else if (action === 'panel') {
        current.onClosePanel();
      } else if (action === 'bloom') {
        if (current.onCloseBloom) {
          current.onCloseBloom();
        } else {
          dismissActiveBloomEscape();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [options.enabled]);
}
