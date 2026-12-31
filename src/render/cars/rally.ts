import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import type { CarSpec } from '../../sim/spec';
import { PARTS, type Part } from './parts';

/**
 * What the gravel kit adds to a model: a coarse tread, flaps behind the wheels and lamps on the
 * nose. All of it is made here, in the frame of the model, and folded into the car by merge.ts.
 */

/** A part of a car on its way into the merged geometry. */
export interface Piece {
  name: string;
  part: Part;
  geometry: BufferGeometry;
  matrix: Matrix4;
}

type P3 = [x: number, y: number, z: number];

/** Collects flat faces; every face has corners of its own, so edges stay hard. */
class Faces {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly tex: number[] = [];
  private readonly index: number[] = [];

  /** Corners counter-clockwise as seen from `out`; turned round when they are not. */
  add(pts: P3[], out: P3, uv?: [number, number][]): void {
    const [a, b] = pts, c = pts[pts.length - 1], at = this.pos.length / 3;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const flip = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0, l = (Math.hypot(n[0], n[1], n[2]) || 1) * (flip ? -1 : 1);
    n = n.map((k) => k / l);
    pts.forEach((p, i) => {
      this.pos.push(...p);
      this.nrm.push(n[0], n[1], n[2]);
      this.tex.push(...(uv?.[i] ?? [0.5, 0.5]));
    });
    for (let i = 1; i + 1 < pts.length; i++) this.index.push(at, ...(flip ? [at + i + 1, at + i] : [at + i, at + i + 1]));
  }

  piece(name: string): Piece {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.tex), 2));
    g.setIndex(this.index);
    return { name, part: PARTS[name], geometry: g, matrix: new Matrix4() };
  }
}

/** Rows of blocks round a tyre, and how deep the grooves between them are, m. */
const ROWS = 16;
const GROOVE = 0.016;
/** The outer edges of the tread are cut off: half a width less this at the bottom of a block and at its top, m. */
const EDGE = { low: 0.012, top: 0.034 };

/** Blocks of a gravel tyre with the axle along x; `out` is +1 when the outer face looks to +x. */
export function tread(radius: number, width: number, out: number): Piece {
  const f = new Faces(), hw = width / 2 - EDGE.low, pitch = (Math.PI * 2) / ROWS, inner = width / 2 - EDGE.top;
  const at = (x: number, a: number, r: number): P3 => [x, Math.cos(a) * r, Math.sin(a) * r];
  /** `slant` turns a block, so that rows point forward like an arrow. */
  const block = (x0: number, x1: number, a: number, half: number, slant: number): void => {
    const top = radius + 0.001, low = radius - GROOVE - 0.012, s = slant * pitch;
    const ring = (r: number, k: number, limit: number): P3[] => {
      const u = Math.max(-limit, x0), w = Math.min(limit, x1);
      return [at(u, a - half * k, r), at(w, a - half * k + s, r), at(w, a + half * k + s, r), at(u, a + half * k, r)];
    };
    const t = ring(top, 0.86, inner), b = ring(low, 1, hw), mid = a + s / 2;
    f.add(t, [0, Math.cos(mid), Math.sin(mid)]);
    const away: P3[] = [[0, Math.sin(mid), -Math.cos(mid)], [1, 0, 0], [0, -Math.sin(mid), Math.cos(mid)], [-1, 0, 0]];
    for (let i = 0; i < 4; i++) f.add([b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]], away[i]);
  };
  for (let k = 0; k < ROWS; k++) {
    const a = k * pitch;
    block(hw * 0.42, hw, a, pitch * 0.31, -0.12 * out);
    block(-hw, -hw * 0.42, a + pitch * 0.12, pitch * 0.31, 0.12 * out);
    block(-hw * 0.34, hw * 0.34, a + pitch * 0.5, pitch * 0.3, 0.16 * out);
  }
  return f.piece('lug');
}

/** The same tyre turning fast: the blocks run together into a smooth band. */
export function band(radius: number, width: number): Piece {
  const f = new Faces(), hw = width / 2 - EDGE.top, wall = width / 2 - EDGE.low, n = 20, r = radius - 0.002, low = radius * 0.93;
  const at = (x: number, k: number, rad: number): P3 => [x, Math.cos((k / n) * Math.PI * 2) * rad, Math.sin((k / n) * Math.PI * 2) * rad];
  for (let k = 0; k < n; k++) {
    const m = at(0, k + 0.5, 1);
    f.add([at(-hw, k, r), at(hw, k, r), at(hw, k + 1, r), at(-hw, k + 1, r)], m);
    for (const s of [-1, 1]) f.add([at(wall * s, k, low), at(wall * s, k + 1, low), at(hw * s, k + 1, r), at(hw * s, k, r)], [s, 0, 0]);
  }
  return f.piece('lug');
}

