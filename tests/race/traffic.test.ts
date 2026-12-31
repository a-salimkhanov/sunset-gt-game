import { expect, it } from 'vitest';
import { Autopilot } from '../../src/ai/autopilot';
import { createRivals } from '../../src/ai/rivals';
import { quickGrid } from '../../src/career/arcade';
import { dressed } from '../../src/career/tune';
import { CARS, carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { DEG, Dawdler, line, lineOf, runRace, track } from '../helpers';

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

it('a car standing at any angle anywhere on the road is seen for what it is', () => {
  const spec = carById('vela');
  let worst = 0, hits = 0;
  for (const s0 of [250, 700, 1150, 1700, 2450, 3050, 3650]) for (const lateral of [-2, 0, 2]) for (const yaw of [0, 45, 90]) {
    const s = new Session(track, line, [{ spec, driver: { drive: (car) => void (car.controls.brake = 1) } }, { spec, driver: new Autopilot(line, spec, 0.88) }]);
    const p = { x: 0, y: 0, z: 0 };
    track.point(s0, lateral, p);
    s.participants[0].car.place(track, p.x, p.z, track.yawAt(s0) + yaw / DEG, s0);
    const [, { car, entry }] = s.participants;
    s.placeAt(1, track.wrap(s0 - 220), line.offsetAt(s0 - 220));
    car.launchAt((entry.driver as Autopilot).plan.at(s0 - 220) * 0.95);
    for (let i = 0; i < 120 * 12; i++) {
      s.step();
      for (const e of s.events) if (e.type === 'impact' && e.with === 'car') [hits, worst] = [hits + 1, Math.max(worst, e.speed)];
    }
    expect(track.delta(s0, car.ground.s), `s ${s0} lateral ${lateral} yaw ${yaw}`).toBeGreaterThan(-40);
  }
  expect(worst).toBeLessThan(8);
  expect(hits).toBeLessThan(8);
});

it('the pushiest rival gets past a car that stands anywhere across the width', () => {
  const spec = carById('nori');
  for (const [s0, lateral] of [[150, -1.57], [150, 0.39], [3270, -3.46], [3270, -2.48], [4300, -1.57], [4300, 1.44]]) {
    const s = new Session(track, line, [
      { spec, driver: { drive: (car) => void (car.controls.brake = 1) } },
      { spec, driver: new Autopilot(line, spec, 0.85, { aggression: 1, errors: 0, room: 0.1, reaction: 0.1, waver: 0 }) },
    ]);
    s.placeAt(0, track.wrap(s0), lateral);
    s.placeAt(1, track.wrap(s0 - 120), line.offsetAt(s0 - 120));
    const [parked, rival] = s.participants.map((p) => p.car);
    rival.launchAt(20);
    let t = 0;
    while (t < 20 && track.delta(parked.ground.s, rival.ground.s) < 5) {
      s.step();
      t += 1 / 120;
    }
    expect(t, `s ${s0} lateral ${lateral}`).toBeLessThan(20);
  }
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

it.each([
  ['fjell', 800], ['fjell', 1265], ['ostra', 2400], ['vela', 3000],
])('on the narrow gravel road the field gets round a %s that stands across the middle, at %i m', (id, s0) => {
  const gravel = lineOf('birch-hollow'), road = gravel.track, spec = dressed(carById(id), road.data);
  const { rivals } = quickGrid(spec, { level: 1, rivals: 5, laps: 2 }, gravel, 11);
  for (const yaw of [45, 70, 90]) {
    const s = new Session(road, gravel, [{ spec, driver: { drive: (car) => void (car.controls.brake = 1) }, grid: 5 }, ...rivals], { laps: 2, countdown: 0 });
    const p = { x: 0, y: 0, z: 0 };
    road.point(s0, 0, p);
    s.participants[0].car.place(road, p.x, p.z, road.yawAt(s0) + yaw / DEG, s0);
    rivals.forEach((r, k) => {
      const at = road.wrap(s0 - 170 - 16 * k);
      s.placeAt(k + 1, at, gravel.offsetAt(at));
      s.participants[k + 1].car.launchAt((r.driver as Autopilot).plan.at(at) * 0.95);
    });
    const past = new Set<number>();
    for (let i = 0; i < 120 * 60 && past.size < 5; i++) {
      s.step();
      for (const { index, car } of s.participants) if (index && road.delta(s0, car.ground.s) > 8) past.add(index);
    }
    expect(past.size, `turned by ${yaw}`).toBe(5);
  }
});
