import { expect, it } from 'vitest';
import { createRivals } from '../../src/ai/rivals';
import { CARS, carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { Dawdler, line, runRace, track } from '../helpers';

it.each([
  [14, 1],
  [26, 2],
])('a player crawling down the middle at %i m/s is driven round, not into (seed %i)', (speed, seed) => {
  const player = carById('vela');
  const rivals = createRivals({ line, player, pool: CARS, count: 5, difficulty: 0.5, seed });
  // On pole, so that everybody has to come past.
  const s = new Session(track, line, [{ spec: player, driver: new Dawdler(speed), grid: 0 }, ...rivals.map((r, i) => ({ ...r, grid: i + 1 }))], { laps: 2, countdown: 1 });
  const race = s.race!;
  let allPast = 0;
  const log = runRace(s, 150, () => {
    if (!allPast && race.standings[5].index === 0) allPast = race.time;
  });
  expect(log.sane).toBe(true);
  expect(allPast).toBeGreaterThan(0);
  expect(allPast).toBeLessThan(45);
  const mine = log.contacts.filter((c) => c.a === 0);
  expect(mine.length).toBeLessThanOrEqual(1);
  expect(Math.max(0, ...mine.map((c) => c.speed))).toBeLessThan(3);
  // They come round again later and still see him.
  expect(race.progress(s.participants[race.standings[0].index]) - race.progress(s.participants[0])).toBeGreaterThan(1000);
});

it('a player parked across the road does not stop the race', () => {
  const player = carById('fjell');
  const rivals = createRivals({ line, player, pool: CARS, count: 5, difficulty: 0.5, seed: 3 });
  const s = new Session(track, line, [{ spec: player, driver: { drive: (car) => void (car.controls.brake = 1) }, grid: 5 }, ...rivals], { laps: 1, countdown: 1 });
  s.step();
  const p = { x: 0, y: 0, z: 0 };
  track.point(800, 0, p);
  s.participants[0].car.place(track, p.x, p.z, track.yawAt(800) + Math.PI / 2, 800);
  const log = runRace(s, 175);
  expect(log.sane).toBe(true);
  expect(s.race!.standings.filter((st) => st.finish !== null).length).toBe(5);
});
