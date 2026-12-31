import { describe, expect, it } from 'vitest';
import { carById } from '../../src/data/cars';
import { TRACKS } from '../../src/data/tracks';
import { Session } from '../../src/game/session';
import { gravelKit } from '../../src/sim/gravel';
import { lineOf } from '../helpers';

/** A player who lets go of everything lies at `s0`, `lateral` m from the middle, rolled over by `roll` rad: seconds until he stands, and how far from there. */
function lie(id: string, s0: number, lateral: number, roll: number): { time: number; moved: number } {
  const line = lineOf(id), { track } = line, spec = track.data.road === 'gravel' ? gravelKit(carById('vela')) : carById('vela');
  const s = new Session(track, line, [{ spec, driver: { drive: () => {} } }]);
  const me = s.participants[0].car;
  s.placeAt(0, s0, lateral);
  const { x, z } = me.pos;
  me.pos.y += 1.2;
  for (let i = 0; i < 100; i++) me.rotate((me.fwd.x * roll) / 100, (me.fwd.y * roll) / 100, (me.fwd.z * roll) / 100);
  for (let n = 0; n < 120 * 20; n++) {
    s.step();
    if (me.up.y > 0.95 && me.wheels.every((w) => w.contact) && Math.hypot(me.vel.x, me.vel.y, me.vel.z) < 0.5) return { time: n / 120, moved: Math.hypot(me.pos.x - x, me.pos.z - z) };
  }
  return { time: NaN, moved: NaN };
}

describe.each(TRACKS.map((t) => [t.id, new Array(8).fill(0).map((_, k) => (lineOf(t.id).track.length * (k + 0.5)) / 8)] as const))('on %s', (id, places) => {
  it.each(places)('a car on its roof at %f m rolls back onto its wheels where it lies', (s0) => {
    const { time, moved } = lie(id, s0, 0, Math.PI);
    expect(time).toBeLessThan(8);
    expect(moved).toBeLessThan(8);
  });

  it.each(places)('a car on its side at the fence at %f m stands again, one way or the other', (s0) => {
    const { track } = lineOf(id), i = Math.round(s0 / track.ds);
    for (const [lateral, roll] of [[track.barrierL[i] - 0.9, -Math.PI / 2], [track.barrierR[i] + 0.9, Math.PI / 2], [track.barrierL[i] - 0.9, Math.PI]]) {
      expect(lie(id, s0, lateral, roll).time).toBeLessThan(14);
    }
  });
});
