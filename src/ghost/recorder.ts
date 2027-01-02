import type { CarState } from '../core/carstate';
import { SIM_DT, SIM_HZ } from '../sim/types';
import { C, CHANNELS, HZ, rowOf } from './frames';

/** A lap that takes longer than this is no lap to race against, s. */
const LONGEST = 600;
const ROOM = LONGEST * SIM_HZ;
/** No car covers this much in one step: it was put back on the road, m. */
const JUMP = 2.5;

/** Keeps every step of the lap that is being driven, and cuts it out from line to line. */
export class LapRecorder {
  /** Made on the first step: a race of the career never needs it. */
  private rows: Float32Array | null = null;
  private count = 0;
  /** What the lap clock said, and what it said at row 0: that row is the last one before the line, so a little below zero. */
  private clock = Infinity;
  private from = 0;
  private whole = true;
  /** The last step has crossed the line and begun a lap. */
  began = false;

  clear(): void {
    this.count = 0;
    this.clock = Infinity;
  }

  /**
   * After every step of the simulation. `clock`: time of the lap that runs, null before the first line. `ended`: time of
   * the lap that was completed in this step. Returns that lap as frames, the first and the last of them on the line itself.
   */
  step(state: CarState, clock: number | null, ended: number | null): Float32Array | null {
    const rows = (this.rows ??= new Float32Array(ROOM * CHANNELS));
    this.began = clock !== null && clock <= this.clock;
    if (clock === null) {
      this.clear();
      this.put(rows, state);
      return null;
    }
    if (!this.count) this.put(rows, state);
    this.put(rows, state);
    let lap: Float32Array | null = null;
    if (this.began) {
      // A file keeps whole milliseconds. Cut at that moment, no frame of the lap is out of its time.
      if (ended !== null && this.whole) lap = this.cut(rows, Math.round(ended * 1000) / 1000);
      // The next lap begins between the last two rows.
      rows.copyWithin(0, (this.count - 2) * CHANNELS, this.count * CHANNELS);
      this.count = 2;
      this.from = clock - SIM_DT;
      this.whole = true;
    }
    this.clock = clock;
    return lap;
  }

  private put(rows: Float32Array, state: CarState): void {
    if (this.count === ROOM) {
      // Only the last rows matter from here on: the next lap starts with them.
      this.whole = false;
      rows.copyWithin((ROOM - 2) * CHANNELS, (ROOM - 1) * CHANNELS);
      this.count--;
    }
    rowOf(state, rows, this.count++ * CHANNELS);
  }

  /** Frames at even distances over the whole lap: about `HZ`, and the last one is at its end. */
  private cut(rows: Float32Array, time: number): Float32Array {
    const frames = Math.max(2, Math.round(time * HZ) + 1), out = new Float32Array(frames * CHANNELS);
    for (let k = 0, o = 0; k < frames; k++, o += CHANNELS) {
      const u = ((time * k) / (frames - 1) - this.from) / SIM_DT, i = Math.min(Math.max(0, Math.floor(u)), this.count - 2);
      const a = i * CHANNELS, b = a + CHANNELS;
      let t = u - i;
      if (Math.abs(rows[a] - rows[b]) + Math.abs(rows[a + C.z] - rows[b + C.z]) > JUMP) t = Math.round(t);
      for (let c = 0; c < CHANNELS; c++) out[o + c] = rows[a + c] + (rows[b + c] - rows[a + c]) * t;
      out[o + C.flags] = rows[(t < 0.5 ? a : b) + C.flags];
    }
    straighten(out);
    return out;
  }
}

/** Two quaternions say the same when all signs are turned: here neighbours always agree, so numbers between them make sense. */
export function straighten(rows: Float32Array): void {
  for (let o = CHANNELS; o < rows.length; o += CHANNELS) {
    let dot = 0;
    for (let i = C.qx; i <= C.qw; i++) dot += rows[o + i] * rows[o + i - CHANNELS];
    if (dot < 0) for (let i = C.qx; i <= C.qw; i++) rows[o + i] = -rows[o + i];
  }
}
