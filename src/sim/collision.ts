import { addScaled, dot, len, setV, v3 } from '../core/math';
import { makeGroundSample, type EmitEvent, type GroundQuery } from './types';
import type { Vehicle } from './vehicle';

const RESTITUTION = 0.18;
const BARRIER_FRICTION = 0.28;
const GROUND_FRICTION = 0.55;

const probe = makeGroundSample();
const corner = v3();
const r = v3();
const n = v3();
const vel = v3();
const tan = v3();

/** Resolves one contact with normal n (pointing out of the obstacle). Returns the normal impulse. */
function resolve(car: Vehicle, friction: number, bounce: number): number {
  car.velocityAt(vel, r);
  const vn = dot(vel, n);
  if (vn >= 0) return 0;
  const j = (-(1 + (vn < -1 ? bounce : 0)) * vn) / car.inverseMassAt(r, n);
  setV(tan, vel.x - n.x * vn, vel.y - n.y * vn, vel.z - n.z * vn);
  car.applyImpulse(r, n, j);
  const vt = len(tan);
  if (vt > 1e-3) {
    setV(tan, -tan.x / vt, -tan.y / vt, -tan.z / vt);
    car.applyImpulse(r, tan, Math.min(friction * j, vt / car.inverseMassAt(r, tan)));
  }
  return j;
}

/**
 * Car against the guardrails on both sides of the road. The body is four
 * vertical edges; impulses act at the height of the centre of mass, so a hit
 * turns and slows the car but does not trip it over.
 */
export function collideBarriers(car: Vehicle, ground: GroundQuery, emit: EmitEvent): void {
  const g = car.ground;
  const b = car.spec.body;
  const reach = Math.hypot(b.length, b.width) / 2 + Math.abs(b.centerZ) + 0.5;
  if (g.lateral + reach < g.barrierLeft && g.lateral - reach > g.barrierRight) return;

  const mid = (car.wheels[0].z + car.wheels[2].z) / 2 + b.centerZ;
  let hit = 0, speed = 0, hx = 0, hy = 0, hz = 0;
  for (let i = 0; i < 4; i++) {
    const lx = ((i & 1 ? -1 : 1) * b.width) / 2;
    const lz = mid + ((i & 2 ? -1 : 1) * b.length) / 2;
    car.localToWorld(corner, lx, 0, lz);
    ground.sample(corner.x, corner.z, g.s, probe);
    const overL = probe.lateral - probe.barrierLeft;
    const overR = probe.barrierRight - probe.lateral;
    const depth = Math.max(overL, overR);
    if (!(depth > 0)) continue;
    const side = overL > 0 ? -1 : 1;
    setV(n, probe.leftX * side, 0, probe.leftZ * side);
    setV(r, corner.x - car.pos.x, 0, corner.z - car.pos.z);
    car.velocityAt(vel, r);
    const into = -dot(vel, n);
    const j = resolve(car, BARRIER_FRICTION, RESTITUTION);
    addScaled(car.pos, n, Math.min(depth, 0.4) * 0.6);
    if (j > hit) {
      hit = j;
      speed = into;
      hx = corner.x;
      hy = corner.y;
      hz = corner.z;
    }
  }
  if (hit > 0 && speed > 0.6) emit({ type: 'impact', car: car.index, x: hx, y: hy, z: hz, impulse: hit, speed, with: 'barrier' });
}

/** Keeps the shell out of the ground when the car is airborne, bottomed out or upside down. */
export function collideShell(car: Vehicle, ground: GroundQuery, emit: EmitEvent): void {
  let upright = car.up.y > 0.94;
  for (const w of car.wheels) if (!w.contact || w.travel > 0.05) upright = false;
  if (upright) return;

  const b = car.spec.body;
  const mid = (car.wheels[0].z + car.wheels[2].z) / 2 + b.centerZ;
  const floor = b.clearance - car.spec.cgHeight;
  let hit = 0, speed = 0, hx = 0, hy = 0, hz = 0;
  for (let i = 0; i < 8; i++) {
    const roof = (i & 4) !== 0;
    const sx = i & 1 ? -1 : 1, sz = i & 2 ? -1 : 1;
    car.localToWorld(
      corner,
      (sx * b.width * (roof ? 0.74 : 0.94)) / 2,
      floor + (roof ? b.height - b.clearance : 0),
      mid + (sz * b.length * (roof ? 0.45 : 0.9)) / 2,
    );
    ground.sample(corner.x, corner.z, car.ground.s, probe);
    const depth = (probe.height - corner.y) * probe.normal.y;
    if (depth <= 0) continue;
    setV(n, probe.normal.x, probe.normal.y, probe.normal.z);
    setV(r, corner.x - car.pos.x, corner.y - car.pos.y, corner.z - car.pos.z);
    car.velocityAt(vel, r);
    const into = -dot(vel, n);
    const j = resolve(car, GROUND_FRICTION, 0.05);
    addScaled(car.pos, n, Math.max(0, Math.min(depth, 0.3) - 0.01) * 0.2);
    if (j > hit) {
      hit = j;
      speed = into;
      hx = corner.x;
      hy = corner.y;
      hz = corner.z;
    }
  }
  if (hit > 0 && speed > 1.2) emit({ type: 'impact', car: car.index, x: hx, y: hy, z: hz, impulse: hit, speed, with: 'ground' });
}
