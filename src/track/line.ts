import { clamp } from '../core/math';
import { GRAVITY } from '../sim/types';
import type { Track } from './track';

/** A path round the lap: sideways offset per track sample and the geometry that follows from it. */
export interface Path {
  readonly track: Track;
  /** Offset from the centre line per track sample, + left. */
  readonly offset: Float64Array;
  readonly x: Float64Array;
  readonly z: Float64Array;
  /** Curvature of the path itself, + left, and its length per centre-line metre. */
  readonly curvature: Float64Array;
  readonly stretch: Float64Array;
}

/** World points, curvature and stretch of the path at `offset` from the centre line. */
export function measurePath(track: Track, offset: Float64Array): Omit<Path, 'track' | 'offset'> {
  const N = track.count;
  const x = new Float64Array(N), z = new Float64Array(N);
  const curvature = new Float64Array(N), stretch = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    x[i] = track.px[i] + track.tz[i] * offset[i];
    z[i] = track.pz[i] - track.tx[i] * offset[i];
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
 * Fastest line through the lap for a typical car. Shared by the autopilot, by the
 * opponents and by the road mesh, which paints the rubbered-in groove along it.
 */
export class RacingLine implements Path {
  readonly offset: Float64Array;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly curvature: Float64Array;
  readonly stretch: Float64Array;

  /** `margin`: how close to the edge the middle of the car may come, m. On gravel it goes round sideways and takes more room. */
  constructor(readonly track: Track, margin = track.data.road === 'gravel' ? 1.55 : 1.2) {
    this.offset = fastestOffset(track, margin);
    const m = measurePath(track, this.offset);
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

/**
 * The car the line is drawn for, per kilogram: cornering, braking and drive in m/s^2, power in W,
 * drag in 1/m. A line of its own would save any of our cars 0.3 s a lap at most, so one serves all.
 */
const GRIP = 8.4, BRAKE = 7.2, DRIVE = 4, POWER = 250, DRAG = 0.00033;
/**
 * Price of a metre at curvature 1, s. Lap time alone hardly cares how the car gets to a
 * corner; this makes it take the wide, calm way in that drivers use.
 */
const CALM = 25;
/** Newton steps, and the weight of the barriers in the first and the last of them, s. */
const STEPS = 20, WALL_FROM = 0.1, WALL_TO = 1e-4;
/** Width of the banded matrix: the unknowns of a sample meet those up to two samples away. */
const BAND = 10;

/**
 * Minimises lap time over the offset and the squared speed of all samples at once. The road
 * edges and the friction circle are logarithmic barriers that fade from one Newton step to the
 * next, so the line stays smooth and inside them. Any sensible start ends up on the same line.
 */
function fastestOffset(track: Track, margin: number): Float64Array {
  const N = track.count;
  const { px, pz, tx, tz } = track;
  const lim = track.half.map((h) => Math.max(0.05, h - margin));
  const o = new Float64Array(N), e = new Float64Array(N);
  const x = new Float64Array(N), z = new Float64Array(N), len = new Float64Array(N), k = new Float64Array(N);
  const next = (i: number): number => (i + 1 < N ? i + 1 : 0);
  const prev = (i: number): number => (i ? i - 1 : N - 1);

  const shape = (): void => {
    for (let i = 0; i < N; i++) {
      x[i] = px[i] + tz[i] * o[i];
      z[i] = pz[i] - tx[i] * o[i];
    }
    for (let i = 0; i < N; i++) len[i] = Math.hypot(x[next(i)] - x[i], z[next(i)] - z[i]);
    for (let i = 0; i < N; i++) {
      const l = prev(i), r = next(i);
      const turn = (z[i] - z[l]) * (x[r] - x[i]) - (x[i] - x[l]) * (z[r] - z[i]);
      k[i] = (2 * turn) / (len[l] * len[i] * (len[l] + len[i]));
    }
  };
  /** Shares of the grip used sideways and along the road; the engine counts as a limit too. */
  const side = (i: number): number => (e[i] * k[i] + GRAVITY * track.bank[i]) / GRIP;
  const push = (i: number): number => (e[next(i)] - e[i]) / (2 * len[i]) + GRAVITY * track.grade[i] + DRAG * e[i];
  const perPush = (i: number, f: number): number => (f < 0 ? 1 / BRAKE : 1 / DRIVE + Math.sqrt(e[i]) / POWER);
  const fits = (): boolean => {
    for (let i = 0; i < N; i++) {
      const f = push(i);
      if (!(Math.abs(o[i]) < lim[i] && e[i] > 0 && side(i) ** 2 + (f * perPush(i, f)) ** 2 < 1)) return false;
    }
    return true;
  };

  shape();
  // Start at a crawl that the tightest corner allows with ease.
  e.fill((0.4 * GRIP) / k.reduce((m, v) => Math.max(m, Math.abs(v)), 0.001));

  // The loop is folded flat as 0, N-1, 1, N-2..., so neighbours stay close across the start line.
  const slot = Int32Array.from({ length: N }, (_, i) => (2 * i < N ? 4 * i : 4 * (N - i) - 2));
  const H = new Float64Array(2 * N * BAND), d = new Float64Array(2 * N);
  // Columns of the offset and speed of the sample behind, this one and the next, and gradients over them.
  const col = new Int32Array(6);
  const dk = new Float64Array(6), du = new Float64Array(6), dw = new Float64Array(6), dc = new Float64Array(6);

  const move = (by: number): void => {
    for (let i = 0; i < N; i++) {
      o[i] += by * d[slot[i]];
      e[i] += by * d[slot[i] + 1];
    }
    shape();
  };

  const calm = 2 * CALM * track.ds;
  for (let n = 0; n < STEPS; n++) {
    const wall = WALL_FROM * (WALL_TO / WALL_FROM) ** (n / (STEPS - 1));
    H.fill(0);
    d.fill(0);
    for (let i = 0; i < N; i++) {
      const l = prev(i), r = next(i);
      const p = slot[i], q = slot[r];
      col[0] = slot[l];
      col[1] = slot[l] + 1;
      col[2] = p;
      col[3] = p + 1;
      col[4] = q;
      col[5] = q + 1;
      const ax = x[i] - x[l], az = z[i] - z[l], bx = x[r] - x[i], bz = z[r] - z[i];
      const la = len[l], lb = len[i];
      const v = Math.sqrt(e[i]);

      // Growth of the segment behind and the one ahead as their ends move left.
      const aL = (az * tx[l] - ax * tz[l]) / la, aI = (ax * tz[i] - az * tx[i]) / la;
      const bI = (bz * tx[i] - bx * tz[i]) / lb, bR = (bx * tz[r] - bz * tx[r]) / lb;
      const c = 2 / (la * lb * (la + lb));
      const ka = -k[i] * (1 / la + 1 / (la + lb)), kb = -k[i] * (1 / lb + 1 / (la + lb));
      dk[0] = c * (tx[l] * bx + tz[l] * bz) + ka * aL;
      dk[2] = -c * (tx[i] * (ax + bx) + tz[i] * (az + bz)) + ka * aI + kb * bI;
      dk[4] = c * (tx[r] * ax + tz[r] * az) + kb * bR;

      // Time: each segment at the mean pace of its ends.
      const pace = 0.5 / v + 0.5 / Math.sqrt(e[r]);
      d[p] -= pace * bI;
      d[q] -= pace * bR;
      H[p * BAND] += pace / lb;
      H[q * BAND] += pace / lb;
      H[Math.max(p, q) * BAND + Math.abs(p - q)] -= pace / lb;
      d[p + 1] += (la + lb) / (4 * v * e[i]);
      H[(p + 1) * BAND] += (3 * (la + lb)) / (8 * v * e[i] * e[i]);

      // Friction circle.
      const u = side(i), f = push(i), per = perPush(i, f), w = f * per;
      const left = 1 - u * u - w * w;
      for (let a = 0; a < 6; a += 2) du[a] = (e[i] / GRIP) * dk[a];
      du[3] = k[i] / GRIP;
      const g = ((e[r] - e[i]) / (2 * lb * lb)) * per;
      dw[2] = -g * bI;
      dw[4] = -g * bR;
      dw[3] = (DRAG - 0.5 / lb) * per + (f > 0 ? f / (2 * v * POWER) : 0);
      dw[5] = (0.5 / lb) * per;
      for (let a = 0; a < 6; a++) dc[a] = 2 * (u * du[a] + w * dw[a]);
      const press = wall / left;
      for (let a = 0; a < 6; a++) {
        d[col[a]] -= calm * k[i] * dk[a] + press * dc[a];
        for (let b = 0; b <= a; b++) {
          const lo = Math.min(col[a], col[b]), hi = Math.max(col[a], col[b]);
          H[hi * BAND + hi - lo] += calm * dk[a] * dk[b] + press * (2 * (du[a] * du[b] + dw[a] * dw[b]) + (dc[a] * dc[b]) / left);
        }
      }

      // Road edges.
      const roomL = lim[i] - o[i], roomR = lim[i] + o[i];
      d[p] -= wall * (1 / roomL - 1 / roomR);
      H[p * BAND] += wall * (1 / roomL ** 2 + 1 / roomR ** 2);
    }
    solveBanded(H, d, BAND);

    // A full step nearly always fits; if not, back off until it is inside the limits again.
    move(1);
    for (let by = 0.5; by > 1e-9 && !fits(); by /= 2) move(-by);
  }
  return o;
}

/** Solves H y = d in place for a symmetric positive H stored as rows of [diagonal, 1 left of it, 2 left...]. */
function solveBanded(H: Float64Array, d: Float64Array, W: number): void {
  const n = d.length;
  for (let p = 0; p < n; p++) {
    const top = Math.min(W - 1, p);
    let y = d[p];
    for (let j = top; j >= 0; j--) {
      const q = p - j;
      let v = H[p * W + j];
      for (let m = j + 1; m <= top; m++) v -= H[p * W + m] * H[q * W + m - j];
      if (j) {
        H[p * W + j] = v / H[q * W];
        y -= H[p * W + j] * d[q];
      } else H[p * W] = Math.sqrt(v);
    }
    d[p] = y / H[p * W];
  }
  for (let p = n - 1; p >= 0; p--) {
    let y = d[p];
    for (let m = 1; m < W && p + m < n; m++) y -= H[(p + m) * W + m] * d[p + m];
    d[p] = y / H[p * W];
  }
}
