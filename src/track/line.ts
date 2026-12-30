import { clamp } from '../core/math';
import { makeFrame, type Track } from './track';

export interface Path {
  readonly track: Track;
  readonly offset: Float64Array;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly curvature: Float64Array;
  readonly stretch: Float64Array;
}

export function measurePath(track: Track, o: Float64Array): Omit<Path, 'track' | 'offset'> {
  const N = track.count;
  const x = new Float64Array(N), z = new Float64Array(N), curvature = new Float64Array(N), stretch = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    x[i] = track.px[i] + track.tz[i] * o[i];
    z[i] = track.pz[i] - track.tx[i] * o[i];
  }
  const raw = new Float64Array(N);
  const w = 3;
  for (let i = 0; i < N; i++) {
    const a = (i + N - w) % N, b = (i + w) % N;
    const ax = x[i] - x[a], az = z[i] - z[a];
    const bx = x[b] - x[i], bz = z[b] - z[i];
    const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    raw[i] = (2 * Math.asin(clamp((az * bx - ax * bz) / (la * lb), -1, 1))) / (la + lb);
    stretch[i] = lb / (w * track.ds);
  }
  for (let i = 0; i < N; i++) {
    let sum = 0;
    for (let j = -3; j <= 3; j++) sum += raw[(i + j + N) % N];
    curvature[i] = sum / 7;
  }
  return { x, z, curvature, stretch };
}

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

  constructor(readonly track: Track, margin = 1.2) {
    const N = track.count;
    const f = makeFrame();
    let o = new Float64Array(0);
    // For an offset o(s) the path curvature is about k + o'' + k*k*o. Minimise its square sum
    // by coordinate descent, coarse to fine so that long bends settle quickly.
    for (const step of [16, 8, 4, 2, 1]) {
      const m = step === 1 ? N : Math.floor(N / step);
      const h = track.length / m;
      const size = o.length;
      const next = new Float64Array(m), lim = new Float64Array(m), k2 = new Float64Array(m), e = new Float64Array(m);
      for (let i = 0; i < m; i++) {
        track.frameAt(i * h, f);
        lim[i] = f.half - margin;
        // Average the road curvature over the cell so a coarse grid sees the whole bend.
        let k = 0;
        for (let j = 0; j < step; j++) k += track.curvature[(Math.round((i * h) / track.ds) + j - (step >> 1) + N) % N] / step;
        k2[i] = k * k;
        e[i] = k;
        if (size) {
          const u = (i / m) * size;
          const a = Math.floor(u);
          next[i] = o[a % size] + (o[(a + 1) % size] - o[a % size]) * (u - a);
        }
      }
      const c = 1 / (h * h);
      for (let i = 0; i < m; i++) e[i] += c * (next[(i + m - 1) % m] + next[(i + 1) % m] - 2 * next[i]) + k2[i] * next[i];
      const passes = step === 16 ? 5000 : step === 8 ? 2500 : step === 4 ? 1200 : 300;
      for (let p = 0; p < passes; p++)
        for (let i = 0; i < m; i++) {
          const l = i ? i - 1 : m - 1, r = i + 1 < m ? i + 1 : 0;
          const b = k2[i] - 2 * c;
          const want = clamp(next[i] - (c * (e[l] + e[r]) + b * e[i]) / (2 * c * c + b * b), -lim[i], lim[i]);
          const d = want - next[i];
          next[i] = want;
          e[l] += c * d;
          e[r] += c * d;
          e[i] += b * d;
        }
      o = next;
    }
    this.offset = o;
    const m = measurePath(track, o);
    this.x = m.x;
    this.z = m.z;
    this.curvature = m.curvature;
    this.stretch = m.stretch;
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
