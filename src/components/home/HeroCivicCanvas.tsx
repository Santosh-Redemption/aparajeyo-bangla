'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { HeroFeaturedSignal, HeroSignalId, Language } from '@/types';
import { cn } from '@/lib/utils';
import type { ProcessedDistrict } from './heroGeo';
import { createRenderLoop } from './renderLoop';

interface HeroCivicCanvasProps {
  districts: ProcessedDistrict[];
  signals: HeroFeaturedSignal[];
  activeSignalId: HeroSignalId;
  isDark: boolean;
  language: Language;
  pinElementsRef: React.MutableRefObject<
    Partial<Record<HeroSignalId, HTMLButtonElement | null>>
  >;
  onSelectSignal: (id: HeroSignalId) => void;
  onInspectDistrict: (districtCode: string) => void;
}

interface DistrictRuntime {
  code: string;
  name: string;
  nameBn: string;
  division: string;
  centroid2D: [number, number];
  group: THREE.Group;
  topMat: THREE.MeshPhysicalMaterial;
  seamMat: THREE.MeshStandardMaterial;
  startPos: THREE.Vector3;
  ctrlPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  startRot: THREE.Euler;
  delay: number;
  duration: number;
  divPhase: number;
  currentLift: number;
}

interface HoveredTooltip {
  code: string;
  nameEn: string;
  nameBn: string;
  division: string;
  x: number;
  y: number;
}

const MAX_PIXEL_RATIO = 1.5;
/** Full frame rate windows: the assembly intro, and settling after a change or a pointer move. */
const INTRO_MS = 4000;
const SETTLE_MS = 1500;
/** Idle breathing and halo drift are slow enough to draw at half rate. */
const AMBIENT_INTERVAL_MS = 1000 / 30;

function seeded01(index: number, salt: number): number {
  const x = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function quinticOut(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 5);
}

function divisionPhase(division: string): number {
  let hash = 0;
  for (let i = 0; i < division.length; i++) {
    hash = (hash * 31 + division.charCodeAt(i)) % 360;
  }
  return (hash * Math.PI) / 180;
}

function ringSignedArea(pts: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area * 0.5;
}

