import { describe, expect, it } from 'vitest';
import { makeRng } from '../../src/core/math';
import { CARS, carById } from '../../src/data/cars';
import { rig } from '../../src/sim/bench';
import { PlaneGround } from '../../src/sim/plane';
import { Surface } from '../../src/sim/types';
import { STATE_SIZE, type Vehicle } from '../../src/sim/vehicle';
import { World } from '../../src/sim/world';
import { track } from '../helpers';

const finite = (car: Vehicle): boolean =>
  [car.pos.x, car.pos.y, car.pos.z, car.vel.x, car.vel.y, car.vel.z, car.angVel.x, car.angVel.y, car.angVel.z, car.q.w, car.engineOmega, ...car.wheels.map((w) => w.omega)].every(Number.isFinite);

describe.each(CARS.map((c) => [c.id]))('%s at rest', (id) => {
  it.each([[0], [0.08], [-0.08], [0.18]])('stays parked on a %f grade', (grade) => {
    const ground = new PlaneGround(grade);
    const world = new World(ground);
    const car = world.addCar(carById(id));
    car.place(ground, 0, 0, 0.4);
    for (let i = 0; i < 240; i++) world.step();
    const { x, z } = car.pos;
    for (let i = 0; i < 120 * 30; i++) world.step();
    expect(Math.hypot(car.pos.x - x, car.pos.z - z)).toBeLessThan(0.01);
    expect(Math.hypot(car.vel.x, car.vel.y, car.vel.z)).toBeLessThan(1e-3);
  });

  it('holds a slope on the handbrake and on the foot brake', () => {
    for (const pedal of ['handbrake', 'brake'] as const) {
      const { world, car } = rig(carById(id), new PlaneGround(0.12));
      car.controls[pedal] = 1;
      const z = car.pos.z;
      for (let i = 0; i < 1200; i++) world.step();
      expect(Math.abs(car.pos.z - z)).toBeLessThan(0.02);
    }
  });

  it('stands level with the loads of its weight split', () => {
    const { car } = rig(carById(id));
    const total = car.wheels.reduce((a, w) => a + w.load, 0);
    expect(total).toBeCloseTo(car.spec.mass * 9.81, -1);
    expect((car.wheels[0].load + car.wheels[1].load) / total).toBeCloseTo(car.spec.frontWeight, 2);
    expect(car.pos.y).toBeCloseTo(car.spec.cgHeight, 2);
  });
});

it('gravity works along the road: uphill is slower than downhill', () => {
  const run = (grade: number): number => {
    const { world, car } = rig(carById('piko'), new PlaneGround(grade));
    for (let i = 0; i < 960; i++) {
      car.controls.throttle = 1;
      world.step();
    }
    return car.speed;
  };
  expect(run(-0.08)).toBeGreaterThan(run(0) + 2.5);
  expect(run(0.08)).toBeLessThan(run(0) - 2.5);
});

it('grass grips less and slows the car', () => {
  const stop = (surface: Surface): number => {
    const { world, car } = rig(carById('fjell'), new PlaneGround(0, surface));
    car.launchAt(25);
    const z = car.pos.z;
    car.controls.brake = 1;
    for (let i = 0; i < 2400 && car.speed > 0.1; i++) world.step();
    return car.pos.z - z;
  };
  expect(stop(Surface.Grass)).toBeGreaterThan(stop(Surface.Asphalt) * 1.5);
  const { world, car } = rig(carById('fjell'), new PlaneGround(0, Surface.Grass));
  car.launchAt(30);
  for (let i = 0; i < 360; i++) world.step();
  expect(car.speed).toBeLessThan(26);
});

describe('impacts', () => {
  it.each([[0.2, 30], [0.6, 40], [1.2, 50], [1.57, 60]])('hits a barrier at %f rad and %f m/s without blowing up', (yaw, v) => {
    for (const spec of CARS) {
      const ground = new PlaneGround(0, Surface.Asphalt, 8);
      const world = new World(ground);
      const car = world.addCar(spec);
      car.place(ground, 0, 0, yaw);
      car.launchAt(v);
      const energy = 0.5 * spec.mass * v * v;
      // The throttle stays open, so the engine may add its own work on top.
      const power = Math.max(...spec.engine.torque.map(([rpm, nm]) => (rpm * nm * Math.PI) / 30));
      let hits = 0;
      for (let i = 0; i < 600; i++) {
        car.controls.throttle = 1;
        world.step();
        hits += world.events.filter((e) => e.type === 'impact' && e.with === 'barrier').length;
        expect(finite(car)).toBe(true);
        expect(Math.abs(car.pos.x)).toBeLessThan(9);
        expect(car.pos.y).toBeLessThan(2.5);
        expect(car.pos.y).toBeGreaterThan(0.1);
        if (i < 60) expect(0.5 * spec.mass * (car.vel.x ** 2 + car.vel.y ** 2 + car.vel.z ** 2)).toBeLessThan(energy * 1.05 + (power * (i + 1)) / 120);
      }
      expect(hits).toBeGreaterThan(0);
    }
  });

  it('survives drops, rolls and landing on the roof', () => {
    const rng = makeRng(7);
    for (let n = 0; n < 24; n++) {
      const { world, car } = rig(CARS[n % CARS.length]);
      car.pos.y += 1 + rng() * 6;
      car.rotate((rng() - 0.5) * 3, 0, (rng() - 0.5) * 3);
      car.vel.x = (rng() - 0.5) * 40;
      car.vel.z = rng() * 40;
      for (const k of ['x', 'y', 'z'] as const) car.angVel[k] = (rng() - 0.5) * 8;
      for (let i = 0; i < 720; i++) world.step();
      expect(finite(car)).toBe(true);
      expect(car.pos.y).toBeGreaterThan(0.05);
      expect(car.pos.y).toBeLessThan(12);
      expect(Math.hypot(car.vel.x, car.vel.y, car.vel.z)).toBeLessThan(60);
    }
  });
});

