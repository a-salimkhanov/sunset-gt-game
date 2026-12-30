import { expect, it } from 'vitest';
import { quickGrid } from '../../src/career/arcade';
import { carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { lineOf } from '../helpers';

it('whoever is still on the grid sees how long the others have been gone, not a guess from their speed', () => {
  const spec = carById('vela'), line = lineOf('neon-bay');
  const { rivals, rules } = quickGrid(spec, { level: 1, rivals: 2, laps: 2 }, line, 1);
  const s = new Session(line.track, line, [{ spec, driver: { drive: (car) => void (car.controls.brake = 1) }, grid: 2 }, ...rivals], rules);
  const race = s.race!;
  let last = 0, jump = 0;
  while (race.time < 60) {
    s.step();
    // Until the first of them is over the line there is only a guess.
    if (race.time < 8) continue;
    const { gap } = race.standings[2];
    expect(gap).toBeLessThanOrEqual(race.time + 0.01);
    if (last) jump = Math.max(jump, Math.abs(gap - last));
    last = gap;
  }
  expect(last).toBeGreaterThan(55);
  expect(jump).toBeLessThan(0.1);
});
