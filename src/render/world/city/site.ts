import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial } from 'three';
import { makeRng } from '../../../core/math';
import { makeFrame, type Track, type TrackFrame } from '../../../track/track';
import { Fabric, Glows } from './fabric';
import { Lamps } from './lamps';
import { BRIDGE, LOW_GROUND, coastOf, inside, type Coast } from './layout';

/** Length of a part of the city that is culled as a whole, m of lap. */
const REGION = 236;
const CELL = 24, X0 = -1150, Z0 = -960, NX = 100, NZ = 62;

/** The building site: the track, the shape of the land, and the collectors everything is built into. */
export class Site {
  readonly lamps = new Lamps();
  readonly glows = new Glows();
  readonly coast: Coast;
  /** Regions along the lap, then the towers of downtown, then what is far away. */
  readonly parts: Fabric[];
  readonly downtown = new Fabric(this.lamps);
  readonly distant = new Fabric(this.lamps);
  readonly rng = makeRng(1999);
  readonly f: TrackFrame = makeFrame();
  /** Nothing that moves or watches may be inside of these: world x, z of a corner, two edges, bottom and top. */
  readonly hulls: Hull[] = [];
  private readonly heights = new Float32Array(NX * NZ);
  private readonly rough: number[] = [];

  constructor(readonly track: Track) {
    this.coast = coastOf(track);
    this.parts = Array.from({ length: Math.ceil(track.length / REGION) }, () => new Fabric(this.lamps));
    this.level();
  }

  readonly pick = <T>(a: readonly T[]): T => a[Math.floor(this.rng() * a.length)];
  readonly range = (a: number, b: number): number => a + (b - a) * this.rng();

  at(s: number): Fabric {
    return this.parts[Math.min(this.parts.length - 1, Math.floor(this.track.wrap(s) / REGION))];
  }

  /** Point beside the lap: `back` metres behind the barrier. Height is that of the pavement. */
  beside(s: number, side: 1 | -1, back: number): { x: number; y: number; z: number; yaw: number; inX: number; inZ: number } {
    const { track, f } = this;
    track.frameAt(s, f);
    const lat = side * ((side > 0 ? f.barrierLeft : -f.barrierRight) + back), p = { x: 0, y: 0, z: 0 };
    track.point(s, lat, p);
    return { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(f.tx, f.tz), inX: -side * f.lx, inZ: -side * f.lz };
  }

  /** Smooth land that follows the road, except where the road flies over it. */
  private level(): void {
    const { track, coast, heights } = this, pts: [number, number, number][] = [];
    for (let i = 0; i < track.count; i += 11) {
      const s = i * track.ds;
      pts.push([track.px[i], track.pz[i], inside(track, s, BRIDGE) ? LOW_GROUND : track.py[i] - 0.35]);
    }
    for (let j = 0; j < NZ; j++)
      for (let i = 0; i < NX; i++) {
        const x = X0 + i * CELL, z = Z0 + j * CELL;
        if (coast.sea(x, z)) {
          heights[j * NX + i] = -7;
          continue;
        }
        let sum = 0, all = 0, near = Infinity, flying = false;
        for (let k = 0; k < pts.length; k++) {
          const [px, pz, y] = pts[k], d2 = (px - x) ** 2 + (pz - z) ** 2, w = 1 / (d2 + 300) ** 2;
          sum += y * w;
          all += w;
          if (d2 < near) {
            near = d2;
            flying = y === LOW_GROUND;
          }
        }
        // Next to the road the pavement is the ground; the land hides below it.
        heights[j * NX + i] = sum / all - (near < 900 && !flying ? 1.6 : 0);
      }
  }

  ground(x: number, z: number): number {
    const u = Math.min(NX - 1.001, Math.max(0, (x - X0) / CELL)), v = Math.min(NZ - 1.001, Math.max(0, (z - Z0) / CELL));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, h = this.heights;
    return (h[j * NX + i] * (1 - a) + h[j * NX + i + 1] * a) * (1 - b) + (h[(j + 1) * NX + i] * (1 - a) + h[(j + 1) * NX + i + 1] * a) * b;
  }

  /** Calls back for every cell of the land with its four corners. */
  cells(each: (x: number, z: number, size: number, y: readonly [number, number, number, number]) => void): void {
    const h = this.heights;
    for (let j = 0; j + 1 < NZ; j++)
      for (let i = 0; i + 1 < NX; i++) {
        const y = [h[j * NX + i], h[j * NX + i + 1], h[(j + 1) * NX + i + 1], h[(j + 1) * NX + i]] as const;
        if (Math.max(...y) > -6) each(X0 + i * CELL, Z0 + j * CELL, CELL, y);
      }
  }

