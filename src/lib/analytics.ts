import type { MapLens, PanelDetent, SelectionSource } from '@/store/useMapStore';

export interface AnalyticsEventMap {
  ui_version: { version: 'v2' };
  lens_changed: { from: MapLens; to: MapLens };
  overlay_toggled: { id: 'alerts' | 'weather' | 'labels'; on: boolean };
  district_opened: { source: SelectionSource };
  place_opened: { source: SelectionSource };
  search_selected: { type: 'districts' | 'food' | 'travel' | 'news' };
  sheet_detent_changed: { to: PanelDetent };
  alert_banner_shown: { severity: 'Critical' };
  alert_banner_clicked: { severity: 'Critical' };
  onboarding_goal_picked: { goal: 'food' | 'weather' | 'news' | 'explore' };
  onboarding_step_completed: {
    step: 'district' | 'food' | 'news' | 'travel' | 'weather' | 'passport';
  };
  onboarding_completed: { steps: number };
  onboarding_skipped: { atStep: number };
  district_stamped: { total: number };
  quest_completed: {
    kind: 'explore_division' | 'weather_check' | 'spot_discovery' | 'live_pulse';
  };
  passport_opened: { stampedCount: number };
  passport_shared: { stampedCount: number };
}

export type AnalyticsEventName = keyof AnalyticsEventMap;

export type AnalyticsListener = <E extends AnalyticsEventName>(
  event: E,
  props: AnalyticsEventMap[E]
) => void;

const ALLOWED_KEYS: Readonly<Record<AnalyticsEventName, readonly string[]>> = {
  ui_version: ['version'],
  lens_changed: ['from', 'to'],
  overlay_toggled: ['id', 'on'],
  district_opened: ['source'],
  place_opened: ['source'],
  search_selected: ['type'],
  sheet_detent_changed: ['to'],
  alert_banner_shown: ['severity'],
  alert_banner_clicked: ['severity'],
  onboarding_goal_picked: ['goal'],
  onboarding_step_completed: ['step'],
  onboarding_completed: ['steps'],
  onboarding_skipped: ['atStep'],
  district_stamped: ['total'],
  quest_completed: ['kind'],
  passport_opened: ['stampedCount'],
  passport_shared: ['stampedCount'],
};

const listeners = new Set<AnalyticsListener>();

/** Registers an in-process analytics listener (returns an unsubscribe callback). */
export function subscribeAnalytics(listener: AnalyticsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sanitizeProps<E extends AnalyticsEventName>(
  event: E,
  props: AnalyticsEventMap[E]
): AnalyticsEventMap[E] {
  const allowed = ALLOWED_KEYS[event];
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(props, key)) {
      out[key] = (props as Record<string, unknown>)[key];
    }
  }
  return out as AnalyticsEventMap[E];
}

declare global {
  interface Window {
    aparajeyoAnalytics?: {
      track?: (event: string, props: Record<string, unknown>) => void;
    };
    gtag?: (command: string, event: string, props: Record<string, unknown>) => void;
  }
}

/**
 * Emits a privacy-safe Map UI analytics event with no PII or free-text queries.
 * Forwards to `window.aparajeyoAnalytics.track` or `window.gtag` when present;
 * otherwise safely no-ops.
 */
export function track<E extends AnalyticsEventName>(
  event: E,
  props: AnalyticsEventMap[E]
): void {
  const cleanProps = sanitizeProps(event, props);

  for (const listener of listeners) {
    try {
      listener(event, cleanProps);
    } catch {
      // Never throw from analytics listeners
    }
  }

  if (typeof window === 'undefined') return;

  try {
    if (typeof window.aparajeyoAnalytics?.track === 'function') {
      window.aparajeyoAnalytics.track(event, cleanProps as Record<string, unknown>);
      return;
    }
    if (typeof window.gtag === 'function') {
      window.gtag('event', event, cleanProps as Record<string, unknown>);
    }
  } catch {
    // Analytics is strictly best-effort
  }
}
