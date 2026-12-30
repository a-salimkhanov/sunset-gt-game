import { expect, it } from 'vitest';
import { Autopilot } from '../../src/ai/autopilot';
import { createRivals } from '../../src/ai/rivals';
import { CARS, carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { line, runRace, track } from '../helpers';

/** Three laps, five rivals and the autopilot in the player's seat: a proper race from start to finish. */
export function fullRace(car: string, seed: number, difficulty: number): void {
  it(`${car}, seed ${seed}, difficulty ${difficulty}: everybody finishes, places change, nobody gets rammed`, () => {
    const player = carById(car);
    const rivals = createRivals({ line, player, pool: CARS, count: 5, difficulty, seed });
    const s = new Session(track, line, [{ spec: player, driver: new Autopilot(line, player), grid: 5 }, ...rivals], { laps: 3, countdown: 3 });
    const log = runRace(s, 600);
    const race = s.race!;
    expect(log.sane).toBe(true);
    expect(race.complete).toBe(true);
    const table = race.results();
    // Nobody is lost for long: the last one is less than one lap behind.
    expect(table[5].gap).toBeLessThan(table[0].time / 3);
    expect(log.rescues).toBeLessThanOrEqual(1);
    expect(log.passes).toBeGreaterThanOrEqual(3);
    expect(log.contacts.filter((c) => c.speed > 3).length).toBeLessThanOrEqual(8);
    expect(Math.max(0, ...log.contacts.map((c) => c.speed))).toBeLessThan(12);
  }, 120_000);
}