/** Takes the smooth tread of the model down to the bottom of the grooves. */
export function bare(geometry: BufferGeometry, radius: number): BufferGeometry {
  const g = geometry.clone(), P = g.getAttribute('position');
  for (let i = 0; i < P.count; i++) {
    const r = Math.hypot(P.getY(i), P.getZ(i));
    if (r < radius * 0.95) continue;
    const k = (radius - GROOVE) / r;
    P.setXYZ(i, P.getX(i), P.getY(i) * k, P.getZ(i) * k);
  }
  return g;
}

/** Rubber behind each wheel, down to a hand above the road. */
export function flaps({ wheelbase, wheel, suspension: { front, rear } }: CarSpec): Piece {
  const f = new Faces(), half = wheel.width / 2 + 0.018, top = wheel.radius * 0.98, low = 0.075, t = 0.007;
  for (const [x, hub] of [[front.track / 2, wheelbase / 2], [rear.track / 2, -wheelbase / 2]])
    for (const s of [-1, 1]) {
      const c = x * s, z = hub - wheel.radius - 0.075, lean = 0.03;
      const q = (d: number): P3[] => [[c - half, low, z + d - lean], [c + half, low, z + d - lean], [c + half, top, z + d], [c - half, top, z + d]];
      const a = q(t), b = q(-t);
      f.add(a, [0, 0, 1]);
      f.add(b, [0, 0, -1]);
      f.add([a[0], a[1], b[1], b[0]], [0, -1, 0]);
      f.add([a[1], a[2], b[2], b[1]], [1, 0, 0]);
      f.add([a[3], a[0], b[0], b[3]], [-1, 0, 0]);
    }
  return f.piece('mudflap');
}

/** Lamps on the nose per model: height, places across (one side) and radius, m. */
const PODS: Record<string, readonly [y: number, across: readonly number[], r: number]> = {
  nori: [0.47, [0.16], 0.075],
  piko: [0.5, [0.14, 0.33], 0.08],
  tarn: [0.44, [0.17], 0.08],
  vela: [0.47, [0.14, 0.33], 0.08],
  fjell: [0.53, [0.14, 0.34], 0.085],
  corvo: [0.46, [0.16], 0.08],
  ostra: [0.5, [0.17], 0.09],
  rook: [0.44, [0.17], 0.08],
};

/** Every triangle of the opaque parts in the frame of the car, nine numbers each. */
function soup(body: readonly Piece[], skip: readonly string[] = []): Float32Array {
  const list = body.filter((p) => p.part.alpha === undefined && !skip.includes(p.name)), out: number[] = [];
  for (const { geometry, matrix: { elements: e } } of list) {
    const P = geometry.getAttribute('position'), I = geometry.index, n = I?.count ?? P.count;
    for (let i = 0; i < n; i++) {
      const j = I ? I.getX(i) : i, x = P.getX(j), y = P.getY(j), z = P.getZ(j);
      out.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    }
  }
  return new Float32Array(out);
}

/** Where a line along one axis, through (a, b) on the other two, goes through the body. */
function pierce(t: Float32Array, axis: 1 | 2, a: number, b: number, found: (depth: number) => void): void {
  const i = 0, j = axis === 1 ? 2 : 1;
  for (let k = 0; k < t.length; k += 9) {
    const pa = t[k + i], pb = t[k + j], qa = t[k + 3 + i], qb = t[k + 3 + j], ra = t[k + 6 + i], rb = t[k + 6 + j];
    const area = (qa - pa) * (rb - pb) - (ra - pa) * (qb - pb);
    if (Math.abs(area) < 1e-9) continue;
    const u = ((qa - a) * (rb - b) - (ra - a) * (qb - b)) / area, v = ((ra - a) * (pb - b) - (pa - a) * (rb - b)) / area, w = 1 - u - v;
    if (u >= 0 && v >= 0 && w >= 0) found(u * t[k + axis] + v * t[k + 3 + axis] + w * t[k + 6 + axis]);
  }
}

/**
 * Black walls in the arches, behind the crack between the lining and the wing. The cars stand higher with the kit and
 * the cameras of a replay lie lower on gravel, so without them the sky shines through a car above its wheels.
 */
export function wells(body: readonly Piece[], { wheelbase, wheel, suspension: { front, rear } }: CarSpec): Piece {
  const f = new Faces(), skin = soup(body, ['under', 'interior', 'seat']), R = wheel.radius, STEPS = 14;
  for (const [x, hub] of [[front.track / 2, wheelbase / 2], [rear.track / 2, -wheelbase / 2]])
    for (const s of [-1, 1]) {
      const at = (k: number, r: number): P3 => {
        const a = (k / STEPS) * Math.PI, z = hub + Math.cos(a) * r, low = R + Math.sin(a) * (R - 0.02);
        let y = R + Math.sin(a) * r;
        // Never out through the bonnet.
        pierce(skin, 1, x * s, z, (d) => {
          if (d > low) y = Math.min(y, d - 0.012);
        });
        return [x * s, y, z];
      };
      for (let k = 0; k < STEPS; k++) f.add([at(k, R - 0.02), at(k + 1, R - 0.02), at(k + 1, R + 0.14), at(k, R + 0.14)], [s, 0, 0]);
    }
  return f.piece('under');
}

