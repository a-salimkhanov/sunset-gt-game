import { expect, it } from 'vitest';
import { carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { gravelKit } from '../../src/sim/gravel';
import { Surface } from '../../src/sim/types';
import { KeyboardBot, lineOf } from '../helpers';

/** The same beginner as in the first races of the career, now on a dirt road and nobody else there. */
it.each(['nori', 'piko', 'tarn', 'fjell'])('%s: a beginner on the keys gets round Birch Hollow without help', (id) => {
  const line = lineOf('birch-hollow'), spec = gravelKit(carById(id));
  const s = new Session(line.track, line, [{ spec, driver: new KeyboardBot(spec, 0.7, 12, 1, line) }]);
  const { car } = s.participants[0];
  let time = 0, off = 0, was = false;
  for (let i = 0; i < 230 * 120 && !time; i++) {
    s.step();
    const now = car.wheels.filter((w) => w.surface === Surface.Grass).length > 2;
    if (now && !was) off++;
    was = now;
    if (s.participants[0].lapEvent) time = i / 120;
  }
  expect(time, 'finished the lap').toBeGreaterThan(0);
  expect(time).toBeLessThan(195);
  expect(off).toBeLessThan(6);
}, 60_000);
