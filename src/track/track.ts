import { clamp, lerp, smoothstep } from '../core/math';
import { Surface, type GroundQuery, type GroundSample } from '../sim/types';
import type { TrackData } from './types';

/** Interpolated frame of the centre line at one lap distance. */
export interface TrackFrame {
  s: number;
  x: number;
  y: number;
  z: number;
  /** Unit tangent and unit left vector, horizontal. */
  tx: number;
  tz: number;
  lx: number;
  lz: number;
  /** 1/m, + turns left. */
  curvature: number;
  /** dy/ds. */
  grade: number;
  /** Lateral slope of the road: dh/d(lateral). */
  bank: number;
  half: number;
  barrierLeft: number;
  barrierRight: number;
  /** 0..1 presence of a kerb on each side. */
  kerbLeft: number;
  kerbRight: number;
  /** Width of the paved run-off beyond the asphalt edge on each side, m. */
  pavedLeft: number;
  pavedRight: number;
  /** 0 outside, 1 inside a tunnel. */
  tunnel: number;
  /** 1 on gravel, 0 on asphalt. In between for a few metres where one becomes the other: for looks, the physics switches in the middle. */
  gravel: number;
  /** Above a half on the deck of a timber bridge. It counts as `gravel` too: it drives the same. */
  planks: number;
}

export const makeFrame = (): TrackFrame => ({
  s: 0, x: 0, y: 0, z: 0, tx: 0, tz: 1, lx: 1, lz: 0, curvature: 0, grade: 0, bank: 0,
  half: 5, barrierLeft: 8, barrierRight: -8, kerbLeft: 0, kerbRight: 0, pavedLeft: 0, pavedRight: 0, tunnel: 0, gravel: 0, planks: 0,
});

const KERB_HEIGHT = 0.045;
/** Beyond the kerb the ground flattens out over this distance. */
const VERGE_BLEND = 2.5;

/** Paved run-off reaches its full width over this distance along the road. */
const RUNOFF_TAPER = 22;

/** Kerb cross-section: a ramp up from the asphalt, a flat top, and a drop to the verge. */
const kerbProfile = (t: number): number => (t < 0.4 ? t / 0.4 : t < 0.75 ? 1 : (1 - t) / 0.25);

/**
 * The road as one continuous function of (s, lateral). Physics, road mesh,
 * terrain, autopilot and lap timing all read this class, so they always agree.
 */
export class Track implements GroundQuery {
  readonly length: number;
  /** Number of samples and their spacing, about 2 m. */
  readonly count: number;
  readonly ds: number;
  readonly px: Float64Array;
  readonly py: Float64Array;
  readonly pz: Float64Array;
  readonly tx: Float64Array;
  readonly tz: Float64Array;
  readonly grade: Float64Array;
  readonly curvature: Float64Array;
  readonly bank: Float64Array;
  readonly half: Float64Array;
  readonly barrierL: Float64Array;
  readonly barrierR: Float64Array;
  readonly kerbL: Float64Array;
  readonly kerbR: Float64Array;
  readonly pavedL: Float64Array;
  readonly pavedR: Float64Array;
  readonly gravel: Float64Array;
  readonly planks: Float64Array;

  private readonly f = makeFrame();

