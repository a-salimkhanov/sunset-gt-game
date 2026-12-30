import { clamp, cross, normalize, setV, smoothstep, v3, type Vec3 } from '../core/math';
import type { EmitEvent } from './types';
import type { Vehicle } from './vehicle';

/** Panels crumple rather than bounce, and slide along each other rather than lock. */
const RESTITUTION = 0.12;
const FRICTION = 0.18;
/** Overlap left alone, share of the rest removed per step, and the most a step may move a car, m. */
const SLOP = 0.015;
const PUSH = 0.3;
const MAX_PUSH = 0.1;
const ITERATIONS = 8;

/** Corners of the plan view are cut off, so cars slide off each other instead of hooking up. */
const CUT_X = 0.24;
const CUT_FRONT = 0.42;
const CUT_REAR = 0.3;
const SIDES = 8;

/** Plan view of a body in the world: vertices and the outward normal of the edge that starts at each. */
interface Hull {
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly nx: Float64Array;
  readonly nz: Float64Array;
}

const makeHull = (): Hull => ({
  x: new Float64Array(SIDES), z: new Float64Array(SIDES), nx: new Float64Array(SIDES), nz: new Float64Array(SIDES),
});

interface Contact {
  a: Vehicle;
  b: Vehicle;
  /** Contact point relative to each centre of mass, in the plane of the road. */
  readonly ra: { x: number; y: number; z: number };
  readonly rb: { x: number; y: number; z: number };
  /** From a to b. */
  readonly n: { x: number; y: number; z: number };
  readonly t: { x: number; y: number; z: number };
  mass: number;
  massT: number;
  /** Separation speed to reach, m/s. */
  target: number;
  closing: number;
  j: number;
  jt: number;
}

/** Up direction of the road under a pair. */
const road = v3();
const va = v3();
const vb = v3();

/** Wheels on or near the road, whatever way up. */
const grounded = (car: Vehicle): boolean => car.pos.y - car.ground.height < car.spec.cgHeight + 0.5;

/** Lifts a horizontal vector into the plane of the road. */
const onRoad = (out: Vec3, x: number, z: number): Vec3 => setV(out, x, -(road.x * x + road.z * z) / road.y, z);

function outline(car: Vehicle, out: Hull): void {
  const b = car.spec.body;
  let fx = car.fwd.x, fz = car.fwd.z;
  let l = Math.hypot(fx, fz);
  if (l < 0.2) {
    // Standing on its nose or tail: the roof direction is what lies flat.
    fx = car.up.x;
    fz = car.up.z;
    l = Math.hypot(fx, fz) || 1;
  }
  fx /= l;
  fz /= l;
  const mid = (car.wheels[0].z + car.wheels[2].z) / 2 + b.centerZ;
  const w = b.width / 2, h = b.length / 2;
  // Counter-clockwise seen from above with left = +x: front, left side, rear, right side.
  const lx = [-(w - CUT_X), w - CUT_X, w, w, w - CUT_X, -(w - CUT_X), -w, -w];
  const lz = [h, h, h - CUT_FRONT, -h + CUT_REAR, -h, -h, -h + CUT_REAR, h - CUT_FRONT];
  for (let i = 0; i < SIDES; i++) {
    const z = lz[i] + mid;
    out.x[i] = car.pos.x + fz * lx[i] + fx * z;
    out.z[i] = car.pos.z - fx * lx[i] + fz * z;
  }
  for (let i = 0; i < SIDES; i++) {
    const j = (i + 1) % SIDES;
    const ex = out.x[j] - out.x[i], ez = out.z[j] - out.z[i];
    const e = Math.hypot(ex, ez);
    out.nx[i] = -ez / e;
    out.nz[i] = ex / e;
  }
}

/** Edge of `p` that separates the two hulls best. */
function separation(p: Hull, q: Hull): { depth: number; edge: number } {
  let best = -Infinity, edge = 0;
  for (let i = 0; i < SIDES; i++) {
    let s = Infinity;
    for (let k = 0; k < SIDES; k++) s = Math.min(s, (q.x[k] - p.x[i]) * p.nx[i] + (q.z[k] - p.z[i]) * p.nz[i]);
    if (s > best) {
      best = s;
      edge = i;
    }
    if (best > 0) break;
  }
  return { depth: -best, edge };
}

/**
 * Car against car. Bodies are upright prisms, so a hit pushes, slows and turns the cars but
 * never throws them into the air; impulses act along the road at the height of the centre of mass,
 * like those of the barriers. All contacts of a step are solved together, which keeps a pile-up calm.
 */
export class CarContacts {
  private readonly hulls: Hull[] = [];
  private readonly pool: Contact[] = [];
  private readonly clipped = [0, 0, 0, 0];

