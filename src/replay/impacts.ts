import type { SimEvent } from '../sim/types';

/** A contact as effects and sound need it. */
export interface Impact {
  /** Seconds since the oldest frame of the recording. */
  time: number;
  car: number;
  x: number;
  y: number;
  z: number;
  /** m/s into the obstacle. */
  speed: number;
  with: 'barrier' | 'ground' | 'car';
}

/**
 * Contacts of the frame being drawn, live or from a recording. The replay module fills the list
 * before effects and sound run, so those two never ask whether the race is live.
 */
export const impacts: Impact[] = [];

/** Contacts are recorded at most this often per car, s: a scrape reports one every step. */
const EVERY = 1 / 30;
/** Oldest contacts go first once there are this many. */
const KEEP = 20_000;

/** Contacts of a session in order of time. */
export class ImpactLog {
  readonly list: Impact[] = [];
  private readonly last = new Map<number, number>();

  /** Returns the stored contact, or null if it was not worth keeping. */
  add(e: SimEvent, time: number): Impact | null {
    if (e.type !== 'impact') return null;
    const hard = e.speed > 3;
    if (!hard && time - (this.last.get(e.car) ?? -Infinity) < EVERY) return null;
    this.last.set(e.car, time);
    const hit: Impact = { time, car: e.car, x: e.x, y: e.y, z: e.z, speed: e.speed, with: e.with };
    this.list.push(hit);
    if (this.list.length > KEEP) this.list.splice(0, KEEP / 10);
    return hit;
  }

  /** Copies everything in (from, to] into `out`. */
  between(from: number, to: number, out: Impact[]): void {
    out.length = 0;
    let lo = 0, hi = this.list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.list[mid].time <= from) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < this.list.length && this.list[lo].time <= to; lo++) out.push(this.list[lo]);
  }
}
