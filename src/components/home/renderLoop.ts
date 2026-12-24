/**
 * Frame scheduling for a canvas that is mostly decoration: every frame while something is moving
 * or being interacted with, a slower ambient rate otherwise, nothing while hidden, and a single
 * frame per change under reduced motion.
 */
export interface RenderLoopOptions {
  /** `active` is true while a `wake` window is open (and always under reduced motion). */
  render: (now: number, active: boolean) => void;
  requestFrame: (callback: (now: number) => void) => number;
  cancelFrame: (id: number) => void;
  now: () => number;
  /** Minimum spacing between frames when nothing is animating or being interacted with. */
  ambientIntervalMs: number;
}

export function createRenderLoop(options: RenderLoopOptions) {
  let frameId: number | null = null;
  let activeUntil = 0;
  let lastRender = -Infinity;
  let visible = true;
  let reducedMotion = false;
  let disposed = false;

  const schedule = () => {
    if (disposed || !visible || frameId !== null) return;
    frameId = options.requestFrame(tick);
  };

  function tick(now: number) {
    frameId = null;
    const active = reducedMotion || now <= activeUntil;
    // Half a 60Hz frame of slack, so timer jitter doesn't turn 30fps into 20fps.
    if (active || now - lastRender >= options.ambientIntervalMs - 8) {
      lastRender = now;
      options.render(now, active);
    }
    if (!reducedMotion) schedule();
  }

  /** Draws on the next frame, and at full rate for `durationMs` after it. */
  const wake = (durationMs = 0) => {
    activeUntil = Math.max(activeUntil, options.now() + durationMs);
    lastRender = -Infinity;
    schedule();
  };

  const stop = () => {
    if (frameId !== null) options.cancelFrame(frameId);
    frameId = null;
  };

  return {
    wake,
    setVisible(next: boolean) {
      if (next === visible) return;
      visible = next;
      if (visible) wake();
      else stop();
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
      wake();
    },
    dispose() {
      disposed = true;
      stop();
    },
  };
}