  constructor(readonly data: TrackData) {
    const { nodes } = data;
    const n = nodes.length;
    // Closed uniform cubic B-spline: C2, so curvature and vertical curvature are continuous.
    const evalAt = (u: number, get: (i: number) => number): number => {
      const i = Math.floor(u);
      const t = u - i;
      const a = get((i + n - 1) % n), b = get(i % n), c = get((i + 1) % n), d = get((i + 2) % n);
      const t2 = t * t, t3 = t2 * t;
      return (a * (1 - 3 * t + 3 * t2 - t3) + b * (4 - 6 * t2 + 3 * t3) + c * (1 + 3 * t + 3 * t2 - 3 * t3) + d * t3) / 6;
    };
    const X = (i: number): number => nodes[i].x;
    const Y = (i: number): number => nodes[i].y;
    const Z = (i: number): number => nodes[i].z;

    // Horizontal arc length over a fine parameter grid.
    const fine = n * 200;
    const acc = new Float64Array(fine + 1);
    let ox = evalAt(0, X), oz = evalAt(0, Z);
    for (let k = 1; k <= fine; k++) {
      const u = (k / fine) * n;
      const x = evalAt(u % n, X), z = evalAt(u % n, Z);
      acc[k] = acc[k - 1] + Math.hypot(x - ox, z - oz);
      ox = x;
      oz = z;
    }
    this.length = acc[fine];
    this.count = Math.round(this.length / 2);
    this.ds = this.length / this.count;
    const N = this.count;
    const arr = (): Float64Array => new Float64Array(N);
    this.px = arr();
    this.py = arr();
    this.pz = arr();
    this.tx = arr();
    this.tz = arr();
    this.grade = arr();
    this.curvature = arr();
    this.bank = arr();
    this.half = arr();
    this.barrierL = arr();
    this.barrierR = arr();
    this.kerbL = arr();
    this.kerbR = arr();
    this.pavedL = arr();
    this.pavedR = arr();
    this.gravel = arr();
    this.planks = arr();

    let k = 0;
    for (let i = 0; i < N; i++) {
      const target = (i * this.ds + data.startOffset) % this.length;
      if (i === 0 || target < acc[k]) k = 0;
      while (acc[k + 1] < target) k++;
      const u = (((k + (target - acc[k]) / (acc[k + 1] - acc[k])) / fine) * n) % n;
      this.px[i] = evalAt(u, X);
      this.py[i] = evalAt(u, Y);
      this.pz[i] = evalAt(u, Z);
      const half = evalAt(u, (j) => nodes[j].half ?? data.half);
      this.half[i] = half;
      this.barrierL[i] = half + evalAt(u, (j) => nodes[j].left ?? data.runoff);
      this.barrierR[i] = -(half + evalAt(u, (j) => nodes[j].right ?? data.runoff));
      this.bank[i] = evalAt(u, (j) => nodes[j].bank ?? 0);
    }
    const at = (a: Float64Array, i: number): number => a[(i + N) % N];
    for (let i = 0; i < N; i++) {
      const dx = at(this.px, i + 1) - at(this.px, i - 1);
      const dz = at(this.pz, i + 1) - at(this.pz, i - 1);
      const l = Math.hypot(dx, dz);
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
      this.grade[i] = (at(this.py, i + 1) - at(this.py, i - 1)) / (2 * this.ds);
    }
    for (let i = 0; i < N; i++) {
      const ax = at(this.tx, i - 1), az = at(this.tz, i - 1), bx = at(this.tx, i + 1), bz = at(this.tz, i + 1);
      this.curvature[i] = Math.asin(clamp(az * bx - ax * bz, -1, 1)) / (2 * this.ds);
    }
    // Banking and kerbs follow the curvature averaged over a car-length scale.
    const smooth = (src: Float64Array, w: number): Float64Array => {
      const out = arr();
      for (let i = 0; i < N; i++) {
        let sum = 0;
        for (let j = -w; j <= w; j++) sum += at(src, i + j);
        out[i] = sum / (2 * w + 1);
      }
      return out;
    };
    const soft = smooth(smooth(this.curvature, 10), 10);
    for (let i = 0; i < N; i++) {
      // Turning left lowers the left side.
      this.bank[i] = -(clamp(soft[i] * data.superelevation, -data.maxBank, data.maxBank) + this.bank[i]);
    }
    const near = smooth(this.curvature, 6);
    const ahead = arr();
    for (let i = 0; i < N; i++) {
      const c = near[i];
      // Inside of the corner, plus the outside where the corner opens onto a straight.
      this.kerbL[i] = smoothstep(0.006, 0.009, c);
      this.kerbR[i] = smoothstep(0.006, 0.009, -c);
      ahead[i] = c;
    }
    const exit = (i: number, sign: number): number => {
      const now = ahead[i] * sign;
      const before = at(ahead, i - 12) * sign;
      return smoothstep(0.008, 0.013, before) * (now < before ? 1 : 0);
    };
    const el = arr(), er = arr();
    for (let i = 0; i < N; i++) {
      er[i] = exit(i, 1);
      el[i] = exit(i, -1);
    }
    const sl = smooth(el, 4), sr = smooth(er, 4);
    for (let i = 0; i < N; i++) {
      this.kerbL[i] = Math.max(this.kerbL[i], sl[i]);
      this.kerbR[i] = Math.max(this.kerbR[i], sr[i]);
    }
    if (data.road === 'gravel') {
      this.gravel.fill(1);
      const lay = (ranges: TrackData['tarmac'], on: Float64Array, value: number): void => {
        for (const r of ranges ?? []) {
          const len = this.wrap(r.to - r.from);
          for (let i = 0; i < N; i++) if (this.wrap(i * this.ds - r.from) < len) on[i] = value;
        }
      };
      lay(data.tarmac, this.gravel, 0);
      lay(data.planks, this.planks, 1);
      for (let i = 0; i < N; i++) if (this.gravel[i]) this.kerbL[i] = this.kerbR[i] = 0;
    }
    for (const r of data.runoffs ?? []) {
      const len = this.wrap(r.to - r.from);
      const out = r.side === 'left' ? this.pavedL : this.pavedR;
      for (let i = 0; i < N; i++) {
        const d = this.wrap(i * this.ds - r.from);
        if (d < len) out[i] = Math.max(out[i], r.width * smoothstep(0, RUNOFF_TAPER, Math.min(d, len - d)));
      }
    }
  }

