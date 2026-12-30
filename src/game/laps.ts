import { SIM_DT } from '../sim/types';
import type { Track } from '../track/track';

export interface LapEvent {
  time: number;
  best: boolean;
}

/**
 * Lap timing in simulation time. A lap counts only if every checkpoint was
 * passed in order, so cutting back over the line does not score.
 */
export class LapTimer {
  /** Completed laps. */
  laps = 0;
  /** Seconds since the last line crossing, or 0 before the first one. */
  current = 0;
  running = false;
  last: number | null = null;
  /** Next checkpoint index; equals checkpoints.length when only the line is left. */
  next = 0;
  splits: number[] = [];
  private prev = NaN;

  constructor(private readonly track: Track, public best: number | null) {}

  /** Restart after the car was put somewhere else. The current lap is void. */
  reset(): void {
    this.running = false;
    this.current = 0;
    this.next = 0;
    this.splits = [];
    this.prev = NaN;
  }

  /** A new race: no laps, no last lap. The best lap stays. */
  restart(): void {
    this.reset();
    this.laps = 0;
    this.last = null;
  }

  /** The car was moved (put back on the road) but the lap goes on. */
  relocate(s: number): void {
    this.prev = s;
  }

  step(s: number): LapEvent | null {
    const { track } = this;
    const cps = track.data.checkpoints;
    const prev = this.prev;
    this.prev = s;
    if (this.running) this.current += SIM_DT;
    if (Number.isNaN(prev)) return null;
    const moved = track.delta(prev, s);
    if (moved <= 0) return null;
    // Time between passing the mark and the end of this step.
    const over = (mark: number): number | null => {
      const past = track.delta(mark, s);
      return past >= 0 && past < moved ? (past / moved) * SIM_DT : null;
    };
    if (this.running && this.next < cps.length) {
      const o = over(cps[this.next]);
      if (o !== null) {
        this.splits.push(this.current - o);
        this.next++;
      }
    }
    const o = over(0);
    if (o === null) return null;
    let event: LapEvent | null = null;
    if (this.running && this.next === cps.length) {
      const time = this.current - o;
      const best = this.best === null || time < this.best;
      if (best) this.best = time;
      this.last = time;
      this.laps++;
      event = { time, best };
    }
    this.running = true;
    this.current = o;
    this.next = 0;
    this.splits = [];
    return event;
  }
}

export const formatTime = (t: number | null): string => {
  if (t === null || !Number.isFinite(t)) return '-:--.---';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(sec).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};
