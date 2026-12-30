import { expect, it } from 'vitest';
import { Autopilot } from '../src/ai/autopilot';
import { createRivals } from '../src/ai/rivals';
import { CARS, carById } from '../src/data/cars';
import { Session } from '../src/game/session';
import { line, track } from './helpers';

it('a one-lap race holds the grid, ranks the cars and ends when the player finishes', () => {
  const player = carById('vela');
  const rivals = createRivals({ line, player, pool: CARS, count: 3, difficulty: 0.5, seed: 1 });
  const s = new Session(track, line, [{ spec: player, driver: new Autopilot(line, player), grid: 3 }, ...rivals], { laps: 1, countdown: 3 });
  const race = s.race!;
  for (let i = 0; i < 120 * 2; i++) s.step();
  expect(race.phase).toBe('grid');
  expect(Math.abs(s.participants[0].car.speed)).toBeLessThan(0.1);
  expect(race.standings.find((st) => st.index === 0)!.position).toBe(4);
  for (let i = 0; i < 120 * 200 && race.phase !== 'finished'; i++) s.step();
  expect(race.phase).toBe('finished');
  const me = race.standings.find((st) => st.index === 0)!;
  expect(me.finish).toBeGreaterThan(100);
  expect(me.bestLap).not.toBeNull();
  expect(race.standings.map((st) => st.position)).toEqual([1, 2, 3, 4]);
});
