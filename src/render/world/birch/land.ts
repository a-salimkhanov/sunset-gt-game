import { clamp, lerp, saturate, smoothstep } from '../../../core/math';
import { makeFrame, type Track, type TrackFrame } from '../../../track/track';
import { noise2 } from '../pass/terrain';
import { inRange } from './range';
import { BRIDGE, BROOK, PADS, POND, WATER_Y, barrierAt, padAt } from './layout';

/** The ground beside the road belongs to the road mesh up to this distance behind the barrier; the land takes over there. */
export const VERGE = 2.6;

export interface Place {
  /** Lap distance, signed offset from the centre line, distance to it. */
  s: number;
  lateral: number;
  dist: number;
  side: 1 | -1;
  /** Metres behind the edge of the road mesh, negative on it. */
  d: number;
}

const CELL = 12;
const PAD_LIST = Object.values(PADS);

/** The shape of the land as a function, for meshes, trees, buildings and tests. No three.js in here. */
export class Land {
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  private readonly f: TrackFrame = makeFrame();
  private readonly prof = { h: 0, slope: 0, surface: 0 };
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  /** For every cell: the nearest track sample, and the smooth height the roads around give the land. */
  private readonly index: Int32Array;
  private readonly broad: Float32Array;
  private readonly far: Float32Array;

