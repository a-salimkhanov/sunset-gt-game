import { clamp } from '../core/math';
import type { Track } from './track';

/**
 * Minimum-curvature line through the lap. Shared by the autopilot, by future
 * opponents and by the road mesh, which paints the rubbered-in groove along it.
 */
export class RacingLine {
  /** Offset from the centre line per track sample, + left. */
  readonly offset: Float64Array;
  /** Curvature of the line itself, + left, and its length per centre-line metre. */
  readonly curvature: Float64Array;
  readonly stretch: Float64Array;
  readonly x: Float64Array;
  readonly z: Float64Array;

  constructor(readonly track: Track, margin = 1.35) {
    const N = track.count;
    let o = new Float64Array(0);
    let size = 0;
    for (const step of [16, 8, 4, 2, 1]) {
      const m = Math.floor(N / step);
      const idx = (i: number): number => Math.round((i * N) / m) % N;
      const next = new Float64Array(m);
      for (let i = 0; i < m && size; i++) {
        const u = (i / m) * size;
        const a = Math.floor(u);
        next[i] = o[a % size] + (o[(a + 1) % size] - o[a % size]) * (u - a);
      }
      const px = new Float64Array(m), pz = new Float64Array(m);
      const put = (i: number): void => {
        const k = idx(i);
        px[i] = track.px[k] + track.tz[k] * next[i];
        pz[i] = track.pz[k] - track.tx[k] * next[i];
      };
      for (let i = 0; i < m; i++) put(i);
      const passes = step === 16 ? 3000 : step === 8 ? 800 : 200;
      for (let p = 0; p < passes; p++)
        for (let i = 0; i < m; i++) {
          const k = idx(i);
          const a = (i + m - 2) % m, b = (i + m - 1) % m, c = (i + 1) % m, d = (i + 2) % m;
          const qx = (4 * (px[b] + px[c]) - px[a] - px[d]) / 6;
          const qz = (4 * (pz[b] + pz[c]) - pz[a] - pz[d]) / 6;
          const lx = track.tz[k], lz = -track.tx[k];
          const want = (qx - track.px[k]) * lx + (qz - track.pz[k]) * lz;
          const lim = track.half[k] - margin;
          next[i] = clamp(want, -lim, lim);
          put(i);
        }
      o = next;
      size = m;
    }
    this.offset = o;
    this.x = new Float64Array(N);
    this.z = new Float64Array(N);
    this.curvature = new Float64Array(N);
    this.stretch = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      this.x[i] = track.px[i] + track.tz[i] * o[i];
      this.z[i] = track.pz[i] - track.tx[i] * o[i];
    }
    const raw = new Float64Array(N);
    const w = 3;
    for (let i = 0; i < N; i++) {
      const a = (i + N - w) % N, b = (i + w) % N;
      const ax = this.x[i] - this.x[a], az = this.z[i] - this.z[a];
      const bx = this.x[b] - this.x[i], bz = this.z[b] - this.z[i];
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      raw[i] = (2 * Math.asin(clamp((az * bx - ax * bz) / (la * lb), -1, 1))) / (la + lb);
      this.stretch[i] = lb / (w * track.ds);
    }
    for (let i = 0; i < N; i++) {
      let sum = 0;
      for (let j = -3; j <= 3; j++) sum += raw[(i + j + N) % N];
      this.curvature[i] = sum / 7;
    }
  }

  private at(a: Float64Array, s: number): number {
    const u = this.track.wrap(s) / this.track.ds;
    const i = Math.floor(u);
    const N = this.track.count;
    const p = a[i % N], q = a[(i + 1) % N];
    return p + (q - p) * (u - i);
  }

  offsetAt(s: number): number {
    return this.at(this.offset, s);
  }
  curvatureAt(s: number): number {
    return this.at(this.curvature, s);
  }
  pointAt(s: number, out: { x: number; z: number }): void {
    out.x = this.at(this.x, s);
    out.z = this.at(this.z, s);
  }
}