it('random driving on the real track stays finite and inside the barriers', () => {
  const rng = makeRng(42);
  const world = new World(track);
  CARS.forEach((spec, i) => {
    const car = world.addCar(spec, { automatic: i !== 1 });
    const s = 700 + i * 900;
    const p = { x: 0, y: 0, z: 0 };
    track.point(s, 0, p);
    car.place(track, p.x, p.z, track.yawAt(s), s);
  });
  for (let i = 0; i < 120 * 60; i++) {
    if (i % 40 === 0)
      for (const car of world.cars) {
        car.controls.steer = rng() * 2 - 1;
        car.controls.throttle = rng() < 0.75 ? 1 : 0;
        car.controls.brake = rng() < 0.15 ? 1 : 0;
        car.controls.handbrake = rng() < 0.1 ? 1 : 0;
        car.controls.shiftUp = rng() < 0.3;
        car.controls.shiftDown = rng() < 0.15;
      }
    world.step();
    for (const car of world.cars) {
      if (!finite(car)) throw new Error(`NaN in ${car.spec.id} at step ${i}`);
      const g = car.ground;
      expect(g.lateral).toBeLessThan(g.barrierLeft + 0.6);
      expect(g.lateral).toBeGreaterThan(g.barrierRight - 0.6);
      expect(car.pos.y - g.height).toBeGreaterThan(-0.2);
      expect(car.pos.y - g.height).toBeLessThan(4);
    }
  }
});

it('is deterministic with several cars in one world', () => {
  const run = (): Float32Array => {
    const world = new World(track);
    for (const spec of CARS) {
      const car = world.addCar(spec);
      const s = 100 + car.index * 12;
      const p = { x: 0, y: 0, z: 0 };
      track.point(s, 0, p);
      car.place(track, p.x, p.z, track.yawAt(s), s);
    }
    for (let i = 0; i < 1800; i++) {
      world.cars.forEach((c, k) => {
        c.controls.throttle = 1;
        c.controls.steer = Math.sin(i * 0.01 + k) * 0.2;
      });
      world.step();
    }
    const out = new Float32Array(STATE_SIZE * CARS.length);
    world.cars.forEach((c, k) => c.writeState(out, k * STATE_SIZE));
    return out;
  };
  expect(run()).toEqual(run());
});

it('manual gearbox: shifts on request, refuses an over-rev, reaches reverse', () => {
  const { world, car } = rig(carById('vela'), undefined, { automatic: false });
  const tap = (k: 'shiftUp' | 'shiftDown', n = 60): void => {
    car.controls[k] = true;
    for (let i = 0; i < n; i++) world.step();
  };
  tap('shiftUp');
  expect(car.gear).toBe(2);
  car.launchAt(40);
  car.gear = 4;
  tap('shiftDown', 30);
  expect(car.gear).toBe(3);
  tap('shiftDown', 30);
  tap('shiftDown', 30);
  expect(car.drivelineRpm(car.gear)).toBeLessThan(car.spec.engine.limiterRpm * 1.02);
  car.controls.brake = 1;
  for (let i = 0; i < 1200; i++) world.step();
  car.controls.brake = 0;
  while (car.gear > -1) tap('shiftDown', 40);
  for (let i = 0; i < 240; i++) {
    car.controls.throttle = 0.6;
    world.step();
  }
  expect(car.speed).toBeLessThan(-2);
});

it('an automatic gearbox gets out of the neutral the manual one was left in', () => {
  for (const speed of [0, 40]) {
    const { world, car } = rig(carById('vela'), undefined, { automatic: false });
    car.launchAt(speed);
    car.gear = 0;
    car.assists.automatic = true;
    car.controls.throttle = 1;
    for (let i = 0; i < 360; i++) world.step();
    expect(car.speed).toBeGreaterThan(speed + 4);
    expect(car.drivelineRpm(car.gear)).toBeLessThan(car.spec.engine.limiterRpm * 1.02);
  }
});

it('emits shift, skid and surface events', () => {
  const { world, car } = rig(carById('vela'), new PlaneGround(0, (_x, z) => (z > 30 ? Surface.Grass : Surface.Asphalt)));
  const seen = new Set<string>();
  for (let i = 0; i < 900; i++) {
    car.controls.throttle = 1;
    car.controls.steer = i > 300 ? 0.4 : 0;
    world.step();
    for (const e of world.events) seen.add(e.type);
  }
  expect([...seen]).toEqual(expect.arrayContaining(['shift', 'skidStart', 'surface']));
});