  wrap(s: number): number {
    const r = s % this.length;
    return r < 0 ? r + this.length : r;
  }

  /** Shortest signed distance from a to b along the lap. */
  delta(a: number, b: number): number {
    let d = (b - a) % this.length;
    if (d > this.length / 2) d -= this.length;
    if (d < -this.length / 2) d += this.length;
    return d;
  }

  /** 0..1 how far inside a tunnel lap distance s is, with a short ramp at the portals. */
  tunnelAt(s: number): number {
    let best = 0;
    for (const t of this.data.tunnels) {
      const len = this.wrap(t.to - t.from);
      const d = this.wrap(s - t.from);
      if (d <= len) best = Math.max(best, Math.min(1, Math.min(d, len - d) / 12));
    }
    return best;
  }

  frameAt(s: number, out: TrackFrame): TrackFrame {
    const N = this.count;
    const ds = this.ds;
    const w = this.wrap(s);
    const i = Math.min(N - 1, Math.floor(w / ds));
    const j = (i + 1) % N;
    const t = w / ds - i;
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = (t3 - 2 * t2 + t) * ds, h01 = -2 * t3 + 3 * t2, h11 = (t3 - t2) * ds;
    out.s = w;
    out.x = h00 * this.px[i] + h10 * this.tx[i] + h01 * this.px[j] + h11 * this.tx[j];
    out.z = h00 * this.pz[i] + h10 * this.tz[i] + h01 * this.pz[j] + h11 * this.tz[j];
    out.y = h00 * this.py[i] + h10 * this.grade[i] + h01 * this.py[j] + h11 * this.grade[j];
    let tx = lerp(this.tx[i], this.tx[j], t), tz = lerp(this.tz[i], this.tz[j], t);
    const l = Math.hypot(tx, tz);
    tx /= l;
    tz /= l;
    out.tx = tx;
    out.tz = tz;
    out.lx = tz;
    out.lz = -tx;
    out.curvature = lerp(this.curvature[i], this.curvature[j], t);
    out.grade = lerp(this.grade[i], this.grade[j], t);
    out.bank = lerp(this.bank[i], this.bank[j], t);
    out.half = lerp(this.half[i], this.half[j], t);
    out.barrierLeft = lerp(this.barrierL[i], this.barrierL[j], t);
    out.barrierRight = lerp(this.barrierR[i], this.barrierR[j], t);
    out.kerbLeft = lerp(this.kerbL[i], this.kerbL[j], t);
    out.kerbRight = lerp(this.kerbR[i], this.kerbR[j], t);
    out.pavedLeft = lerp(this.pavedL[i], this.pavedL[j], t);
    out.pavedRight = lerp(this.pavedR[i], this.pavedR[j], t);
    out.gravel = lerp(this.gravel[i], this.gravel[j], t);
    out.planks = lerp(this.planks[i], this.planks[j], t);
    return out;
  }

