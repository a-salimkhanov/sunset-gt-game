import { expect, it } from 'vitest';
import { createRivals } from '../../src/ai/rivals';
import { CARS, carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { lineOf } from '../helpers';

/** Hardest hit on a player who stands at the fence while the field comes past and is put back on the road at `press`, s from the first car. */
function pressR(id: string, s0: number, side: 1 | -1, press: number): number {
  const on = lineOf(id), spec = carById('vela');
  const rivals = createRivals({ line: on, player: spec, pool: CARS, count: 5, difficulty: 0.2, seed: 1 });
  const s = new Session(on.track, on, [{ spec, driver: { drive: (car) => void (car.controls.brake = 1) }, grid: 5 }, ...rivals], { laps: 2, countdown: 0 });
  const i = Math.round(s0 / on.track.ds);
  s.placeAt(0, s0, side > 0 ? on.track.barrierL[i] - 1.2 : on.track.barrierR[i] + 1.2);
  // The field a little further back, at speed, as a pack.
  rivals.forEach((r, k) => {
    const at = s0 - 170 - 14 * k;
    s.placeAt(k + 1, on.track.wrap(at), on.offsetAt(at));
    s.participants[k + 1].car.launchAt(r.driver.plan.at(at) * 0.95);
  });
  let first = 0, done = false, worst = 0;
  for (let n = 0; n < 120 * 14; n++) {
    s.step();
    for (const e of s.events) if (e.type === 'impact' && e.with === 'car' && (e.car === 0 || e.other === 0)) worst = Math.max(worst, e.speed);
    // `press` counts from the moment the first of them is one second away.
    if (!first && s.participants.slice(1).some(({ car }) => on.track.delta(car.ground.s, s0) < car.speed)) first = n;
    if (first && !done && n >= first + press * 120) {
      s.recover(0);
      done = true;
    }
  }
  expect(done).toBe(true);
  return worst;
}

it.each([['amber-pass', 300], ['amber-pass', 2450], ['neon-bay', 900], ['neon-bay', 2400]] as const)('nobody is put back on the road under the wheels of the others: %s, %i m', (id, s0) => {
  for (const side of [1, -1] as const) for (const press of [0, 0.7, 1.4, 2.1, 2.8]) expect(pressR(id, s0, side, press), `side ${side}, ${press} s`).toBeLessThan(6);
});
