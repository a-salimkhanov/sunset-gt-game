import { describe, expect, it } from 'vitest';
import { carById } from '../src/data/cars';
import { trackById } from '../src/data/tracks';
import { autopilotLap } from '../src/debug/lap';
import { gravelKit } from '../src/sim/gravel';
import { validateSpec } from '../src/sim/spec';
import { SURFACES, gripOn } from '../src/sim/tire';
import { Surface, makeGroundSample } from '../src/sim/types';
import { World } from '../src/sim/world';
import { RacingLine } from '../src/track/line';
import { Track, makeFrame } from '../src/track/track';

const track = new Track(trackById('birch-hollow')), line = new RacingLine(track);
const surfaceAt = (t: Track, s: number): Surface => {
  const p = { x: 0, y: 0, z: 0 }, g = makeGroundSample();
  t.point(s, 0, p);
  t.sample(p.x, p.z, s, g);
  return g.surface;
};

describe('a gravel road', () => {
  it('is gravel but for the stretches of tarmac, and has no kerbs', () => {
    const { from, to } = trackById('birch-hollow').tarmac![0];
    expect(surfaceAt(track, from - 20)).toBe(Surface.Gravel);
    expect(surfaceAt(track, (from + to) / 2)).toBe(Surface.Asphalt);
    expect(surfaceAt(track, to + 20)).toBe(Surface.Gravel);
    for (let s = 0; s < track.length; s += 10) {
      const f = track.frameAt(s, makeFrame());
      if (f.gravel === 1) expect(f.kerbLeft + f.kerbRight).toBe(0);
    }
  });

  it('is planks from barrier to barrier on the bridge, which drive like the gravel before it', () => {
    const { from, to } = trackById('birch-hollow').planks![0], mid = (from + to) / 2, p = { x: 0, y: 0, z: 0 }, g = makeGroundSample(), f = track.frameAt(mid, makeFrame());
    expect([from - 5, from + 2, mid, to - 2, to + 5].map((s) => surfaceAt(track, s))).toEqual([Surface.Gravel, Surface.Planks, Surface.Planks, Surface.Planks, Surface.Gravel]);
    for (const lateral of [f.barrierLeft - 0.5, f.barrierRight + 0.5]) {
      track.point(mid, lateral, p);
      track.sample(p.x, p.z, mid, g);
      expect(g.surface).toBe(Surface.Planks);
    }
    const tyre = gravelKit(carById('vela')).tires.rear;
    expect(gripOn(Surface.Planks, tyre)).toBe(gripOn(Surface.Gravel, tyre));
    expect(SURFACES[Surface.Planks]).toBe(SURFACES[Surface.Gravel]);
  });

  it('leaves the other tracks as they were', () => {
    for (const id of ['amber-pass', 'neon-bay']) expect(new Track(trackById(id)).gravel.every((g) => g === 0), id).toBe(true);
  });
});

describe('the gravel kit', () => {
  const base = carById('fjell'), kit = gravelKit(base);

  it('grips better on gravel and worse on asphalt, and goes on once', () => {
    const on = (spec: typeof base, s: Surface): number => spec.tires.front.mu * gripOn(s, spec.tires.front);
    expect(on(kit, Surface.Gravel)).toBeGreaterThan(on(base, Surface.Gravel));
    expect(on(kit, Surface.Asphalt)).toBeLessThan(on(base, Surface.Asphalt));
    expect(gravelKit(kit)).toBe(kit);
    expect(base.kit).toBeUndefined();
    validateSpec(kit);
  });

  it('is worth having on the dirt track', () => {
    const time = (spec: typeof base): number => autopilotLap(spec, track, line).time;
    expect(time(kit)).toBeLessThan(time(base) - 2);
  });
});

it('a car gets dirty on gravel and stays clean on asphalt', () => {
  const after = (id: string): number => {
    const t = id === 'birch-hollow' ? track : new Track(trackById(id)), world = new World(t), car = world.addCar(carById('piko')), p = { x: 0, y: 0, z: 0 };
    t.point(t.length - 60, 0, p);
    car.place(t, p.x, p.z, t.yawAt(t.length - 60), t.length - 60);
    car.controls.throttle = 0.6;
    for (let i = 0; i < 480; i++) world.step();
    return car.dirt;
  };
  expect(after('birch-hollow')).toBeGreaterThan(0.002);
  expect(after('amber-pass')).toBe(0);
});
