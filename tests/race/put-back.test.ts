import { expect, it } from 'vitest';
import type { Autopilot } from '../../src/ai/autopilot';
import { quickGrid } from '../../src/career/arcade';
import { dressed } from '../../src/career/tune';
import { carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { lineOf } from '../helpers';

/**
 * Hardest hit on a player who stands `lateral` m from the middle, across the road unless at the fence, while the
 * field comes past, and who presses R `press` s after the first of them is one second away.
 */
function pressR(id: string, s0: number, where: 'left fence' | 'right fence' | 'road', press: number): number {
  const line = lineOf(id), { track } = line, spec = carById('vela');
  const { rivals } = quickGrid(spec, { level: 0, rivals: 5, laps: 2 }, line, 31);
  const s = new Session(track, line, [{ spec, driver: { drive: (car) => void (car.controls.brake = 1) }, grid: 5 }, ...rivals], { laps: 2, countdown: 0 });
  const i = Math.round(s0 / track.ds), me = s.participants[0].car;
  if (where === 'road') {
    const p = { x: 0, y: 0, z: 0 };
    track.point(s0, 0, p);
    me.place(track, p.x, p.z, track.yawAt(s0) + 1.3, s0);
  } else s.placeAt(0, s0, where === 'left fence' ? track.barrierL[i] - 1.2 : track.barrierR[i] + 1.2);
  // The field a little further back, at speed, as a pack.
  rivals.forEach((r, k) => {
    const at = track.wrap(s0 - 170 - 16 * k);
    s.placeAt(k + 1, at, line.offsetAt(at));
    s.participants[k + 1].car.launchAt((r.driver as Autopilot).plan.at(at) * 0.95);
  });
  let first = 0, done = false, worst = 0;
  for (let n = 0; n < 120 * 8; n++) {
    s.step();
    for (const e of s.events) if (e.type === 'impact' && e.with === 'car' && (e.car === 0 || e.other === 0)) worst = Math.max(worst, e.speed);
    if (!first && s.participants.slice(1).some(({ car }) => track.delta(car.ground.s, s0) > 0 && track.delta(car.ground.s, s0) < car.speed)) first = n;
    if (first && !done && n >= first + press * 120) {
      s.recover(0);
      done = true;
    }
  }
  expect(done).toBe(true);
  return worst;
}

it.each([
  ['neon-bay', 900, 'right fence'],
  ['neon-bay', 2400, 'right fence'],
  ['neon-bay', 3400, 'left fence'],
  ['neon-bay', 900, 'road'],
  ['amber-pass', 300, 'left fence'],
  ['amber-pass', 2450, 'road'],
] as const)('nobody is put back on the road under the wheels of the others: %s, %i m, %s', (id, s0, where) => {
  for (const press of [0, 0.6, 1.2, 1.4, 1.6]) expect(pressR(id, s0, where, press), `${press} s`).toBeLessThan(5);
});

/** Hardest hit on a player who slides along the racing line, turned by 70°, with two rivals close behind, and presses R after half a second. */
function pressSliding(id: string, s0: number, gap: number): number {
  const line = lineOf(id), { track } = line, spec = dressed(carById('vela'), track.data);
  const { rivals } = quickGrid(spec, { level: 1, rivals: 3, laps: 2 }, line, 31);
  const s = new Session(track, line, [{ spec, driver: { drive: (car) => void (car.controls.brake = 1) }, grid: 3 }, ...rivals], { laps: 2, countdown: 0 });
  const me = s.participants[0].car, p = { x: 0, y: 0, z: 0 }, yaw = track.yawAt(s0), v = 30;
  track.point(s0, line.offsetAt(s0), p);
  me.place(track, p.x, p.z, yaw + 1.2, s0);
  me.vel.x = Math.sin(yaw) * v;
  me.vel.z = Math.cos(yaw) * v;
  rivals.forEach((r, k) => {
    const at = track.wrap(s0 - gap * (k + 1));
    s.placeAt(k + 1, at, line.offsetAt(at));
    s.participants[k + 1].car.launchAt(Math.min(v + 3, (r.driver as Autopilot).plan.at(at) * 0.95));
  });
  let worst = 0;
  for (let n = 0; n < 120 * 5; n++) {
    s.step();
    if (n === 60) s.recover(0);
    if (n > 60) for (const e of s.events) if (e.type === 'impact' && e.with === 'car' && (e.car === 0 || e.other === 0)) worst = Math.max(worst, e.speed);
  }
  return worst;
}

it.each([
  ['neon-bay', 700], ['neon-bay', 2000], ['amber-pass', 300], ['amber-pass', 2450],
  // On gravel the others need twice the way to stop and drift across a road half as wide.
  ['birch-hollow', 1000], ['birch-hollow', 1255], ['birch-hollow', 1800], ['birch-hollow', 2300],
] as const)('who spins and presses R at once is out of the way of the cars behind: %s, %i m', (id, s0) => {
  for (const gap of [18, 25, 32]) expect(pressSliding(id, s0, gap), `${gap} m behind`).toBeLessThan(5);
});

it('with nobody near, R puts the car on the middle of the road', () => {
  const line = lineOf('neon-bay'), { track } = line;
  const s = new Session(track, line, [{ spec: carById('vela'), driver: { drive: () => {} } }]);
  s.placeAt(0, 900, track.barrierR[Math.round(900 / track.ds)] + 1.2);
  s.step();
  s.recover(0);
  s.step();
  expect(Math.abs(s.participants[0].car.ground.lateral)).toBeLessThan(0.1);
});