  constructor(readonly track: Track, readonly margin = 420) {
    const { px, pz, py, count } = track;
    const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let i = 0; i < count; i++) {
      b.minX = Math.min(b.minX, px[i]);
      b.maxX = Math.max(b.maxX, px[i]);
      b.minZ = Math.min(b.minZ, pz[i]);
      b.maxZ = Math.max(b.maxZ, pz[i]);
    }
    this.bounds = b;
    this.banks = [this.raise(1), this.raise(-1)];
    this.x0 = b.minX - margin;
    this.z0 = b.minZ - margin;
    this.nx = Math.ceil((b.maxX + margin - this.x0) / CELL) + 2;
    this.nz = Math.ceil((b.maxZ + margin - this.z0) / CELL) + 2;
    this.index = new Int32Array(this.nx * this.nz);
    this.broad = new Float32Array(this.nx * this.nz);
    this.far = new Float32Array(this.nx * this.nz);
    const coarse: number[] = [];
    for (let i = 0; i < count; i += 9) coarse.push(i);
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i * CELL, z = this.z0 + j * CELL;
        let sum = 0, all = 0, best = Infinity, at = 0;
        for (const k of coarse) {
          const d2 = (px[k] - x) ** 2 + (pz[k] - z) ** 2, w = 1 / ((d2 + 500) * (d2 + 500));
          sum += py[k] * w;
          all += w;
          if (d2 < best) {
            best = d2;
            at = k;
          }
        }
        this.index[j * this.nx + i] = at;
        this.far[j * this.nx + i] = Math.sqrt(best);
        this.broad[j * this.nx + i] = sum / all;
      }
  }

  private smooth(x: number, z: number): number {
    const u = clamp((x - this.x0) / CELL, 0, this.nx - 1.001), v = clamp((z - this.z0) / CELL, 0, this.nz - 1.001);
    const i = Math.floor(u), j = Math.floor(v), k = j * this.nx + i, h = this.broad;
    return lerp(lerp(h[k], h[k + 1], u - i), lerp(h[k + this.nx], h[k + this.nx + 1], u - i), v - j);
  }

  /** Distance to the road, give or take 14 m: enough to pass over most of the land quickly. */
  roughly(x: number, z: number): number {
    const i = clamp(Math.round((x - this.x0) / CELL), 0, this.nx - 1), j = clamp(Math.round((z - this.z0) / CELL), 0, this.nz - 1);
    return this.far[j * this.nx + i];
  }

  /** Lateral distance from the centre line where the road mesh ends. */
  edgeAt(s: number, side: number): number {
    const f = this.track.frameAt(s, this.f);
    return (side > 0 ? f.barrierLeft : -f.barrierRight) + VERGE;
  }

  nearest(x: number, z: number, out: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 }): Place {
    const { track, f } = this;
    const i = clamp(Math.round((x - this.x0) / CELL), 0, this.nx - 1), j = clamp(Math.round((z - this.z0) / CELL), 0, this.nz - 1);
    let k = this.index[j * this.nx + i];
    // The cell knows the neighbourhood; a short walk finds the nearest sample from there.
    const d2 = (n: number): number => {
      const m = ((n % track.count) + track.count) % track.count;
      return (track.px[m] - x) ** 2 + (track.pz[m] - z) ** 2;
    };
    let best = d2(k);
    for (const step of [8, 4, 2, 1]) for (;;) {
      const a = d2(k - step), b = d2(k + step);
      if (a < best && a <= b) {
        best = a;
        k -= step;
      } else if (b < best) {
        best = b;
        k += step;
      } else break;
    }
    const s = track.wrap(k * track.ds);
    track.frameAt(s, f);
    if (best > 90 * 90) {
      out.s = s;
      out.dist = Math.sqrt(best);
      out.lateral = Math.sign((x - f.x) * f.lx + (z - f.z) * f.lz) * out.dist;
    } else {
      out.lateral = track.project(x, z, s, f);
      out.s = f.s;
      out.dist = Math.hypot(x - f.x, z - f.z);
    }
    out.side = out.lateral >= 0 ? 1 : -1;
    out.d = out.dist - (out.side > 0 ? f.barrierLeft : -f.barrierRight) - VERGE;
    return out;
  }

  /** Metres from the edge of the water, negative in it. A large number where no water is near. */
  shore(x: number, z: number): number {
    const w = this.wet, u = (x - w.x0) / w.cell, v = (z - w.z0) / w.cell;
    if (!(u >= 0 && v >= 0 && u < w.nx - 1 && v < w.nz - 1)) return 99;
    const i = Math.floor(u), j = Math.floor(v), k = j * w.nx + i, m = w.map;
    return lerp(lerp(m[k], m[k + 1], u - i), lerp(m[k + w.nx], m[k + w.nx + 1], u - i), v - j);
  }

  /** The distance above on a grid: it is asked for a million times. */
  private readonly wet = ((): { x0: number; z0: number; cell: number; nx: number; nz: number; map: Float32Array } => {
    const cell = 3, M = 66, legs = BROOK.slice(1).map((b, i) => ({ ...BROOK[i], ex: b.x - BROOK[i].x, ez: b.z - BROOK[i].z, dw: b.w - BROOK[i].w, l2: (b.x - BROOK[i].x) ** 2 + (b.z - BROOK[i].z) ** 2 })), c = Math.cos(POND.yaw), s = Math.sin(POND.yaw);
    const xs = [...BROOK.map((b) => b.x), POND.x - POND.rx], zs = [...BROOK.map((b) => b.z), POND.z - POND.rz], x0 = Math.min(...xs) - M, z0 = Math.min(...zs) - M;
    const nx = Math.ceil((Math.max(...xs) + M - x0) / cell), nz = Math.ceil((Math.max(...zs) + M - z0) / cell), map = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * cell, z = z0 + j * cell, dx = x - POND.x, dz = z - POND.z;
        const u = (dx * c - dz * s) / POND.rx, v = (dx * s + dz * c) / POND.rz;
        let best = (Math.sqrt(u * u + v * v) - 1) * Math.min(POND.rx, POND.rz);
        for (const { x: ax, z: az, w, ex, ez, dw, l2 } of legs) {
          const t = saturate(((x - ax) * ex + (z - az) * ez) / l2), qx = x - ax - ex * t, qz = z - az - ez * t;
          best = Math.min(best, Math.sqrt(qx * qx + qz * qz) - w - dw * t);
        }
        // A shore is never drawn with a ruler.
        map[j * nx + i] = best + (noise2(x / 9, z / 9, 41) - 0.5) * 3.4;
      }
    return { x0, z0, cell, nx, nz, map };
  })();

  /** Height of the ground between the barrier and the land: a bank of earth where nothing else closes the road. */
  verge(f: TrackFrame, lateral: number): number {
    const side = lateral >= 0 ? 1 : -1, a = Math.abs(lateral), wall = side > 0 ? f.barrierLeft : -f.barrierRight;
    this.track.profile(f, lateral, this.prof);
    let h = f.y + this.prof.h;
    const over = a - wall;
    if (over > -0.7) h += this.bankAt(f.s, side) * smoothstep(-0.55, 0.35, over) * (1 - 0.55 * smoothstep(0.9, VERGE, over));
    // The brook has washed out the ground on both sides of the bridge.
    if (over > 0) {
      const wet = this.span(f.s);
      if (wet > 0) h = lerp(h, Math.min(h, WATER_Y - 1.2), wet * smoothstep(0, 0.5, over));
    }
    return h;
  }

  /** Height of the earth bank at a place, m. Its crest is uneven, and it runs out softly where another fence begins. */
  bankAt(s: number, side: number): number {
    const u = this.track.wrap(s), i = Math.floor(u), b = side > 0 ? this.banks[0] : this.banks[1];
    return lerp(b[i], b[i + 1], u - i);
  }

  /** For every metre of the lap, left and right. */
  private readonly banks: Float32Array[];
  private raise(side: number): Float32Array {
    const n = Math.ceil(this.track.length) + 1, on = Float32Array.from({ length: n }, (_, s) => (barrierAt(this.track, this.track.wrap(s), side) === 'bank' ? 1 : 0));
    return Float32Array.from({ length: n + 1 }, (_, s) => {
      let v = 0;
      for (let o = -5; o <= 5; o++) v += on[(s + o + n) % n] / 11;
      return v * (0.62 + 0.3 * noise2(s / 7, side * 5 + 9, 42));
    });
  }

  /** 1 where the road is in the air over the brook. */
  span(s: number): number {
    if (!inRange(this.track, s, BRIDGE, 4)) return 0;
    const { track } = this, a = track.delta(BRIDGE.from, s), b = track.delta(s, BRIDGE.to);
    return smoothstep(-1.5, 2.5, Math.min(a, b));
  }

  private readonly here: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 };

  height(x: number, z: number, at: Place = this.nearest(x, z, this.here)): number {
    const { s, side, dist } = at, f = this.track.frameAt(s, this.f), d = Math.max(0, at.d);
    const edgeY = this.verge(f, side * ((side > 0 ? f.barrierLeft : -f.barrierRight) + VERGE));
    // Hills further out close the view, so that the edge of the world never shows.
    const hills = smoothstep(150, 460, dist) * (10 + 34 * noise2(x / 190, z / 190, 43));
    const roll = (noise2(x / 46, z / 46, 44) - 0.5) * 5.2 * smoothstep(4, 46, d) + (noise2(x / 9, z / 9, 45) - 0.5) * 0.9 * smoothstep(0.5, 7, d);
    const pad = padAt(this.track, PAD_LIST, s, side, d);
    let y = lerp(edgeY, this.smooth(x, z) - 0.2, smoothstep(0, 34, d)) + (roll + hills) * (1 - pad);
    // People and houses beside a bend stand level with it.
    if (pad > 0) y = lerp(y, f.y - 0.15 + 0.35 * noise2(x / 14, z / 14, 46), pad * smoothstep(0, 5, d));
    const w = this.shore(x, z);
    if (w < 60) {
      const bed = w < 0 ? WATER_Y - Math.min(1.6, 0.25 - w * 0.4) : WATER_Y - 0.25 + 0.16 * w + 0.012 * w * w;
      y = Math.min(y, bed);
    }
    return y;
  }
}
