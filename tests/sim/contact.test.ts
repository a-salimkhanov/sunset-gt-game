import { describe, expect, it } from 'vitest';
import { makeRng } from '../../src/core/math';
import { CARS, carById } from '../../src/data/cars';
import { CarContacts, wakes } from '../../src/sim/contact';
import { PlaneGround } from '../../src/sim/plane';
import { Surface } from '../../src/sim/types';
import { STATE_SIZE, type Vehicle } from '../../src/sim/vehicle';
import { World } from '../../src/sim/world';
import { DEG } from '../helpers';

type Start = [id: string, x: number, z: number, yaw: number, speed: number];

function field(list: Start[], wall = Infinity, grade = 0): World {
  const ground = new PlaneGround(grade, Surface.Asphalt, wall);
  const world = new World(ground);
  for (const [id, x, z, yaw, v] of list) {
    const car = world.addCar(carById(id));
    car.place(ground, x, z, yaw);
    if (v) car.launchAt(v);
  }
  return world;
}

const momentum = (cars: readonly Vehicle[]): number => cars.reduce((a, c) => a + c.spec.mass * c.vel.z, 0);
const energy = (cars: readonly Vehicle[]): number =>
  cars.reduce((a, c) => {
    const { pitch, yaw, roll } = c.spec.inertia;
    const w = (d: { x: number; y: number; z: number }): number => c.angVel.x * d.x + c.angVel.y * d.y + c.angVel.z * d.z;
    return a + 0.5 * c.spec.mass * (c.vel.x ** 2 + c.vel.y ** 2 + c.vel.z ** 2) + 0.5 * (pitch * w(c.left) ** 2 + yaw * w(c.up) ** 2 + roll * w(c.fwd) ** 2);
  }, 0);
const finite = (c: Vehicle): boolean => [c.pos.x, c.pos.y, c.pos.z, c.vel.x, c.vel.y, c.vel.z, c.angVel.x, c.angVel.y, c.angVel.z, c.q.w].every(Number.isFinite);

const crashes = (world: World): { car: number; other?: number; impulse: number; speed: number }[] =>
  world.events.flatMap((e) => (e.type === 'impact' && e.with === 'car' ? [e] : []));

