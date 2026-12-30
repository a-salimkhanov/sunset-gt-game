import { clamp } from '../core/math';

/** Slow motion steps, fastest first. */
export const PACES = [1, 0.5, 0.25] as const;
/** Seconds of recording per second while a key is held, and the jump of a tap. */
export const SCRUB = 9;
export const TAP = 4;
/** Holding longer than this turns a tap into scrubbing, s. */
const HOLD = 0.28;
/** Taps closer than this come from a held button, s. */
const APART = 0.15;
/** Pause on the last picture before the recording starts again, s. */
const LINGER = 2.5;

/** The clock of a replay: running, slow, paused, scrubbing, looping. No drawing, no keys. */
export class Playback {
  time: number;
  paused = false;
  pace = 0;
  /** -1 or 1 while a rewind key is held. */
  private scrub = 0;
  private held = 0;
  private rest = 0;
  private sinceTap = APART;
  /** The last step was not smooth: smoke, sound and cameras must not join its two ends. Also true where the loop starts over. */
  jumped = true;
  private torn = true;

  constructor(readonly duration: number, start = 0) {
    this.time = clamp(start, 0, duration);
  }

  get scrubbing(): boolean {
    return this.scrub !== 0 && this.held > HOLD;
  }

  /** The last picture stands before the recording starts again. */
  get resting(): boolean {
    return this.time >= this.duration;
  }

  /** Recorded seconds per real second right now. */
  get rate(): number {
    return this.scrubbing ? this.scrub * SCRUB : this.paused ? 0 : PACES[this.pace];
  }

  seek(time: number): void {
    this.time = clamp(time, 0, this.duration);
    this.rest = 0;
    this.torn = true;
  }

  /** A tap on a rewind key or on the pad. Over an open menu held buttons repeat: those are not taps. */
  tap(direction: -1 | 1): void {
    if (this.scrub || this.sinceTap < APART) return;
    this.sinceTap = 0;
    this.seek(this.time + direction * TAP);
  }

  /** The key stays down: after a moment the recording runs fast in that direction. */
  hold(direction: -1 | 1): void {
    this.scrub = direction;
    this.held = 0;
  }

  release(): void {
    if (this.scrubbing) this.torn = true;
    this.scrub = 0;
  }

  slower(): void {
    this.pace = Math.min(this.pace + 1, PACES.length - 1);
  }

  faster(): void {
    this.pace = Math.max(this.pace - 1, 0);
  }

  /** Moves on by `dt` real seconds and returns the recorded seconds that passed, 0 after a jump. */
  step(dt: number): number {
    this.sinceTap += dt;
    if (this.scrub) this.held += dt;
    const from = this.time;
    this.time = clamp(from + this.rate * dt, 0, this.duration);
    if (this.time >= this.duration && !this.scrub && !this.paused) {
      this.rest += dt;
      if (this.rest > LINGER) this.seek(0);
    }
    this.jumped = this.torn;
    this.torn = false;
    return this.jumped ? 0 : this.time - from;
  }
}
