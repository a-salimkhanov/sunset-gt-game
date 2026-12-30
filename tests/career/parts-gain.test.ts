import { describe, expect, it } from 'vitest';
import { bodyRoll, sprint } from '../../src/career/measure';
import { horsepower, stagesOf, tune } from '../../src/career/tune';
import { CARS, carById } from '../../src/data/cars';
import { brakingDistance, lateralGrip } from '../../src/sim/bench';

describe.each(CARS.map((c) => [c.id]))('%s', (id) => {
  const base = carById(id);
  const stock = sprint(base);

  it('is quicker with more power', () => {
    for (const slot of ['engine', 'turbo', 'exhaust'] as const) {
      let hp = horsepower(base), time = stock;
      for (let stage = 1; stage <= stagesOf(slot); stage++) {
        const spec = tune(base, { [slot]: stage });
        const now = sprint(spec);
        expect(horsepower(spec), `${slot} ${stage}`).toBeGreaterThan(hp);
        expect(now, `${slot} ${stage}`).toBeLessThanOrEqual(time + 0.03);
        [hp, time] = [horsepower(spec), now];
      }
      expect(time, slot).toBeLessThan(stock);
    }
  });

  it('gets what each other part promises', () => {
    expect(sprint(tune(base, { weight: 3 }))).toBeLessThan(stock);
    expect(sprint(tune(base, { gearbox: 2 }))).toBeLessThan(stock);
    expect(lateralGrip(tune(base, { tires: 3 }))).toBeGreaterThan(lateralGrip(base) * 1.04);
    expect(brakingDistance(tune(base, { tires: 3 }))).toBeLessThan(brakingDistance(base) - 1);
    expect(bodyRoll(tune(base, { suspension: 2 }))).toBeLessThan(bodyRoll(base) * 0.9);
    expect(bodyRoll(tune(base, { bars: 1 }))).toBeLessThan(bodyRoll(base) * 0.95);
    // Strong brakes are what lets sticky tyres stop from high speed.
    const slicks = tune(base, { tires: 3 }), both = tune(base, { tires: 3, brakes: 2 });
    expect(brakingDistance(both, 160)).toBeLessThan(brakingDistance(slicks, 160) + 0.6);
  });
});