  /** Lap distance of the closest centre-line point. NaN hint searches the whole lap. */
  project(x: number, z: number, hint: number, out: TrackFrame): number {
    let s = hint;
    if (!(s === s)) {
      let best = Infinity, bi = 0;
      for (let i = 0; i < this.count; i++) {
        const d = (this.px[i] - x) ** 2 + (this.pz[i] - z) ** 2;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      s = bi * this.ds;
    }
    for (let k = 0; k < 6; k++) {
      this.frameAt(s, out);
      const dx = x - out.x, dz = z - out.z;
      const along = dx * out.tx + dz * out.tz;
      const lat = dx * out.lx + dz * out.lz;
      const step = clamp(along / Math.max(0.35, 1 - out.curvature * lat), -6, 6);
      s += step;
      if (Math.abs(step) < 1e-4) break;
    }
    s = this.wrap(s);
    this.frameAt(s, out);
    return (x - out.x) * out.lx + (z - out.z) * out.lz;
  }

  /** Height offset from the centre line, lateral slope and surface at an offset from the centre. */
  profile(f: TrackFrame, lateral: number, out: { h: number; slope: number; surface: Surface }): void {
    const side = lateral >= 0 ? 1 : -1;
    const a = Math.abs(lateral);
    const kw = this.data.kerbWidth;
    let h = lateral * f.bank;
    let slope = f.bank;
    const deck = f.planks > 0.5;
    let surface = deck ? Surface.Planks : f.gravel > 0.5 ? Surface.Gravel : Surface.Asphalt;
    if (a > f.half) {
      const kerb = side > 0 ? f.kerbLeft : f.kerbRight;
      const t = (a - f.half) / kw;
      if (kerb > 0.25 && t < 1) {
        surface = Surface.Kerb;
        const kh = KERB_HEIGHT * kerb;
        h += kerbProfile(t) * kh;
        if (t < 0.4) slope += (side * kh) / (0.4 * kw);
        else if (t > 0.75) slope -= (side * kh) / (0.25 * kw);
      } else {
        if (!deck && a - f.half > (side > 0 ? f.pavedLeft : f.pavedRight)) surface = Surface.Grass;
        // The verge keeps the bank next to the road and flattens towards the barrier.
        const d = a - f.half;
        const e = Math.min(d, VERGE_BLEND);
        const lost = (e * e) / (2 * VERGE_BLEND) + Math.max(0, d - VERGE_BLEND);
        h -= side * f.bank * lost;
        slope -= f.bank * Math.min(1, d / VERGE_BLEND);
      }
    }
    out.h = h;
    out.slope = slope;
    out.surface = surface;
  }

  private readonly prof = { h: 0, slope: 0, surface: Surface.Asphalt };

  sample(x: number, z: number, hintS: number, out: GroundSample): void {
    const f = this.f;
    const lat = this.project(x, z, hintS, f);
    this.profile(f, lat, this.prof);
    const grade = f.grade / Math.max(0.35, 1 - f.curvature * lat);
    const nx = -(grade * f.tx + this.prof.slope * f.lx);
    const nz = -(grade * f.tz + this.prof.slope * f.lz);
    const l = Math.sqrt(nx * nx + 1 + nz * nz);
    out.height = f.y + this.prof.h;
    out.normal.x = nx / l;
    out.normal.y = 1 / l;
    out.normal.z = nz / l;
    out.surface = this.prof.surface;
    out.s = f.s;
    out.lateral = lat;
    out.barrierLeft = f.barrierLeft;
    out.barrierRight = f.barrierRight;
    out.leftX = f.lx;
    out.leftZ = f.lz;
  }

  /** World position of (s, lateral) on the road surface. */
  point(s: number, lateral: number, out: { x: number; y: number; z: number }): void {
    const f = this.frameAt(s, this.f);
    this.profile(f, lateral, this.prof);
    out.x = f.x + f.lx * lateral;
    out.z = f.z + f.lz * lateral;
    out.y = f.y + this.prof.h;
  }

  /** Heading of the road at s in the convention of Vehicle.place. */
  yawAt(s: number): number {
    const f = this.frameAt(s, this.f);
    return Math.atan2(f.tx, f.tz);
  }
}
