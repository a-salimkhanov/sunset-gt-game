import { describe, expect, it } from 'vitest';
import { CARS } from '../../src/data/cars';
import { gravelKit } from '../../src/sim/gravel';
import { PlaneGround } from '../../src/sim/plane';
import type { CarSpec } from '../../src/sim/spec';
import { World } from '../../src/sim/world';

/** Puts a car down rolled over by `roll` rad and leaves it alone: seconds until it stands on its wheels at rest, and how far it went. */
function lie(spec: CarSpec, roll: number): { time: number; moved: number; up: number } {
  const ground = new PlaneGround(), world = new World(ground), car = world.addCar(spec);
  car.place(ground, 0, 0, 0);
  car.pos.y += 1.2;
  for (let i = 0; i < 100; i++) car.rotate(0, 0, roll / 100);
  let time = NaN;
  for (let i = 0; i < 120 * 20; i++) {
    world.step();
    const still = Math.hypot(car.vel.x, car.vel.y, car.vel.z) < 0.3 && Math.hypot(car.angVel.x, car.angVel.y, car.angVel.z) < 0.2;
    if (car.up.y > 0.98 && still && car.wheels.every((w) => w.contact)) {
      time = i / 120;
      break;
    }
  }
  return { time, moved: Math.hypot(car.pos.x, car.pos.z), up: car.up.y };
}

const all: [string, CarSpec][] = CARS.flatMap((c) => [[c.id, c], [`${c.id} with the gravel kit`, gravelKit(c)]]);

describe.each(all)('%s left lying', (_, spec) => {
  it.each([['on the roof', Math.PI], ['on the roof, a little to one side', 2.8], ['on its left side', Math.PI / 2], ['on its right side', -Math.PI / 2]])(
    '%s gets back onto its wheels by itself',
    (_, roll) => {
      const { time, moved, up } = lie(spec, roll);
      expect(up).toBeGreaterThan(0.98);
      // Slowly enough to see, soon enough not to wait.
      expect(time).toBeGreaterThan(2);
      expect(time).toBeLessThan(9);
      expect(moved).toBeLessThan(6);
    },
  );
});

describe('a car on its wheels', () => {
  it('is left alone, also on two wheels in a corner', () => {
    const ground = new PlaneGround(), world = new World(ground), car = world.addCar(CARS[0]);
    car.place(ground, 0, 0, 0);
    for (let i = 0; i < 100; i++) car.rotate(0, 0, 0.9 / 100);
    for (let i = 0; i < 120 * 4; i++) {
      world.step();
      expect(car.righting).toBe(false);
    }
  });
});
