import { S, lerpState, type CarState } from '../core/carstate';
import { STATE_SIZE } from '../sim/vehicle';

/** No car covers this much between two frames, m. */
const JUMP = 9;

/**
 * Ring buffer of car snapshots. At 30 Hz a car costs about 500 kB per minute
 * and playback through CarView.apply is identical to the live picture.
 */
export class StateRecorder {
  private readonly data: Float32Array;
  private head = 0;
  count = 0;

  /** `every` = simulation steps between frames (4 = 30 Hz). */
  constructor(readonly cars: number, seconds: number, readonly every = 4, private readonly stepHz = 120) {
    this.capacity = Math.ceil((seconds * stepHz) / every);
    this.data = new Float32Array(this.capacity * cars * STATE_SIZE);
  }

  readonly capacity: number;

  /** Seconds of recording available. */
  get duration(): number {
    return (Math.max(0, this.count - 1) * this.every) / this.stepHz;
  }

  clear(): void {
    this.head = this.count = 0;
  }

  /** Feed every simulation step; keeps one in `every`. `write(i, out, offset)` stores car i. */
  record(tick: number, write: (car: number, out: Float32Array, offset: number) => void): void {
    if (tick % this.every !== 0) return;
    for (let c = 0; c < this.cars; c++) write(c, this.data, (this.head * this.cars + c) * STATE_SIZE);
    this.head = (this.head + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
  }

  /** State of a car `time` seconds after the oldest frame. */
  sample(car: number, time: number, out: CarState): CarState {
    const u = Math.min(Math.max(0, (time * this.stepHz) / this.every), Math.max(0, this.count - 1));
    const i = Math.min(Math.floor(u), Math.max(0, this.count - 2));
    const a = this.frame(i, car), b = this.frame(Math.min(i + 1, this.count - 1), car);
    // A car put back on the road jumps: show one place or the other, not a flight between them.
    const jump = Math.abs(a[S.x] - b[S.x]) + Math.abs(a[S.z] - b[S.z]) > JUMP;
    return lerpState(a, b, jump ? Math.round(u - i) : u - i, out);
  }

  private frame(i: number, car: number): CarState {
    const slot = (this.head - this.count + i + this.capacity * 2) % this.capacity;
    const o = (slot * this.cars + car) * STATE_SIZE;
    return this.data.subarray(o, o + STATE_SIZE);
  }
}
