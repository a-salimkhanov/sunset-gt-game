import { describe, expect, it } from 'vitest';
import { clamp } from '../../src/core/math';
import { carById } from '../../src/data/cars';
import { rig } from '../../src/sim/bench';
import type { Vehicle } from '../../src/sim/vehicle';
import type { World } from '../../src/sim/world';
import { DEG } from '../helpers';

/** Settles the car in a steady left corner of `radius` and returns the steering it took. */
function corner(id: string, v: number, radius: number): { world: World; car: Vehicle; steer: number } {
  const { world, car } = rig(carById(id));
  car.launchAt(v);
  let steer = 0;
  for (let i = 0; i < 480; i++) {
    steer = clamp(steer + (v / radius - car.angVel.y) * 0.004, -1, 1);
    car.controls.steer = steer;
    car.controls.throttle = clamp((v - car.speed) * 0.5 + 0.1, 0, 1);
    world.step();
  }
  return { world, car, steer };
}

/** Floors the throttle mid-corner with the wheel held still. */
function floorIt(id: string, seconds: number): { slip: number; radius: number } {
  const { world, car, steer } = corner(id, 17, 38);
  let slip = 0;
  for (let i = 0; i < seconds * 120; i++) {
    car.controls.steer = steer;
    car.controls.throttle = 1;
    world.step();
    slip = Math.max(slip, Math.abs(car.bodySlip) * DEG);
  }
  return { slip, radius: Math.hypot(car.vel.x, car.vel.z) / Math.abs(car.angVel.y) };
}

describe('drive layouts feel different', () => {
  it('front-wheel drive pushes wide on power', () => {
    const r = floorIt('piko', 1.5);
    expect(r.radius).toBeGreaterThan(50);
    expect(r.slip).toBeLessThan(6);
  });

  it('front-wheel drive runs out of front grip first', () => {
    const { car, world, steer } = corner('piko', 17, 38);
    for (let i = 0; i < 120; i++) {
      car.controls.steer = Math.min(1, steer + i * 0.006);
      car.controls.throttle = 1;
      world.step();
    }
    const front = Math.max(car.wheels[0].rho, car.wheels[1].rho);
    const rear = Math.max(car.wheels[2].rho, car.wheels[3].rho);
    expect(front).toBeGreaterThan(1);
    expect(front).toBeGreaterThan(rear * 1.5);
  });

  it('rear-wheel drive steps out on power', () => {
    const r = floorIt('vela', 1.3);
    expect(r.slip).toBeGreaterThan(18);
    expect(r.radius).toBeLessThan(30);
  });

  it('all-wheel drive stays closest to its line', () => {
    const r = floorIt('fjell', 1.5);
    expect(r.slip).toBeLessThan(10);
    expect(r.radius).toBeGreaterThan(38);
  });

  it('rear-wheel drive holds a drift on the throttle', () => {
    const { world, car } = corner('vela', 15, 32);
    const want = -28 / DEG;
    let held = 0, worst = 0, run = 0;
    for (let i = 0; i < 120 * 10; i++) {
      const slip = car.bodySlip;
      // Opposite lock follows the slide, the throttle sets its angle.
      const rate = car.angVel.y - Math.hypot(car.vel.x, car.vel.z) / 26;
      car.controls.steer = clamp((slip * 0.95 - rate * 0.28 + 0.05) / car.spec.steering.maxAngle, -1, 1);
      car.controls.throttle = clamp(0.62 + (slip - want) * 1.6 - rate * 0.5, 0, 1);
      world.step();
      const deg = -slip * DEG;
      if (deg > 14 && deg < 45) run++;
      else run = 0;
      held = Math.max(held, run / 120);
      worst = Math.max(worst, Math.abs(deg));
    }
    expect(held).toBeGreaterThan(5);
    expect(worst).toBeLessThan(60);
  });

  it('lifting off tightens the line, braking loads the front', () => {
    const { world, car, steer } = corner('piko', 17, 38);
    const before = car.wheels[0].load + car.wheels[1].load;
    for (let i = 0; i < 40; i++) {
      car.controls.steer = steer;
      car.controls.throttle = 0;
      car.controls.brake = 0.5;
      world.step();
    }
    expect(car.wheels[0].load + car.wheels[1].load).toBeGreaterThan(before * 1.1);
    expect(Math.hypot(car.vel.x, car.vel.z) / car.angVel.y).toBeLessThan(37);
  });

  it('cornering loads the outside wheels', () => {
    const { car } = corner('vela', 17, 38);
    expect(car.wheels[1].load).toBeGreaterThan(car.wheels[0].load * 1.5);
    expect(car.wheels[3].load).toBeGreaterThan(car.wheels[2].load * 1.5);
  });
});
