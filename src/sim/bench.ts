import { PlaneGround } from './plane';
import type { CarSpec } from './spec';
import { SIM_DT, type Assists, type GroundQuery } from './types';
import type { Vehicle } from './vehicle';
import { World } from './world';

/**
 * Standard road-test measurements on an endless plane. Used by the tests, by
 * tools/report.mjs and later by the garage to show figures for a tuned car.
 */
export interface Bench {
  zeroTo100: number;
  zeroTo60mph: number;
  quarterMile: number;
  topSpeedKmh: number;
  /** m */
  brake100: number;
  /** Steady cornering on a growing-steer ramp at 80 km/h, g. */
  lateralG: number;
}

export function rig(spec: CarSpec, ground: GroundQuery = new PlaneGround(), assists: Partial<Assists> = {}): { world: World; car: Vehicle } {
  const world = new World(ground);
  const car = world.addCar(spec, assists);
  car.place(ground, 0, 0, 0);
  for (let i = 0; i < 60; i++) world.step();
  return { world, car };
}

export function accelerate(spec: CarSpec, assists: Partial<Assists> = {}): { t100: number; t60: number; quarter: number } {
  const { world, car } = rig(spec, undefined, assists);
  const z0 = car.pos.z;
  let t100 = NaN, t60 = NaN, quarter = NaN;
  for (let t = 0; t < 40; t += SIM_DT) {
    car.controls.throttle = 1;
    world.step();
    if (isNaN(t60) && car.speed >= 26.82) t60 = t;
    if (isNaN(t100) && car.speed >= 100 / 3.6) t100 = t;
    if (isNaN(quarter) && car.pos.z - z0 >= 402.3) quarter = t;
    if (t100 && quarter) break;
  }
  return { t100, t60, quarter };
}

export function topSpeed(spec: CarSpec): number {
  const { world, car } = rig(spec);
  car.launchAt(40);
  let last = 0;
  for (let i = 0; i < 200; i++) {
    car.controls.throttle = 1;
    for (let k = 0; k < 120; k++) {
      world.step();
      car.controls.throttle = 1;
    }
    if (i > 20 && car.speed - last < 0.002) break;
    last = car.speed;
  }
  return car.speed * 3.6;
}

export function brakingDistance(spec: CarSpec, fromKmh = 100): number {
  const { world, car } = rig(spec);
  car.launchAt(fromKmh / 3.6);
  const z0 = car.pos.z;
  car.controls.brake = 1;
  for (let i = 0; i < 1200 && car.speed > 0.1; i++) world.step();
  return car.pos.z - z0;
}

/** Slowly winds on lock at constant speed and returns the best sustained lateral g. */
export function lateralGrip(spec: CarSpec, kmh = 80): number {
  const { world, car } = rig(spec);
  const v = kmh / 3.6;
  car.launchAt(v);
  let best = 0, avg = 0;
  for (let i = 0; i < 120 * 14; i++) {
    car.controls.steer = Math.min(0.5, (i / 120) * 0.03);
    car.controls.throttle = Math.max(0, Math.min(1, (v - car.speed) * 0.6 + 0.15));
    world.step();
    const f = Math.hypot(car.vel.x, car.vel.z) || 1;
    const lat = (car.angVel.y * f) / 9.81;
    avg += (lat - avg) * 0.02;
    if (Math.abs(car.bodySlip) > 0.35) break;
    best = Math.max(best, avg);
  }
  return best;
}

export function bench(spec: CarSpec): Bench {
  const a = accelerate(spec);
  return {
    zeroTo100: a.t100,
    zeroTo60mph: a.t60,
    quarterMile: a.quarter,
    topSpeedKmh: topSpeed(spec),
    brake100: brakingDistance(spec),
    lateralG: lateralGrip(spec),
  };
}