export default function HeroCivicCanvas({
  districts,
  signals,
  activeSignalId,
  isDark,
  language,
  pinElementsRef,
  onSelectSignal,
  onInspectDistrict,
}: HeroCivicCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const hoverTooltipRef = useRef<HTMLDivElement>(null);
  const hoverPosRef = useRef({ x: 0, y: 0 });
  const [hovered, setHovered] = useState<HoveredTooltip | null>(null);

  const latestRef = useRef({
    signals,
    activeSignalId,
    isDark,
    onSelectSignal,
    onInspectDistrict,
  });

  const startTimeRef = useRef<number>(0);
  const hoveredCodeRef = useRef<string | null>(null);
  const wakeRef = useRef<(durationMs: number) => void>(() => {});

  useEffect(() => {
    latestRef.current = {
      signals,
      activeSignalId,
      isDark,
      onSelectSignal,
      onInspectDistrict,
    };
    wakeRef.current(SETTLE_MS);
  }, [signals, activeSignalId, isDark, onSelectSignal, onInspectDistrict]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || districts.length === 0) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;

    // 1. WebGLRenderer setup
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Refreshed only on active frames: idle breathing is too small to move a shadow visibly.
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // 2. Scene & Camera
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.up.set(0, 1, 0);

    // Pivot group for assembled map + parallax tilt
    const mapPivot = new THREE.Group();
    scene.add(mapPivot);

    // 3. Studio Lighting Rig & Shadow Catcher Floor
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xd8e6df, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.45);
    keyLight.position.set(-5.8, 7.6, 9.2);
    keyLight.castShadow = true;
    const shadowSize = typeof window !== 'undefined' && window.innerWidth < 768 ? 1024 : 2048;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.radius = 4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.camera.left = -4.6;
    keyLight.shadow.camera.right = 4.6;
    keyLight.shadow.camera.top = 4.6;
    keyLight.shadow.camera.bottom = -4.6;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x10b981, 0.45);
    rimLight.position.set(6.0, -5.8, 3.6);
    scene.add(rimLight);

    const floorGeo = new THREE.PlaneGeometry(24, 24);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.12 });
    const shadowFloor = new THREE.Mesh(floorGeo, floorMat);
    shadowFloor.position.set(0, 0, -0.32);
    shadowFloor.receiveShadow = true;
    mapPivot.add(shadowFloor);

    // 4. Radiating 36 Cartographic Ticks & Halo Ring (Post-Assembly)
    const haloGroup = new THREE.Group();
    haloGroup.position.set(0, 0, -0.05);
    mapPivot.add(haloGroup);

    const tickPositions: number[] = [];
    const tickCount = 36;
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2;
      const rIn = i % 3 === 0 ? 3.36 : 3.44;
      const rOut = i % 3 === 0 ? 3.74 : 3.64;
      tickPositions.push(
        Math.cos(a) * rIn,
        Math.sin(a) * rIn,
        0,
        Math.cos(a) * rOut,
        Math.sin(a) * rOut,
        0
      );
    }
    const ticksGeo = new THREE.BufferGeometry();
    ticksGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPositions, 3));
    const ticksMat = new THREE.LineBasicMaterial({
      color: 0x005a43,
      transparent: true,
      opacity: 0,
    });
    const ticksLines = new THREE.LineSegments(ticksGeo, ticksMat);
    haloGroup.add(ticksLines);

    const ringPts: number[] = [];
    const ringSegs = 96;
    for (let i = 0; i < ringSegs; i++) {
      const a = (i / ringSegs) * Math.PI * 2;
      ringPts.push(Math.cos(a) * 3.36, Math.sin(a) * 3.36, 0);
    }
    const haloRingGeo = new THREE.BufferGeometry();
    haloRingGeo.setAttribute('position', new THREE.Float32BufferAttribute(ringPts, 3));
    const haloRingMat = new THREE.LineBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0,
    });
    const haloRing = new THREE.LineLoop(haloRingGeo, haloRingMat);
    haloGroup.add(haloRing);

    // 5. Extrude all 64 District Slabs
    const districtMeshes: THREE.Mesh[] = [];
    const runtimes: DistrictRuntime[] = [];
    const runtimeByCode = new Map<string, DistrictRuntime>();
    const geometriesToDispose: THREE.BufferGeometry[] = [floorGeo, ticksGeo, haloRingGeo];
    const materialsToDispose: THREE.Material[] = [floorMat, ticksMat, haloRingMat];

    const extrudeSettings: THREE.ExtrudeGeometryOptions = {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.018,
      bevelSegments: 2,
    };

    const dhakaRef = districts.find((d) => d.code === 'dhaka');
    const dhakaX = dhakaRef ? dhakaRef.centroid2D[0] : 0;
    const dhakaY = dhakaRef ? dhakaRef.centroid2D[1] : 0;

    const initialDark = latestRef.current.isDark;

    districts.forEach((district, idx) => {
      const [cx, cy] = district.centroid2D;
      const group = new THREE.Group();
      group.userData = {
        bbsCode: district.bbsCode,
        districtCode: district.code,
        districtName: district.name,
        districtNameBn: district.nameBn,
        division: district.division,
        centroid2D: district.centroid2D,
      };

      const topMat = new THREE.MeshPhysicalMaterial({
        color: initialDark ? 0x1e2422 : 0xedf5f1,
        roughness: initialDark ? 0.48 : 0.42,
        metalness: initialDark ? 0.08 : 0.04,
        clearcoat: initialDark ? 0.18 : 0.15,
        clearcoatRoughness: 0.35,
      });

      const seamMat = new THREE.MeshStandardMaterial({
        color: initialDark ? 0x111614 : 0xd4e4dc,
        roughness: 0.58,
        metalness: 0.05,
      });

      materialsToDispose.push(topMat, seamMat);

      let hasMesh = false;
      for (const poly of district.worldPolygons) {
        // Scale slightly around local centroid (0.978) for crisp architectural seams
        const localPts: [number, number][] = poly.map(([px, py]) => [
          (px - cx) * 0.978,
          (py - cy) * 0.978,
        ]);

        if (localPts.length < 3 || Math.abs(ringSignedArea(localPts)) < 1e-6) {
          continue;
        }

        try {
          const shape = new THREE.Shape();
          shape.moveTo(localPts[0][0], localPts[0][1]);
          for (let i = 1; i < localPts.length; i++) {
            shape.lineTo(localPts[i][0], localPts[i][1]);
          }
          shape.closePath();

          const geom = new THREE.ExtrudeGeometry(shape, extrudeSettings);
          geometriesToDispose.push(geom);

          const mesh = new THREE.Mesh(geom, [topMat, seamMat]);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData = {
            bbsCode: district.bbsCode,
            districtCode: district.code,
            districtName: district.name,
            districtNameBn: district.nameBn,
            division: district.division,
            centroid2D: district.centroid2D,
          };

          group.add(mesh);
          districtMeshes.push(mesh);
          hasMesh = true;
        } catch {
          // Skip malformed degenerate polygons defensively
        }
      }

      if (!hasMesh) return;

      mapPivot.add(group);

      // Deterministic 360° scatter origin & curved trajectory control point
      const distFromDhaka = Math.hypot(cx - dhakaX, cy - dhakaY);
      const baseAngle =
        distFromDhaka > 0.15
          ? Math.atan2(cy - dhakaY, cx - dhakaX)
          : idx * 2.3999632;
      const angle = baseAngle + (seeded01(idx, 1) - 0.5) * 0.85;
      const scatterR = 7.5 + seeded01(idx, 2) * 6.0;
      const startX = Math.cos(angle) * scatterR;
      const startY = Math.sin(angle) * scatterR;
      const startZ = -4.5 + seeded01(idx, 3) * 10.0;

      const startPos = new THREE.Vector3(startX, startY, startZ);
      const targetPos = new THREE.Vector3(cx, cy, 0);

      // Perpendicular swirl control point for organic curved trajectory
      const dirX = cx - startX;
      const dirY = cy - startY;
      const tangSign = idx % 2 === 0 ? 1 : -1;
      const swirlAmp = 0.24 + seeded01(idx, 4) * 0.16;
      const ctrlPos = new THREE.Vector3(
        (startX + cx) * 0.5 - dirY * swirlAmp * tangSign,
        (startY + cy) * 0.5 + dirX * swirlAmp * tangSign,
        startZ * 0.45 + 1.15
      );

      const startRot = new THREE.Euler(
        (seeded01(idx, 5) - 0.5) * 2.8,
        (seeded01(idx, 6) - 0.5) * 2.8,
        (seeded01(idx, 7) - 0.5) * 2.8
      );

      // Stagger radial lock-in (0.15s -> 2.65s total assembly window)
      const normDist = Math.min(1, distFromDhaka / 3.4);
      const delay = 0.15 + normDist * 0.82 + seeded01(idx, 8) * 0.13;
      const duration = 1.55;

      const runtime: DistrictRuntime = {
        code: district.code,
        name: district.name,
        nameBn: district.nameBn,
        division: district.division,
        centroid2D: district.centroid2D,
        group,
        topMat,
        seamMat,
        startPos,
        ctrlPos,
        targetPos,
        startRot,
        delay,
        duration,
        divPhase: divisionPhase(district.division),
        currentLift: 0,
      };

      runtimes.push(runtime);
      runtimeByCode.set(district.code, runtime);
    });

    // 6. Raycaster & Pointer Parallax State
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2(-99, -99);
    const targetMouse = { x: 0, y: 0, active: false };
    const smoothMouse = { x: 0, y: 0 };
    const pointerDownPos = { x: 0, y: 0 };
    const pointerScreen = { x: 0, y: 0 };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      pointerScreen.x = lx;
      pointerScreen.y = ly;

      pointerNdc.x = (lx / rect.width) * 2 - 1;
      pointerNdc.y = -(ly / rect.height) * 2 + 1;
      targetMouse.x = pointerNdc.x;
      targetMouse.y = pointerNdc.y;
      targetMouse.active = true;
      wakeRef.current(SETTLE_MS);
    };

    const handlePointerLeave = () => {
      targetMouse.x = 0;
      targetMouse.y = 0;
      targetMouse.active = false;
      pointerNdc.set(-99, -99);
      wakeRef.current(SETTLE_MS);
      if (hoveredCodeRef.current !== null) {
        hoveredCodeRef.current = null;
        setHovered(null);
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos.x = e.clientX;
      pointerDownPos.y = e.clientY;
    };

    const handleClick = (e: MouseEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) {
        return;
      }
      const code = hoveredCodeRef.current;
      if (!code) return;

      const {
        signals: currentSignals,
        onSelectSignal: selectFn,
        onInspectDistrict: inspectFn,
      } = latestRef.current;

      const featured = currentSignals.find((s) => s.districtCode === code);
      if (featured) {
        selectFn(featured.id);
      } else {
        inspectFn(code);
      }
    };

    container.addEventListener('pointermove', handlePointerMove, { passive: true });
    container.addEventListener('pointerleave', handlePointerLeave);
    container.addEventListener('pointerdown', handlePointerDown, { passive: true });
    container.addEventListener('click', handleClick);

    // 7. ResizeObserver
    let viewW = width;
    let viewH = height;
    const handleResize = () => {
      viewW = container.clientWidth || 1;
      viewH = container.clientHeight || 1;
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
      renderer.setSize(viewW, viewH);
      wakeRef.current(SETTLE_MS);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    // 8. Reusable Scratch Colors & Vectors (Zero GC churn in 60–120fps loop)
    const tmpColorTarget = new THREE.Color();
    const tmpSeamTarget = new THREE.Color();
    const tmpEmissiveTarget = new THREE.Color();
    const tmpVec3 = new THREE.Vector3();
    const lightBaseColor = new THREE.Color(0xedf5f1);
    const darkBaseColor = new THREE.Color(0x1e2422);
    const lightSeamColor = new THREE.Color(0xd4e4dc);
    const darkSeamColor = new THREE.Color(0x111614);
    const emeraldColor = new THREE.Color(0x10b981);
    const crimsonColor = new THREE.Color(0xdc2626);
    const hoverLightColor = new THREE.Color(0xbce8d5);
    const hoverDarkColor = new THREE.Color(0x164e3d);
    const blackColor = new THREE.Color(0x000000);
    const lookTarget = new THREE.Vector3();

    startTimeRef.current = performance.now();
    // Under reduced motion there is one frame per change, so easing jumps straight to its target.
    const ease = (factor: number) => (reducedMotion ? 1 : factor);

    const drawFrame = (now: number, active: boolean) => {
      const elapsed = reducedMotion ? 10 : Math.max(0, (now - startTimeRef.current) / 1000);

      const {
        signals: currentSignals,
        activeSignalId: currentActiveId,
        isDark: dark,
      } = latestRef.current;

      // Update lighting mood smoothly for light vs dark theme
      hemiLight.groundColor.setHex(dark ? 0x162420 : 0xd8e6df);
      hemiLight.intensity = dark ? 0.92 : 1.15;
      floorMat.opacity = dark ? 0.24 : 0.12;

      // Camera Pullback & Tilt Settlement (0.0s -> 2.8s)
      const camProgress = quinticOut(Math.min(1, elapsed / 2.8));
      const isDesktop = viewW >= 1024;
      const baseTargetX = isDesktop ? -0.35 : 0;

      const activeRuntime = runtimeByCode.get(currentActiveId);
      const focusShiftX = activeRuntime ? activeRuntime.centroid2D[0] * 0.12 : 0;
      const focusShiftY = activeRuntime ? activeRuntime.centroid2D[1] * 0.08 : 0;

      const camStartY = -5.6;
      const camStartZ = 7.6;
      const camEndY = isDesktop ? -3.05 : -2.6;
      const camEndZ = isDesktop ? 9.55 : 10.8;

      camera.position.set(
        THREE.MathUtils.lerp(0.3, -0.15 + focusShiftX, camProgress),
        THREE.MathUtils.lerp(camStartY, camEndY + focusShiftY, camProgress),
        THREE.MathUtils.lerp(camStartZ, camEndZ, camProgress)
      );
      lookTarget.set(baseTargetX + focusShiftX * 0.4, focusShiftY * 0.4, 0);
      camera.lookAt(lookTarget);

      // Smooth damped pointer parallax (±5° = ±0.087 rad) + subtle active district tilt
      smoothMouse.x = reducedMotion ? 0 : smoothMouse.x + (targetMouse.x - smoothMouse.x) * 0.05;
      smoothMouse.y = reducedMotion ? 0 : smoothMouse.y + (targetMouse.y - smoothMouse.y) * 0.05;

      const activeTiltY = activeRuntime ? -activeRuntime.centroid2D[0] * 0.015 : 0;
      const activeTiltX = activeRuntime ? activeRuntime.centroid2D[1] * 0.015 : 0;

      mapPivot.rotation.y = smoothMouse.x * 0.087 + activeTiltY;
      mapPivot.rotation.x = -smoothMouse.y * 0.075 + activeTiltX;

      // Post-Assembly Radiating 36 Cartographic Ticks
      const haloAlpha = Math.max(0, Math.min(1, (elapsed - 2.1) / 0.8));
      ticksMat.color.setHex(dark ? 0x34d399 : 0x005a43);
      ticksMat.opacity = haloAlpha * (dark ? 0.38 : 0.28);
      haloRingMat.color.setHex(dark ? 0x10b981 : 0x059669);
      haloRingMat.opacity = haloAlpha * (dark ? 0.3 : 0.22);
      if (!reducedMotion) {
        haloGroup.rotation.z = elapsed * 0.015;
      }

      // Raycasting for district hover once largely assembled
      if (elapsed >= 2.1 && targetMouse.active) {
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(districtMeshes, false);
        const hitCode = hits.length > 0 ? (hits[0].object.userData.districtCode as string) : null;

        if (hitCode !== hoveredCodeRef.current) {
          hoveredCodeRef.current = hitCode;
          if (hitCode) {
            const rt = runtimeByCode.get(hitCode);
            if (rt) {
              hoverPosRef.current = { x: pointerScreen.x, y: pointerScreen.y };
              if (hoverTooltipRef.current) {
                hoverTooltipRef.current.style.transform = `translate3d(${pointerScreen.x + 14}px, ${pointerScreen.y - 18}px, 0)`;
              }
              setHovered({
                code: rt.code,
                nameEn: rt.name,
                nameBn: rt.nameBn,
                division: rt.division,
                x: pointerScreen.x,
                y: pointerScreen.y,
              });
            }
          } else {
            setHovered(null);
          }
        } else if (hitCode) {
          if (
            hoverPosRef.current.x !== pointerScreen.x ||
            hoverPosRef.current.y !== pointerScreen.y
          ) {
            hoverPosRef.current = { x: pointerScreen.x, y: pointerScreen.y };
            if (hoverTooltipRef.current) {
              hoverTooltipRef.current.style.transform = `translate3d(${pointerScreen.x + 14}px, ${pointerScreen.y - 18}px, 0)`;
            }
          }
        }
        container.style.cursor = hitCode ? 'pointer' : 'default';
      } else if (hoveredCodeRef.current !== null) {
        hoveredCodeRef.current = null;
        setHovered(null);
        container.style.cursor = 'default';
      }

      const activeSignal = currentSignals.find((s) => s.id === currentActiveId);

      // Update each of the 64 district slabs
      for (let i = 0; i < runtimes.length; i++) {
        const rt = runtimes[i];
        const rawP = (elapsed - rt.delay) / rt.duration;
        const p = Math.max(0, Math.min(1, rawP));
        const eased = quinticOut(p);

        // Quadratic Bézier curved trajectory
        const inv = 1 - eased;
        const bx =
          inv * inv * rt.startPos.x +
          2 * inv * eased * rt.ctrlPos.x +
          eased * eased * rt.targetPos.x;
        const by =
          inv * inv * rt.startPos.y +
          2 * inv * eased * rt.ctrlPos.y +
          eased * eased * rt.targetPos.y;
        const bz =
          inv * inv * rt.startPos.z +
          2 * inv * eased * rt.ctrlPos.z +
          eased * eased * rt.targetPos.z;

        const isActive = rt.code === currentActiveId;
        const isHovered = rt.code === hoveredCodeRef.current;

        const targetLift =
          p < 0.98
            ? 0
            : isActive
            ? activeSignal?.tone === 'crimson'
              ? 0.14
              : 0.12
            : isHovered
            ? 0.09
            : 0;

        rt.currentLift += (targetLift - rt.currentLift) * ease(0.12);

        const breathing =
          p >= 0.99 && !reducedMotion
            ? Math.sin(elapsed * 1.35 + rt.divPhase + rt.centroid2D[0] * 0.45) * 0.012
            : 0;

        rt.group.position.set(bx, by, bz + rt.currentLift + breathing);
        rt.group.rotation.set(
          rt.startRot.x * (1 - eased),
          rt.startRot.y * (1 - eased),
          rt.startRot.z * (1 - eased)
        );

        // Material Color & Emissive Choreography
        if (isActive) {
          const isCrit = activeSignal?.tone === 'crimson';
          tmpColorTarget.copy(isCrit ? crimsonColor : emeraldColor);
          tmpSeamTarget.copy(isCrit ? crimsonColor : emeraldColor).multiplyScalar(0.65);
          tmpEmissiveTarget.copy(isCrit ? crimsonColor : emeraldColor);
          const pulse = reducedMotion ? 0.25 : 0.22 + Math.sin(elapsed * 3.0) * 0.08;
          rt.topMat.emissive.lerp(tmpEmissiveTarget, ease(0.14));
          rt.topMat.emissiveIntensity += (pulse - rt.topMat.emissiveIntensity) * ease(0.14);
        } else if (isHovered) {
          tmpColorTarget.copy(dark ? hoverDarkColor : hoverLightColor);
          tmpSeamTarget.copy(emeraldColor).multiplyScalar(0.65);
          rt.topMat.emissive.lerp(emeraldColor, ease(0.16));
          rt.topMat.emissiveIntensity += (0.18 - rt.topMat.emissiveIntensity) * ease(0.16);
        } else {
          tmpColorTarget.copy(dark ? darkBaseColor : lightBaseColor);
          tmpSeamTarget.copy(dark ? darkSeamColor : lightSeamColor);

          // Brief subtle emerald rim-flash as each district locks in (p > 0.85)
          const lockFlash =
            p > 0.85 && p < 1.0
              ? Math.sin(((p - 0.85) / 0.15) * Math.PI) * 0.42
              : 0;
          rt.topMat.emissive.lerp(lockFlash > 0.01 ? emeraldColor : blackColor, ease(0.2));
          rt.topMat.emissiveIntensity += (lockFlash - rt.topMat.emissiveIntensity) * ease(0.2);
        }

        rt.topMat.color.lerp(tmpColorTarget, ease(0.12));
        rt.seamMat.color.lerp(tmpSeamTarget, ease(0.12));
      }

      mapPivot.updateMatrixWorld();
      camera.updateMatrixWorld();

      // Sync floating A / B / C HTML pins directly with projected 3D centroids
      const pinFade = reducedMotion ? 1 : Math.max(0, Math.min(1, (elapsed - 2.2) / 0.45));
      for (const sig of currentSignals) {
        const pinEl = pinElementsRef.current[sig.id];
        const rt = runtimeByCode.get(sig.districtCode);
        if (!pinEl || !rt) continue;

        tmpVec3.set(
          rt.group.position.x,
          rt.group.position.y,
          rt.group.position.z + 0.18
        );
        tmpVec3.applyMatrix4(mapPivot.matrixWorld);
        tmpVec3.project(camera);

        const px = (tmpVec3.x * 0.5 + 0.5) * viewW;
        const py = (-tmpVec3.y * 0.5 + 0.5) * viewH;

        pinEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
        pinEl.style.opacity = pinFade.toFixed(3);
        pinEl.style.pointerEvents = pinFade > 0.5 ? 'auto' : 'none';
      }

      renderer.shadowMap.needsUpdate = active;
      renderer.render(scene, camera);
    };

    // 9. Draw only while on screen in a visible tab
    const loop = createRenderLoop({
      render: drawFrame,
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (id) => cancelAnimationFrame(id),
      now: () => performance.now(),
      ambientIntervalMs: AMBIENT_INTERVAL_MS,
    });
    wakeRef.current = loop.wake;

    let inView = true;
    const syncVisibility = () => loop.setVisible(inView && !document.hidden);
    const io = new IntersectionObserver((entries) => {
      inView = entries[entries.length - 1].isIntersecting;
      syncVisibility();
    });
    io.observe(container);
    document.addEventListener('visibilitychange', syncVisibility);

    const handleMotionChange = () => {
      reducedMotion = motionQuery.matches;
      loop.setReducedMotion(reducedMotion);
    };
    motionQuery.addEventListener('change', handleMotionChange);

    loop.setReducedMotion(reducedMotion);
    syncVisibility();
    loop.wake(INTRO_MS);

    return () => {
      wakeRef.current = () => {};
      loop.dispose();
      io.disconnect();
      document.removeEventListener('visibilitychange', syncVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
      ro.disconnect();
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      container.removeEventListener('pointerdown', handlePointerDown);
      container.removeEventListener('click', handleClick);

      for (const g of geometriesToDispose) g.dispose();
      for (const m of materialsToDispose) m.dispose();
      keyLight.shadow.map?.dispose();
      keyLight.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [districts, pinElementsRef]);

  return (
    <div
      ref={mountRef}
      className="absolute inset-0 z-0 overflow-hidden select-none pointer-events-auto"
    >
      {/* Subtle architectural paper radial glow */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isDark
            ? 'radial-gradient(circle at 54% 48%, rgba(16, 185, 129, 0.12) 0%, rgba(7, 17, 14, 0) 62%)'
            : 'radial-gradient(circle at 54% 48%, rgba(16, 185, 129, 0.08) 0%, rgba(246, 248, 246, 0) 64%)',
        }}
      />

      {/* Soft depth-of-field edge vignette behind left editorial lockup */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse 52% 68% at 14% 32%, rgba(7, 17, 14, 0.72) 0%, rgba(7, 17, 14, 0) 100%)'
            : 'radial-gradient(ellipse 52% 68% at 14% 32%, rgba(246, 248, 246, 0.82) 0%, rgba(246, 248, 246, 0) 100%)',
        }}
      />

      {/* Interactive Raycaster Hover Tooltip */}
      {hovered && (
        <div
          ref={hoverTooltipRef}
          style={{
            transform: `translate3d(${hovered.x + 14}px, ${hovered.y - 18}px, 0)`,
          }}
          className="hidden lg:flex items-center gap-2 pointer-events-none absolute top-0 left-0 z-30 px-2.5 py-1 rounded-full bg-neutral-950/90 dark:bg-white/95 text-white dark:text-neutral-950 shadow-md backdrop-blur-xs text-[11px] font-medium whitespace-nowrap"
        >
          <span className={cn(language === 'bn' && 'font-bangla')}>
            {language === 'bn' ? hovered.nameBn : hovered.nameEn}
          </span>
          <span className="telemetry-mono text-[9.5px] opacity-65 uppercase">
            {hovered.division}
          </span>
        </div>
      )}
    </div>
  );
}
