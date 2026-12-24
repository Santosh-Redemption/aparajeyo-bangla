'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import { SUGGESTED_CATEGORY_STYLE } from '@/features/food';
import { TRAVEL_CATEGORY_LABELS } from '@/features/travel';
import { ALERT_CATEGORY_STYLE } from '@/features/news';
import { formatNumber } from '@/i18n/map';
import type { Language, Theme } from '@/types';
import type { PinSilhouette } from './pinCanvasPrimitives';
import {
  FOOD_CATEGORY_PIN_FILL,
  FOOD_CATEGORY_SILHOUETTES,
  resolveFoodCategory,
} from './foodIcons';
import {
  TRAVEL_CATEGORY_PIN_FILL,
  TRAVEL_CATEGORY_SILHOUETTES,
  resolveTravelCategory,
} from './travelIcons';
import {
  ALERT_CATEGORY_SILHOUETTES,
  ALERT_SEVERITY_META_V3,
  ALERT_SEVERITY_PIN_FILL,
  resolveAlertCategory,
  resolveAlertSeverity,
} from './alertIcons';
import {
  MAGNETIC_FAN_SHIFT_Y,
  computeMagneticFanHaloDiameter,
  computeMagneticFanOffsets,
  computeOrbitalBloomHaloDiameter,
  computeOrbitalBloomOffsets,
  computeOrbitalBloomRadius,
} from './newsBloomGeometry';
import { resolveV2PanelCamera } from '@/lib/mapPadding';
import { useMapStore } from '@/store/useMapStore';
import {
  attachNativeBloomEventGuards,
  computeBloomPanDelta,
  registerActiveBloomEscape,
} from './bloomEventGuards';
import type { FoodBloomGroup } from './layers/food';
import type { TravelBloomGroup } from './layers/travel';
import type { AlertBloomGroup } from './layers/alerts';

export type PinBloomOverlayKind = 'food' | 'travel' | 'alerts';

export interface PinBloomBadgeItem {
  id: string;
  labelEn: string;
  labelBn: string;
  subLabelEn: string;
  subLabelBn: string;
  fillLight: string;
  fillDark: string;
  silhouette: PinSilhouette;
  hasVideo?: boolean;
  severityGlyph?: '!' | '▲' | 'i';
  severityColorLight?: string;
  severityColorDark?: string;
}

export interface PinBloomCategorySlice {
  key: string;
  labelEn: string;
  labelBn: string;
  count: number;
  fillLight: string;
  fillDark: string;
  silhouette: PinSilhouette;
  memberIds: string[];
}

export interface PinBloomModel {
  id: string;
  overlay: PinBloomOverlayKind;
  kind: 'street_fan' | 'mini_orbital';
  coordinates: [number, number];
  labelEn: string;
  labelBn: string;
  totalCount: number;
  memberIds: string[];
  items: PinBloomBadgeItem[];
  categories: PinBloomCategorySlice[];
}

export interface PinBloomOverlayProps {
  map: MapLibreMap | null;
  theme: Theme;
  language: Language;
  activeModel: PinBloomModel | null;
  hoveredModel: PinBloomModel | null;
  selectedItemId: string | null;
  onClose: () => void;
  onSelectItem: (item: PinBloomBadgeItem, model: PinBloomModel) => void;
  onSelectCategory: (cat: PinBloomCategorySlice, model: PinBloomModel) => void;
  onSelectAll: (model: PinBloomModel) => void;
}

/**
 * Returns `false` only for minimal 2-pin street fans so they match News commit `f968271`;
 * returns `true` for 3+ street fans and all mini-orbital hubs.
 */
export function shouldShowBloomHalo(
  kind: 'street_fan' | 'mini_orbital',
  itemCount: number
): boolean {
  if (kind === 'street_fan' && itemCount <= 2) {
    return false;
  }
  return true;
}

