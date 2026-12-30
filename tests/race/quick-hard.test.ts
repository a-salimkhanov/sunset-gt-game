import { expect, it } from 'vitest';
import { Autopilot } from '../../src/ai/autopilot';
import { quickGrid } from '../../src/career/arcade';
import { dressed } from '../../src/career/tune';
import { carById } from '../../src/data/cars';
import { TRACKS } from '../../src/data/tracks';
import { Session, type Entry } from '../../src/game/session';
import { lineOf } from '../helpers';

/** Time of the winner of a race over two laps, s. */
function winner(track: string, entries: Entry[]): number {
  const line = lineOf(track);
  const s = new Session(line.track, line, entries, { laps: 2, countdown: 3 });
  const race = s.race!;
  for (let i = 0; i < 400 * 120 && !entries.some((_, k) => race.finished(k)); i++) s.step();
  return race.results()[0].time!;
}

// Whoever drives cleanly has to be able to win on hard: his own pace is enough, passing the others is up to him.
it.each(TRACKS.map((t) => t.id))('a clean run on %s is quicker than the winner on hard', (track) => {
  const line = lineOf(track), spec = dressed(carById('vela'), line.track.data);
  const alone = winner(track, [{ spec, driver: new Autopilot(line, spec) }]);
  const { rivals } = quickGrid(spec, { level: 2, rivals: 5, laps: 2 }, line, 3);
  const field = winner(track, rivals);
  expect(field).toBeGreaterThan(alone);
  // And close enough to be a race.
  expect(field).toBeLessThan(alone * 1.04);
}, 240_000);
