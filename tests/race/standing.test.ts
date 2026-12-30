import { expect, it } from 'vitest';
import { Autopilot } from '../../src/ai/autopilot';
import { quickGrid } from '../../src/career/arcade';
import { carById } from '../../src/data/cars';
import type { Driver } from '../../src/core/driver';
import { Session } from '../../src/game/session';
import { lineOf } from '../helpers';

/** Every step of a quick race: the race clock and, in the order of the table, who is where and how far behind the next. */
function watch(id: string, driver: Driver, rivalsCount: number, seconds: number, see: (time: number, order: string, intervals: number[], gap: number) => void): void {
  const spec = carById('vela'), line = lineOf(id);
  const { rivals, rules } = quickGrid(spec, { level: 0, rivals: rivalsCount, laps: 2 }, line, 77);
  const s = new Session(line.track, line, [{ spec, driver, grid: rivalsCount }, ...rivals], rules);
  const race = s.race!;
  while (race.time < seconds) {
    s.step();
    if (race.phase === 'grid') continue;
    see(race.time, race.standings.map((st) => st.index).join(), race.standings.map((st) => st.interval), race.standings.find((st) => st.index === 0)!.gap);
  }
}

it.each(['amber-pass', 'neon-bay'])('no gap jumps while the field leaves the grid of %s', (id) => {
  let order = '', last: number[] = [], jump = 0;
  watch(id, new Autopilot(lineOf(id), carById('vela'), 0.8), 5, 15, (_, now, intervals) => {
    if (now === order) intervals.forEach((x, i) => (jump = Math.max(jump, Math.abs(x - last[i]))));
    order = now;
    last = intervals;
  });
  expect(jump).toBeLessThan(0.3);
});

it('whoever is still on the grid sees how long the others have been gone, not a guess from their speed', () => {
  let last = 0, jump = 0;
  watch('neon-bay', { drive: (car) => void (car.controls.brake = 1) }, 2, 60, (time, _, __, gap) => {
    // Until the first of them is over the line there is only a guess.
    if (time < 8) return;
    expect(gap).toBeLessThanOrEqual(time + 0.01);
    if (last) jump = Math.max(jump, Math.abs(gap - last));
    last = gap;
  });
  expect(last).toBeGreaterThan(55);
  expect(jump).toBeLessThan(0.1);
});
