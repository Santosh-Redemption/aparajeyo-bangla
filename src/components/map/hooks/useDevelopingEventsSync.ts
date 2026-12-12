'use client';

import { useEffect, useState } from 'react';
import { MOCK_DEVELOPING_EVENTS_LIST } from '@/data/developingEventsMock';
import { getNewsService, isAlertsUnsupportedError } from '@/services/newsClient';
import { useMapStore } from '@/store/useMapStore';

/**
 * Always-on Contract v2.5 Developing Events synchronizer (mounted unconditionally
 * alongside `useAlertsSync` so default `map`-lens visitors see `DevelopingEventBanner`).
 * Falls back cleanly to offline fixtures when `NEXT_PUBLIC_NEWS_API_BASE_URL` is unset
 * and degrades silently on pre-v2.5 backends (400 INVALID_PARAMETER / 404).
 */
export function useDevelopingEventsSync() {
  const [sseEnabled, setSseEnabled] = useState(false);

  const setDevelopingEvents = useMapStore((s) => s.setDevelopingEvents);
  const upsertDevelopingEvent = useMapStore((s) => s.upsertDevelopingEvent);
  const retireDevelopingEvent = useMapStore((s) => s.retireDevelopingEvent);

  useEffect(() => {
    const newsService = getNewsService();
    if (!newsService) {
      setDevelopingEvents({
        spotlight: MOCK_DEVELOPING_EVENTS_LIST.spotlight_event,
        others: MOCK_DEVELOPING_EVENTS_LIST.other_active_events,
      });
      return;
    }

    let cancelled = false;
    newsService
      .getDevelopingEvents({ includeRecent: false, limit: 20 })
      .then((resp) => {
        if (cancelled) return;
        setDevelopingEvents({
          spotlight: resp.spotlight_event,
          others: resp.other_active_events,
        });
        setSseEnabled(true);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isAlertsUnsupportedError(err)) {
          setDevelopingEvents({ spotlight: null, others: [] });
          setSseEnabled(false);
          return;
        }
        // Keep existing state or silent offline resilience without disturbing News/Food/Alerts
      });

    return () => {
      cancelled = true;
    };
  }, [setDevelopingEvents]);

  useEffect(() => {
    if (!sseEnabled) return;
    const newsService = getNewsService();
    if (!newsService) return;

    return newsService.connectStream({
      channels: ['events:developing'],
      onDevelopingEventUpserted: (summary) => {
        upsertDevelopingEvent(summary);
        const activeId = useMapStore.getState().activeDevelopingEventId;
        if (activeId === summary.id) {
          newsService
            .getDevelopingEventDetail(activeId)
            .then((detail) => {
              if (useMapStore.getState().activeDevelopingEventId === activeId) {
                useMapStore.setState({ activeDevelopingEventDetail: detail });
              }
            })
            .catch(() => {
              // Preserve current detail if refresh temporarily fails
            });
        }
      },
      onDevelopingEventRetired: retireDevelopingEvent,
    });
  }, [sseEnabled, upsertDevelopingEvent, retireDevelopingEvent]);
}