  step(cars: readonly Vehicle[], emit: EmitEvent): void {
    const n = cars.length;
    if (n < 2) return;
    while (this.hulls.length < n) this.hulls.push(makeHull());
    let count = 0;
    let ready = 0;
    for (let i = 0; i < n; i++)
      for (let k = i + 1; k < n; k++) {
        const a = cars[i], b = cars[k];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const reach = (a.spec.body.length + b.spec.body.length) / 2 + 0.6;
        if (dx * dx + dz * dz > reach * reach) continue;
        if (Math.abs(b.pos.y - a.pos.y) > (a.spec.body.height + b.spec.body.height) * 0.45) continue;
        for (const c of [i, k])
          if (!(ready & (1 << c))) {
            outline(cars[c], this.hulls[c]);
            ready |= 1 << c;
          }
        count = this.touch(a, b, this.hulls[i], this.hulls[k], count);
      }
    if (count) this.solve(count, emit);
  }

  /** Finds the contact points of a pair and moves the cars apart. Returns the new contact count. */
  private touch(a: Vehicle, b: Vehicle, ha: Hull, hb: Hull, count: number): number {
    const sa = separation(ha, hb);
    if (sa.depth <= 0) return count;
    const sb = separation(hb, ha);
    if (sb.depth <= 0) return count;
    const flip = sb.depth < sa.depth - 1e-3;
    const p = flip ? hb : ha, q = flip ? ha : hb;
    const { depth, edge } = flip ? sb : sa;
    const nx = p.nx[edge], nz = p.nz[edge];

    // The edge of the other car that faces the separating edge, cut to the width of that edge.
    let facing = 0, most = Infinity;
    for (let i = 0; i < SIDES; i++) {
      const d = q.nx[i] * nx + q.nz[i] * nz;
      if (d < most) {
        most = d;
        facing = i;
      }
    }
    const e2 = (edge + 1) % SIDES, f2 = (facing + 1) % SIDES;
    const tx = nz, tz = -nx;
    const from = p.x[edge] * tx + p.z[edge] * tz, to = p.x[e2] * tx + p.z[e2] * tz;
    const lo = Math.min(from, to), hi = Math.max(from, to);
    const u0 = q.x[facing] * tx + q.z[facing] * tz, u1 = q.x[f2] * tx + q.z[f2] * tz;
    const pts = this.clipped;
    let found = 0;
    for (const [u, x, z] of [[u0, q.x[facing], q.z[facing]], [u1, q.x[f2], q.z[f2]]] as const) {
      const c = clamp(u, lo, hi);
      const t = Math.abs(u1 - u0) < 1e-6 ? 0 : (c - u) / (u === u0 ? u1 - u0 : u0 - u1);
      const ox = u === u0 ? q.x[f2] : q.x[facing], oz = u === u0 ? q.z[f2] : q.z[facing];
      const px = x + (ox - x) * t, pz = z + (oz - z) * t;
      const d = (px - p.x[edge]) * nx + (pz - p.z[edge]) * nz;
      if (d > 0) continue;
      pts[found * 2] = px - (nx * d) / 2;
      pts[found * 2 + 1] = pz - (nz * d) / 2;
      found++;
    }

    const sign = flip ? -1 : 1;
    // On a slope the push follows the slope, or the car behind would fly off the top of the hit.
    if (grounded(a) && grounded(b)) {
      const g = a.ground.normal, h = b.ground.normal;
      const l = Math.hypot(g.x + h.x, g.y + h.y, g.z + h.z);
      setV(road, (g.x + h.x) / l, (g.y + h.y) / l, (g.z + h.z) / l);
    } else setV(road, 0, 1, 0);
    for (let i = 0; i < found; i++) {
      if (this.pool.length <= count)
        this.pool.push({ a, b, ra: v3(), rb: v3(), n: v3(), t: v3(), mass: 0, massT: 0, target: 0, closing: 0, j: 0, jt: 0 });
      const c = this.pool[count++];
      c.a = a;
      c.b = b;
      onRoad(c.ra, pts[i * 2] - a.pos.x, pts[i * 2 + 1] - a.pos.z);
      onRoad(c.rb, pts[i * 2] - b.pos.x, pts[i * 2 + 1] - b.pos.z);
      normalize(onRoad(c.n, nx * sign, nz * sign));
      cross(c.t, road, c.n);
      c.mass = 1 / (a.inverseMassAt(c.ra, c.n) + b.inverseMassAt(c.rb, c.n));
      c.massT = 1 / (a.inverseMassAt(c.ra, c.t) + b.inverseMassAt(c.rb, c.t));
      const vn = this.relative(c, c.n);
      c.closing = Math.max(0, -vn);
      c.target = c.closing > 1 ? c.closing * RESTITUTION : 0;
      c.j = c.jt = 0;
    }

    // Overlap is taken out of the positions, never turned into speed.
    const push = clamp((depth - SLOP) * PUSH, 0, MAX_PUSH) * sign;
    const share = b.spec.mass / (a.spec.mass + b.spec.mass);
    a.pos.x -= nx * push * share;
    a.pos.z -= nz * push * share;
    b.pos.x += nx * push * (1 - share);
    b.pos.z += nz * push * (1 - share);
    return count;
  }

