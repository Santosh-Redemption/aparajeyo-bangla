'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { t } from '@/i18n/map';
import type { Language } from '@/types';

export interface YouTubeFacadeProps {
  videoId: string;
  title: string;
  /** Privacy-enhanced embed address. Nothing is requested from it until the visitor taps. */
  embedUrl: string;
  language: Language;
}

function getSafeYouTubeEmbedSrc(embedUrl: string): string | null {
  try {
    const parsed = new URL(embedUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'www.youtube-nocookie.com' ||
      !parsed.pathname.startsWith('/embed/')
    ) {
      return null;
    }
    parsed.searchParams.set('autoplay', '1');
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * A video as a thumbnail with a play button. The YouTube player, which is heavy and makes its own
 * requests, is mounted only after a tap.
 */
export function YouTubeFacade({ videoId, title, embedUrl, language }: YouTubeFacadeProps) {
  const [playing, setPlaying] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const safeEmbedSrc = useMemo(() => getSafeYouTubeEmbedSrc(embedUrl), [embedUrl]);

  useEffect(() => {
    if (playing) {
      iframeRef.current?.focus();
    }
  }, [playing]);

  if (!safeEmbedSrc) return null;

  return (
    <div className="relative aspect-video w-full bg-black">
      {playing ? (
        <iframe
          ref={iframeRef}
          // The tap already asked for playback, so a second tap inside the player is not needed
          src={safeEmbedSrc}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          className="h-full w-full border-0"
        />
      ) : (
        <button
          type="button"
          data-testid="video-facade"
          onClick={() => setPlaying(true)}
          aria-label={`${t('place.playVideo', language)}: ${title}`}
          className="group absolute inset-0 block h-full w-full cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- an external thumbnail; next/image would need remotePatterns */}
          <img
            src={`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/70 text-white transition-colors group-hover:bg-red-600">
              <Play size={22} fill="currentColor" aria-hidden="true" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
