'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

interface ProjectedState {
  zoom: number;
  width: number;
  height: number;
  version: number;
}

function quadPoint(
  x0: number,
  y0: number,
  mx: number,
  my: number,
  x2: number,
  y2: number,
  t: number
): [number, number] {
  const it = 1 - t;
  return [
    it * it * x0 + 2 * it * t * mx + t * t * x2,
    it * it * y0 + 2 * it * t * my + t * t * y2,
  ];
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
  const [projState, setProjState] = useState<ProjectedState>({
    zoom: 6.5,
    width: 1280,
    height: 800,
    version: 0,
  });
  const [mobileTopInset, setMobileTopInset] = useState(196);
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
    (eventAutoDissolveHeatmap && projState.zoom >= HEATMAP_DISSOLVE_ZOOM);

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
      viewportWidth: projState.width,
      viewportHeight: projState.height,
    });
    if (projState.width >= 768) {
      return {
        leftInsetPx: 68,
        rightInsetPx: panelInsets.panelInsetRightPx + 12,
        topInsetPx: 72,
        bottomInsetPx: 156,
      };
    }
    return {
      leftInsetPx: 64,
      rightInsetPx: 14,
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
    projState.width,
    projState.height,
    mobileTopInset,
  ]);

  const safeBounds = useMemo(
    () => resolveCrisisSafeBounds({ width: projState.width, height: projState.height }, safeInsets),
    [projState.width, projState.height, safeInsets]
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

  // Measure mobile stepper inset via ResizeObserver without per-frame layout reads in bump()
  useEffect(() => {
    if (!isActive) return;
    let observer: ResizeObserver | null = null;
    let observedEl: HTMLElement | null = null;

    const measure = () => {
      const width = containerRef.current?.clientWidth || window.innerWidth;
      if (width >= 768) return;
      const stepperEl = document.querySelector<HTMLElement>('[data-hud-zone="event-stepper"]');
      if (stepperEl && stepperEl !== observedEl && typeof ResizeObserver !== 'undefined') {
        observer?.disconnect();
        observer = new ResizeObserver(measure);
        observer.observe(stepperEl);
        observedEl = stepperEl;
      }
      const nextInset = stepperEl
        ? Math.max(124, Math.ceil(stepperEl.getBoundingClientRect().bottom) + 12)
        : 196;
      setMobileTopInset((prev) => (prev === nextInset ? prev : nextInset));
    };

    measure();
    const settleTimer = window.setTimeout(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(settleTimer);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [isActive, containerRef]);

  // Keep projected viewport synced with MapLibre move/zoom/resize (throttled via rAF)
  useEffect(() => {
    if (!map || !isActive) return;
    let rafId: number | null = null;
    const bump = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const el = containerRef.current;
        const width = el?.clientWidth || window.innerWidth;
        const height = el?.clientHeight || window.innerHeight;
        setProjState((prev) => ({
          zoom: map.getZoom(),
          width,
          height,
          version: prev.version + 1,
        }));
      });
    };
    const clearHover = () => {
      setHoveredCluster(null);
      setHoveredDistrictSlug(null);
    };
    bump();
    map.on('move', bump);
    map.on('zoom', bump);
    map.on('resize', bump);
    map.on('movestart', clearHover);
    map.on('zoomstart', clearHover);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      map.off('move', bump);
      map.off('zoom', bump);
      map.off('resize', bump);
      map.off('movestart', clearHover);
      map.off('zoomstart', clearHover);
    };
  }, [map, isActive, containerRef, setHoveredDistrictSlug]);

  // Clear stuck hover state when editorial pills hide or overlay unmounts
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

  // Scoped keyboard shortcut when a crisis event is active
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.matches('input, textarea, select') || target.isContentEditable)) {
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
    const glowZero = isTrending
      ? 'rgba(56,189,248,0)'
      : isLight
        ? 'rgba(234,88,12,0)'
        : 'rgba(251,191,36,0)';

    const draw = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dt = Math.max(0, Math.min(80, now - lastNow));
      lastNow = now;
      simTime += dt / 1000;

      const w = containerRef.current?.clientWidth || window.innerWidth;
      const h = containerRef.current?.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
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
              const [ax, ay] = quadPoint(p0.x, p0.y, mx, my, p2.x, p2.y, tA);
              const [bx, by] = quadPoint(p0.x, p0.y, mx, my, p2.x, p2.y, tB);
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

            const [hx, hy] = quadPoint(p0.x, p0.y, mx, my, p2.x, p2.y, rawT);
            const hr = 6 + cor.weight * 4.5;
            const grad = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
            if (isLight) {
              grad.addColorStop(0, cometCore);
              grad.addColorStop(0.45, cometTail);
              grad.addColorStop(1, glowZero);
            } else {
              grad.addColorStop(0, 'rgba(255,255,255,1)');
              grad.addColorStop(0.4, cometTail);
              grad.addColorStop(1, glowZero);
            }
            ctx.globalAlpha = alpha;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(hx, hy, hr, 0, Math.PI * 2);
            ctx.fill();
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

      if (!reducedMotion && document.visibilityState !== 'hidden') {
        rafId = window.requestAnimationFrame(draw);
      } else {
        rafId = 0;
      }
    };

    if (reducedMotion) {
      const scheduleDraw = () => {
        if (rafId) return;
        rafId = window.requestAnimationFrame((t) => {
          rafId = 0;
          draw(t);
        });
      };
      redrawCanvasRef.current = scheduleDraw;
      draw(performance.now());
      map.on('move', scheduleDraw);
      map.on('zoom', scheduleDraw);
      map.on('resize', scheduleDraw);
      return () => {
        redrawCanvasRef.current = null;
        if (rafId) window.cancelAnimationFrame(rafId);
        map.off('move', scheduleDraw);
        map.off('zoom', scheduleDraw);
        map.off('resize', scheduleDraw);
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
        rafId = window.requestAnimationFrame(draw);
      }
    };

    redrawCanvasRef.current = null;
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (document.visibilityState !== 'hidden') {
      rafId = window.requestAnimationFrame(draw);
    }
    return () => {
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

  const layoutData = useMemo(() => {
    if (!map || !isActive || !showEditorialPills) {
      return { clusters: [] as CrisisClusterNode[], boxMap: new Map(), boxes: [] };
    }
    const { clusters } = computeZeroOverlapClusters(
      localizedSteps,
      (lng, lat) => {
        const pt = map.project([lng, lat]);
        return [pt.x, pt.y];
      },
      projState.zoom,
      allDaysOrder
    );
    const { boxMap, boxes } = layoutEditorialCapsules(
      clusters,
      { width: projState.width, height: projState.height },
      language,
      safeInsets
    );
    return { clusters, boxMap, boxes };
  }, [map, isActive, showEditorialPills, localizedSteps, projState, allDaysOrder, language, safeInsets]);

  const layoutMilestones = useMemo(() => {
    if (!map || !isActive || showEditorialPills || !eventShowMilestones) return [];
    return layoutCrisisMilestones(
      milestones,
      (lng, lat) => {
        const pt = map.project([lng, lat]);
        return [pt.x, pt.y];
      },
      { width: projState.width, height: projState.height },
      language,
      safeInsets
    );
  }, [map, isActive, showEditorialPills, eventShowMilestones, milestones, projState, language, safeInsets]);

  const handleClusterClick = useCallback(
    (c: CrisisClusterNode) => {
      setHoveredCluster(null);
      setHoveredDistrictSlug(null);
      if (c.isSingle) {
        selectEventStep(c.clusterIds[0]);
        flyToCoords([c.lng, c.lat], Math.max(projState.zoom, 10.5));
        return;
      }
      setEventLocationFilter({
        labelEn: `${c.labelEn} · ${c.count}`,
        labelBn: `${c.labelBn} · ${formatNumber(c.count, 'bn')}`,
        clusterIds: c.clusterIds,
        districtSlug: c.districtSlug,
      });
      if (!c.isInseparable) {
        flyToCoords([c.lng, c.lat], Math.min(11.6, projState.zoom + 1.5));
      }
    },
    [selectEventStep, setEventLocationFilter, setHoveredDistrictSlug, flyToCoords, projState.zoom]
  );

  const handleMilestoneClick = useCallback(
    (m: CrisisMilestone) => {
      if (m.clusterId) {
        selectEventStep(m.clusterId);
        flyToCoords([m.lng, m.lat], Math.max(projState.zoom, 9.6));
      } else if (m.districtSlug) {
        const matchingIds = localizedSteps
          .filter((s) => s.districtSlug === m.districtSlug)
          .map((s) => s.clusterId);
        setEventLocationFilter({
          labelEn: `${m.districtNameEn ?? m.titleEn} · ${matchingIds.length}`,
          labelBn: `${m.districtNameBn ?? m.titleBn} · ${formatNumber(matchingIds.length, 'bn')}`,
          clusterIds: matchingIds,
          districtSlug: m.districtSlug,
        });
        flyToCoords([m.lng, m.lat], Math.max(9.5, HEATMAP_DISSOLVE_ZOOM + 0.5));
      }
    },
    [localizedSteps, selectEventStep, setEventLocationFilter, flyToCoords, projState.zoom]
  );

  if (!isActive || !map) return null;

  return (
    <div className="crisis-overlay-root" data-testid="crisis-map-overlay">
      <canvas ref={canvasRef} className="crisis-fx-canvas" />

      <svg className="crisis-leader-svg" aria-hidden="true">
        {showEditorialPills &&
          layoutData.boxes.map((b) => {
            if (Math.hypot(b.x - b.ox, b.y - b.oy) <= 8) return null;
            return (
              <g key={`leader-${b.key}`}>
                <line
                  x1={b.ox}
                  y1={b.oy}
                  x2={b.x}
                  y2={b.y}
                  stroke={accentGlow}
                  strokeWidth={1.1}
                  strokeOpacity={0.72}
                />
                <circle cx={b.ox} cy={b.oy} r={3.2} fill={accentGlow} />
              </g>
            );
          })}

        {!showEditorialPills &&
          eventShowMilestones &&
          layoutMilestones.map((lm) => (
            <g key={`ms-line-${lm.id}`}>
              <line
                x1={lm.ax}
                y1={lm.ay}
                x2={lm.x}
                y2={lm.y}
                stroke={lm.milestone.color}
                strokeWidth={1.4}
                strokeDasharray="3 3"
              />
              <circle
                cx={lm.ax}
                cy={lm.ay}
                r={4.8}
                fill={lm.milestone.color}
                stroke={isLight ? '#ffffff' : '#0f172a'}
                strokeWidth={2}
              />
            </g>
          ))}
      </svg>

      {/* Editorial Glass Capsules + Quiet Badges/Pips */}
      {showEditorialPills &&
        layoutData.clusters.map((c) => {
          const hasLatest = targetStepId !== null && c.clusterIds.includes(targetStepId);
          const isDimmed =
            Boolean(hoveredDistrictSlug) &&
            c.districtSlug !== hoveredDistrictSlug &&
            hoveredCluster?.cluster.key !== c.key;
          const isSyncHover =
            Boolean(hoveredDistrictSlug) && c.districtSlug === hoveredDistrictSlug;
          const box = layoutData.boxMap.get(c.key);
          const label = isBn ? c.labelBn : c.labelEn;

          if (box) {
            const maxBin = Math.max(1, ...c.dayBins);
            return (
              <button
                key={c.key}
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
                  left: `${box.x}px`,
                  top: `${box.y}px`,
                  zIndex: (hasLatest ? 24 : 14) + Math.min(8, Math.round(c.count / 35)),
                }}
                onMouseEnter={() => {
                  setHoveredDistrictSlug(c.districtSlug);
                  setHoveredCluster({
                    cluster: c,
                    anchorX: box.x,
                    anchorY: box.y,
                    halfW: box.w / 2,
                    halfH: box.h / 2,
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

          if (
            c.x < safeBounds.minLeft - 6 ||
            c.x > safeBounds.maxRight + 6 ||
            c.y < safeBounds.minTop - 6 ||
            c.y > safeBounds.maxBottom + 6
          ) {
            return null;
          }

          const size = c.isSingle ? 14 : 22;
          return (
            <button
              key={c.key}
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
                left: `${c.x}px`,
                top: `${c.y}px`,
                width: `${size}px`,
                height: `${size}px`,
                zIndex: hasLatest ? 24 : 11,
                background: c.isSingle
                  ? `radial-gradient(circle at 35% 32%, #ffffff 0%, ${accentGlow} 44%, ${accentSolid} 100%)`
                  : accentSolid,
              }}
              aria-label={
                c.isSingle ? label : `${label} (${c.count})`
              }
              onMouseEnter={() => {
                setHoveredDistrictSlug(c.districtSlug);
                setHoveredCluster({
                  cluster: c,
                  anchorX: c.x,
                  anchorY: c.y,
                  halfW: size / 2,
                  halfH: size / 2,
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
        layoutMilestones.map((lm) => {
          const m = lm.milestone;
          return (
            <button
              key={lm.id}
              type="button"
              data-testid={`crisis-milestone-${lm.id}`}
              className="crisis-milestone-card"
              style={{ left: `${lm.x}px`, top: `${lm.y}px` }}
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
          );
        })}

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