/**
 * How far a wheel of each axle, front and rear, can go up into the body before its tread comes out
 * through the wing, m. The long springs of the kit reach further than the arches were drawn for, and the
 * wide tyres of the workshop stand where the wing is lower. A car on road springs stays low as long as
 * nothing shows: only the outer skin over the wheel counts, with the front wheels turned as far as at speed.
 */
export function archRoom(body: readonly Piece[], { wheelbase, wheel, suspension: { front, rear } }: CarSpec, road = false): [front: number, rear: number] {
  // The lining of the arch is black, like the tyre, and may be crossed.
  const skin = soup(body, ['under', 'interior', 'seat', 'mudflap']), R = wheel.radius, half = wheel.width / 2;
  return [[front.track / 2, wheelbase / 2, road ? 0.1 : 0.3], [rear.track / 2, -wheelbase / 2, 0]].map(([x, hub, lock]) => {
    let room = 1;
    for (const turn of lock ? [-lock, 0, lock] : [0])
      for (const [dx, r] of [[EDGE.low - half, R - GROOVE], [EDGE.top - half, R], [0, R], [half - EDGE.top, R], [half - EDGE.low, R - GROOVE]])
        for (let along = -0.8; along <= 0.81; along += 0.2) {
          const dz = along * r, top = R + Math.sqrt(r * r - dz * dz);
          const px = x + dx * Math.cos(turn) + dz * Math.sin(turn), pz = hub - dx * Math.sin(turn) + dz * Math.cos(turn);
          let metal = road ? -Infinity : Infinity;
          pierce(skin, 1, px, pz, (y) => {
            if (y > top) metal = road ? Math.max(metal, y) : Math.min(metal, y);
          });
          if (Number.isFinite(metal)) room = Math.min(room, metal - top);
        }
    return room - 0.01;
  }) as [number, number];
}

/** Round lamps in dark shells, set against the nose wherever that is. Returns the pieces and the lamps that shine. */
export function pods(car: string, body: readonly Piece[]): { pieces: Piece[]; lamps: P3[] } {
  const pod = PODS[car];
  if (!pod) return { pieces: [], lamps: [] };
  const [y, across, r] = pod, shell = new Faces(), glass = new Faces(), lamps: P3[] = [], n = 12, hull = soup(body);
  /** The foremost point of the body at a place seen from the front. */
  const nose = (px: number, py: number): number => {
    let z = -Infinity;
    pierce(hull, 2, px, py, (d) => (z = Math.max(z, d)));
    return z;
  };
  for (const x of across.flatMap((a) => [-a, a])) {
    const wall = Math.max(...[-0.7, 0, 0.7].flatMap((i) => [-0.7, 0, 0.7].map((j) => nose(x + i * r, y + j * r))));
    if (!Number.isFinite(wall)) continue;
    const z = wall + 0.055;
    const at = (k: number, rad: number, d: number): P3 => [x + Math.cos((k / n) * Math.PI * 2) * rad, y + Math.sin((k / n) * Math.PI * 2) * rad, z + d];
    const ring = (rad: number, d: number): P3[] => Array.from({ length: n }, (_, k) => at(k, rad, d));
    glass.add(ring(r * 0.88, -0.004), [0, 0, 1], Array.from({ length: n }, (_, k) => [0.5 + Math.cos((k / n) * Math.PI * 2) / 2, 0.5 + Math.sin((k / n) * Math.PI * 2) / 2]));
    for (let k = 0; k < n; k++) {
      const m = at(k + 0.5, 1, 0), away: P3 = [m[0] - x, m[1] - y, 0];
      shell.add([at(k, r * 0.86, 0), at(k + 1, r * 0.86, 0), at(k + 1, r, 0), at(k, r, 0)], [0, 0, 1]);
      shell.add([at(k, r, 0), at(k + 1, r, 0), at(k + 1, r * 0.62, -0.085), at(k, r * 0.62, -0.085)], away);
    }
    shell.add(ring(r * 0.62, -0.085), [0, 0, -1]);
    // A foot down to the bumper.
    for (const s of [-1, 1]) shell.add([[x + 0.012 * s, y - r * 1.5, z - 0.05], [x + 0.012 * s, y - r * 1.5, z - 0.025], [x + 0.012 * s, y - r * 0.9, z - 0.025], [x + 0.012 * s, y - r * 0.9, z - 0.05]], [s, 0, 0]);
    lamps.push([x, y, z + 0.05]);
  }
  return { pieces: [shell.piece('pod'), glass.piece('spot')], lamps };
}
