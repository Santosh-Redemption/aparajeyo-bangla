'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { NEWS_CATEGORY_STYLE } from '@/features/news';
import { formatDecimal, formatNumber } from '@/i18n/map';
import { computeV2MapPadding } from '@/components/map/sheetPadding';
import { computeV2PanelInsets, resolveV2PanelCamera } from '@/lib/mapPadding';
import { moveCamera } from '@/lib/moveCamera';
import { useMapStore } from '@/store/useMapStore';
import {
  HEATMAP_DISSOLVE_ZOOM,
  computeCrisisCorridors,
  computeCrisisMilestones,
  computeZeroOverlapClusters,
  getLocalizedEventSteps,
  layoutCrisisMilestones,
  layoutEditorialCapsules,
  projectLngLatToWorldPx,
  resolveCrisisSafeBounds,
  shouldUseCrisisClusterMode,
  type CrisisClusterNode,
  type CrisisMilestone,
  type CrisisSafeInsets,
} from './crisisLayout';

export interface CrisisMapOverlayProps {
  map: MapLibreMap | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

interface ViewState {
  clusterZoom: number;
  isDissolved: boolean;
  width: number;
  height: number;
}

function quantizeClusterZoom(zoom: number): number {
  return Math.floor(zoom * 4) / 4;
}

function quadCoord(
  p0: number,
  pm: number,
  p2: number,
  t: number
): number {
  const it = 1 - t;
  return it * it * p0 + 2 * it * t * pm + t * t * p2;
}

function buildSparkPath(bins: readonly number[], w: number, h: number): string {
  if (bins.length === 0) return '';
  const max = Math.max(1, ...bins);
  const step = bins.length > 1 ? w / (bins.length - 1) : w;
  return bins
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 5)).toFixed(1)}`)
    .join(' ');
}

export default function CrisisMapOverlay({ map, containerRef }: CrisisMapOverlayProps) {
  const activeEventId = useMapStore((s) => s.activeDevelopingEventId);
  const detail = useMapStore((s) => s.activeDevelopingEventDetail);
  const selectedBstDate = useMapStore((s) => s.selectedEventBstDate);
  const selectedStepId = useMapStore((s) => s.selectedEventStepId);
  const eventMapView = useMapStore((s) => s.eventMapView);
  const eventShowFlowArcs = useMapStore((s) => s.eventShowFlowArcs);
  const eventShowMilestones = useMapStore((s) => s.eventShowMilestones);
  const eventAutoDissolveHeatmap = useMapStore((s) => s.eventAutoDissolveHeatmap);
  const hoveredDistrictSlug = useMapStore((s) => s.hoveredEventDistrictSlug);
  const language = useMapStore((s) => s.language);
  const theme = useMapStore((s) => s.theme);
  const panelOpen = useMapStore((s) => s.panel.open);
  const panelDetent = useMapStore((s) => s.panel.detent);
  const panelMinimized = useMapStore((s) => s.panel.minimized);
  const selectedDistrictCode = useMapStore((s) => s.selectedDistrictCode);
  const selectedFoodPinId = useMapStore((s) => s.selectedFoodPinId);
  const selectedTravelPinId = useMapStore((s) => s.selectedTravelPinId);
  const selectedNewsPinId = useMapStore((s) => s.selectedNewsPinId);
  const selectedAlertId = useMapStore((s) => s.selectedAlertId);

  const setEventMapView = useMapStore((s) => s.setEventMapView);
  const setEventLocationFilter = useMapStore((s) => s.setEventLocationFilter);
  const setHoveredDistrictSlug = useMapStore((s) => s.setHoveredEventDistrictSlug);
  const selectEventStep = useMapStore((s) => s.selectEventStep);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const redrawCanvasRef = useRef<(() => void) | null>(null);
  const containerSizeRef = useRef({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const clusterElRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const leaderGroupRefs = useRef<Map<string, SVGGElement>>(new Map());
  const milestoneElRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const milestoneGroupRefs = useRef<Map<string, SVGGElement>>(new Map());
  const latestNodePosRef = useRef<
    Map<string, { x: number; y: number; halfW: number; halfH: number }>
  >(new Map());
  const measuredSizesRef = useRef<Map<string, { w: number; h: number }>>(new Map());
  const [viewState, setViewState] = useState<ViewState>({
    clusterZoom: 6.5,
    isDissolved: false,
    width: 1280,
    height: 800,
  });
  const [mobileTopInset, setMobileTopInset] = useState(196);
  const [mobileAttribClearance, setMobileAttribClearance] = useState(0);
  const [hoveredCluster, setHoveredCluster] = useState<{
    cluster: CrisisClusterNode;
    anchorX: number;
    anchorY: number;
    halfW: number;
    halfH: number;
  } | null>(null);
  const hoveredDistrictRef = useRef<string | null>(null);

  useEffect(() => {
    hoveredDistrictRef.current = hoveredDistrictSlug;
  }, [hoveredDistrictSlug]);

  const localizedSteps = useMemo(
    () => getLocalizedEventSteps(detail, selectedBstDate),
    [detail, selectedBstDate]
  );

  const allDaysOrder = useMemo(() => {
    if (!detail) return [];
    return Array.from(new Set(detail.developments.map((d) => d.bst_date))).sort();
  }, [detail]);

  const isActive = useMemo(
    () => Boolean(map && activeEventId && detail && shouldUseCrisisClusterMode(detail, selectedBstDate, eventMapView)),
    [map, activeEventId, detail, selectedBstDate, eventMapView]
  );

  const showEditorialPills =
    eventMapView === 'editorial' ||
    (eventAutoDissolveHeatmap && viewState.isDissolved);

  const safeInsets = useMemo<CrisisSafeInsets>(() => {
    const panelInsets = computeV2PanelInsets({
      ...resolveV2PanelCamera({
        panel: { open: panelOpen, detent: panelDetent, minimized: panelMinimized },
        selectedDistrictCode,
        selectedFoodPinId,
        selectedTravelPinId,
        selectedNewsPinId,
        selectedAlertId,
        activeDevelopingEventId: activeEventId,
      }),
      viewportWidth: viewState.width,
      viewportHeight: viewState.height,
    });
    if (viewState.width >= 768) {
      return {
        leftInsetPx: 68,
        rightInsetPx: panelInsets.panelInsetRightPx + 12,
        topInsetPx: 72,
        bottomInsetPx: 156,
      };
    }
    return {
      leftInsetPx: 64,
      rightInsetPx: Math.max(14, mobileAttribClearance),
      topInsetPx: mobileTopInset,
      bottomInsetPx: Math.max(108, panelInsets.sheetInsetBottomPx + 16),
    };
  }, [
    panelOpen,
    panelDetent,
    panelMinimized,
    selectedDistrictCode,
    selectedFoodPinId,
    selectedTravelPinId,
    selectedNewsPinId,
    selectedAlertId,
    activeEventId,
    viewState.width,
    viewState.height,
    mobileTopInset,
    mobileAttribClearance,
  ]);

  const safeBounds = useMemo(
    () => resolveCrisisSafeBounds({ width: viewState.width, height: viewState.height }, safeInsets),
    [viewState.width, viewState.height, safeInsets]
  );

  const corridors = useMemo(
    () => (isActive ? computeCrisisCorridors(localizedSteps) : []),
    [isActive, localizedSteps]
  );

  const milestones = useMemo(
    () => (isActive ? computeCrisisMilestones(localizedSteps) : []),
    [isActive, localizedSteps]
  );

  const isBn = language === 'bn';
  const isLight = theme === 'light';
  const isTrending = detail?.sensitivity_tier === 'trending';
  const accentSolid = isTrending
    ? isLight
      ? '#1d4ed8'
      : '#2563eb'
    : isLight
      ? '#b91c1c'
      : '#dc2626';
  const accentGlow = isTrending
    ? isLight
      ? '#2563eb'
      : '#60a5fa'
    : isLight
      ? '#dc2626'
      : '#f87171';
  const cometCore = isTrending
    ? isLight
      ? '#1e3a8a'
      : '#f0f9ff'
    : isLight
      ? '#991b1b'
      : '#fffbeb';
  const cometTail = isTrending
    ? isLight
      ? '#0284c7'
      : '#38bdf8'
    : isLight
      ? '#ea580c'
      : '#fbbf24';

  // Measure mobile stepper + top-right attribution inset via ResizeObserver without per-frame layout reads in bump()
  useEffect(() => {
    if (!isActive) return;
    let observer: ResizeObserver | null = null;
    const observedEls = new Set<Element>();

    const measure = () => {
      const width = containerRef.current?.clientWidth || window.innerWidth;
      if (width >= 768) return;
      const stepperEl = document.querySelector<HTMLElement>('[data-hud-zone="event-stepper"]');
      const bannersEl = document.querySelector<HTMLElement>('[data-hud-zone="banners"]');
      const attribEl = document.querySelector<HTMLElement>(
        '.maplibregl-ctrl-top-right .maplibregl-ctrl-attrib'
      );
      if (typeof ResizeObserver !== 'undefined') {
        if (!observer) observer = new ResizeObserver(measure);
        for (const candidate of [stepperEl, bannersEl, attribEl]) {
          if (candidate && !observedEls.has(candidate)) {
            observer.observe(candidate);
            observedEls.add(candidate);
          }
        }
      }
      const hudBottom = Math.max(
        stepperEl ? Math.ceil(stepperEl.getBoundingClientRect().bottom) + 12 : 0,
        bannersEl ? Math.ceil(bannersEl.getBoundingClientRect().bottom) + 12 : 0
      );
      const nextInset = hudBottom > 0 ? Math.max(124, hudBottom) : 196;
      const nextAttribRight = attribEl
        ? Math.max(14, Math.ceil(width - attribEl.getBoundingClientRect().left) + 8)
        : 52;
      setMobileTopInset((prev) => (prev === nextInset ? prev : nextInset));
      setMobileAttribClearance((prev) => (prev === nextAttribRight ? prev : nextAttribRight));
    };

    measure();
    const settleTimer = window.setTimeout(measure, 250);
    const lateTimer = window.setTimeout(measure, 800);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(settleTimer);
      window.clearTimeout(lateTimer);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [isActive, containerRef]);

  // Pan-invariant world-space clustering & capsule offsets (only re-runs on zoom band/data/lang change)
  const worldLayout = useMemo(() => {
    if (!isActive || !showEditorialPills) {
      return { clusters: [] as CrisisClusterNode[], boxMap: new Map(), boxes: [] };
    }
    const { clusters } = computeZeroOverlapClusters(
      localizedSteps,
      (lng, lat) => projectLngLatToWorldPx(lng, lat, viewState.clusterZoom),
      viewState.clusterZoom,
      allDaysOrder
    );
    const { boxMap, boxes } = layoutEditorialCapsules(
      clusters,
      { width: 1440, height: 900 },
      language,
      { unbounded: true }
    );
    return { clusters, boxMap, boxes };
  }, [isActive, showEditorialPills, localizedSteps, viewState.clusterZoom, allDaysOrder, language]);

  const worldLayoutRef = useRef(worldLayout);
  const clusterZoomRef = useRef(viewState.clusterZoom);
  const safeInsetsRef = useRef(safeInsets);
  const safeBoundsRef = useRef(safeBounds);
  const showEditorialPillsRef = useRef(showEditorialPills);
  const eventShowMilestonesRef = useRef(eventShowMilestones);
  const milestonesRef = useRef(milestones);
  const languageRef = useRef(language);

  const syncOverlayPositions = useCallback(() => {
    if (!map || !isActive) return;
    const { width, height } = containerSizeRef.current;
    const bounds = safeBoundsRef.current;
    const insets = safeInsetsRef.current;
    const posMap = latestNodePosRef.current;
    posMap.clear();

    interface PendingPlacement {
      key: string;
      btn: HTMLButtonElement;
      cx: number;
      cy: number;
      fallbackW: number;
      fallbackH: number;
      recordPos: boolean;
    }
    interface PendingLeader {
      el: SVGGElement;
      ax: number;
      ay: number;
      tx: number;
      ty: number;
    }
    const placements: PendingPlacement[] = [];
    const leaders: PendingLeader[] = [];

    // Pass 1: Visibility culling + display writes only (no layout reads)
    if (showEditorialPillsRef.current) {
      const { clusters, boxMap } = worldLayoutRef.current;
      const zoomScale = Math.pow(2, map.getZoom() - clusterZoomRef.current);
      for (const c of clusters) {
        const pt = map.project([c.lng, c.lat]);
        const btn = clusterElRefs.current.get(c.key);
        const box = boxMap.get(c.key);
        if (box) {
          const dx = (box.x - box.ox) * zoomScale;
          const dy = (box.y - box.oy) * zoomScale;
          const cx = pt.x + dx;
          const cy = pt.y + dy;
          const cached = measuredSizesRef.current.get(c.key);
          const halfW = (cached?.w ?? box.w) / 2;
          const halfH = (cached?.h ?? box.h) / 2;
          const visible =
            cx - halfW >= bounds.minLeft - 6 &&
            cx + halfW <= bounds.maxRight + 6 &&
            cy - halfH >= bounds.minTop - 6 &&
            cy + halfH <= bounds.maxBottom + 6;
          if (btn) {
            if (visible) {
              btn.style.display = '';
              placements.push({
                key: c.key,
                btn,
                cx,
                cy,
                fallbackW: box.w,
                fallbackH: box.h,
                recordPos: true,
              });
            } else {
              btn.style.display = 'none';
            }
          }
          const lg = leaderGroupRefs.current.get(c.key);
          if (lg) {
            const showLeader = visible && Math.hypot(dx, dy) > 8;
            lg.style.display = showLeader ? '' : 'none';
            if (showLeader) {
              leaders.push({ el: lg, ax: pt.x, ay: pt.y, tx: cx, ty: cy });
            }
          }
        } else {
          const visible =
            pt.x >= bounds.minLeft - 6 &&
            pt.x <= bounds.maxRight + 6 &&
            pt.y >= bounds.minTop - 6 &&
            pt.y <= bounds.maxBottom + 6;
          const fallbackSize = c.isSingle ? 14 : 22;
          if (btn) {
            if (visible) {
              btn.style.display = '';
              placements.push({
                key: c.key,
                btn,
                cx: pt.x,
                cy: pt.y,
                fallbackW: fallbackSize,
                fallbackH: fallbackSize,
                recordPos: true,
              });
            } else {
              btn.style.display = 'none';
            }
          }
        }
      }
    } else if (eventShowMilestonesRef.current) {
      const laidOut = layoutCrisisMilestones(
        milestonesRef.current,
        (lng, lat) => {
          const pt = map.project([lng, lat]);
          return [pt.x, pt.y];
        },
        { width, height },
        languageRef.current,
        insets
      );
      const byId = new Map(laidOut.map((item) => [item.id, item]));
      for (const m of milestonesRef.current) {
        const lm = byId.get(m.id);
        const btn = milestoneElRefs.current.get(m.id);
        const mg = milestoneGroupRefs.current.get(m.id);
        if (!lm) {
          if (btn) btn.style.display = 'none';
          if (mg) mg.style.display = 'none';
          continue;
        }
        if (btn) {
          btn.style.display = '';
          placements.push({
            key: `ms:${m.id}`,
            btn,
            cx: lm.x,
            cy: lm.y,
            fallbackW: lm.w,
            fallbackH: lm.h,
            recordPos: false,
          });
        }
        if (mg) {
          mg.style.display = '';
          leaders.push({ el: mg, ax: lm.ax, ay: lm.ay, tx: lm.x, ty: lm.y });
        }
      }
    }

    // Pass 2: Batched layout reads only for unmeasured elements (at most 1 reflow)
    for (const p of placements) {
      if (!measuredSizesRef.current.has(p.key)) {
        const w = p.btn.offsetWidth || p.fallbackW;
        const h = p.btn.offsetHeight || p.fallbackH;
        measuredSizesRef.current.set(p.key, { w, h });
      }
    }

    // Pass 3: Batched transform & SVG attribute writes
    for (const p of placements) {
      const size = measuredSizesRef.current.get(p.key) ?? {
        w: p.fallbackW,
        h: p.fallbackH,
      };
      const tx = Math.round(p.cx - size.w / 2);
      const ty = Math.round(p.cy - size.h / 2);
      p.btn.style.translate = `${tx}px ${ty}px`;
      if (p.recordPos) {
        posMap.set(p.key, { x: p.cx, y: p.cy, halfW: size.w / 2, halfH: size.h / 2 });
      }
    }
    for (const l of leaders) {
      const line = l.el.firstElementChild as SVGLineElement | null;
      const circle = l.el.lastElementChild as SVGCircleElement | null;
      if (line) {
        line.setAttribute('x1', l.ax.toFixed(1));
        line.setAttribute('y1', l.ay.toFixed(1));
        line.setAttribute('x2', l.tx.toFixed(1));
        line.setAttribute('y2', l.ty.toFixed(1));
      }
      if (circle) {
        circle.setAttribute('cx', l.ax.toFixed(1));
        circle.setAttribute('cy', l.ay.toFixed(1));
      }
    }
  }, [map, isActive]);

  useLayoutEffect(() => {
    measuredSizesRef.current.clear();
    worldLayoutRef.current = worldLayout;
    clusterZoomRef.current = viewState.clusterZoom;
    safeInsetsRef.current = safeInsets;
    safeBoundsRef.current = safeBounds;
    showEditorialPillsRef.current = showEditorialPills;
    eventShowMilestonesRef.current = eventShowMilestones;
    milestonesRef.current = milestones;
    languageRef.current = language;
    syncOverlayPositions();
  }, [
    worldLayout,
    viewState.clusterZoom,
    safeInsets,
    safeBounds,
    showEditorialPills,
    eventShowMilestones,
    milestones,
    language,
    syncOverlayPositions,
  ]);

  // Invalidate cached capsule/milestone dimensions after swapped webfonts finish loading
  useEffect(() => {
    if (!isActive || typeof document === 'undefined' || !document.fonts?.ready) return;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (cancelled) return;
      measuredSizesRef.current.clear();
      syncOverlayPositions();
    });
    return () => {
      cancelled = true;
    };
  }, [isActive, syncOverlayPositions]);

  // Synchronous frame-locked updates on MapLibre move/resize (zero extra rAF lag)
  useEffect(() => {
    if (!map || !isActive) return;
    const measureContainerSize = () => {
      const el = containerRef.current;
      containerSizeRef.current = {
        width: el?.clientWidth || window.innerWidth,
        height: el?.clientHeight || window.innerHeight,
      };
    };
    const handleMove = () => {
      syncOverlayPositions();
      const zoom = map.getZoom();
      const nextClusterZoom = quantizeClusterZoom(zoom);
      const nextIsDissolved = zoom >= HEATMAP_DISSOLVE_ZOOM;
      const { width: nextWidth, height: nextHeight } = containerSizeRef.current;
      setViewState((prev) =>
        prev.clusterZoom === nextClusterZoom &&
        prev.isDissolved === nextIsDissolved &&
        prev.width === nextWidth &&
        prev.height === nextHeight
          ? prev
          : {
              clusterZoom: nextClusterZoom,
              isDissolved: nextIsDissolved,
              width: nextWidth,
              height: nextHeight,
            }
      );
    };
    const handleResize = () => {
      measureContainerSize();
      handleMove();
    };
    const clearHover = () => {
      setHoveredCluster(null);
      setHoveredDistrictSlug(null);
    };
    let resizeObserver: ResizeObserver | null = null;
    if (containerRef.current && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(containerRef.current);
    }
    measureContainerSize();
    handleMove();
    map.on('move', handleMove);
    map.on('resize', handleResize);
    map.on('movestart', clearHover);
    map.on('zoomstart', clearHover);
    window.addEventListener('resize', handleResize);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      map.off('move', handleMove);
      map.off('resize', handleResize);
      map.off('movestart', clearHover);
      map.off('zoomstart', clearHover);
    };
  }, [map, isActive, containerRef, setHoveredDistrictSlug, syncOverlayPositions]);

  // Clear stuck hover state when editorial pills hide, layout drops hovered key, or overlay unmounts
  useEffect(() => {
    if (!showEditorialPills || !isActive) {
      setHoveredDistrictSlug(null);
      return;
    }
    return () => {
      setHoveredCluster(null);
      setHoveredDistrictSlug(null);
    };
  }, [showEditorialPills, isActive, setHoveredDistrictSlug]);

  useEffect(() => {
    if (!hoveredCluster) return;
    const stillPresent = worldLayout.clusters.some((c) => c.key === hoveredCluster.cluster.key);
    if (!stillPresent) {
      queueMicrotask(() => {
        setHoveredCluster(null);
        setHoveredDistrictSlug(null);
      });
    }
  }, [worldLayout, hoveredCluster, setHoveredDistrictSlug]);

  // Scoped keyboard shortcut when a crisis event is active
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.matches('input, textarea, select') ||
          target.isContentEditable ||
          Boolean(target.closest('[role="dialog"], [data-hud-zone="chat"]')))
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setEventMapView(eventMapView === 'editorial' ? 'heatmap' : 'editorial');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, eventMapView, setEventMapView]);

  // Continuous zoom-adaptive Plasma Comet flow canvas loop
  useEffect(() => {
    if (
      !map ||
      !isActive ||
      eventMapView !== 'editorial' ||
      !eventShowFlowArcs ||
      corridors.length === 0
    ) {
      redrawCanvasRef.current = null;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shockwaves: { lng: number; lat: number; t0: number; dur: number; maxR: number }[] = [];
    const prevTs = new Map<string, number>();
    let simTime = 0;
    let lastNow = performance.now();
    let rafId = 0;
    const canvasEl = canvasRef.current;
    const ctx = canvasEl?.getContext('2d') ?? null;
    const glowZero = isTrending
      ? 'rgba(56,189,248,0)'
      : isLight
        ? 'rgba(234,88,12,0)'
        : 'rgba(251,191,36,0)';

    // Pre-render comet head glow sprite once per effect to avoid per-frame createRadialGradient
    const spriteSize = 64;
    const halfSprite = spriteSize / 2;
    const headSprite =
      typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (headSprite) {
      headSprite.width = spriteSize;
      headSprite.height = spriteSize;
      const sctx = headSprite.getContext('2d');
      if (sctx) {
        const grad = sctx.createRadialGradient(
          halfSprite,
          halfSprite,
          0,
          halfSprite,
          halfSprite,
          halfSprite
        );
        if (isLight) {
          grad.addColorStop(0, cometCore);
          grad.addColorStop(0.45, cometTail);
          grad.addColorStop(1, glowZero);
        } else {
          grad.addColorStop(0, 'rgba(255,255,255,1)');
          grad.addColorStop(0.4, cometTail);
          grad.addColorStop(1, glowZero);
        }
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, spriteSize, spriteSize);
      }
    }

    const draw = (now: number, scheduleNext: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas || !ctx) return;
      const dt = Math.max(0, Math.min(80, now - lastNow));
      lastNow = now;
      simTime += dt / 1000;

      const w = containerSizeRef.current.width;
      const h = containerSizeRef.current.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const zoom = map.getZoom();
      const zoomAtten = zoom <= 8.5 ? 1 : Math.max(0.16, 1 - ((zoom - 8.5) / 1.8) * 0.84);
      const activeHover = hoveredDistrictRef.current;

      for (const cor of corridors) {
        const p0 = map.project([cor.fromLng, cor.fromLat]);
        const p2 = map.project([cor.toLng, cor.toLat]);
        const dx = p2.x - p0.x;
        const dy = p2.y - p0.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 20) continue;

        const nx = (-dy / dist) * cor.curveSign;
        const ny = (dx / dist) * cor.curveSign;
        const bend = Math.min(110, dist * cor.curveAmt);
        const mx = (p0.x + p2.x) / 2 + nx * bend;
        const my = (p0.y + p2.y) / 2 + ny * bend;

        const connected =
          !activeHover || cor.fromSlug === activeHover || cor.toSlug === activeHover;
        const vis = (connected ? (activeHover ? 1 : 0.9) : 0.12) * zoomAtten;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
        ctx.strokeStyle = cometTail;
        ctx.globalAlpha = (0.14 + cor.weight * 0.18) * vis;
        ctx.lineWidth = (1.1 + cor.weight * 1.1) * (connected && activeHover ? 1.4 : 1);
        ctx.stroke();
        ctx.restore();

        if (!reducedMotion) {
          if (vis <= 0.04) {
            for (let p = 0; p < cor.packets; p++) {
              prevTs.delete(`${cor.id}:${p}`);
            }
          } else {
            ctx.save();
            if (!isLight) ctx.globalCompositeOperation = 'lighter';
            for (let p = 0; p < cor.packets; p++) {
              const pk = `${cor.id}:${p}`;
              const rawT = (simTime * cor.speed + cor.phase + p / cor.packets) % 1;
              const prevT = prevTs.get(pk) ?? rawT;
              prevTs.set(pk, rawT);
              if (prevT > 0.8 && rawT < 0.25 && connected && zoomAtten > 0.35) {
                shockwaves.push({
                  lng: cor.toLng,
                  lat: cor.toLat,
                  t0: now,
                  dur: 900,
                  maxR: 18 + cor.weight * 26,
                });
              }
              const endFade = Math.min(1, rawT / 0.12) * Math.min(1, (1 - rawT) / 0.12);
              const alpha = (0.65 + cor.weight * 0.35) * endFade * vis;
              if (alpha <= 0.02) continue;

              const tailLen = 0.28 + cor.weight * 0.14;
              const segs = 10;
              for (let s = 0; s < segs; s++) {
                const tA = Math.max(0, rawT - (tailLen * (s + 1)) / segs);
                const tB = Math.max(0, rawT - (tailLen * s) / segs);
                if (tB <= tA) continue;
                const ax = quadCoord(p0.x, mx, p2.x, tA);
                const ay = quadCoord(p0.y, my, p2.y, tA);
                const bx = quadCoord(p0.x, mx, p2.x, tB);
                const by = quadCoord(p0.y, my, p2.y, tB);
                const f = 1 - s / segs;
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
                ctx.strokeStyle = s < 3 && !isLight ? cometCore : cometTail;
                ctx.globalAlpha = alpha * f * f;
                ctx.lineWidth = (1.2 + cor.weight * 2.6) * f;
                ctx.lineCap = 'round';
                ctx.stroke();
              }

              const hx = quadCoord(p0.x, mx, p2.x, rawT);
              const hy = quadCoord(p0.y, my, p2.y, rawT);
              const hr = 6 + cor.weight * 4.5;
              if (headSprite) {
                ctx.globalAlpha = alpha;
                ctx.drawImage(headSprite, hx - hr, hy - hr, hr * 2, hr * 2);
              }
            }
            ctx.restore();
          }
        }
      }

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        const age = (now - sw.t0) / sw.dur;
        if (age >= 1) {
          shockwaves.splice(i, 1);
          continue;
        }
        const pt = map.project([sw.lng, sw.lat]);
        const ease = 1 - Math.pow(1 - age, 2.4);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 10 + ease * sw.maxR, 0, Math.PI * 2);
        ctx.strokeStyle = cometTail;
        ctx.globalAlpha = (1 - age) * 0.65 * zoomAtten;
        ctx.lineWidth = Math.max(0.6, (1 - age) * 2.0);
        ctx.stroke();
        ctx.restore();
      }

      if (scheduleNext) {
        if (!reducedMotion && document.visibilityState !== 'hidden') {
          rafId = window.requestAnimationFrame(onRaf);
        } else {
          rafId = 0;
        }
      }
    };

    let mapRenderPending = false;
    let lastDrawNow = 0;
    function onRaf() {
      const now = performance.now();
      mapRenderPending = false;
      lastDrawNow = now;
      draw(now, true);
    }

    const onMapRender = () => {
      const now = performance.now();
      // Avoid double-drawing in the same animation frame when rAF already painted
      if (now - lastDrawNow < 12) {
        if (!mapRenderPending && !reducedMotion && document.visibilityState !== 'hidden') {
          mapRenderPending = true;
          if (!rafId) rafId = window.requestAnimationFrame(onRaf);
        }
        return;
      }
      lastDrawNow = now;
      draw(now, false);
    };

    if (reducedMotion) {
      const redrawStatic = () => draw(performance.now(), false);
      redrawCanvasRef.current = redrawStatic;
      redrawStatic();
      map.on('render', onMapRender);
      return () => {
        redrawCanvasRef.current = null;
        map.off('render', onMapRender);
      };
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastNow = performance.now();
        mapRenderPending = false;
        rafId = window.requestAnimationFrame(onRaf);
      }
    };

    redrawCanvasRef.current = null;
    map.on('render', onMapRender);
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (document.visibilityState !== 'hidden') {
      rafId = window.requestAnimationFrame(onRaf);
    }
    return () => {
      map.off('render', onMapRender);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [map, isActive, eventMapView, eventShowFlowArcs, corridors, containerRef, isLight, isTrending, cometCore, cometTail]);

  // Redraw static arcs when hovered district changes under reduced motion
  useEffect(() => {
    redrawCanvasRef.current?.();
  }, [hoveredDistrictSlug]);

  const flyToCoords = useCallback(
    (lngLat: [number, number], zoom: number) => {
      if (!map) return;
      const padding = computeV2MapPadding({
        ...resolveV2PanelCamera(useMapStore.getState()),
        viewportWidth: containerRef.current?.clientWidth || window.innerWidth,
        viewportHeight: containerRef.current?.clientHeight || window.innerHeight,
      });
      moveCamera(map, {
        center: lngLat,
        zoom: Math.min(12.2, zoom),
        duration: 480,
        padding,
      });
    },
    [map, containerRef]
  );

  const targetStepId =
    selectedStepId ??
    (localizedSteps.length > 0 ? localizedSteps[localizedSteps.length - 1].clusterId : null);

  const handleClusterClick = useCallback(
    (c: CrisisClusterNode) => {
      if (!map) return;
      const curZoom = map.getZoom();
      setHoveredCluster(null);
      setHoveredDistrictSlug(null);
      if (c.isSingle) {
        selectEventStep(c.clusterIds[0], { focusDrawer: true });
        return;
      }
      setEventLocationFilter(
        {
          labelEn: `${c.labelEn} · ${c.count}`,
          labelBn: `${c.labelBn} · ${formatNumber(c.count, 'bn')}`,
          clusterIds: c.clusterIds,
          districtSlug: c.districtSlug,
        },
        { focusDrawer: true }
      );
      if (!c.isInseparable) {
        flyToCoords([c.lng, c.lat], Math.min(11.6, curZoom + 1.5));
      }
    },
    [map, selectEventStep, setEventLocationFilter, setHoveredDistrictSlug, flyToCoords]
  );

  const handleMilestoneClick = useCallback(
    (m: CrisisMilestone) => {
      if (!map) return;
      if (m.clusterId) {
        selectEventStep(m.clusterId, { focusDrawer: true });
      } else if (m.districtSlug) {
        const matchingIds = localizedSteps
          .filter((s) => s.districtSlug === m.districtSlug)
          .map((s) => s.clusterId);
        setEventLocationFilter(
          {
            labelEn: `${m.districtNameEn ?? m.titleEn} · ${matchingIds.length}`,
            labelBn: `${m.districtNameBn ?? m.titleBn} · ${formatNumber(matchingIds.length, 'bn')}`,
            clusterIds: matchingIds,
            districtSlug: m.districtSlug,
          },
          { focusDrawer: true }
        );
        flyToCoords([m.lng, m.lat], Math.max(9.5, HEATMAP_DISSOLVE_ZOOM + 0.5));
      }
    },
    [map, localizedSteps, selectEventStep, setEventLocationFilter, flyToCoords]
  );

  if (!isActive || !map) return null;

  return (
    <div className="crisis-overlay-root" data-testid="crisis-map-overlay">
      <canvas ref={canvasRef} className="crisis-fx-canvas" />

      <svg className="crisis-leader-svg" aria-hidden="true">
        {showEditorialPills &&
          worldLayout.boxes.map((b) => (
            <g
              key={`leader-${b.key}`}
              ref={(el) => {
                if (el) leaderGroupRefs.current.set(b.key, el);
                else leaderGroupRefs.current.delete(b.key);
              }}
              style={{ display: 'none' }}
            >
              <line stroke={accentGlow} strokeWidth={1.1} strokeOpacity={0.72} />
              <circle r={3.2} fill={accentGlow} />
            </g>
          ))}

        {!showEditorialPills &&
          eventShowMilestones &&
          milestones.map((m) => (
            <g
              key={`ms-line-${m.id}`}
              ref={(el) => {
                if (el) milestoneGroupRefs.current.set(m.id, el);
                else milestoneGroupRefs.current.delete(m.id);
              }}
              style={{ display: 'none' }}
            >
              <line stroke={m.color} strokeWidth={1.4} strokeDasharray="3 3" />
              <circle
                r={4.8}
                fill={m.color}
                stroke={isLight ? '#ffffff' : '#0f172a'}
                strokeWidth={2}
              />
            </g>
          ))}
      </svg>

      {/* Editorial Glass Capsules + Quiet Badges/Pips */}
      {showEditorialPills &&
        worldLayout.clusters.map((c) => {
          const hasLatest = targetStepId !== null && c.clusterIds.includes(targetStepId);
          const isDimmed =
            Boolean(hoveredDistrictSlug) &&
            c.districtSlug !== hoveredDistrictSlug &&
            hoveredCluster?.cluster.key !== c.key;
          const isSyncHover =
            Boolean(hoveredDistrictSlug) && c.districtSlug === hoveredDistrictSlug;
          const box = worldLayout.boxMap.get(c.key);
          const label = isBn ? c.labelBn : c.labelEn;

          if (box) {
            const maxBin = Math.max(1, ...c.dayBins);
            return (
              <button
                key={c.key}
                ref={(el) => {
                  if (el) clusterElRefs.current.set(c.key, el);
                  else clusterElRefs.current.delete(c.key);
                }}
                type="button"
                data-testid={`crisis-capsule-${c.districtSlug ?? 'area'}`}
                className={[
                  'crisis-ed-pill',
                  isLight ? 'is-light' : '',
                  box.tier === 2 ? 'tier-2' : '',
                  c.isInseparable && !c.isSingle ? 'inseparable' : '',
                  hasLatest ? 'has-latest' : '',
                  isDimmed ? 'dimmed' : '',
                  isSyncHover ? 'sync-hover' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{
                  display: 'none',
                  zIndex: (hasLatest ? 24 : 14) + Math.min(8, Math.round(c.count / 35)),
                }}
                onMouseEnter={(e) => {
                  const pos = latestNodePosRef.current.get(c.key);
                  const rect = pos ? null : e.currentTarget.getBoundingClientRect();
                  setHoveredDistrictSlug(c.districtSlug);
                  setHoveredCluster({
                    cluster: c,
                    anchorX: pos ? pos.x : rect!.left + rect!.width / 2,
                    anchorY: pos ? pos.y : rect!.top + rect!.height / 2,
                    halfW: pos ? pos.halfW : rect!.width / 2,
                    halfH: pos ? pos.halfH : rect!.height / 2,
                  });
                }}
                onMouseLeave={() => {
                  setHoveredDistrictSlug(null);
                  setHoveredCluster(null);
                }}
                onClick={() => handleClusterClick(c)}
              >
                <span
                  className="crisis-ed-dot"
                  style={{
                    backgroundColor: hasLatest ? '#fbbf24' : accentSolid,
                    boxShadow: `0 0 8px ${hasLatest ? '#fbbf24' : accentGlow}`,
                  }}
                >
                  {hasLatest && <span className="crisis-pulse-ring" aria-hidden="true" />}
                </span>
                <span className="crisis-ed-count">
                  {isBn ? formatNumber(c.count, 'bn') : c.count}
                </span>
                <span className="crisis-ed-name">{label}</span>
                {selectedBstDate === null && box.tier === 1 && c.dayBins.length > 1 && (
                  <span className="crisis-mini-bars" aria-hidden="true">
                    {c.dayBins.slice(-8).map((v, idx) => (
                      <i
                        key={idx}
                        style={{
                          height: `${Math.max(2, Math.round((v / maxBin) * 10))}px`,
                          backgroundColor: accentGlow,
                        }}
                      />
                    ))}
                  </span>
                )}
                {box.tier === 1 && c.surgeCount > 0 && (
                  <span className="crisis-ed-surge">
                    +{isBn ? formatNumber(c.surgeCount, 'bn') : c.surgeCount}
                  </span>
                )}
              </button>
            );
          }

          const size = c.isSingle ? 14 : 22;
          return (
            <button
              key={c.key}
              ref={(el) => {
                if (el) clusterElRefs.current.set(c.key, el);
                else clusterElRefs.current.delete(c.key);
              }}
              type="button"
              className={[
                'crisis-quiet-node',
                c.isSingle ? 'pip' : 'badge',
                hasLatest ? 'has-latest' : '',
                isDimmed ? 'dimmed' : '',
                isSyncHover ? 'sync-hover' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{
                display: 'none',
                width: c.isSingle ? '14px' : undefined,
                height: `${size}px`,
                zIndex: hasLatest ? 24 : 11,
                background: c.isSingle
                  ? `radial-gradient(circle at 35% 32%, #ffffff 0%, ${accentGlow} 44%, ${accentSolid} 100%)`
                  : accentSolid,
              }}
              aria-label={
                c.isSingle ? label : `${label} (${c.count})`
              }
              onMouseEnter={(e) => {
                const pos = latestNodePosRef.current.get(c.key);
                const rect = pos ? null : e.currentTarget.getBoundingClientRect();
                setHoveredDistrictSlug(c.districtSlug);
                setHoveredCluster({
                  cluster: c,
                  anchorX: pos ? pos.x : rect!.left + rect!.width / 2,
                  anchorY: pos ? pos.y : rect!.top + rect!.height / 2,
                  halfW: pos ? pos.halfW : rect!.width / 2,
                  halfH: pos ? pos.halfH : rect!.height / 2,
                });
              }}
              onMouseLeave={() => {
                setHoveredDistrictSlug(null);
                setHoveredCluster(null);
              }}
              onClick={() => handleClusterClick(c)}
            >
              {hasLatest && <span className="crisis-pulse-ring" aria-hidden="true" />}
              {!c.isSingle && (isBn ? formatNumber(c.count, 'bn') : c.count)}
            </button>
          );
        })}

      {/* Approach C Milestone Callouts */}
      {!showEditorialPills &&
        eventShowMilestones &&
        milestones.map((m) => (
          <button
            key={m.id}
            ref={(el) => {
              if (el) milestoneElRefs.current.set(m.id, el);
              else milestoneElRefs.current.delete(m.id);
            }}
            type="button"
            data-testid={`crisis-milestone-${m.id}`}
            className="crisis-milestone-card"
            style={{ display: 'none' }}
            onClick={() => handleMilestoneClick(m)}
          >
            <span
              className="crisis-milestone-dot"
              style={{ backgroundColor: m.color }}
            />
            <span>{isBn ? m.titleBn : m.titleEn}</span>
            <span className="crisis-milestone-sub">
              {isBn ? m.subBn : m.subEn}
            </span>
          </button>
        ))}

      {/* Rich Viewport-Clamped Hover Telemetry Card rendered via portal above HUD drawers */}
      {showEditorialPills &&
        hoveredCluster &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="crisis-hover-card"
            style={{
              left: `${Math.max(
                safeBounds.minLeft,
                Math.min(
                  Math.max(safeBounds.minLeft, safeBounds.maxRight - 256),
                  hoveredCluster.anchorX + hoveredCluster.halfW + 12 + 256 >
                    safeBounds.maxRight
                    ? hoveredCluster.anchorX - hoveredCluster.halfW - 12 - 256
                    : hoveredCluster.anchorX + hoveredCluster.halfW + 12
                )
              )}px`,
              top: `${Math.max(
                safeBounds.minTop,
                Math.min(
                  Math.max(safeBounds.minTop, safeBounds.maxBottom - 180),
                  hoveredCluster.anchorY - 24
                )
              )}px`,
            }}
          >
            <div className="mb-0.5 flex items-baseline justify-between gap-2">
              <span className="text-xs font-extrabold">
                {hoveredCluster.cluster.isSingle
                  ? `#${isBn ? formatNumber(hoveredCluster.cluster.latestStep.stepNo, 'bn') : hoveredCluster.cluster.latestStep.stepNo} · ${isBn ? hoveredCluster.cluster.localityNameBn : hoveredCluster.cluster.localityNameEn}`
                  : `${isBn ? hoveredCluster.cluster.labelBn : hoveredCluster.cluster.labelEn} · ${isBn ? formatNumber(hoveredCluster.cluster.count, 'bn') : hoveredCluster.cluster.count}`}
              </span>
              <span
                className="text-[10px] font-bold tabular-nums"
                style={{ color: accentGlow }}
              >
                {formatDecimal(
                  (hoveredCluster.cluster.count / Math.max(1, localizedSteps.length)) * 100,
                  language,
                  1
                )}
                %
              </span>
            </div>
            <div className="mb-1.5 text-[10px] text-[var(--hud-text-muted)] tabular-nums">
              {isBn
                ? `${hoveredCluster.cluster.districtNameBn} · দিন ${formatNumber(hoveredCluster.cluster.minDay, 'bn')}${hoveredCluster.cluster.maxDay > hoveredCluster.cluster.minDay ? `–${formatNumber(hoveredCluster.cluster.maxDay, 'bn')}` : ''}${hoveredCluster.cluster.surgeCount > 0 ? ` · +${formatNumber(hoveredCluster.cluster.surgeCount, 'bn')}` : ''}`
                : `${hoveredCluster.cluster.districtNameEn} · D${hoveredCluster.cluster.minDay}${hoveredCluster.cluster.maxDay > hoveredCluster.cluster.minDay ? `–D${hoveredCluster.cluster.maxDay}` : ''}${hoveredCluster.cluster.surgeCount > 0 ? ` · Surge +${hoveredCluster.cluster.surgeCount}` : ''}`}
            </div>
            {!hoveredCluster.cluster.isSingle && hoveredCluster.cluster.dayBins.length > 1 && (
              <svg
                viewBox="0 0 232 30"
                className="mb-1.5 block h-[30px] w-full"
                preserveAspectRatio="none"
              >
                <path
                  d={`${buildSparkPath(hoveredCluster.cluster.dayBins, 232, 30)} L232,30 L0,30 Z`}
                  fill={accentGlow}
                  fillOpacity={0.24}
                />
                <path
                  d={buildSparkPath(hoveredCluster.cluster.dayBins, 232, 30)}
                  fill="none"
                  stroke={accentGlow}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                />
              </svg>
            )}
            <div className="mb-1 flex flex-wrap gap-2 text-[10px] text-[var(--hud-text-muted)]">
              {hoveredCluster.cluster.categoryCounts.slice(0, 2).map((cc) => {
                const meta = NEWS_CATEGORY_STYLE[cc.category] ?? NEWS_CATEGORY_STYLE.other;
                return (
                  <span key={cc.category} className="inline-flex items-center gap-1 font-semibold">
                    <i
                      className="inline-block h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: accentGlow }}
                    />
                    {isBn ? meta.label_bn : meta.label_en}: {isBn ? formatNumber(cc.count, 'bn') : cc.count}
                  </span>
                );
              })}
            </div>
            <p className="line-clamp-2 text-[10.5px] leading-snug text-[var(--hud-text)]">
              {isBn
                ? hoveredCluster.cluster.latestStep.headlineBn
                : hoveredCluster.cluster.latestStep.headlineEn}
            </p>
            <p className="mt-1 text-[9.5px] font-bold" style={{ color: accentGlow }}>
              {hoveredCluster.cluster.isSingle
                ? isBn
                  ? 'বিস্তারিত দেখতে ক্লিক করুন'
                  : 'Click to expand evidence'
                : hoveredCluster.cluster.isInseparable
                  ? isBn
                    ? 'টাইমলাইন ফিল্টার করতে ক্লিক করুন'
                    : 'Click to filter timeline'
                  : isBn
                    ? 'জুম করে ভাগ করতে ক্লিক করুন'
                    : 'Click to zoom in & split'}
            </p>
          </div>,
          document.body
        )}
    </div>
  );
}
