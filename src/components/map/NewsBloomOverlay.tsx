'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import {
  NEWS_CATEGORY_STYLE,
  type NewsCategory as ContractNewsCategory,
} from '@/features/news';
import { formatNumber } from '@/i18n/map';
import type { Language, Theme } from '@/types';
import { NewsCategoryIcon } from '@/components/news/NewsCategoryIcon';
import { NEWS_CATEGORY_PIN_FILL } from './newsIcons';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { useMapStore } from '@/store/useMapStore';
import {
  attachNativeBloomEventGuards,
  computeBloomPanDelta,
  registerActiveBloomEscape,
} from './bloomEventGuards';
import {
  MAGNETIC_FAN_SHIFT_Y,
  computeMagneticFanHaloDiameter,
  computeMagneticFanOffsets,
  computeOrbitalBloomHaloDiameter,
  computeOrbitalBloomOffsets,
  computeOrbitalBloomRadius,
} from './newsBloomGeometry';
import type {
  NewsBloomBeatItem,
  NewsBloomGroup,
  NewsBloomStoryItem,
} from './layers/news';

export interface NewsBloomOverlayProps {
  map: MapLibreMap | null;
  theme: Theme;
  language: Language;
  activeGroup: NewsBloomGroup | null;
  hoveredGroup: NewsBloomGroup | null;
  selectedStoryId: string | null;
  selectedBeat: ContractNewsCategory | 'all' | null;
  onClose: () => void;
  onSelectStory: (story: NewsBloomStoryItem, group: NewsBloomGroup) => void;
  onSelectBeat: (beat: NewsBloomBeatItem, group: NewsBloomGroup) => void;
  onSelectAllGroup: (group: NewsBloomGroup) => void;
}

function buildProportionalRingArcs(
  beats: readonly NewsBloomBeatItem[],
  theme: Theme,
  size: number
) {
  const half = size / 2;
  const r = half - 3;
  const circ = 2 * Math.PI * r;
  const total = beats.reduce((sum, b) => sum + b.count, 0) || 1;
  const gap = beats.length > 1 ? 3 : 0;
  let offset = 0;

  return beats.map((b) => {
    const rawLen = (b.count / total) * circ;
    const segLen = Math.max(3, rawLen - gap);
    const arc = {
      category: b.category,
      color: NEWS_CATEGORY_PIN_FILL[theme][b.category] ?? NEWS_CATEGORY_PIN_FILL[theme].other,
      dashArray: `${segLen.toFixed(1)} ${(circ - segLen).toFixed(1)}`,
      dashOffset: (-offset).toFixed(1),
    };
    offset += rawLen;
    return arc;
  });
}

/**
 * Top-layer animated MapLibre DOM Marker overlay for News pins:
 * - Hover-peek marker (`z-index: 35`, `pointer-events: none`): Magnetic Hover-Peek
 *   discs/tabs + proportional beat ring behind resting WebGL markers.
 * - Active bloom marker (`z-index: 80`): frosted Soft Halo + uniform 32px Magnetic Fan
 *   street badges OR uniform 34px Orbital Bloom beat badges with corner count pills.
 */
