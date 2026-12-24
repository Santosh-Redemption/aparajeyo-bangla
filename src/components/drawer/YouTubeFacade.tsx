'use client';

import React, { useState } from 'react';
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

/**
 * A video as a thumbnail with a play button. The YouTube player, which is heavy and makes its own
 * requests, is mounted only after a tap.
 */
export function YouTubeFacade({ videoId, title, embedUrl, language }: YouTubeFacadeProps) {
  const [playing, setPlaying] = useState(false);

  return (
    <div className="relative aspect-video w-full bg-black">
      {playing ? (
        <iframe
          // The button that had focus is gone, so the player takes it
          ref={(el) => el?.focus()}
          // The tap already asked for playback, so a second tap inside the player is not needed
          src={`${embedUrl}${embedUrl.includes('?') ? '&' : '?'}autoplay=1`}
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