describe('contacts between cars', () => {
  it('a hit from behind shares the speed and reports both cars', () => {
    const world = field([['vela', 0, 0, 0, 30], ['vela', 0.3, 7, 0, 20]]);
    const before = momentum(world.cars);
    const seen: ReturnType<typeof crashes> = [];
    for (let i = 0; i < 60; i++) {
      world.step();
      seen.push(...crashes(world));
    }
    const [a, b] = world.cars;
    expect(seen.map((e) => [e.car, e.other])).toEqual([[0, 1], [1, 0]]);
    expect(seen[0].speed).toBeCloseTo(10, 0);
    expect(a.speed).toBeGreaterThan(23);
    expect(b.speed).toBeGreaterThan(a.speed - 0.1);
    expect(b.speed).toBeLessThan(26);
    // Only air and rolling drag take momentum away.
    expect(momentum(world.cars)).toBeGreaterThan(before * 0.97);
    expect(momentum(world.cars)).toBeLessThan(before);
  });

  it('a blow passed on by a car that was touching already is reported for the last one too', () => {
    const world = field([['vela', 0, -16, 0, 34], ['vela', 0, 0, 0, 20], ['vela', 0, 4.42, 0, 20]]);
    const [, b, c] = world.cars;
    let last = c.speed, jolt = 0;
    const reported = new Set<number>();
    for (let i = 0; i < 240; i++) {
      b.controls.throttle = 1;
      world.step();
      jolt = Math.max(jolt, c.speed - last);
      last = c.speed;
      for (const e of crashes(world)) if (e.speed > 1.5) reported.add(e.car);
    }
    expect(jolt).toBeGreaterThan(1.5);
    expect([...reported].sort()).toEqual([0, 1, 2]);
  });

  it.each([-0.08, 0.08])('a hard hit on a slope of %f keeps both cars on the road', (grade) => {
    const world = field([['vela', 0, 0, 0, 45], ['vela', 0.2, 12, 0, 0]], Infinity, grade);
    let hits = 0;
    for (let i = 0; i < 180; i++) {
      world.step();
      hits += crashes(world).length;
      for (const car of world.cars) {
        expect(car.pos.y - car.ground.height).toBeLessThan(car.spec.cgHeight + 0.12);
        expect(car.wheels.some((w) => w.contact)).toBe(true);
      }
    }
    expect(hits).toBeGreaterThan(0);
  });

  it('a car put back on the road remembers nothing of the slide before', () => {
    const world = field([['vela', 0, 0, 0, 25]]);
    const [car] = world.cars;
    let open = 0;
    const count = (): void => world.events.forEach((e) => (open += e.type === 'skidStart' ? 1 : e.type === 'skidEnd' ? -1 : 0));
    for (let i = 0; i < 120; i++) {
      car.controls.handbrake = 1;
      car.controls.steer = 0.6;
      world.step();
      count();
    }
    expect(open).toBeGreaterThan(0);
    car.place(world.ground, 0, 0, 0);
    expect(car.wheels.every((w) => w.slide === 0 && w.contact && w.surface === Surface.Asphalt)).toBe(true);
    world.step();
    count();
    expect(open).toBe(0);
    expect(world.events.some((e) => e.type === 'surface')).toBe(false);
  });

  it('a heavy car moves a light one more than the other way round', () => {
    const after = (first: string, second: string): number => {
      const world = field([[first, 0, 0, 0, 25], [second, 0, 6, 0, 15]]);
      for (let i = 0; i < 60; i++) world.step();
      return world.cars[1].speed;
    };
    expect(after('ostra', 'nori')).toBeGreaterThan(after('nori', 'ostra') + 2.5);
  });

  it('rubbing doors slows nobody much, turns nobody round and does not glue the cars together', () => {
    const world = field([['vela', 1.1, 0, 0, 30], ['fjell', -1.1, 0.5, 0, 30]]);
    const [a, b] = world.cars;
    let hits = 0;
    for (let i = 0; i < 480; i++) {
      a.controls.throttle = b.controls.throttle = 0.4;
      a.controls.steer = i < 240 ? -0.02 : 0.02;
      world.step();
      hits += crashes(world).length;
      expect(Math.abs(a.bodySlip) * DEG).toBeLessThan(6);
      expect(Math.abs(b.bodySlip) * DEG).toBeLessThan(6);
    }
    expect(hits).toBeGreaterThan(0);
    expect(a.speed).toBeGreaterThan(29);
    expect(a.pos.x - b.pos.x).toBeGreaterThan(4);
  });

  it('a push against the rear quarter turns a car round, the same push at the door does not', () => {
    const slip = (z: number): number => {
      const world = field([['vela', 2.3, z, 0, 30], ['vela', 0, 0, 0, 30]]);
      const [a, b] = world.cars;
      let hit = -1, worst = 0;
      for (let i = 0; i < 300; i++) {
        a.controls.throttle = b.controls.throttle = 0.35;
        a.controls.steer = hit < 0 || i < hit + 30 ? -0.2 : 0;
        world.step();
        if (hit < 0 && crashes(world).length) hit = i;
        if (hit >= 0) worst = Math.max(worst, Math.abs(b.bodySlip) * DEG);
      }
      expect(hit).toBeGreaterThan(0);
      return worst;
    };
    expect(slip(-3.6)).toBeGreaterThan(60);
    expect(slip(0.2)).toBeLessThan(12);
  });

  it('never adds energy, whatever the angles and speeds', () => {
    const rng = makeRng(11);
    const solver = new CarContacts();
    const ground = new PlaneGround();
    let touched = 0;
    for (let n = 0; n < 400; n++) {
      const world = new World(ground);
      for (let i = 0; i < 6; i++) {
        const car = world.addCar(CARS[Math.floor(rng() * CARS.length)]);
        car.place(ground, (rng() - 0.5) * 7, (rng() - 0.5) * 12, rng() * 6.283);
        car.vel.x = (rng() - 0.5) * 60;
        car.vel.z = (rng() - 0.5) * 60;
        car.angVel.y = (rng() - 0.5) * 6;
      }
      const before = energy(world.cars);
      const hits: unknown[] = [];
      solver.step(world.cars, (e) => hits.push(e));
      touched += hits.length ? 1 : 0;
      expect(energy(world.cars)).toBeLessThan(before * (1 + 1e-9));
      expect(world.cars.every(finite)).toBe(true);
    }
    expect(touched).toBeGreaterThan(300);
  });

  it('six cars crash into a heap between two walls, come to rest apart and can drive away', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const rng = makeRng(seed);
      const world = field(Array.from({ length: 6 }, (_, i): Start => [CARS[(i + seed) % CARS.length].id, (rng() - 0.5) * 8, i * 7, (rng() - 0.5) * 0.8, i === 5 ? 0 : 42 - i * 6]), 7);
      const start = energy(world.cars);
      for (let i = 0; i < 120 * 8; i++) {
        world.step();
        for (const c of world.cars) {
          if (!finite(c)) throw new Error(`NaN in car ${c.index}, seed ${seed}, step ${i}`);
          expect(Math.abs(c.pos.x)).toBeLessThan(8);
          expect(c.pos.y).toBeLessThan(1.6);
        }
        expect(energy(world.cars)).toBeLessThan(start * 1.02);
      }
      // Everybody creeps forward again and nobody hangs on to anybody.
      const quiet = world.cars.every((a) => world.cars.every((b) => a === b || Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > 1.35));
      expect(quiet).toBe(true);
      const front = world.cars.reduce((a, c) => (c.pos.z > a.pos.z ? c : a));
      for (let i = 0; i < 240; i++) {
        front.controls.throttle = 1;
        world.step();
      }
      expect(Math.hypot(front.vel.x, front.vel.z)).toBeGreaterThan(2);
    }
  });

  it('cars put on top of each other slide apart without a bang', () => {
    const world = field([['vela', 0, 0, 0, 0], ['fjell', 0.2, 0.4, 0.3, 0], ['nori', -0.3, -0.2, 1.2, 0]]);
    let fastest = 0;
    for (let i = 0; i < 360; i++) {
      world.step();
      for (const c of world.cars) fastest = Math.max(fastest, Math.hypot(c.vel.x, c.vel.y, c.vel.z));
    }
    expect(fastest).toBeLessThan(1.5);
    const [a, b] = world.cars;
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(1.5);
  });

  it('repeats a pile-up bit for bit', () => {
    const run = (): Float32Array => {
      const world = field([['vela', 0, 0, 0, 40], ['piko', 1, 8, 0.2, 25], ['ostra', -1, 16, -0.2, 20], ['nori', 0, 24, 1.4, 0]], 7);
      for (let i = 0; i < 600; i++) world.step();
      const out = new Float32Array(STATE_SIZE * 4);
      world.cars.forEach((c, k) => c.writeState(out, k * STATE_SIZE));
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe('slipstream', () => {
  const tow = (gap: number, side = 0, v = 45): number => {
    const world = field([['vela', 0, 0, 0, v], ['vela', side, gap + 4.44, 0, v]]);
    for (let i = 0; i < 200; i++) wakes(world.cars);
    expect(world.cars[1].draft).toBe(0);
    return world.cars[0].draft;
  };

  it('is strong at the bumper, fades with distance and offset and needs speed', () => {
    expect(tow(2)).toBeGreaterThan(0.33);
    expect(tow(15)).toBeGreaterThan(0.18);
    expect(tow(15)).toBeLessThan(tow(5));
    expect(tow(60)).toBe(0);
    expect(tow(8, 2.5)).toBe(0);
    expect(tow(4, 0, 7)).toBe(0);
  });

  it('closes the gap to an equal car on a straight', () => {
    const run = (withLeader: boolean): number => {
      const world = field(withLeader ? [['vela', 0, 0, 0, 50], ['vela', 0, 4.44 + 18, 0, 50]] : [['vela', 0, 0, 0, 50]]);
      for (let i = 0; i < 120 * 8; i++) {
        for (const c of world.cars) c.controls.throttle = 1;
        world.step();
      }
      return world.cars[0].speed;
    };
    expect(run(true)).toBeGreaterThan(run(false) + 1.2);
  });
});