export function foodGroupToBloomModel(group: FoodBloomGroup): PinBloomModel {
  return {
    id: group.id,
    overlay: 'food',
    kind: group.kind,
    coordinates: [group.coordinates[0], group.coordinates[1]],
    labelEn: group.labelEn,
    labelBn: group.labelBn,
    totalCount: group.totalCount,
    memberIds: [...group.memberIds],
    items: group.items.map((item) => {
      const cat = resolveFoodCategory(item.category);
      const meta = SUGGESTED_CATEGORY_STYLE[cat];
      return {
        id: item.id,
        labelEn: item.nameEn || item.nameBn || meta.label_en,
        labelBn: item.nameBn || item.nameEn || meta.label_bn,
        subLabelEn: meta.label_en,
        subLabelBn: meta.label_bn,
        fillLight: FOOD_CATEGORY_PIN_FILL.light[cat],
        fillDark: FOOD_CATEGORY_PIN_FILL.dark[cat],
        silhouette: FOOD_CATEGORY_SILHOUETTES[cat],
        hasVideo: item.hasVideo,
      };
    }),
    categories: group.categories.map((entry) => {
      const cat = resolveFoodCategory(entry.category);
      const meta = SUGGESTED_CATEGORY_STYLE[cat];
      return {
        key: cat,
        labelEn: meta.label_en,
        labelBn: meta.label_bn,
        count: entry.count,
        fillLight: FOOD_CATEGORY_PIN_FILL.light[cat],
        fillDark: FOOD_CATEGORY_PIN_FILL.dark[cat],
        silhouette: FOOD_CATEGORY_SILHOUETTES[cat],
        memberIds: [...entry.memberIds],
      };
    }),
  };
}

export function travelGroupToBloomModel(group: TravelBloomGroup): PinBloomModel {
  return {
    id: group.id,
    overlay: 'travel',
    kind: group.kind,
    coordinates: [group.coordinates[0], group.coordinates[1]],
    labelEn: group.labelEn,
    labelBn: group.labelBn,
    totalCount: group.totalCount,
    memberIds: [...group.memberIds],
    items: group.items.map((item) => {
      const cat = resolveTravelCategory(item.category);
      const labels = TRAVEL_CATEGORY_LABELS[cat];
      return {
        id: item.id,
        labelEn: item.nameEn || item.nameBn || labels.en,
        labelBn: item.nameBn || item.nameEn || labels.bn,
        subLabelEn: labels.en,
        subLabelBn: labels.bn,
        fillLight: TRAVEL_CATEGORY_PIN_FILL.light[cat],
        fillDark: TRAVEL_CATEGORY_PIN_FILL.dark[cat],
        silhouette: TRAVEL_CATEGORY_SILHOUETTES[cat],
        hasVideo: item.hasVideo,
      };
    }),
    categories: group.categories.map((entry) => {
      const cat = resolveTravelCategory(entry.category);
      const labels = TRAVEL_CATEGORY_LABELS[cat];
      return {
        key: cat,
        labelEn: labels.en,
        labelBn: labels.bn,
        count: entry.count,
        fillLight: TRAVEL_CATEGORY_PIN_FILL.light[cat],
        fillDark: TRAVEL_CATEGORY_PIN_FILL.dark[cat],
        silhouette: TRAVEL_CATEGORY_SILHOUETTES[cat],
        memberIds: [...entry.memberIds],
      };
    }),
  };
}

export function alertGroupToBloomModel(group: AlertBloomGroup): PinBloomModel {
  return {
    id: group.id,
    overlay: 'alerts',
    kind: group.kind,
    coordinates: [group.coordinates[0], group.coordinates[1]],
    labelEn: group.labelEn,
    labelBn: group.labelBn,
    totalCount: group.totalCount,
    memberIds: [...group.memberIds],
    items: group.items.map((item) => {
      const cat = resolveAlertCategory(item.category);
      const sev = resolveAlertSeverity(item.severity);
      const catMeta = ALERT_CATEGORY_STYLE[cat];
      const sevMeta = ALERT_SEVERITY_META_V3[sev];
      const fillLight = ALERT_SEVERITY_PIN_FILL.light[sev];
      const fillDark = ALERT_SEVERITY_PIN_FILL.dark[sev];
      return {
        id: item.id,
        labelEn: item.headlineEn || item.headlineBn || catMeta.label_en,
        labelBn: item.headlineBn || item.headlineEn || catMeta.label_bn,
        subLabelEn: item.agencyEn || catMeta.label_en,
        subLabelBn: item.agencyBn || catMeta.label_bn,
        fillLight,
        fillDark,
        silhouette: ALERT_CATEGORY_SILHOUETTES[cat],
        severityGlyph: sevMeta.glyph,
        severityColorLight: fillLight,
        severityColorDark: fillDark,
      };
    }),
    categories: group.categories.map((entry) => {
      const cat = resolveAlertCategory(entry.category);
      const sev = resolveAlertSeverity(entry.highestSeverity);
      const catMeta = ALERT_CATEGORY_STYLE[cat];
      return {
        key: cat,
        labelEn: catMeta.label_en,
        labelBn: catMeta.label_bn,
        count: entry.count,
        fillLight: ALERT_SEVERITY_PIN_FILL.light[sev],
        fillDark: ALERT_SEVERITY_PIN_FILL.dark[sev],
        silhouette: ALERT_CATEGORY_SILHOUETTES[cat],
        memberIds: [...entry.memberIds],
      };
    }),
  };
}

