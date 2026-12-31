import { expect, it } from 'vitest';
import { carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { gravelKit } from '../../src/sim/gravel';
import { Surface } from '../../src/sim/types';
import { KeyboardBot, lineOf } from '../helpers';

/** A lap of the same beginner as in the first races of the career, now on a dirt road and nobody else there: its time, s, and how often he left the road. */
function lap(id: string, skill: number, react = 12): { time: number; off: number } {
  const line = lineOf('birch-hollow'), spec = gravelKit(carById(id));
  const s = new Session(line.track, line, [{ spec, driver: new KeyboardBot(spec, skill, react, 1, line) }]);
  const { car } = s.participants[0];
  let time = 0, off = 0, was = false;
  for (let i = 0; i < 230 * 120 && !time; i++) {
    s.step();
    const now = car.wheels.filter((w) => w.surface === Surface.Grass).length > 2;
    if (now && !was) off++;
    was = now;
    if (s.participants[0].lapEvent) time = i / 120;
  }
  return { time, off };
}

it.each(['nori', 'piko', 'tarn', 'fjell', 'corvo'])('%s: a beginner on the keys gets round Birch Hollow without help', (id) => {
  const { time, off } = lap(id, 0.7);
  expect(time, 'finished the lap').toBeGreaterThan(0);
  expect(time).toBeLessThan(185);
  expect(off).toBeLessThan(4);
}, 60_000);

// The big rear-drive cars are the hard ones. Hands that answer a hundredth later leave the road elsewhere, so it is the mean that counts.
it.each([['vela', 2], ['rook', 2], ['ostra', 4]] as const)('%s: he leaves the road %i times a lap at most', (id, most) => {
  const laps = [9, 10, 11, 12, 13, 14].map((react) => lap(id, 0.7, react));
  for (const { time } of laps) expect(time, 'finished the lap').toBeGreaterThan(0);
  expect(laps.reduce((sum, { off }) => sum + off, 0) / laps.length).toBeLessThanOrEqual(most);
}, 60_000);
