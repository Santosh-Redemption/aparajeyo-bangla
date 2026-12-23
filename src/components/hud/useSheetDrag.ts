import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useMapStore, type PanelDetent } from '@/store/useMapStore';
import {
  releaseVelocity,
  resolveSheetRelease,
  sheetSnapCss,
  sheetSnapHeights,
  type DragSample,
  type SheetHeights,
  type SheetSnap,
} from './sheetPhysics';

/** Share of the pointer's movement the sheet follows past its tallest detent. */
const OVERPULL = 0.2;
/** Movement before a press on the header counts as a drag rather than a tap. */
const SLOP_PX = 8;

interface SheetDrag {
  startY: number;
  /** How much of the sheet showed, in px, when the drag began. */
  startVisible: number;
  /** Below this height the sheet slides down instead of shrinking, so its header is not squeezed. */
  minHeight: number;
  heights: SheetHeights;
  start: SheetSnap;
  /** The drag began on the collapsed title bar (`panel.minimized`). */
  fromBar: boolean;
  unminimized: boolean;
  visible: number;
  moved: boolean;
  samples: DragSample[];
}

interface SheetDragOptions {
  open: boolean;
  isMobile: boolean;
  isShortViewport: boolean;
  detent: PanelDetent;
  /** The district sheet: it has a minimized step and content-fitted low detents. */
  compact: boolean;
  onDetentChange: (detent: PanelDetent) => void;
  onClose: () => void;
}

