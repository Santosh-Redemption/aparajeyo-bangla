import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRenderLoop } from '../../src/components/home/renderLoop';

const FRAME_MS = 1000 / 60;

/** A hand-cranked 60Hz display. */
function createDisplay() {
  let clock = 0;
  let nextId = 0;
  const queue = new Map<number, (now: number) => void>();
  const frames: { now: number; active: boolean }[] = [];
  const loop = createRenderLoop({
    render: (now, active) => frames.push({ now, active }),
    requestFrame: (cb) => {
      queue.set(++nextId, cb);
      return nextId;
    },
    cancelFrame: (id) => void queue.delete(id),
    now: () => clock,
    ambientIntervalMs: 1000 / 30,
  });
  const run = (ms: number) => {
    const end = clock + ms;
    while (clock + FRAME_MS <= end + 0.001) {
      clock += FRAME_MS;
      const due = [...queue.values()];
      queue.clear();
      for (const cb of due) cb(clock);
    }
  };
  return { loop, frames, run, pending: () => queue.size };
}

describe('hero canvas render loop (AUD-124)', () => {
  it('draws every frame while animating, then about half as often when idle', () => {
    const { loop, frames, run } = createDisplay();
    loop.wake(1000);
    run(1000);
    assert.ok(frames.length >= 59, `active frames: ${frames.length}`);

    frames.length = 0;
    run(1000);
    assert.ok(frames.length >= 28 && frames.length <= 31, `ambient frames: ${frames.length}`);
    assert.ok(frames.every((f) => !f.active));
  });

  it('stops asking for frames while off-screen and resumes on return', () => {
    const { loop, frames, run, pending } = createDisplay();
    loop.wake(1000);
    run(200);

    loop.setVisible(false);
    frames.length = 0;
    loop.wake(1000);
    run(2000);
    assert.equal(frames.length, 0);
    assert.equal(pending(), 0);

    loop.setVisible(true);
    run(100);
    assert.ok(frames.length > 0);
  });

  it('draws one frame per change under reduced motion', () => {
    const { loop, frames, run, pending } = createDisplay();
    loop.setReducedMotion(true);
    loop.wake(4000);
    run(1000);
    assert.equal(frames.length, 1);
    assert.equal(pending(), 0);

    loop.wake();
    loop.wake();
    run(1000);
    assert.equal(frames.length, 2);
  });

  it('does nothing after dispose', () => {
    const { loop, frames, run, pending } = createDisplay();
    loop.wake(1000);
    loop.dispose();
    loop.wake(1000);
    loop.setVisible(true);
    run(500);
    assert.equal(frames.length, 0);
    assert.equal(pending(), 0);
  });
});