  /** Speed of b relative to a at the contact point along `dir`. */
  private relative(c: Contact, dir: { x: number; y: number; z: number }): number {
    c.a.velocityAt(va, c.ra);
    c.b.velocityAt(vb, c.rb);
    return (vb.x - va.x) * dir.x + (vb.y - va.y) * dir.y + (vb.z - va.z) * dir.z;
  }

  private solve(count: number, emit: EmitEvent): void {
    for (let it = 0; it < ITERATIONS; it++)
      for (let i = 0; i < count; i++) {
        const c = this.pool[i];
        const j = Math.max(0, c.j + (c.target - this.relative(c, c.n)) * c.mass);
        const dj = j - c.j;
        c.j = j;
        if (dj !== 0) {
          c.a.applyImpulse(c.ra, c.n, -dj);
          c.b.applyImpulse(c.rb, c.n, dj);
        }
        const jt = clamp(c.jt - this.relative(c, c.t) * c.massT, -FRICTION * c.j, FRICTION * c.j);
        const dt = jt - c.jt;
        c.jt = jt;
        if (dt !== 0) {
          c.a.applyImpulse(c.ra, c.t, -dt);
          c.b.applyImpulse(c.rb, c.t, dt);
        }
      }
    for (let i = 0; i < count; i++) {
      const c = this.pool[i];
      // The two points of one pair are neighbours in the list and make one event per car.
      const next = i + 1 < count && this.pool[i + 1].a === c.a && this.pool[i + 1].b === c.b ? this.pool[i + 1] : null;
      const impulse = c.j + (next?.j ?? 0);
      const closing = Math.max(c.closing, next?.closing ?? 0);
      // A blow handed on by a car that was touching already comes without any closing speed.
      const passed = impulse * (1 / c.a.spec.mass + 1 / c.b.spec.mass);
      const speed = passed > closing * 1.2 ? passed : closing;
      const at = next && next.j > c.j ? next : c;
      if (impulse > 0 && speed > 0.6) {
        const x = at.a.pos.x + at.ra.x, y = (at.a.pos.y + at.b.pos.y) / 2, z = at.a.pos.z + at.ra.z;
        emit({ type: 'impact', car: c.a.index, x, y, z, impulse, speed, with: 'car', other: c.b.index });
        emit({ type: 'impact', car: c.b.index, x, y, z, impulse, speed, with: 'car', other: c.a.index });
      }
      if (next) i++;
    }
  }
}

/** The tow is strongest at the bumper and gone at this gap, m. */
const WAKE_LENGTH = 55;
/** Share of the drag that disappears right behind another car. */
const WAKE_DEPTH = 0.42;

/**
 * Slipstream: how much of the oncoming air a car is spared by the ones in front of it, 0..WAKE_DEPTH.
 * Depends on the gap along the leader's path, on the offset from it and on the leader's speed.
 */
export function wakes(cars: readonly Vehicle[]): void {
  for (const car of cars) {
    let best = 0;
    for (const o of cars) {
      if (o === car) continue;
      const dx = car.pos.x - o.pos.x, dz = car.pos.z - o.pos.z;
      if (dx * dx + dz * dz > (WAKE_LENGTH + 6) ** 2) continue;
      const v = Math.hypot(o.vel.x, o.vel.z);
      if (v < 8) continue;
      const ux = o.vel.x / v, uz = o.vel.z / v;
      const gap = -(dx * ux + dz * uz) - (o.spec.body.length + car.spec.body.length) / 2;
      if (gap < -1 || gap > WAKE_LENGTH) continue;
      const side = Math.abs(dx * uz - dz * ux);
      // The wake spreads and thins out with distance.
      const wide = (o.spec.body.width + car.spec.body.width) / 4 + 0.035 * Math.max(0, gap);
      const near = Math.exp(-Math.max(0, gap) / 24) * (1 - smoothstep(WAKE_LENGTH * 0.6, WAKE_LENGTH, gap));
      const inside = 1 - smoothstep(wide * 0.5, wide * 1.5, side);
      const size = clamp(o.spec.aero.cdA / 0.68, 0.8, 1.25);
      best = Math.max(best, WAKE_DEPTH * near * inside * size * smoothstep(8, 25, v));
    }
    // Air does not switch on and off.
    car.draft += (best - car.draft) * 0.06;
    if (car.draft < 1e-6) car.draft = 0;
  }
}
