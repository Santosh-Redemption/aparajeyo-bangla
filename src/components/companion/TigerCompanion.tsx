'use client';

import React, { useEffect, useId, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { MorphSVGPlugin } from 'gsap/MorphSVGPlugin';
import type { Theme } from '@/types';
import type { CompanionState } from './types';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(MorphSVGPlugin, DrawSVGPlugin, useGSAP);
}

export interface TigerCompanionProps {
  state: CompanionState;
  theme: Theme;
  /** Diameter in CSS pixels (default 34). */
  size?: number;
  className?: string;
}

/**
 * Exact Ora Royal Bengal Tiger silhouette + MorphSVG target shapes in a 64x64 viewBox.
 * All shapes are single closed paths so MorphSVGPlugin interpolates seamlessly.
 */
const SHAPES = {
  tiger:
    'M 18 14 C 13 10, 8 15, 11 23 C 8 28, 8 36, 10 42 C 12 52, 22 57, 32 57 C 42 57, 52 52, 54 42 C 56 36, 56 28, 53 23 C 56 15, 51 10, 46 14 C 42 12, 37 11.5, 32 11.5 C 27 11.5, 22 12, 18 14 Z',
  egg:
    'M 32 9 C 43 9, 49 20, 49 34 C 49 48, 42 55, 32 55 C 22 55, 15 48, 15 34 C 15 20, 21 9, 32 9 Z',
  hexagon:
    'M 32 10 L 50 20 C 52 21, 53 23, 53 25 L 53 41 C 53 43, 52 45, 50 46 L 32 56 L 14 46 C 12 45, 11 43, 11 41 L 11 25 C 11 23, 12 21, 14 20 Z',
  triangle:
    'M 32 10 C 34 10, 36 11, 37 13 L 53 45 C 55 49, 52 53, 47 53 L 17 53 C 12 53, 9 49, 11 45 L 27 13 C 28 11, 30 10, 32 10 Z',
  exclamation:
    'M 27.2 14 C 27.2 10.8, 36.8 10.8, 36.8 14 L 35.1 38.5 C 35 40.6, 29 40.6, 28.9 38.5 Z',
  brush:
    'M 42 11 C 45 11, 47 13, 46 16 L 31 49 C 30 51, 27 52, 24 51 C 21 50, 20 47, 21 44 L 36 13 C 37 11, 39 11, 42 11 Z',
  dot:
    'M 32 23.5 C 36.7 23.5, 40.5 27.3, 40.5 32 C 40.5 36.7, 36.7 40.5, 32 40.5 C 27.3 40.5, 23.5 36.7, 23.5 32 C 23.5 27.3, 27.3 23.5, 32 23.5 Z',
  loadingCenter:
    'M 32 26.2 C 35.2 26.2, 37.8 28.8, 37.8 32 C 37.8 35.2, 35.2 37.8, 32 37.8 C 28.8 37.8, 26.2 35.2, 26.2 32 C 26.2 28.8, 28.8 26.2, 32 26.2 Z',
} as const;

export const ROYAL_BENGAL_PALETTE = {
  coatLight: '#DF6B0E',
  coatDark: '#F08218',
  stripe: '#1A1008',
  eyeFill: '#FFFBEB',
  eyeStroke: '#1A1008',
  criticalLight: '#B91C1C',
  criticalDark: '#F87171',
} as const;

const ORBIT_RIBBONS = [
  {
    id: 'amber',
    color: '#F59E0B',
    backD: 'M 4 36 C 6 16, 22 5, 40 7',
    frontD: 'M 40 7 C 56 9, 62 24, 58 40 C 54 53, 36 59, 18 54',
  },
  {
    id: 'flame',
    color: '#EA580C',
    backD: 'M 60 28 C 58 48, 42 59, 24 57',
    frontD: 'M 24 57 C 8 55, 2 40, 6 24 C 10 11, 28 5, 46 10',
  },
  {
    id: 'ivory',
    color: '#FBBF24',
    backD: 'M 14 10 C 30 2, 50 8, 57 24',
    frontD: 'M 57 24 C 62 38, 52 54, 34 58 C 18 61, 5 50, 5 34',
  },
  {
    id: 'tawny',
    color: '#C2410C',
    backD: 'M 50 54 C 34 62, 14 56, 7 40',
    frontD: 'M 7 40 C 2 26, 12 10, 30 6 C 46 3, 59 14, 59 30',
  },
] as const;