function SilhouetteGlyph({
  silhouette,
  size,
}: {
  silhouette: PinSilhouette;
  size: number;
}) {
  return (
    <svg
      viewBox={silhouette.viewBox}
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
    >
      {silhouette.paths.map((p, idx) => (
        <path key={idx} d={p.d} fillRule={p.fillRule} />
      ))}
    </svg>
  );
}

function VideoPlayIcon() {
  return (
    <svg viewBox="0 0 10 10" width={6} height={6} fill="currentColor" aria-hidden="true">
      <path d="M2.5 1.5L8.5 5L2.5 8.5Z" />
    </svg>
  );
}

function buildProportionalRingArcs(
  categories: readonly PinBloomCategorySlice[],
  theme: Theme,
  size: number
) {
  const half = size / 2;
  const r = half - 3;
  const circ = 2 * Math.PI * r;
  const total = categories.reduce((sum, c) => sum + c.count, 0) || 1;
  const gap = categories.length > 1 ? 3 : 0;
  let offset = 0;

  return categories.map((cat) => {
    const rawLen = (cat.count / total) * circ;
    const segLen = Math.max(3, rawLen - gap);
    const arc = {
      key: cat.key,
      color: theme === 'dark' ? cat.fillDark : cat.fillLight,
      dashArray: `${segLen.toFixed(1)} ${(circ - segLen).toFixed(1)}`,
      dashOffset: (-offset).toFixed(1),
    };
    offset += rawLen;
    return arc;
  });
}

function pickFill(
  item: { fillLight: string; fillDark: string },
  theme: Theme
): string {
  return theme === 'dark' ? item.fillDark : item.fillLight;
}

/**
 * Shared top-layer animated MapLibre DOM Marker overlay for Food, Travel, and Alerts pins.
 * Reuses `.news-bloom-*` CSS and `newsBloomGeometry.ts` with pure React JSX (no raw HTML injection).
 */
