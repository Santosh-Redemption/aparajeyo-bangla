'use client';

import { useEffect, useRef } from 'react';
import { subscribeAnalytics } from '@/lib/analytics';
import { useMapStore } from '@/store/useMapStore';
import { useProgressionStore } from '@/store/useProgressionStore';

// Only suppress the initial welcome card for explicit content deep links (a shared place,
// news story, or official alert). Plain camera/district params (?d= / ?ll=) are written by
// geolocation + useMapUrlSync and must not hide Ora's guided tour from new visitors.
const DEEP_LINK_PARAMS = [
  'pin',
  'place',
  'tplace',
  'story',
  'alert',
  'overlay',
] as const;

function hasSharedDeepLink(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return DEEP_LINK_PARAMS.some((k) => params.has(k));
}

/**
 * Decoupled bridge connecting Map UI analytics/store actions to `useProgressionStore`.
 * Strictly enforces the safety guardrail: alert & developing-event interactions never
 * trigger stamps, XP, quests, or celebrations.
 */
export function useProgressionTracker(chatOpen: boolean): void {
  const hydrateProgress = useProgressionStore((s) => s.hydrateProgress);
  const hydratedRef = useRef(false);

  // Hydrate progression once on mount
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    hydrateProgress(hasSharedDeepLink());
  }, [hydrateProgress]);

  // Subscribe to privacy-safe map analytics events
  useEffect(() => {
    return subscribeAnalytics((event, props) => {
      const prog = useProgressionStore.getState();

      if (event === 'district_opened') {
        const source = (props as { source: Parameters<typeof prog.recordDistrictVisit>[1] extends infer T ? T extends { source?: infer S } ? S : never : never }).source;
        // `track('district_opened')` fires right before `useMapStore.set(...)`, so read
        // the updated district slug on the next microtask after the store commits.
        queueMicrotask(() => {
          const latestMap = useMapStore.getState();
          const slug = latestMap.selectedDistrictCode;
          // Never stamp or celebrate during alert overlay or alert-driven opening
          if (slug && source !== 'alert' && !latestMap.overlays.alerts) {
            useProgressionStore.getState().recordDistrictVisit(slug, {
              source,
              lens: latestMap.lens,
              isAlertContext: false,
            });
          }
        });
        return;
      }

      if (event === 'lens_changed') {
        const to = (props as { to: string }).to;
        if (to === 'food') prog.completeStarterStep('food');
        else if (to === 'news') prog.completeStarterStep('news');
        else if (to === 'travel') prog.completeStarterStep('travel');
        return;
      }

      if (event === 'overlay_toggled') {
        const { id, on } = props as { id: string; on: boolean };
        // Weather is rewarded; alerts are strictly excluded
        if (id === 'weather' && on) {
          prog.recordWeatherInteraction();
        }
        return;
      }

      if (event === 'place_opened') {
        prog.recordSpotDiscovery();
      }
    });
  }, []);

  // Credit 24h BST weather or news time-scrubber interactions
  const newsScrubberMinute = useMapStore((s) => s.newsScrubberMinute);
  const weatherHour = useMapStore((s) => s.weatherHour);
  const weatherOverlayOn = useMapStore((s) => Boolean(s.overlays.weather));
  const prevScrubRef = useRef<{ news: number | null; weather: number | null }>({
    news: newsScrubberMinute,
    weather: weatherHour,
  });

  useEffect(() => {
    const prev = prevScrubRef.current;
    if (newsScrubberMinute !== prev.news && newsScrubberMinute !== null) {
      useProgressionStore.getState().completeStarterStep('news');
    }
    if (weatherHour !== prev.weather && weatherHour !== null && weatherOverlayOn) {
      useProgressionStore.getState().recordWeatherInteraction();
    }
    prevScrubRef.current = { news: newsScrubberMinute, weather: weatherHour };
  }, [newsScrubberMinute, weatherHour, weatherOverlayOn]);

  // Credit opening & interacting with Ora chat
  const prevChatOpenRef = useRef(chatOpen);
  useEffect(() => {
    if (chatOpen && !prevChatOpenRef.current) {
      useProgressionStore.getState().completeStarterStep('passport');
    }
    prevChatOpenRef.current = chatOpen;
  }, [chatOpen]);

  // Auto-dismiss transient celebration toast after 3.2s
  const celebrationId = useProgressionStore((s) => s.celebrationNotice?.id ?? null);
  useEffect(() => {
    if (celebrationId === null) return;
    const timer = window.setTimeout(() => {
      if (useProgressionStore.getState().celebrationNotice?.id === celebrationId) {
        useProgressionStore.getState().dismissCelebration();
      }
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [celebrationId]);
}
