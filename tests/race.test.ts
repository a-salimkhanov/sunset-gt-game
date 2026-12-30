import { expect, it } from 'vitest';
import { Autopilot } from '../src/ai/autopilot';
import { createRivals } from '../src/ai/rivals';
import { CARS, carById } from '../src/data/cars';
import { Session } from '../src/game/session';
import { line, runRace, track } from './helpers';

const player = carById('vela');
const start = (seed: number, count: number, laps: number): Session => {
  const rivals = createRivals({ line, player, pool: CARS, count, difficulty: 0.5, seed });
  return new Session(track, line, [{ spec: player, driver: new Autopilot(line, player), grid: count }, ...rivals], { laps, countdown: 3 });
};

it('a one-lap race holds the grid, ranks the cars and ends when the player finishes', () => {
  const s = start(1, 3, 1);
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

  // The table is there at once, with estimates for those still on the road, and settles when they arrive.
  const early = race.results();
  expect(early.map((r) => r.position)).toEqual([1, 2, 3, 4]);
  expect(early[me.position - 1]).toMatchObject({ index: 0, finished: true, time: me.finish });
  for (let i = 0; i < 120 * 60 && !race.complete; i++) s.step();
  expect(race.complete).toBe(true);
  const table = race.results();
  expect(table.every((r) => r.finished && r.bestLap !== null)).toBe(true);
  for (let i = 1; i < table.length; i++) expect(table[i].time).toBeGreaterThanOrEqual(table[i - 1].time);
  expect(table.filter((r) => r.name === '').map((r) => r.index)).toEqual([0]);
  for (const r of early) if (!r.finished) expect(Math.abs(table.find((t) => t.index === r.index)!.time - r.time)).toBeLessThan(25);
});

it('gaps add up and agree with the clock', () => {
  const s = start(4, 5, 1);
  const race = s.race!;
  // When each car reached a point 3 km into the lap.
  const at = new Map<number, number>();
  let checked = 0, worstJump = 0, lastOrder = '', lastGaps: number[] = [];
  for (let i = 0; i < 120 * 180 && at.size < 6; i++) {
    s.step();
    for (const p of s.participants) {
      if (at.has(p.index) || race.progress(p) < 3000) continue;
      at.set(p.index, race.time);
      const st = race.standings.find((x) => x.index === p.index)!;
      if (st.position === 1) continue;
      const lead = at.get(race.standings[0].index);
      if (lead === undefined) continue;
      expect(st.gap).toBeCloseTo(race.time - lead, 1);
      checked++;
    }
    const { standings } = race;
    if (i % 120 === 0) {
      expect(standings[0].gap).toBe(0);
      for (let k = 1; k < standings.length; k++) {
        expect(standings[k].interval).toBeGreaterThanOrEqual(0);
        expect(standings[k].gap).toBeGreaterThanOrEqual(standings[k].interval - 1e-6);
        expect(standings[k].gap).toBeGreaterThanOrEqual(standings[k - 1].gap);
      }
    }
    // The clock on the HUD must not jump, unless places change or cars slide about.
    if (race.time > 20) {
      const order = standings.map((st) => st.index).join();
      if (order === lastOrder) for (let k = 0; k < standings.length; k++) worstJump = Math.max(worstJump, Math.abs(standings[k].gap - lastGaps[k]));
      lastOrder = order;
      lastGaps = standings.map((st) => st.gap);
    }
  }
  expect(checked).toBeGreaterThanOrEqual(3);
  expect(worstJump).toBeLessThan(0.08);
});

it('restart runs the same race again, step for step', () => {
  const s = start(2, 5, 1);
  const trace = (): number[] => {
    const out: number[] = [];
    for (let i = 0; i < 120 * 40; i++) {
      s.step();
      if (i % 240 === 0) for (const { car } of s.participants) out.push(car.pos.x, car.pos.z, car.speed, car.rpm);
    }
    return out;
  };
  const first = trace();
  s.restart();
  expect(s.runs).toBe(2);
  expect(s.race).toMatchObject({ phase: 'grid', time: 0, countdown: 3 });
  expect(s.race!.standings.map((st) => st.index)).toEqual(s.participants.map((p) => p).sort((a, b) => a.entry.grid! - b.entry.grid!).map((p) => p.index));
  expect(trace()).toEqual(first);
});

it('sent back to the grid on lap two, a car keeps its lap and its place in the table makes sense', () => {
  const s = start(2, 3, 2);
  const race = s.race!;
  const [p] = s.participants;
  for (let i = 0; i < 120 * 200 && (p.laps.laps < 1 || p.car.ground.s < 300); i++) s.step();
  s.toGrid(0);
  s.step();
  const st = race.standings.find((x) => x.index === 0)!;
  expect(race.progress(p)).toBeGreaterThan(track.length - 80);
  expect(race.progress(p)).toBeLessThan(track.length);
  expect(st.position).toBe(4);
  expect(st.gap).toBeLessThan(30);
  runRace(s, 200);
  expect(race.complete).toBe(true);
  const table = race.results();
  expect(table.find((r) => r.index === 0)!.gap).toBeLessThan(40);
});

it('the same drivers can race again in another session', () => {
  const rivals = createRivals({ line, player, pool: CARS, count: 3, difficulty: 0.5, seed: 6 });
  const once = (): number[] => {
    const s = new Session(track, line, [{ spec: player, driver: new Autopilot(line, player), grid: 3 }, ...rivals], { laps: 1, countdown: 1 });
    runRace(s, 200);
    // One of them ends up in trouble after the flag: he must not start racing again.
    s.recover(2);
    for (let i = 0; i < 120 * 40; i++) s.step();
    expect(s.participants[2].car.speed).toBeLessThan(0.85 * rivals[1].driver.plan.at(s.participants[2].car.ground.s));
    return s.race!.results().map((r) => r.time);
  };
  expect(once()).toEqual(once());
});

it('no lap for rolling back over the line and driving over it again', () => {
  const s = new Session(track, line, [{ spec: player, driver: { drive: (car) => void (car.controls.throttle = 0) } }], { laps: 2, countdown: 0 });
  const [p] = s.participants;
  for (const at of [-5, 5, -5, 5, -5, 5]) {
    s.placeAt(0, track.wrap(at));
    s.step();
  }
  expect(Math.abs(s.race!.progress(p))).toBeLessThan(10);
  expect(s.race!.standings[0]).toMatchObject({ lap: 1, finish: null });
});

it('the race runs on after the player finished until the last car is home', () => {
  const s = start(3, 2, 1);
  const log = runRace(s, 260);
  expect(log.sane).toBe(true);
  expect(s.race!.complete).toBe(true);
});