export default function PinBloomOverlay({
  map,
  theme,
  language,
  activeModel,
  hoveredModel,
  selectedItemId,
  onClose,
  onSelectItem,
  onSelectCategory,
  onSelectAll,
}: PinBloomOverlayProps): React.ReactElement | null {
  const [openForBloomId, setOpenForBloomId] = useState<string | null>(null);
  const [hoverTipState, setHoverTipState] = useState<{
    bloomId: string;
    text: string;
  } | null>(null);

  const isBn = language === 'bn';
  const spokeStroke =
    theme === 'dark' ? 'rgba(226, 232, 240, 0.30)' : 'rgba(15, 23, 42, 0.22)';

  const isBloomOpen = Boolean(activeModel && openForBloomId === activeModel.id);
  const hoverTip =
    activeModel && hoverTipState && hoverTipState.bloomId === activeModel.id
      ? hoverTipState.text
      : null;

  const hoveredId = hoveredModel?.id ?? null;
  const hoveredLng = hoveredModel?.coordinates[0] ?? null;
  const hoveredLat = hoveredModel?.coordinates[1] ?? null;
  const activeId = activeModel?.id ?? null;
  const activeLng = activeModel?.coordinates[0] ?? null;
  const activeLat = activeModel?.coordinates[1] ?? null;

  const peekMarkerRef = useRef<Marker | null>(null);
  const peekCoordsRef = useRef<[number, number] | null>(null);
  const activeMarkerRef = useRef<Marker | null>(null);
  const activeCoordsRef = useRef<[number, number] | null>(null);
  const activeExtentsRef = useRef({ left: 84, right: 84, top: 84, bottom: 112 });
  const onCloseRef = useRef(onClose);

  const activeLayout = useMemo(() => {
    if (!activeModel) return null;
    if (activeModel.kind === 'street_fan') {
      const count = activeModel.items.length;
      return {
        shiftY: MAGNETIC_FAN_SHIFT_Y,
        haloD: computeMagneticFanHaloDiameter(count),
        offsets: computeMagneticFanOffsets(count),
        orbitRadius: 0,
      };
    }
    const sliceCount = activeModel.categories.length;
    return {
      shiftY: 0,
      haloD: computeOrbitalBloomHaloDiameter(sliceCount),
      offsets: computeOrbitalBloomOffsets(sliceCount),
      orbitRadius: computeOrbitalBloomRadius(sliceCount),
    };
  }, [activeModel]);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    if (!activeModel || !activeLayout) return;
    const { shiftY, haloD } = activeLayout;
    const halfHalo = Math.ceil(haloD / 2);
    const showHalo = shouldShowBloomHalo(activeModel.kind, activeModel.items.length);
    const labelTop =
      activeModel.kind === 'street_fan'
        ? showHalo
          ? Math.round(haloD / 2) + shiftY + 10
          : shiftY + 20
        : Math.round(haloD / 2) + 10;
    activeExtentsRef.current = {
      left: Math.max(halfHalo + 16, 84),
      right: Math.max(halfHalo + 16, 84),
      top: Math.max(halfHalo - shiftY + 16, 48),
      bottom: Math.max(labelTop + 30, halfHalo + shiftY + 16),
    };
  }, [activeModel, activeLayout]);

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
    if (!hoveredModel || activeModel) return null;
    if (hoveredModel.kind === 'street_fan') {
      const second = hoveredModel.items[1] ?? hoveredModel.items[0];
      const third = hoveredModel.items[2] ?? second;
      if (!second) return null;
      return (
        <div className="news-bloom-root" aria-hidden="true">
          {hoveredModel.items.length >= 3 && third && (
            <span
              className="news-bloom-peek-disc"
              style={
                {
                  backgroundColor: pickFill(third, theme),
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
                backgroundColor: pickFill(second, theme),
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

    const slices = hoveredModel.categories;
    const arcs = buildProportionalRingArcs(slices, theme, 56);
    const b1 = slices[0];
    const b2 = slices[1] ?? b1;
    const b3 = slices[2] ?? b2;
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
              key={arc.key}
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
                backgroundColor: pickFill(b2, theme),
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
        {slices.length >= 2 && b3 && (
          <span
            className="news-bloom-peek-tab"
            style={
              {
                backgroundColor: pickFill(b3, theme),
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
  }, [hoveredModel, activeModel, theme]);

  const activeContent = useMemo(() => {
    if (!activeModel || !activeLayout) return null;
    const { shiftY, haloD, offsets, orbitRadius } = activeLayout;
    const showHalo = shouldShowBloomHalo(activeModel.kind, activeModel.items.length);
    const groupLabel = isBn ? activeModel.labelBn : activeModel.labelEn;
    const pillLabel = isBn
      ? `${groupLabel} (${formatNumber(activeModel.totalCount, 'bn')})`
      : `${groupLabel} (${activeModel.totalCount})`;
    const labelTop =
      activeModel.kind === 'street_fan'
        ? showHalo
          ? Math.round(haloD / 2) + shiftY + 10
          : shiftY + 20
        : Math.round(haloD / 2) + 10;
    const tipTop = -Math.round(haloD / 2) - 32 + shiftY;

    return (
      <div
        className={`news-bloom-root${isBloomOpen ? ' is-open' : ''}`}
        data-testid="pin-bloom-active"
        data-bloom-overlay={activeModel.overlay}
        data-bloom-id={activeModel.id}
        data-bloom-kind={activeModel.kind}
        onClick={stopEvent}
        onPointerDown={stopEvent}
      >
        {showHalo && (
          <div
            className="news-bloom-halo"
            style={{ width: haloD, height: haloD, top: shiftY }}
          />
        )}

        <svg className="news-bloom-spokes" viewBox="0 0 200 200" aria-hidden="true">
          {activeModel.kind === 'street_fan' ? (
            offsets.map((p, i) => (
              <path
                key={activeModel.items[i]?.id ?? i}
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

        {activeModel.kind === 'street_fan'
          ? activeModel.items.map((item, idx) => {
              const p = offsets[idx] ?? { x: 0, y: 0 };
              const bg = pickFill(item, theme);
              const subLabel = isBn ? item.subLabelBn : item.subLabelEn;
              const title = isBn ? item.labelBn : item.labelEn;
              const tipText = subLabel ? `${subLabel}: ${title}` : title;
              const isSelected = selectedItemId === item.id;
              const sevColor =
                theme === 'dark'
                  ? item.severityColorDark ?? item.fillDark
                  : item.severityColorLight ?? item.fillLight;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid="pin-bloom-item-btn"
                  data-item-id={item.id}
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
                  aria-label={tipText}
                  onMouseEnter={() =>
                    setHoverTipState({ bloomId: activeModel.id, text: tipText })
                  }
                  onMouseLeave={() => setHoverTipState(null)}
                  onFocus={() =>
                    setHoverTipState({ bloomId: activeModel.id, text: tipText })
                  }
                  onBlur={() => setHoverTipState(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectItem(item, activeModel);
                  }}
                >
                  <SilhouetteGlyph silhouette={item.silhouette} size={16} />
                  {item.hasVideo && (
                    <span className="pin-bloom-video-pip" aria-hidden="true">
                      <VideoPlayIcon />
                    </span>
                  )}
                  {item.severityGlyph && (
                    <span
                      className="pin-bloom-sev-pip"
                      style={{ backgroundColor: sevColor }}
                      aria-hidden="true"
                    >
                      {item.severityGlyph}
                    </span>
                  )}
                </button>
              );
            })
          : activeModel.categories.map((cat, idx) => {
              const p = offsets[idx] ?? { x: 0, y: 0 };
              const bg = pickFill(cat, theme);
              const catLabel = isBn ? cat.labelBn : cat.labelEn;
              const tipText = `${catLabel} (${formatNumber(cat.count, language)})`;
              return (
                <button
                  key={cat.key}
                  type="button"
                  data-testid="pin-bloom-category-btn"
                  data-category-key={cat.key}
                  className="news-bloom-beat"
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
                    setHoverTipState({ bloomId: activeModel.id, text: tipText })
                  }
                  onMouseLeave={() => setHoverTipState(null)}
                  onFocus={() =>
                    setHoverTipState({ bloomId: activeModel.id, text: tipText })
                  }
                  onBlur={() => setHoverTipState(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectCategory(cat, activeModel);
                  }}
                >
                  <SilhouetteGlyph silhouette={cat.silhouette} size={17} />
                  <span className="news-bloom-corner-count">
                    {formatNumber(cat.count, language)}
                  </span>
                </button>
              );
            })}

        <button
          type="button"
          data-testid="pin-bloom-close"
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
          data-testid="pin-bloom-hub-label"
          className="pin-bloom-hub-label"
          style={{ top: labelTop }}
          onClick={(e) => {
            e.stopPropagation();
            onSelectAll(activeModel);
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
    activeModel,
    activeLayout,
    isBloomOpen,
    isBn,
    language,
    theme,
    spokeStroke,
    selectedItemId,
    hoverTip,
    onClose,
    onSelectItem,
    onSelectCategory,
    onSelectAll,
  ]);

  if (!map) return null;

  return (
    <>
      {createPortal(
        <div
          className={`news-bloom-veil${activeModel ? ' is-open' : ''}`}
          aria-hidden="true"
        />,
        map.getContainer()
      )}
      {peekContainer && peekContent ? createPortal(peekContent, peekContainer) : null}
      {activeContainer && activeContent
        ? createPortal(activeContent, activeContainer)
        : null}
    </>
  );
}
