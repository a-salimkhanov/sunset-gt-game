import { expect, it } from 'vitest';
import { Autopilot } from '../../src/ai/autopilot';
import { CARS } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { DEG, line, track } from '../helpers';

/** Leaves a car standing at an angle and returns the seconds until it is on its way again. */
function getAway(spec: (typeof CARS)[number], s0: number, side: number, yaw: number): number {
  const s = new Session(track, line, [{ spec, driver: new Autopilot(line, spec) }]);
  const { car } = s.participants[0];
  const i = Math.round(s0 / track.ds);
  const lateral = side > 0 ? track.barrierL[i] - 1.9 : side < 0 ? track.barrierR[i] + 1.9 : 0;
  const p = { x: 0, y: 0, z: 0 };
  track.point(s0, lateral, p);
  car.place(track, p.x, p.z, track.yawAt(s0) + yaw / DEG, s0);
  for (let k = 0; k < 120 * 45; k++) {
    s.step();
    if (car.speed > 14 && track.delta(s0, car.ground.s) > 0) return k / 120;
  }
  return Infinity;
}

it.each(CARS.map((c) => [c.id, c] as const))('%s: a driver left standing at any angle, wall or no wall, gets going again', (_, spec) => {
  for (const s0 of [300, 1520]) for (const side of [-1, 0, 1]) for (const yaw of [0, 90, 180, -135, -60]) expect(getAway(spec, s0, side, yaw), `s ${s0} side ${side} yaw ${yaw}`).toBeLessThan(45);
});
