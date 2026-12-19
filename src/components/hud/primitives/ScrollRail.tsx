'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** Width of the edge fade. Narrower than the peek, so the peeking item stays readable. */
export const SCROLL_RAIL_FADE_PX = 18;

/** Room kept on each side of the active item, so the start of its neighbour shows. */
export const SCROLL_RAIL_PEEK_PX = 48;

/** An item cut by a faded edge shows at least this much, or it reads as a stray sliver. */
export const SCROLL_RAIL_MIN_VISIBLE_PX = 36;

/** Which sides of a horizontal scroller have content scrolled out of view. */
export function getRailEdges(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number
): { start: boolean; end: boolean } {
  // 1px of slack: browsers report fractional scroll positions when zoomed.
  return {
    start: scrollLeft > 1,
    end: scrollLeft + clientWidth < scrollWidth - 1,
  };
}

/** Horizontal tablist keys. Returns the next index, or `null` if the key is not handled. */
export function nextRailIndex(
  currentIndex: number,
  key: string,
  count: number
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
      return (currentIndex + 1) % count;
    case 'ArrowLeft':
      return (currentIndex - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/**
 * The `scrollLeft` that brings an item fully into view with a peek of whatever lies on each side.
 * `itemLeft` is measured from the start of the scroll content. Returns the current position when both
 * peeks already show. An item too wide for both is centred.
 */
export function getRailScrollTarget({
  itemLeft,
  itemWidth,
  scrollLeft,
  clientWidth,
  scrollWidth,
}: {
  itemLeft: number;
  itemWidth: number;
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}): number {
  const peek = SCROLL_RAIL_PEEK_PX;
  let target = scrollLeft;
  if (itemWidth + peek * 2 > clientWidth) {
    target = itemLeft - (clientWidth - itemWidth) / 2;
  } else if (itemLeft - peek < scrollLeft) {
    target = itemLeft - peek;
  } else if (itemLeft + itemWidth + peek > scrollLeft + clientWidth) {
    target = itemLeft + itemWidth + peek - clientWidth;
  }
  return Math.max(0, Math.min(target, scrollWidth - clientWidth));
}

/**
 * The position nearest to `target` where neither edge leaves a sliver of an item, keeping the active
 * item's peeks. Returns `target` when there is none.
 */
export function avoidRailSlivers({
  items,
  activeIndex,
  target,
  clientWidth,
  scrollWidth,
}: {
  items: readonly { left: number; width: number }[];
  activeIndex: number;
  target: number;
  clientWidth: number;
  scrollWidth: number;
}): number {
  const active = items[activeIndex];
  const max = Math.max(0, scrollWidth - clientWidth);
  const clamp = (x: number) => Math.max(0, Math.min(x, max));
  if (!active) return target;
  const from = clamp(active.left + active.width + SCROLL_RAIL_PEEK_PX - clientWidth);
  const to = clamp(active.left - SCROLL_RAIL_PEEK_PX);
  const isClean = (x: number) =>
    items.every(({ left, width }) => {
      const shown = Math.min(left + width, x + clientWidth) - Math.max(left, x);
      return shown <= 0 || shown >= Math.min(width, SCROLL_RAIL_MIN_VISIBLE_PX);
    });
  for (let step = 0; step <= to - from; step++) {
    for (const x of [target - step, target + step]) {
      if (x >= from && x <= to && isClean(x)) return x;
    }
  }
  return target;
}

export interface ScrollRailProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Change it to scroll the active item (`aria-selected` or `data-rail-active`) into view. */
  activeKey?: string;
}

/**
 * One horizontally scrollable row with a short fade only on sides that hide content. Its padding
 * leaves room for a child's 44px hit area and focus ring. It scrolls itself and never the page.
 * With `role="tablist"`, Left, Right, Home and End move between tabs and activate them.
 */
export function ScrollRail({
  activeKey,
  className,
  children,
  role,
  onKeyDown,
  ...rest
}: ScrollRailProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    const next = getRailEdges(rail.scrollLeft, rail.clientWidth, rail.scrollWidth);
    setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, []);

  const revealActive = useCallback((smooth: boolean) => {
    const rail = railRef.current;
    const item = rail?.querySelector<HTMLElement>(
      '[aria-selected="true"], [data-rail-active="true"]'
    );
    if (!rail || !item) return;
    const { scrollLeft, clientWidth, scrollWidth } = rail;
    const railLeft = rail.getBoundingClientRect().left;
    const leftOf = (el: Element) => el.getBoundingClientRect().left - railLeft + scrollLeft;
    const children = Array.from(rail.children) as HTMLElement[];
    const target = avoidRailSlivers({
      items: children.map((el) => ({ left: leftOf(el), width: el.offsetWidth })),
      activeIndex: children.indexOf(item),
      target: getRailScrollTarget({
        itemLeft: leftOf(item),
        itemWidth: item.offsetWidth,
        scrollLeft,
        clientWidth,
        scrollWidth,
      }),
      clientWidth,
      scrollWidth,
    });
    if (target === scrollLeft) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    rail.scrollTo({ left: target, behavior: smooth && !reduced ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => {
    revealActive(true);
  }, [activeKey, revealActive]);

  // Re-observe only when children come or go: doing it on every render would undo a user's scroll.
  const childCount = React.Children.count(children);

  // Widths change with the viewport, the language, late fonts and counts that arrive later.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const observer = new ResizeObserver(() => {
      revealActive(false);
      measure();
    });
    observer.observe(rail);
    Array.from(rail.children).forEach((child) => observer.observe(child));

    // A mouse wheel only scrolls vertically, and the rail has no visible scrollbar to drag.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const before = rail.scrollLeft;
      rail.scrollLeft += e.deltaY;
      if (rail.scrollLeft !== before) e.preventDefault();
    };
    rail.addEventListener('wheel', onWheel, { passive: false });

    // Crossing a breakpoint can move the rail in the DOM, which resets its scroll without changing
    // its size. Wait a frame so the new layout is in place.
    let frame = 0;
    const onWindowResize = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        revealActive(false);
        measure();
      });
    };
    window.addEventListener('resize', onWindowResize);

    return () => {
      observer.disconnect();
      rail.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onWindowResize);
      window.cancelAnimationFrame(frame);
    };
  }, [childCount, measure, revealActive]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (role !== 'tablist' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const current = tabs.indexOf(e.target as HTMLElement);
    if (current === -1) return;
    const next = nextRailIndex(current, e.key, tabs.length);
    if (next === null) return;
    e.preventDefault();
    tabs[next].focus({ preventScroll: true });
    tabs[next].click();
  };

  const fade = `${SCROLL_RAIL_FADE_PX}px`;
  const mask = `linear-gradient(to right, ${edges.start ? 'transparent' : 'black'}, black ${fade}, black calc(100% - ${fade}), ${edges.end ? 'transparent' : 'black'})`;

  return (
    <div
      {...rest}
      ref={railRef}
      role={role}
      data-scroll-rail=""
      data-fade-start={edges.start}
      data-fade-end={edges.end}
      onScroll={measure}
      onKeyDown={handleKeyDown}
      className={cn('no-scrollbar flex items-center overflow-x-auto overscroll-x-contain p-1', className)}
      style={edges.start || edges.end ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
    >
      {children}
    </div>
  );
}