export default function NewsBloomOverlay({
  map,
  theme,
  language,
  activeGroup,
  hoveredGroup,
  selectedStoryId,
  selectedBeat,
  onClose,
  onSelectStory,
  onSelectBeat,
  onSelectAllGroup,
}: NewsBloomOverlayProps) {
  const [openForBloomId, setOpenForBloomId] = useState<string | null>(null);
  const [hoverTipState, setHoverTipState] = useState<{
    bloomId: string;
    text: string;
  } | null>(null);

  const isBn = language === 'bn';
  const fills = NEWS_CATEGORY_PIN_FILL[theme];
  const spokeStroke =
    theme === 'dark' ? 'rgba(226, 232, 240, 0.30)' : 'rgba(15, 23, 42, 0.22)';

  const isBloomOpen = Boolean(activeGroup && openForBloomId === activeGroup.id);
  const hoverTip =
    activeGroup && hoverTipState && hoverTipState.bloomId === activeGroup.id
      ? hoverTipState.text
      : null;

  const hoveredId = hoveredGroup?.id ?? null;
  const hoveredLng = hoveredGroup?.coordinates[0] ?? null;
  const hoveredLat = hoveredGroup?.coordinates[1] ?? null;
  const activeId = activeGroup?.id ?? null;
  const activeLng = activeGroup?.coordinates[0] ?? null;
  const activeLat = activeGroup?.coordinates[1] ?? null;

  const peekMarkerRef = useRef<Marker | null>(null);
  const peekCoordsRef = useRef<[number, number] | null>(null);
  const activeMarkerRef = useRef<Marker | null>(null);
  const activeCoordsRef = useRef<[number, number] | null>(null);
  const activeExtentsRef = useRef({ left: 84, right: 84, top: 84, bottom: 112 });
  const onCloseRef = useRef(onClose);

  const activeLayout = useMemo(() => {
    if (!activeGroup) return null;
    if (activeGroup.kind === 'street_fan') {
      const count = activeGroup.stories.length;
      return {
        shiftY: MAGNETIC_FAN_SHIFT_Y,
        haloD: computeMagneticFanHaloDiameter(count),
        offsets: computeMagneticFanOffsets(count),
        orbitRadius: 0,
      };
    }
    const beatCount = activeGroup.beats.length;
    return {
      shiftY: 0,
      haloD: computeOrbitalBloomHaloDiameter(beatCount),
      offsets: computeOrbitalBloomOffsets(beatCount),
      orbitRadius: computeOrbitalBloomRadius(beatCount),
    };
  }, [activeGroup]);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    if (!activeGroup || !activeLayout) return;
    const { shiftY, haloD } = activeLayout;
    const halfHalo = Math.ceil(haloD / 2);
    const pillTop =
      activeGroup.kind === 'street_fan' ? 28 : Math.round(haloD / 2) + 8;
    activeExtentsRef.current = {
      left: Math.max(halfHalo + 16, 84),
      right: Math.max(halfHalo + 16, 84),
      top: Math.max(halfHalo - shiftY + 16, 48),
      bottom: Math.max(pillTop + 30, halfHalo + shiftY + 16),
    };
  }, [activeGroup, activeLayout]);

  const peekContainer = useMemo(() => {
    if (typeof document === 'undefined' || !map || !hoveredId || activeId !== null) {
      return null;
    }
    const el = document.createElement('div');
    el.className = 'news-bloom-marker-peek';
    return el;
  }, [map, hoveredId, activeId]);

  const activeContainer = useMemo(() => {
    if (typeof document === 'undefined' || !map || !activeId) {
      return null;
    }
    const el = document.createElement('div');
    el.className = 'news-bloom-marker-active';
    return el;
  }, [map, activeId]);

  // Keep hover-peek Marker coordinates in sync without recreating the Marker
  useEffect(() => {
    const nextCoords: [number, number] | null =
      hoveredLng !== null && hoveredLat !== null ? [hoveredLng, hoveredLat] : null;
    peekCoordsRef.current = nextCoords;
    if (nextCoords) {
      peekMarkerRef.current?.setLngLat(nextCoords);
    }
  }, [hoveredLng, hoveredLat]);

  // Attach/detach non-interactive Hover-Peek MapLibre Marker keyed on stable ID
  useEffect(() => {
    if (!map || !hoveredId || !peekContainer || !peekCoordsRef.current) return;
    const marker = new Marker({ element: peekContainer, anchor: 'center' })
      .setLngLat(peekCoordsRef.current)
      .addTo(map);
    peekMarkerRef.current = marker;
    return () => {
      marker.remove();
      peekMarkerRef.current = null;
    };
  }, [map, hoveredId, peekContainer]);

  // Keep active bloom Marker coordinates in sync without recreating the Marker
  useEffect(() => {
    const nextCoords: [number, number] | null =
      activeLng !== null && activeLat !== null ? [activeLng, activeLat] : null;
    activeCoordsRef.current = nextCoords;
    if (nextCoords) {
      activeMarkerRef.current?.setLngLat(nextCoords);
    }
  }, [activeLng, activeLat]);

  // Attach/detach interactive Top-Layer Active Bloom MapLibre Marker + spring open & pan into view on rAF
  useEffect(() => {
    if (!map || !activeId || !activeContainer || !activeCoordsRef.current) return;
    const coords = activeCoordsRef.current;
    const marker = new Marker({ element: activeContainer, anchor: 'center' })
      .setLngLat(coords)
      .addTo(map);
    activeMarkerRef.current = marker;
    const detachGuards = attachNativeBloomEventGuards(activeContainer);
    const bloomId = activeId;
    const rafId = window.requestAnimationFrame(() => {
      setOpenForBloomId(bloomId);
      if (activeMarkerRef.current !== marker) return;
      const container = map.getContainer();
      const viewportW =
        container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0);
      const viewportH =
        container.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 0);
      if (viewportW > 0 && viewportH > 0) {
        const storeState = useMapStore.getState();
        const hasRightDrawer = resolveV2PanelCamera(storeState).panelOpen;
        const isNews = storeState.lens === 'news';
        const isMobile = viewportW < 768;
        const safeRect = isMobile
          ? {
              left: 16,
              right: viewportW - 16,
              top: 112,
              bottom: viewportH - (isNews ? 140 : 88),
            }
          : {
              left: 16,
              right: viewportW - (hasRightDrawer ? 424 : 16),
              top: 76,
              bottom: viewportH - (isNews ? 88 : 40),
            };
        const point = map.project(coords);
        const { dx, dy } = computeBloomPanDelta(point, activeExtentsRef.current, safeRect);
        if (dx !== 0 || dy !== 0) {
          const prefersReducedMotion =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          map.panBy([dx, dy], { duration: prefersReducedMotion ? 0 : 240 });
        }
      }
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      detachGuards();
      marker.remove();
      activeMarkerRef.current = null;
      setOpenForBloomId(null);
    };
  }, [map, activeId, activeContainer]);

  // Delegate Escape dismissal to unified page-level keyboard handler
  useEffect(() => {
    if (!activeId) return;
    return registerActiveBloomEscape(() => onCloseRef.current());
  }, [activeId]);

  const stopEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const peekContent = useMemo(() => {
    if (!hoveredGroup || activeGroup) return null;
    if (hoveredGroup.kind === 'street_fan') {
      const second = hoveredGroup.stories[1] ?? hoveredGroup.stories[0];
      const third = hoveredGroup.stories[2] ?? second;
      if (!second) return null;
      return (
        <div className="news-bloom-root" aria-hidden="true">
          {hoveredGroup.stories.length >= 3 && third && (
            <span
              className="news-bloom-peek-disc"
              style={
                {
                  backgroundColor: fills[third.category] ?? fills.other,
                  '--rx': '5px',
                  '--ry': '-2px',
                  '--hx': '15px',
                  '--hy': '-9px',
                } as React.CSSProperties
              }
            />
          )}
          <span
            className="news-bloom-peek-disc"
            style={
              {
                backgroundColor: fills[second.category] ?? fills.other,
                '--rx': '-5px',
                '--ry': '-2px',
                '--hx': '-15px',
                '--hy': '-9px',
              } as React.CSSProperties
            }
          />
        </div>
      );
    }

    const beats = hoveredGroup.beats;
    const arcs = buildProportionalRingArcs(beats, theme, 56);
    const b1 = beats[0];
    const b2 = beats[1] ?? b1;
    const b3 = beats[2] ?? b2;
    return (
      <div className="news-bloom-root" aria-hidden="true">
        <svg
          viewBox="0 0 56 56"
          width={56}
          height={56}
          style={{
            position: 'absolute',
            left: -28,
            top: -28,
            transform: 'rotate(-90deg)',
            pointerEvents: 'none',
          }}
        >
          {arcs.map((arc) => (
            <circle
              key={arc.category}
              cx={28}
              cy={28}
              r={25}
              fill="none"
              stroke={arc.color}
              strokeWidth={3.2}
              strokeLinecap="round"
              strokeDasharray={arc.dashArray}
              strokeDashoffset={arc.dashOffset}
            />
          ))}
        </svg>
        {b2 && (
          <span
            className="news-bloom-peek-tab"
            style={
              {
                backgroundColor: fills[b2.category] ?? fills.other,
                '--rx': '-4px',
                '--ry': '-3px',
                '--hx': '-15px',
                '--hy': '-10px',
                '--rr': '-8deg',
                '--hr': '-18deg',
              } as React.CSSProperties
            }
          />
        )}
        {beats.length >= 2 && b3 && (
          <span
            className="news-bloom-peek-tab"
            style={
              {
                backgroundColor: fills[b3.category] ?? fills.other,
                '--rx': '4px',
                '--ry': '-3px',
                '--hx': '15px',
                '--hy': '-10px',
                '--rr': '8deg',
                '--hr': '18deg',
              } as React.CSSProperties
            }
          />
        )}
      </div>
    );
  }, [hoveredGroup, activeGroup, fills, theme]);

  const activeContent = useMemo(() => {
    if (!activeGroup || !activeLayout) return null;
    const { shiftY, haloD, offsets, orbitRadius } = activeLayout;
    const groupLabel = isBn ? activeGroup.labelBn : activeGroup.labelEn;
    const pillLabel = isBn
      ? `${groupLabel} (${formatNumber(activeGroup.totalCount, 'bn')})`
      : `${groupLabel} (${activeGroup.totalCount})`;
    const pillTop =
      activeGroup.kind === 'street_fan' ? 28 : Math.round(haloD / 2) + 8;
    const tipTop = -Math.round(haloD / 2) - 32 + shiftY;

    return (
      <div
        className={`news-bloom-root${isBloomOpen ? ' is-open' : ''}`}
        data-testid="news-bloom-active"
        data-bloom-id={activeGroup.id}
        data-bloom-kind={activeGroup.kind}
        onClick={stopEvent}
        onPointerDown={stopEvent}
      >
        <div
          className="news-bloom-halo"
          style={{ width: haloD, height: haloD, top: shiftY }}
        />

        <svg className="news-bloom-spokes" viewBox="0 0 200 200" aria-hidden="true">
          {activeGroup.kind === 'street_fan' ? (
            offsets.map((p, i) => (
              <path
                key={activeGroup.stories[i]?.id ?? i}
                d={`M100,${100 + shiftY} Q${100 + Math.round(p.x * 0.45)},${100 + Math.round(p.y * 0.85)} ${100 + p.x},${100 + p.y}`}
                fill="none"
                stroke={spokeStroke}
                strokeWidth={1.25}
                strokeDasharray="2.5 2.5"
              />
            ))
          ) : (
            <circle
              cx={100}
              cy={100}
              r={orbitRadius}
              fill="none"
              stroke={spokeStroke}
              strokeWidth={1.3}
              strokeDasharray="4 4"
            />
          )}
        </svg>

        {activeGroup.kind === 'street_fan'
          ? activeGroup.stories.map((story, idx) => {
              const p = offsets[idx] ?? { x: 0, y: 0 };
              const bg = fills[story.category] ?? fills.other;
              const catMeta =
                NEWS_CATEGORY_STYLE[story.category] ?? NEWS_CATEGORY_STYLE.other;
              const catLabel = isBn ? catMeta.label_bn : catMeta.label_en;
              const headline = isBn
                ? story.headlineBn || story.headlineEn
                : story.headlineEn || story.headlineBn;
              const isSelected = selectedStoryId === story.id;
              return (
                <button
                  key={story.id}
                  type="button"
                  data-testid="news-bloom-story-btn"
                  data-story-id={story.id}
                  className={`news-bloom-pin${isSelected ? ' is-selected' : ''}`}
                  style={
                    {
                      '--tx': `${p.x}px`,
                      '--ty': `${p.y}px`,
                      backgroundColor: bg,
                      color: '#ffffff',
                      transitionDelay: isBloomOpen ? `${idx * 42}ms` : '0ms',
                    } as React.CSSProperties
                  }
                  aria-label={`${catLabel}: ${headline}`}
                  onMouseEnter={() =>
                    setHoverTipState({
                      bloomId: activeGroup.id,
                      text: `${catLabel}: ${headline}`,
                    })
                  }
                  onMouseLeave={() => setHoverTipState(null)}
                  onFocus={() =>
                    setHoverTipState({
                      bloomId: activeGroup.id,
                      text: `${catLabel}: ${headline}`,
                    })
                  }
                  onBlur={() => setHoverTipState(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectStory(story, activeGroup);
                  }}
                >
                  <NewsCategoryIcon category={story.category} size={16} />
                  {story.isTravelAlert && <span className="news-bloom-alert-pip" />}
                </button>
              );
            })
          : activeGroup.beats.map((beat, idx) => {
              const p = offsets[idx] ?? { x: 0, y: 0 };
              const bg = fills[beat.category] ?? fills.other;
              const catMeta =
                NEWS_CATEGORY_STYLE[beat.category] ?? NEWS_CATEGORY_STYLE.other;
              const catLabel = isBn ? catMeta.label_bn : catMeta.label_en;
              const sampleHeadline = isBn
                ? beat.sampleHeadlineBn || beat.sampleHeadlineEn
                : beat.sampleHeadlineEn || beat.sampleHeadlineBn;
              const tipText = sampleHeadline
                ? `${catLabel} (${formatNumber(beat.count, language)}): ${sampleHeadline}`
                : `${catLabel} (${formatNumber(beat.count, language)})`;
              const isSelected = selectedBeat === beat.category;
              return (
                <button
                  key={beat.category}
                  type="button"
                  data-testid="news-bloom-beat-btn"
                  data-beat={beat.category}
                  className={`news-bloom-beat${isSelected ? ' is-selected' : ''}`}
                  style={
                    {
                      '--tx': `${p.x}px`,
                      '--ty': `${p.y}px`,
                      backgroundColor: bg,
                      color: '#ffffff',
                      transitionDelay: isBloomOpen ? `${idx * 45}ms` : '0ms',
                    } as React.CSSProperties
                  }
                  aria-label={tipText}
                  onMouseEnter={() =>
                    setHoverTipState({ bloomId: activeGroup.id, text: tipText })
                  }
                  onMouseLeave={() => setHoverTipState(null)}
                  onFocus={() =>
                    setHoverTipState({ bloomId: activeGroup.id, text: tipText })
                  }
                  onBlur={() => setHoverTipState(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectBeat(beat, activeGroup);
                  }}
                >
                  <NewsCategoryIcon category={beat.category} size={17} />
                  <span className="news-bloom-corner-count">
                    {formatNumber(beat.count, language)}
                  </span>
                  {beat.hasTravelAlert && <span className="news-bloom-alert-pip" />}
                </button>
              );
            })}

        <button
          type="button"
          data-testid="news-bloom-close"
          className="news-bloom-close"
          style={{ top: shiftY }}
          aria-label={isBn ? 'বন্ধ করুন' : 'Collapse'}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
        >
          &times;
        </button>

        <button
          type="button"
          data-testid="news-bloom-all-pill"
          className="news-bloom-pill"
          style={{ top: pillTop }}
          onClick={(e) => {
            e.stopPropagation();
            onSelectAllGroup(activeGroup);
          }}
        >
          {pillLabel}
        </button>

        {hoverTip && (
          <div className="news-bloom-tooltip" style={{ top: tipTop }}>
            {hoverTip}
          </div>
        )}
      </div>
    );
  }, [
    activeGroup,
    activeLayout,
    isBloomOpen,
    isBn,
    language,
    fills,
    spokeStroke,
    selectedStoryId,
    selectedBeat,
    hoverTip,
    onClose,
    onSelectStory,
    onSelectBeat,
    onSelectAllGroup,
  ]);

  return (
    <>
      {map
        ? createPortal(
            <div
              className={`news-bloom-veil${activeGroup ? ' is-open' : ''}`}
              aria-hidden="true"
            />,
            map.getContainer()
          )
        : null}
      {peekContainer && peekContent ? createPortal(peekContent, peekContainer) : null}
      {activeContainer && activeContent ? createPortal(activeContent, activeContainer) : null}
    </>
  );
}
