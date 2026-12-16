"use client";
import { useCallback, useSyncExternalStore } from "react";

/** The longest delay that setTimeout takes. */
const TIMEOUT_MAX = 2 ** 31 - 1;

/** Whether it is still before `time` (ISO 8601). Renders again when that ends. Null: never. */
export function useIsBefore(time: string | null): boolean {
  const end = time === null ? 0 : Date.parse(time);
  const subscribe = useCallback((onChange: () => void) => {
    const left = end - Date.now();
    if (left <= 0) return () => {};
    const timer = setTimeout(onChange, Math.min(left, TIMEOUT_MAX));
    return () => clearTimeout(timer);
  }, [end]);
  return useSyncExternalStore(subscribe, () => Date.now() < end, () => false);
}
