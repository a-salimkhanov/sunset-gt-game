import { describe, expect, it } from 'vitest';
import { SLOTS, horsepower, partPrice, slidersFor, stagesOf, tune } from '../../src/career/tune';
import { CARS, carById } from '../../src/data/cars';
import { accelerate, brakingDistance, rig, topSpeed } from '../../src/sim/bench';
import { validateSpec } from '../../src/sim/spec';
import { EVERYTHING } from './kit';

describe('sliders', () => {
  it('change the car at both ends and never break it', () => {
    for (const base of CARS)
      for (const s of slidersFor(base, EVERYTHING)) {
        const low = tune(base, EVERYTHING, { [s.key]: s.min }), high = tune(base, EVERYTHING, { [s.key]: s.max });
        expect(JSON.stringify(low), `${base.id} ${s.key}`).not.toBe(JSON.stringify(high));
        for (const spec of [low, high]) expect(() => rig(validateSpec(spec)), `${base.id} ${s.key}`).not.toThrow();
      }
  });

  it('do nothing until the part that has them is fitted', () => {
    const base = carById('vela');
    expect(slidersFor(base, {})).toEqual([]);
    expect(tune(base, {}, { final: 1.25, springF: 0.6, bias: 0.5 })).toEqual(tune(base));
    expect(slidersFor(base, EVERYTHING).some((s) => s.key === 'centre')).toBe(false);
    expect(slidersFor(carById('fjell'), EVERYTHING).some((s) => s.key === 'centre')).toBe(true);
    expect(slidersFor(carById('nori'), EVERYTHING).some((s) => s.key === 'gear6')).toBe(false);
  });

  it('trade acceleration for top speed with the final drive', () => {
    // With the big turbo the Fjell runs out of revs in fifth, so its top speed depends on the gearing.
    const at = (final: number) => tune(carById('fjell'), { turbo: 2, gearbox: 1 }, { final });
    expect(accelerate(at(1.15)).quarter).toBeLessThan(accelerate(at(0.85)).quarter);
    expect(topSpeed(at(1.15))).toBeLessThan(topSpeed(at(0.85)) - 10);
  });

  it('keep power under a limit with the boost', () => {
    const base = carById('vela');
    expect(horsepower(tune(base, { turbo: 2 }, { boost: 0.3 }))).toBeLessThan(horsepower(tune(base, { turbo: 2 })) - 40);
  });
});

it('tuning is pure', () => {
  const base = carById('piko');
  const copy = structuredClone(base);
  expect(tune(base, EVERYTHING, { final: 1.1 })).toEqual(tune(base, EVERYTHING, { final: 1.1 }));
  expect(base).toEqual(copy);
  expect(tune(base).engine.torque).toEqual(base.engine.torque);
  expect(tune(base).mass).toBe(base.mass);
});

it('wear costs power, an overhaul brings it back', () => {
  const base = carById('piko');
  expect(horsepower(tune(base, {}, {}, 0.1))).toBeCloseTo(horsepower(base) * 0.9, 0);
  expect(brakingDistance(tune(base, {}, {}, 0.12))).toBeGreaterThan(brakingDistance(base) + 0.5);
});

it('every stage costs more than the one before', () => {
  for (const c of CARS)
    for (const slot of SLOTS)
      for (let i = 2; i <= stagesOf(slot); i++) expect(partPrice(c.id, slot, i)).toBeGreaterThan(partPrice(c.id, slot, i - 1));
});