const CELEBRATE_RAYS = [
  'M 32 5 L 32 -4',
  'M 52 14 L 59 7',
  'M 57 34 L 65 36',
  'M 12 14 L 5 7',
  'M 7 34 L -1 36',
  'M 45 7 L 49 0',
] as const;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * "Ora" ("অরা") — Studio-grade GSAP (`MorphSVGPlugin` + `DrawSVGPlugin` + Gooey filter)
 * Royal Bengal Tiger animated SVG companion.
 */
export function TigerCompanion({
  state,
  theme,
  size = 34,
  className,
}: TigerCompanionProps) {
  const containerRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, '');
  const gooFilterId = `ora-goo-${uid}`;

  const isDark = theme === 'dark';
  const bodyColor = isDark ? ROYAL_BENGAL_PALETTE.coatDark : ROYAL_BENGAL_PALETTE.coatLight;
  const stripeColor = ROYAL_BENGAL_PALETTE.stripe;
  const eyeFillColor = ROYAL_BENGAL_PALETTE.eyeFill;
  const eyeStrokeColor = ROYAL_BENGAL_PALETTE.eyeStroke;
  const notifyRingColor = isDark ? '#0f172a' : '#ffffff';
  const criticalColor = isDark
    ? ROYAL_BENGAL_PALETTE.criticalDark
    : ROYAL_BENGAL_PALETTE.criticalLight;
  const targetBodyColor = state === 'critical' ? criticalColor : bodyColor;

  // Store quickTo setters for zero-overhead pointer tracking with 3D perspective foreshortening
  const quickRef = useRef<{
    eyesX: gsap.QuickToFunc;
    eyesY: gsap.QuickToFunc;
    stripesX: gsap.QuickToFunc;
    stripesY: gsap.QuickToFunc;
    leftScaleX: gsap.QuickToFunc;
    rightScaleX: gsap.QuickToFunc;
  } | null>(null);

  useEffect(() => {
    const svg = containerRef.current;
    if (!svg) return;

    const eyesEl = svg.querySelector('#ora-eyes');
    const stripesEl = svg.querySelector('#ora-stripes');
    const leftEyeEl = svg.querySelector('#ora-eye-left');
    const rightEyeEl = svg.querySelector('#ora-eye-right');
    if (!eyesEl || !stripesEl || !leftEyeEl || !rightEyeEl) return;

    quickRef.current = {
      eyesX: gsap.quickTo(eyesEl, 'x', { duration: 0.28, ease: 'power3.out' }),
      eyesY: gsap.quickTo(eyesEl, 'y', { duration: 0.28, ease: 'power3.out' }),
      stripesX: gsap.quickTo(stripesEl, 'x', { duration: 0.34, ease: 'power3.out' }),
      stripesY: gsap.quickTo(stripesEl, 'y', { duration: 0.34, ease: 'power3.out' }),
      leftScaleX: gsap.quickTo(leftEyeEl, 'scaleX', { duration: 0.24, ease: 'power2.out' }),
      rightScaleX: gsap.quickTo(rightEyeEl, 'scaleX', { duration: 0.24, ease: 'power2.out' }),
    };

    const resetGaze = () => {
      const q = quickRef.current;
      if (!q) return;
      q.eyesX(0);
      q.eyesY(0);
      q.stripesX(0);
      q.stripesY(0);
      q.leftScaleX(1);
      q.rightScaleX(1);
    };

    if (
      prefersReducedMotion() ||
      (state !== 'idle' &&
        state !== 'notify' &&
        state !== 'processing' &&
        state !== 'guide' &&
        state !== 'celebrate')
    ) {
      resetGaze();
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const q = quickRef.current;
      const el = containerRef.current;
      if (!q || !el) return;

      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const norm = Math.min(1, dist / 200);
      const nx = (dx / dist) * norm;
      const ny = (dy / dist) * norm;

      q.eyesX(nx * 3.8);
      q.eyesY(ny * 2.5);
      q.stripesX(nx * 1.4);
      q.stripesY(ny * 0.9);

      // Perspective foreshortening on the eye closer to the silhouette edge
      const notifyBase = state === 'notify' ? 1.24 : 1;
      const leftForeshorten = nx < 0 ? 1 - Math.abs(nx) * 0.18 : 1;
      const rightForeshorten = nx > 0 ? 1 - Math.abs(nx) * 0.18 : 1;
      q.leftScaleX(notifyBase * leftForeshorten);
      q.rightScaleX(notifyBase * rightForeshorten);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [state]);

  useGSAP(
    () => {
      const reduced = prefersReducedMotion();
      const dur = reduced ? 0.01 : 0.42;

      const body = '#ora-body';
      const stage = '#ora-rig';
      const gooStage = '#ora-goo-stage';
      const face = '#ora-face';
      const leftEye = '#ora-eye-left';
      const rightEye = '#ora-eye-right';
      const satLeft = '#ora-sat-left';
      const satRight = '#ora-sat-right';
      const satBottom = '#ora-sat-bottom';
      const notifyDot = '#ora-notify-dot';
      const writingNibTip = '#ora-brush-tip';
      const ribbonPaths = '.ora-ribbon-path';
      const celebrateRays = '.ora-celebrate-ray';

      // Kill previous state timelines cleanly inside scope
      gsap.killTweensOf([
        body,
        stage,
        gooStage,
        face,
        leftEye,
        rightEye,
        satLeft,
        satRight,
        satBottom,
        notifyDot,
        writingNibTip,
        ribbonPaths,
        celebrateRays,
      ]);

      // Reset shared baseline attributes
      gsap.set([stage, body, face, leftEye, rightEye], {
        transformOrigin: '50% 50%',
      });
      gsap.set(gooStage, {
        attr: {
          filter:
            state === 'loading' || state === 'critical'
              ? `url(#${gooFilterId})`
              : 'none',
        },
      });

      const showFace =
        state === 'idle' ||
        state === 'notify' ||
        state === 'processing' ||
        state === 'guide' ||
        state === 'celebrate';

      // Fade/scale face details cleanly
      gsap.to(face, {
        opacity: showFace ? 1 : 0,
        scale: showFace ? 1 : 0.65,
        duration: reduced ? 0.01 : 0.24,
        ease: 'power2.out',
      });

      // Collapse satellites unless needed by loading or critical
      if (state !== 'loading') {
        gsap.to([satLeft, satRight], {
          attr: { cx: 32, cy: 32, r: 0 },
          opacity: 0,
          duration: reduced ? 0.01 : 0.25,
          ease: 'power2.in',
        });
      }
      if (state !== 'critical') {
        gsap.to(satBottom, {
          attr: { cx: 32, cy: 34, r: 0 },
          opacity: 0,
          duration: reduced ? 0.01 : 0.22,
          ease: 'power2.in',
        });
      }
      if (state !== 'notify') {
        gsap.to(notifyDot, {
          scale: 0,
          opacity: 0,
          duration: reduced ? 0.01 : 0.2,
          ease: 'power2.in',
        });
      }
      if (state !== 'writing') {
        gsap.to(writingNibTip, {
          opacity: 0,
          scale: 0.4,
          duration: reduced ? 0.01 : 0.16,
        });
      }
      if (state !== 'processing') {
        gsap.to(ribbonPaths, {
          drawSVG: '0% 0%',
          opacity: 0,
          duration: reduced ? 0.01 : 0.24,
          ease: 'power2.out',
        });
      }
      if (state !== 'celebrate') {
        gsap.to(celebrateRays, {
          drawSVG: '0% 0%',
          opacity: 0,
          duration: reduced ? 0.01 : 0.18,
          ease: 'power2.out',
        });
      }

      // Synchronized squash-and-stretch on every state transition
      if (!reduced) {
        gsap.fromTo(
          stage,
          { scaleX: 1.12, scaleY: 0.88 },
          {
            scaleX: 1,
            scaleY: 1,
            duration: 0.48,
            ease: 'back.out(1.6)',
          }
        );
      } else {
        gsap.set(stage, { scaleX: 1, scaleY: 1, y: 0, rotation: 0 });
      }

      if (state === 'idle') {
        gsap.to(body, {
          morphSVG: SHAPES.tiger,
          fill: targetBodyColor,
          duration: dur,
          ease: 'back.out(1.6)',
        });
        gsap.to([leftEye, rightEye], {
          scaleX: 1,
          scaleY: 1,
          duration: 0.25,
          ease: 'power2.out',
        });

        if (!reduced) {
          // Subtle living idle choreography: gentle breath + occasional curious tilt + natural blink
          gsap
            .timeline({ repeat: -1 })
            .to(stage, {
              y: -3.5,
              scaleX: 1.03,
              scaleY: 0.98,
              rotation: 0,
              duration: 1.5,
              ease: 'sine.inOut',
            })
            .to(stage, {
              y: 0,
              scaleX: 1,
              scaleY: 1,
              duration: 1.5,
              ease: 'sine.inOut',
            })
            .to(stage, {
              y: -4.5,
              rotation: -6,
              duration: 0.55,
              ease: 'power2.out',
            })
            .to(stage, {
              y: -4.5,
              rotation: -6,
              duration: 0.65,
            })
            .to(stage, {
              y: 0,
              rotation: 0,
              duration: 0.5,
              ease: 'back.out(1.6)',
            });

          gsap
            .timeline({ repeat: -1, repeatDelay: 3.4 })
            .to([leftEye, rightEye], {
              scaleY: 0.1,
              duration: 0.08,
              ease: 'power2.in',
              delay: 1.8,
            })
            .to([leftEye, rightEye], {
              scaleY: 1,
              duration: 0.11,
              ease: 'back.out(1.6)',
            });
        }
        return;
      }

      if (state === 'notify') {
        gsap.to(body, {
          morphSVG: SHAPES.tiger,
          fill: targetBodyColor,
          duration: dur,
          ease: 'back.out(1.6)',
        });
        gsap.to([leftEye, rightEye], {
          scaleX: 1.24,
          scaleY: 1.04,
          duration: 0.28,
          ease: 'back.out(1.6)',
        });
        gsap.fromTo(
          notifyDot,
          { scale: 0, opacity: 0 },
          {
            scale: 1,
            opacity: 1,
            duration: reduced ? 0.01 : 0.35,
            ease: 'back.out(1.8)',
          }
        );
        if (!reduced) {
          gsap.to(notifyDot, {
            scale: 1.15,
            duration: 0.65,
            repeat: -1,
            yoyo: true,
            ease: 'sine.inOut',
            delay: 0.35,
          });
        }
        return;
      }

      if (state === 'loading') {
        // Liquid 3-dot split through Gooey filter
        gsap.to(body, {
          morphSVG: SHAPES.loadingCenter,
          fill: targetBodyColor,
          duration: dur,
          ease: 'power3.inOut',
        });
        gsap.to(satLeft, {
          attr: { cx: 14.5, cy: 32, r: 5.5 },
          opacity: 1,
          duration: dur,
          ease: 'back.out(1.6)',
        });
        gsap.to(satRight, {
          attr: { cx: 49.5, cy: 32, r: 5.5 },
          opacity: 1,
          duration: dur,
          ease: 'back.out(1.6)',
        });

        if (!reduced) {
          gsap.to([satLeft, body, satRight], {
            y: -2.8,
            duration: 0.42,
            stagger: { each: 0.12, repeat: -1, yoyo: true },
            ease: 'sine.inOut',
            delay: 0.25,
          });
        }
        return;
      }

      if (state === 'writing') {
        gsap.to(body, {
          morphSVG: SHAPES.brush,
          fill: targetBodyColor,
          duration: dur,
          ease: 'back.out(1.6)',
        });
        gsap.to(writingNibTip, {
          opacity: 1,
          scale: 1,
          duration: reduced ? 0.01 : 0.28,
          delay: reduced ? 0 : 0.18,
          ease: 'back.out(1.6)',
        });
        if (!reduced) {
          gsap.to(stage, {
            rotation: 4,
            x: 1.2,
            y: -1.4,
            duration: 0.55,
            repeat: -1,
            yoyo: true,
            ease: 'sine.inOut',
          });
        }
        return;
      }

      if (state === 'critical') {
        // Morph stem + liquid-drop bottom dot through Gooey filter
        gsap.to(body, {
          morphSVG: SHAPES.exclamation,
          fill: targetBodyColor,
          duration: dur,
          ease: 'back.out(1.6)',
        });
        gsap.fromTo(
          satBottom,
          { attr: { cx: 32, cy: 33, r: 4.4 }, opacity: 1 },
          {
            attr: { cx: 32, cy: 48.5, r: 4.5 },
            opacity: 1,
            duration: reduced ? 0.01 : 0.46,
            ease: 'back.out(1.8)',
          }
        );
        if (!reduced) {
          gsap.to(stage, {
            scale: 1.07,
            duration: 0.55,
            repeat: -1,
            yoyo: true,
            ease: 'sine.inOut',
            delay: 0.35,
          });
        }
        return;
      }

      if (state === 'minimized') {
        gsap.to(body, {
          morphSVG: SHAPES.dot,
          fill: targetBodyColor,
          duration: dur,
          ease: 'power3.inOut',
        });
        return;
      }

      if (state === 'guide') {
        gsap.to(body, {
          morphSVG: SHAPES.tiger,
          fill: targetBodyColor,
          duration: dur,
          ease: 'back.out(1.6)',
        });
        gsap.to([leftEye, rightEye], {
          scaleX: 1.1,
          scaleY: 1.1,
          duration: 0.24,
          ease: 'power2.out',
        });
        if (!reduced) {
          // Multi-act Duolingo-style character choreography (~8.5s varied cycle, never repetitive):
          // Act 1: Excited double-hop -> Act 2: Curious head-cock + double-blink ->
          // Act 3: Happy ear-perk shimmy + smile squint -> Act 4: Calm breath pause
          const guideTl = gsap.timeline({ repeat: -1 });
          guideTl
            // Act 1: Squash & Excited Double-Hop
            .to(stage, { scaleX: 1.12, scaleY: 0.88, y: 1.5, duration: 0.14, ease: 'power2.in' })
            .to(stage, { scaleX: 0.94, scaleY: 1.08, y: -10, rotation: -7, duration: 0.24, ease: 'power2.out' })
            .to(stage, { scaleX: 1.08, scaleY: 0.92, y: 1, rotation: 0, duration: 0.18, ease: 'power2.in' })
            .to(stage, { scaleX: 0.96, scaleY: 1.05, y: -6.5, rotation: 6, duration: 0.2, ease: 'power2.out' })
            .to(stage, { scaleX: 1, scaleY: 1, y: 0, rotation: 0, duration: 0.22, ease: 'back.out(1.8)' })
            // Brief settle
            .to(stage, { y: -1.5, duration: 0.75, ease: 'sine.inOut' })
            // Act 2: Curious Head-Cock + Quick Double-Blink
            .to(stage, { rotation: -12, x: -2, y: -3, duration: 0.34, ease: 'back.out(1.6)' })
            .to([leftEye, rightEye], { scaleY: 0.08, duration: 0.07, ease: 'power2.in' })
            .to([leftEye, rightEye], { scaleY: 1.14, duration: 0.09, ease: 'power2.out' })
            .to([leftEye, rightEye], { scaleY: 0.08, duration: 0.07, delay: 0.1, ease: 'power2.in' })
            .to([leftEye, rightEye], { scaleY: 1.12, duration: 0.1, ease: 'power2.out' })
            .to(stage, { rotation: -12, x: -2, y: -3, duration: 0.75 })
            .to(stage, { rotation: 0, x: 0, y: 0, duration: 0.32, ease: 'power2.out' })
            // Act 3: Playful Happy Shimmy / Wiggle with Joyful Squint
            .to([leftEye, rightEye], { scaleX: 1.18, scaleY: 0.72, duration: 0.16, ease: 'power2.out' })
            .to(stage, { rotation: -8, y: -4, duration: 0.14, ease: 'sine.inOut' })
            .to(stage, { rotation: 8, y: -5, duration: 0.16, ease: 'sine.inOut' })
            .to(stage, { rotation: -5, y: -3, duration: 0.14, ease: 'sine.inOut' })
            .to(stage, { rotation: 5, y: -3, duration: 0.14, ease: 'sine.inOut' })
            .to(stage, { rotation: 0, y: 0, duration: 0.22, ease: 'back.out(1.7)' })
            .to([leftEye, rightEye], { scaleX: 1.1, scaleY: 1.1, duration: 0.2, ease: 'power2.out' })
            // Act 4: Calm Warm Breather (contrast makes personality feel alive)
            .to(stage, { y: -3, scaleX: 1.03, scaleY: 0.98, duration: 0.9, ease: 'sine.inOut' })
            .to(stage, { y: 0, scaleX: 1, scaleY: 1, duration: 0.9, ease: 'sine.inOut' });
        }
        return;
      }

      if (state === 'celebrate') {
        gsap.to(body, {
          morphSVG: SHAPES.tiger,
          fill: targetBodyColor,
          duration: dur,
          ease: 'back.out(1.8)',
        });
        gsap.to([leftEye, rightEye], {
          scaleX: 1.2,
          scaleY: 0.68,
          duration: 0.2,
          ease: 'back.out(1.8)',
        });
        if (!reduced) {
          gsap
            .timeline()
            .to(stage, { scaleX: 1.14, scaleY: 0.86, y: 2, duration: 0.12, ease: 'power2.in' })
            .to(stage, {
              y: -12,
              scaleX: 0.92,
              scaleY: 1.1,
              rotation: -10,
              duration: 0.22,
              ease: 'power2.out',
            })
            .to(stage, { rotation: 10, y: -9, duration: 0.16, ease: 'sine.inOut' })
            .to(stage, { rotation: -6, y: -6, duration: 0.14, ease: 'sine.inOut' })
            .to(stage, {
              y: 0,
              scaleX: 1.08,
              scaleY: 0.92,
              rotation: 3,
              duration: 0.22,
              ease: 'bounce.out',
            })
            .to(stage, {
              scaleX: 1,
              scaleY: 1,
              rotation: 0,
              duration: 0.22,
              ease: 'power2.out',
            });

          gsap.set(celebrateRays, { opacity: 1, drawSVG: '0% 0%' });
          gsap
            .timeline()
            .to(celebrateRays, {
              drawSVG: '10% 90%',
              duration: 0.26,
              stagger: 0.03,
              ease: 'power2.out',
            })
            .to(celebrateRays, {
              drawSVG: '100% 100%',
              opacity: 0,
              duration: 0.36,
              stagger: 0.03,
              ease: 'power2.in',
            });
        }
        return;
      }

      if (state === 'processing') {
        // Multi-shape morph sequence (tiger -> egg -> hexagon -> triangle -> tiger) + DrawSVG orbit ribbons
        gsap.set(ribbonPaths, { opacity: 1, drawSVG: '0% 0%' });

        if (reduced) {
          gsap.set(body, { morphSVG: SHAPES.tiger, fill: targetBodyColor });
          gsap.set(ribbonPaths, { drawSVG: '15% 65%' });
          return;
        }

        const morphTl = gsap.timeline({ repeat: -1 });
        morphTl
          .to(body, {
            morphSVG: SHAPES.egg,
            fill: targetBodyColor,
            duration: 0.45,
            ease: 'power3.inOut',
          })
          .to(
            face,
            { opacity: 0, scale: 0.65, duration: 0.2, ease: 'power2.in' },
            '<'
          )
          .to(body, {
            morphSVG: SHAPES.hexagon,
            duration: 0.45,
            ease: 'back.out(1.5)',
          })
          .to(body, {
            morphSVG: SHAPES.triangle,
            duration: 0.45,
            ease: 'back.out(1.5)',
          })
          .to(body, {
            morphSVG: SHAPES.tiger,
            duration: 0.52,
            ease: 'back.out(1.6)',
          })
          .to(
            face,
            { opacity: 1, scale: 1, duration: 0.28, ease: 'back.out(1.6)' },
            '-=0.25'
          );

        const ribbonTl = gsap.timeline({ repeat: -1 });
        ribbonTl
          .fromTo(
            ribbonPaths,
            { drawSVG: '0% 0%' },
            {
              drawSVG: '15% 60%',
              duration: 0.55,
              stagger: 0.08,
              ease: 'power2.out',
            }
          )
          .to(ribbonPaths, {
            drawSVG: '100% 100%',
            duration: 0.75,
            stagger: 0.08,
            ease: 'power3.inOut',
          });
      }
    },
    { scope: containerRef, dependencies: [state, targetBodyColor] }
  );

  return (
    <svg
      ref={containerRef}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      overflow="visible"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <filter
          id={gooFilterId}
          x="-40%"
          y="-40%"
          width="180%"
          height="180%"
        >
          <feGaussianBlur in="SourceGraphic" stdDeviation="2.1" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>

      <g id="ora-rig">
        {/* Back Orbit Ribbons (behind #ora-body) */}
        <g id="ora-ribbons-back">
          {ORBIT_RIBBONS.map((r) => (
            <path
              key={`${r.id}-back`}
              d={r.backD}
              stroke={r.color}
              strokeWidth="2.8"
              strokeLinecap="round"
              className="ora-ribbon-path"
              opacity={0}
            />
          ))}
        </g>

        {/* Gooey Morph Stage: single continuous #ora-body + liquid split satellites */}
        <g id="ora-goo-stage">
          <path
            id="ora-body"
            d={SHAPES.tiger}
            fill={targetBodyColor}
          />
          <circle id="ora-sat-left" cx="32" cy="32" r="0" fill={targetBodyColor} opacity={0} />
          <circle id="ora-sat-right" cx="32" cy="32" r="0" fill={targetBodyColor} opacity={0} />
          <circle id="ora-sat-bottom" cx="32" cy="34" r="0" fill={targetBodyColor} opacity={0} />
        </g>

        {/* Brush nib cutout detail for `writing` */}
        <circle
          id="ora-brush-tip"
          cx="26"
          cy="44"
          r="1.6"
          fill={stripeColor}
          opacity={0}
        />

        {/* Expressive Face Details (Bengal obsidian stripes + kohl-rimmed ivory eyes) */}
        <g id="ora-face">
          <g id="ora-stripes">
            <rect x="30.6" y="12.6" width="2.8" height="6.2" rx="1.4" fill={stripeColor} />
            <rect
              x="25.2"
              y="14.2"
              width="2.4"
              height="4.8"
              rx="1.2"
              transform="rotate(-14 26.4 16.6)"
              fill={stripeColor}
            />
            <rect
              x="36.4"
              y="14.2"
              width="2.4"
              height="4.8"
              rx="1.2"
              transform="rotate(14 37.6 16.6)"
              fill={stripeColor}
            />
            <rect x="10.2" y="37.2" width="5.2" height="2.3" rx="1.15" fill={stripeColor} />
            <rect x="48.6" y="37.2" width="5.2" height="2.3" rx="1.15" fill={stripeColor} />
          </g>

          <g id="ora-eyes">
            <rect
              id="ora-eye-left"
              x="22.5"
              y="28.5"
              width="4.8"
              height="10.5"
              rx="2.4"
              fill={eyeFillColor}
              stroke={eyeStrokeColor}
              strokeWidth="1.35"
            />
            <rect
              id="ora-eye-right"
              x="36.7"
              y="28.5"
              width="4.8"
              height="10.5"
              rx="2.4"
              fill={eyeFillColor}
              stroke={eyeStrokeColor}
              strokeWidth="1.35"
            />
          </g>
        </g>

        {/* Front Orbit Ribbons (in front of #ora-body) */}
        <g id="ora-ribbons-front">
          {ORBIT_RIBBONS.map((r) => (
            <path
              key={`${r.id}-front`}
              d={r.frontD}
              stroke={r.color}
              strokeWidth="2.8"
              strokeLinecap="round"
              className="ora-ribbon-path"
              opacity={0}
            />
          ))}
        </g>

        {/* Celebration Golden DrawSVG Rays */}
        <g id="ora-celebrate-rays">
          {CELEBRATE_RAYS.map((d, idx) => (
            <path
              key={idx}
              d={d}
              stroke="#F59E0B"
              strokeWidth="2.6"
              strokeLinecap="round"
              className="ora-celebrate-ray"
              opacity={0}
            />
          ))}
        </g>

        {/* Corner notification dot on `notify` */}
        <circle
          id="ora-notify-dot"
          cx="49"
          cy="17"
          r="6"
          fill="#10B981"
          stroke={notifyRingColor}
          strokeWidth="2.2"
          opacity={0}
        />
      </g>
    </svg>
  );
}
