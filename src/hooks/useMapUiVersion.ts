'use client';

import { useEffect, useSyncExternalStore } from 'react';

export type MapUiVersion = 'v1' | 'v2';

export const SESSION_STORAGE_KEY_UI = 'ab.ui';

/** Parses a raw URL / sessionStorage / env token into `'v1' | 'v2' | null`. */
export function parseMapUiVersion(raw: string | null | undefined): MapUiVersion | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'v2' || normalized === '2') return 'v2';
  if (normalized === 'v1' || normalized === '1') return 'v1';
  return null;
}

/** Parses `NEXT_PUBLIC_MAP_UI_V2` env value into `'v1' | 'v2'` (defaults to `'v2'` after cutover). */
export function parseEnvUiVersion(raw: string | null | undefined): MapUiVersion {
  if (!raw) return 'v2';
  const normalized = raw.trim().toLowerCase();
  if (normalized === '0' || normalized === 'false' || normalized === 'v1' || normalized === 'no') {
    return 'v1';
  }
  return 'v2';
}

export interface ResolveMapUiVersionInput {
  search?: string | null;
  stored?: string | null;
  envValue?: string | null;
}

/**
 * Resolves active Map UI version with strict precedence:
 * 1. URL query `?ui=v1|v2`
 * 2. Tab `sessionStorage` (`ab.ui`)
 * 3. Build-time env var `NEXT_PUBLIC_MAP_UI_V2` (`0`/`false`/`v1` rolls back to v1)
 * 4. Default `'v2'`
 */
export function resolveMapUiVersion({
  search,
  stored,
  envValue,
}: ResolveMapUiVersionInput): MapUiVersion {
  if (search) {
    try {
      const params = new URLSearchParams(search);
      const fromUrl = parseMapUiVersion(params.get('ui'));
      if (fromUrl) return fromUrl;
    } catch {
      // Ignore malformed query strings
    }
  }

  const fromStorage = parseMapUiVersion(stored);
  if (fromStorage) return fromStorage;

  return parseEnvUiVersion(envValue);
}

/** Server/default snapshot (safe during SSR). */
export function getDefaultMapUiVersion(): MapUiVersion {
  return parseEnvUiVersion(process.env.NEXT_PUBLIC_MAP_UI_V2);
}

function readSessionUiVersion(): string | null {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage.getItem(SESSION_STORAGE_KEY_UI);
  } catch {
    return null;
  }
}

function writeSessionUiVersion(version: MapUiVersion): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY_UI, version);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

function getClientSnapshot(): MapUiVersion {
  return resolveMapUiVersion({
    search: typeof window !== 'undefined' ? window.location.search : null,
    stored: readSessionUiVersion(),
    envValue: process.env.NEXT_PUBLIC_MAP_UI_V2,
  });
}

function subscribe(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('popstate', onStoreChange);
  return () => {
    window.removeEventListener('popstate', onStoreChange);
  };
}

/**
 * Returns the active Map UI version (`'v1' | 'v2'`).
 * Persists explicit `?ui=v1|v2` query overrides in `sessionStorage` for the tab.
 */
export function useMapUiVersion(): MapUiVersion {
  const version = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getDefaultMapUiVersion
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const fromUrl = parseMapUiVersion(params.get('ui'));
    if (fromUrl) {
      writeSessionUiVersion(fromUrl);
    }
  }, [version]);

  return version;
}
