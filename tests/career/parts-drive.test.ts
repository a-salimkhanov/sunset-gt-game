import { describe, expect, it } from 'vitest';
import { SLOTS, stagesOf, tune, type Fitted } from '../../src/career/tune';
import { CARS, carById } from '../../src/data/cars';
import { autopilotLap } from '../../src/debug/lap';
import { accelerate, rig } from '../../src/sim/bench';
import { validateSpec, type CarSpec } from '../../src/sim/spec';
import { line, track } from '../helpers';
import { EVERYTHING } from './kit';

/** Largest lean while the wheel is thrown from lock to lock at speed, degrees. */
function lean(spec: CarSpec, v: number, steer: number): number {
  const { world, car } = rig(spec);
  car.launchAt(v);
  let up = 1;
  for (let i = 0; i < 300; i++) {
    car.controls.steer = i < 90 ? steer : -steer;
    car.controls.throttle = 0.3;
    world.step();
    up = Math.min(up, car.up.y);
  }
  return (Math.acos(up) * 180) / Math.PI;
}

describe.each(CARS.map((c) => [c.id]))('%s', (id) => {
  const base = carById(id);

  it('drives with every single part and with all of them', () => {
    const stock = accelerate(base).t100;
    const builds: [string, Fitted][] = SLOTS.flatMap((s) => Array.from({ length: stagesOf(s) }, (_, i): [string, Fitted] => [`${s} ${i + 1}`, { [s]: i + 1 }]));
    builds.push(['everything', EVERYTHING]);
    for (const [name, fitted] of builds) {
      const spec = tune(base, fitted);
      expect(() => validateSpec(spec), name).not.toThrow();
      const { t100 } = accelerate(spec);
      expect(t100, `${name}: 0-100`).toBeGreaterThan(2);
      expect(t100, `${name}: 0-100`).toBeLessThan(stock * 1.12);
      expect(lean(spec, 28, 0.6), `${name}: stays on its wheels`).toBeLessThan(25);
    }
  });

  it('gets round the track with the full racing kit', () => {
    const before = autopilotLap(base, track, line);
    const after = autopilotLap(tune(base, EVERYTHING), track, line);
    expect(after.done).toBe(true);
    expect(after.impacts).toBe(0);
    expect(after.time).toBeLessThan(before.time - 3);
  });
});
