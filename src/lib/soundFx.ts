/**
 * Opt-in procedural micro-audio & gentle haptics for exploration milestones.
 * Zero external audio assets; muted by default (`enabled` must be explicitly true).
 */

let sharedCtx: AudioContext | null = null;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedCtx) {
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Cheerful rising pop when launching Ora's interactive tour. */
export function playTourStart(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 440.0, 0, 0.08, 0.05); // A4
  playTone(ctx, 554.37, 0.06, 0.09, 0.055); // C#5
  playTone(ctx, 659.25, 0.12, 0.14, 0.06); // E5
}

/** Light playful pop as Ora glides to the next spotlight target. */
export function playOraGlide(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 587.33, 0, 0.07, 0.04); // D5
  playTone(ctx, 880.0, 0.05, 0.09, 0.045); // A5
}

/** Crisp tactile tick when an onboarding step or quest progresses. */
export function playStepTick(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 659.25, 0, 0.09, 0.05); // E5
  playTone(ctx, 783.99, 0.055, 0.11, 0.045); // G5
}

/** Warm two-note chime when stamping a new district. */
export function playStampChime(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.12, 0.055); // C5
  playTone(ctx, 783.99, 0.075, 0.16, 0.06); // G5
}

/** Short pentatonic celebration when finishing onboarding or completing a division. */
export function playMilestoneFanfare(enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 523.25, 0, 0.12, 0.055); // C5
  playTone(ctx, 659.25, 0.08, 0.12, 0.055); // E5
  playTone(ctx, 783.99, 0.16, 0.14, 0.06); // G5
  playTone(ctx, 1046.5, 0.25, 0.22, 0.055); // C6
}

/** Subtle haptic pulse on supported mobile devices (skipped under reduced motion). */
export function triggerHaptic(pattern: number | number[] = 12): void {
  if (prefersReducedMotion()) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore unsupported / blocked vibration calls
  }
}