function safeAreaInset(side: 'top' | 'bottom'): number {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;visibility:hidden;padding-top:env(safe-area-inset-${side},0px)`;
  document.body.appendChild(probe);
  const top = parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return top;
}

/** True when nothing between `target` and the sheet is scrolled down, so a pull moves the sheet. */
function isScrolledToTop(target: Element, sheet: Element): boolean {
  for (let el: Element | null = target; el && el !== sheet; el = el.parentElement) {
    if (el.scrollTop > 0) return false;
  }
  return true;
}

/**
 * Drag physics for the mobile sheet. The handle and `[data-sheet-drag]` header zones drag it with
 * pointer events; the scrollable body hands off with touch events, only on a downward pull from the
 * top, so normal scrolling stays native. Styles are written directly: a React render per move would
 * drop frames.
 */
export function useSheetDrag(
  sheetRef: RefObject<HTMLElement | null>,
  options: SheetDragOptions
): void {
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });
  const { open, isMobile } = options;

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!open || !isMobile || !sheet) return;

    let drag: SheetDrag | null = null;
    let pending: { id: number; x: number; y: number; t: number } | null = null;
    let touch: { x: number; y: number; t: number; target: Element } | null = null;
    let pointerId: number | null = null;
    let suppressClick = false;
    let cachedSafeTop = safeAreaInset('top');
    let cachedSafeBottom = safeAreaInset('bottom');
    const onResize = () => {
      cachedSafeTop = safeAreaInset('top');
      cachedSafeBottom = safeAreaInset('bottom');
    };
    window.addEventListener('resize', onResize);

    const begin = (startY: number, t: number) => {
      const { detent, isShortViewport, compact } = optionsRef.current;
      // What shows now, which is between two detents when the sheet is caught while it settles
      const translateY = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
      const visible = sheet.getBoundingClientRect().height - translateY;
      const heights = sheetSnapHeights(
        window.innerHeight,
        isShortViewport,
        cachedSafeTop,
        cachedSafeBottom,
        compact
      );
      const fromBar = Boolean(useMapStore.getState().panel.minimized);
      drag = {
        startY,
        // Undoes the resistance, so catching an over-pulled sheet does not make it jump
        startVisible:
          visible > heights.full ? heights.full + (visible - heights.full) / OVERPULL : visible,
        minHeight: fromBar ? visible : heights.peek,
        heights,
        start: fromBar ? 'minimized' : isShortViewport && detent === 'full' ? 'half' : detent,
        fromBar,
        unminimized: false,
        visible,
        moved: false,
        samples: [{ y: startY, t }],
      };
      sheet.setAttribute('data-sheet-dragging', '');
      sheet.style.setProperty('--sheet-drag-h', `${Math.max(visible, drag.minHeight)}px`);
      sheet.style.transform = translateY > 0 ? `translateY(${translateY}px)` : '';
    };

    const move = (y: number, t: number) => {
      if (!drag) return;
      const { startY, heights } = drag;
      if (Math.abs(y - startY) > SLOP_PX) drag.moved = true;
      // Pulling the title bar up brings its content back under the finger
      if (drag.fromBar && !drag.unminimized && startY - y > SLOP_PX) {
        drag.unminimized = true;
        useMapStore.getState().setPanelMinimized(false);
      }
      const wanted = Math.max(0, drag.startVisible + startY - y);
      const visible =
        wanted > heights.full ? heights.full + (wanted - heights.full) * OVERPULL : wanted;
      const height = Math.max(visible, drag.minHeight);
      drag.visible = visible;
      drag.samples.push({ y, t });
      sheet.style.setProperty('--sheet-drag-h', `${height}px`);
      sheet.style.transform = height > visible ? `translateY(${height - visible}px)` : '';
    };

    /** Hands the sheet back to CSS, which settles it on `target` from wherever it is now. */
    const settle = (target: SheetSnap, bar: boolean) => {
      const { isShortViewport, compact } = optionsRef.current;
      sheet.removeAttribute('data-sheet-dragging');
      sheet.style.removeProperty('--sheet-drag-h');
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.style.height = sheetSnapCss(bar ? 'minimized' : target, isShortViewport, compact);
    };

    const cancel = () => {
      const current = drag;
      drag = null;
      if (!current) return;
      if (current.unminimized) useMapStore.getState().setPanelMinimized(true);
      settle(optionsRef.current.detent, current.fromBar);
    };

    const release = (t: number) => {
      const current = drag;
      if (!current?.moved) {
        cancel();
        return;
      }
      drag = null;
      const { isShortViewport, compact, onDetentChange, onClose } = optionsRef.current;
      const target = resolveSheetRelease({
        start: current.start,
        visible: current.visible,
        velocity: releaseVelocity(current.samples, t),
        heights: current.heights,
        isShort: isShortViewport,
        canMinimize: compact,
      });
      if (target === 'close') {
        // Left where the finger let go, so the exit slide starts from there
        onClose();
        return;
      }
      // The store keeps minimized as a flag over `peek`, so expanding returns to the normal step
      const bar = target === 'minimized';
      const detent = target === 'minimized' ? 'peek' : target;
      settle(detent, bar);
      // Detent first: setting one clears `minimized` in the store
      onDetentChange(detent);
      if (bar !== Boolean(useMapStore.getState().panel.minimized)) {
        useMapStore.getState().setPanelMinimized(bar);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      suppressClick = false;
      if (!e.isPrimary || e.button !== 0) return;
      const zone = (e.target as Element).closest('[data-sheet-drag]');
      if (!zone) return;
      pending = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
      pointerId = null;
      // The handle catches a settling sheet at once; other zones wait, so their buttons stay taps
      if (zone.getAttribute('data-sheet-drag') === 'handle') {
        pointerId = e.pointerId;
        begin(e.clientY, e.timeStamp);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (pending?.id !== e.pointerId) return;
      const dx = Math.abs(e.clientX - pending.x);
      const dy = Math.abs(e.clientY - pending.y);
      if (pointerId === null) {
        if (dx <= SLOP_PX && dy <= SLOP_PX) return;
        if (dx >= dy) {
          pending = null;
          return;
        }
        pointerId = e.pointerId;
        begin(pending.y, pending.t);
      }
      move(e.clientY, e.timeStamp);
      // Captured only once it moves: capturing on press would take the click from the button
      if (drag?.moved && !sheet.hasPointerCapture(e.pointerId)) {
        try {
          sheet.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic events have no pointer to capture
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (pending?.id !== e.pointerId) return;
      pending = null;
      if (pointerId === null) return;
      pointerId = null;
      suppressClick = Boolean(drag?.moved);
      release(e.timeStamp);
    };

    // The browser took the gesture over, so its coordinates say nothing about where to settle
    const onPointerCancel = (e: PointerEvent) => {
      if (pending?.id !== e.pointerId) return;
      pending = null;
      if (pointerId === null) return;
      pointerId = null;
      cancel();
    };

    // A drag that ends on a button must not also press it
    const onClick = (e: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touch = null;
        cancel();
        return;
      }
      const target = e.target as Element;
      touch = !target.closest('[data-sheet-drag]')
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, target }
        : null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touch) return;
      if (e.touches.length !== 1) {
        touch = null;
        cancel();
        return;
      }
      const { clientX, clientY } = e.touches[0];
      if (!drag) {
        const dx = Math.abs(clientX - touch.x);
        const dy = clientY - touch.y;
        if (dx <= SLOP_PX && Math.abs(dy) <= SLOP_PX) return;
        const pullsSheet =
          e.cancelable &&
          dy > SLOP_PX &&
          dy > dx &&
          isScrolledToTop(touch.target, sheet);
        if (!pullsSheet) {
          touch = null;
          return;
        }
        begin(touch.y, touch.t);
      }
      e.preventDefault();
      move(clientY, e.timeStamp);
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!touch) return;
      touch = null;
      release(e.timeStamp);
    };

    const onTouchCancel = () => {
      if (!touch) return;
      touch = null;
      cancel();
    };

    sheet.addEventListener('pointerdown', onPointerDown);
    sheet.addEventListener('click', onClick, true);
    sheet.addEventListener('touchstart', onTouchStart, { passive: true });
    sheet.addEventListener('touchmove', onTouchMove, { passive: false });
    sheet.addEventListener('touchend', onTouchEnd);
    sheet.addEventListener('touchcancel', onTouchCancel);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    return () => {
      sheet.removeEventListener('pointerdown', onPointerDown);
      sheet.removeEventListener('click', onClick, true);
      sheet.removeEventListener('touchstart', onTouchStart);
      sheet.removeEventListener('touchmove', onTouchMove);
      sheet.removeEventListener('touchend', onTouchEnd);
      sheet.removeEventListener('touchcancel', onTouchCancel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('resize', onResize);
      // A rotation to the desktop column removes the handle mid-drag, so no pointerup will clean up
      sheet.removeAttribute('data-sheet-dragging');
      sheet.style.removeProperty('--sheet-drag-h');
      sheet.style.transition = '';
      sheet.style.transform = '';
    };
  }, [sheetRef, open, isMobile]);
}
