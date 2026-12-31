import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/ai/autopilot';
import type { Driver } from '../src/core/driver';
import { carById } from '../src/data/cars';
import { gravelKit } from '../src/sim/gravel';
import type { CarSpec } from '../src/sim/spec';
import { World } from '../src/sim/world';
import { KeyboardBot, lineOf } from './helpers';

const line = lineOf('birch-hollow'), { track } = line;

/** Drives up to a jump at racing speed: longest time with all wheels in the air, s, and the hardest blow of the floor. */
function leap(spec: CarSpec, driver: Driver, crest: number): { air: number; blow: number } {
  const world = new World(track), car = world.addCar(spec), p = { x: 0, y: 0, z: 0 }, from = crest - 400;
  track.point(from, line.offsetAt(from), p);
  car.place(track, p.x, p.z, track.yawAt(from), from);
  car.launchAt(22);
  let up = 0, air = 0, blow = 0;
  for (let i = 0; i < 120 * 40 && track.wrap(car.ground.s - from) < 490; i++) {
    driver.drive(car, 1 / 120);
    world.step();
    if (car.ground.s < crest - 40) continue;
    air = Math.max(air, (up = car.wheels.every((w) => w.load <= 0) ? up + 1 / 120 : 0));
    for (const e of world.events) if (e.type === 'impact' && e.with === 'ground') blow = Math.max(blow, e.impulse);
  }
  return { air, blow };
}

/** The lightest hatchbacks only get light over the first crest: they are too slow for it. */
describe.each([['first', 600], ['second', 2095]] as const)('the %s jump of Birch Hollow', (_, crest) => {
  it.each(['piko', 'tarn', 'vela', 'fjell', 'corvo', 'ostra', 'rook'])('%s: flies, not too far, and does not land on its floor', (id) => {
    const spec = gravelKit(carById(id));
    for (const driver of [new Autopilot(line, spec), new KeyboardBot(spec, 0.7, 12, 1, line)]) {
      const { air, blow } = leap(spec, driver, crest);
      expect(air).toBeGreaterThan(0.25);
      expect(air).toBeLessThan(0.8);
      expect(blow).toBe(0);
    }
  });

  it('the place to land is in sight before the leap', () => {
    const h = (s: number): number => track.py[Math.round(s / track.ds)], eye = crest - 18, y0 = h(eye) + 2.2, land = crest + 32;
    for (let s = eye + 2; s < land; s += 2) expect(h(s), `${s}`).toBeLessThan(y0 + ((h(land) + 0.1 - y0) * (s - eye)) / (land - eye));
  });
});