  /** Distance from a point to the middle of the nearest road, and the lap distance there. */
  nearest(x: number, z: number): { d: number; s: number } {
    const { track: { px, pz, count, ds }, rough } = this, half = ROUGH / 2;
    // First every so many metres, then closely wherever the nearest point can still be.
    let limit = Infinity;
    for (let k = 0, i = 0; i < count; k++, i += ROUGH) limit = Math.min(limit, (rough[k] = Math.hypot(px[i] - x, pz[i] - z)));
    limit += 2 * half * ds;
    let best = Infinity, at = 0;
    for (let k = 0, i = 0; i < count; k++, i += ROUGH) {
      if (rough[k] > limit) continue;
      for (let n = i - half; n <= i + half; n += 2) {
        const j = (n + count) % count, d = (px[j] - x) ** 2 + (pz[j] - z) ** 2;
        if (d < best) {
          best = d;
          at = j;
        }
      }
    }
    return { d: Math.sqrt(best), s: at * ds };
  }

  /** Claims ground for a building with its middle at x, z. False when something stands there or the road is too close. */
  claim(x: number, z: number, yaw: number, w: number, d: number, y0: number, y1: number, clear = 3.2, spare = 0.5): boolean {
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const [i, j] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [0, 0]]) {
      const px = x + (i * w * cos) / 2 + (j * d * sin) / 2, pz = z - (i * w * sin) / 2 + (j * d * cos) / 2;
      const { d: far, s } = this.nearest(px, pz);
      this.track.frameAt(s, this.f);
      const wall = (px - this.f.x) * this.f.lx + (pz - this.f.z) * this.f.lz > 0 ? this.f.barrierLeft : -this.f.barrierRight;
      if (far < wall + clear) return false;
      if (this.coast.sea(px, pz)) return false;
    }
    const me = { x, z, cos, sin, w: w + spare, d: d + spare, y0, y1 };
    for (const o of this.hulls) if ((o.x - x) ** 2 + (o.z - z) ** 2 < ((w + d + o.w + o.d) / 2) ** 2 && meets(me, o)) return false;
    me.w = w;
    me.d = d;
    this.hulls.push(me);
    return true;
  }

  /** True inside of a building, with some room around it. */
  blocked(x: number, y: number, z: number, room: number): boolean {
    for (const o of this.hulls) {
      const dx = x - o.x, dz = z - o.z;
      if (Math.abs(dx * o.cos - dz * o.sin) < o.w / 2 + room && Math.abs(dx * o.sin + dz * o.cos) < o.d / 2 + room && y > o.y0 - room && y < o.y1 + room) return true;
    }
    return false;
  }

  /** All hulls as one unseen mesh: whoever looks for a clear line of sight meets these and not a hundred thousand corners. */
  screens(): Mesh {
    const pos: number[] = [], idx: number[] = [];
    for (const { x, z, cos, sin, w, d, y0, y1, thin } of this.hulls) {
      if (thin) continue;
      const n = pos.length / 3;
      for (const y of [y0, y1]) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(x + (i * w * cos) / 2 + (j * d * sin) / 2, y, z - (i * w * sin) / 2 + (j * d * cos) / 2);
      for (let k = 0; k < 4; k++) {
        const a = n + k, b = n + ((k + 1) % 4);
        idx.push(a, b, b + 4, a, b + 4, a + 4);
      }
      idx.push(n + 4, n + 5, n + 6, n + 4, n + 6, n + 7);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    const m = new Mesh(g, new MeshBasicMaterial({ side: DoubleSide }));
    m.visible = false;
    m.name = 'screens';
    return m;
  }
}

/** Upright box that nothing else may stand in. `thin`: cables and masts, which hide nothing but are in the way of a camera. */
export interface Hull {
  x: number;
  z: number;
  cos: number;
  sin: number;
  w: number;
  d: number;
  y0: number;
  y1: number;
  thin?: boolean;
}

/** Every so many points of the lap are looked at first when the nearest one is wanted. */
const ROUGH = 16;

/** Two upright boxes seen from above: do they overlap? */
function meets(a: { x: number; z: number; cos: number; sin: number; w: number; d: number }, b: typeof a): boolean {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const [ux, uz] of [[a.cos, -a.sin], [a.sin, a.cos], [b.cos, -b.sin], [b.sin, b.cos]]) {
    const r = (o: typeof a): number => (Math.abs(o.cos * ux - o.sin * uz) * o.w + Math.abs(o.sin * ux + o.cos * uz) * o.d) / 2;
    if (Math.abs(dx * ux + dz * uz) > r(a) + r(b)) return false;
  }
  return true;
}
