/**
 * Exit animations for sheets and drawers that unmount the moment they close.
 *
 * The real element is gone as soon as React removes it, so the exit plays on an inert clone (a
 * "ghost") left in the same parent. The ghost is never part of React's tree and keeps no state, so
 * a close followed straight away by a reopen cannot leave the real panel stuck unmounted:
 * `cancelExitGhosts` removes the ghost the moment its owner opens again.
 *
 * Skipped under `prefers-reduced-motion: reduce`, so closing stays instant there.
 */

export type ExitDirection = 'down' | 'right';

export const EXIT_DURATION_MS = 180;
const EXIT_EASING = 'ease-out';

interface Ghost {
  el: HTMLElement;
  animation: Animation | null;
}

const ghostsByOwner = new Map<string, Set<Ghost>>();

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function removeGhost(owner: string, ghost: Ghost): void {
  ghost.animation?.cancel();
  ghost.el.remove();
  const set = ghostsByOwner.get(owner);
  set?.delete(ghost);
  if (set && set.size === 0) ghostsByOwner.delete(owner);
}

/** Removes every ghost of `owner` at once. Call when the owner opens again. */
export function cancelExitGhosts(owner: string): void {
  const set = ghostsByOwner.get(owner);
  if (!set) return;
  for (const ghost of Array.from(set)) removeGhost(owner, ghost);
}

/** Makes a clone that can neither be found by tests or assistive tech nor take input. */
function makeGhost(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;
  const scrub = (el: Element) => {
    el.removeAttribute('id');
    el.removeAttribute('data-testid');
    el.removeAttribute('data-hud-zone');
    el.removeAttribute('role');
    el.removeAttribute('aria-labelledby');
    el.removeAttribute('tabindex');
  };
  scrub(clone);
  clone.querySelectorAll('*').forEach(scrub);
  clone.setAttribute('aria-hidden', 'true');
  clone.setAttribute('inert', '');
  clone.setAttribute('data-exit-ghost', '');
  clone.style.pointerEvents = 'none';
  clone.style.transition = 'none';
  return clone;
}

/**
 * Plays the exit for `elements` (a drawer and optionally its backdrop). Must run while the
 * originals are still in the document, as the closing component's layout effect cleans up.
 */
export function playExitGhosts(
  owner: string,
  elements: readonly (HTMLElement | null)[],
  direction: ExitDirection
): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  cancelExitGhosts(owner);

  for (const source of elements) {
    const parent = source?.parentElement;
    if (!source || !parent || !source.isConnected) continue;
    const isBackdrop = source.hasAttribute('data-exit-backdrop');
    const currentTransform = isBackdrop ? '' : getComputedStyle(source).transform;
    const startTransform =
      currentTransform && currentTransform !== 'none' ? currentTransform : 'translate(0, 0)';
    const ghost: Ghost = { el: makeGhost(source), animation: null };
    source.after(ghost.el);

    const slideTo =
      direction === 'down' ? 'translateY(100%)' : 'translateX(calc(100% + 1rem))';
    const frames: Keyframe[] = isBackdrop
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ transform: startTransform }, { transform: slideTo }];
    try {
      ghost.animation = ghost.el.animate(frames, {
        duration: EXIT_DURATION_MS,
        easing: EXIT_EASING,
        fill: 'forwards',
      });
      ghost.animation.onfinish = () => removeGhost(owner, ghost);
      ghost.animation.oncancel = () => removeGhost(owner, ghost);
    } catch {
      ghost.el.remove();
      continue;
    }
    let set = ghostsByOwner.get(owner);
    if (!set) {
      set = new Set();
      ghostsByOwner.set(owner, set);
    }
    set.add(ghost);
  }
}
