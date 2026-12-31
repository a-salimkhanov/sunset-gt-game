import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/camera/rig';
import { S, W, makeCarState, type CarState } from '../src/core/carstate';
import { CARS, carById } from '../src/data/cars';
import { gravelKit } from '../src/sim/gravel';
import type { CarSpec } from '../src/sim/spec';
import { Surface } from '../src/sim/types';

const fjell = carById('fjell'), kit = gravelKit(fjell), DT = 1 / 60;

/** Drives straight ahead for a number of frames and keeps the height of the camera over the road. */
function ride(spec: CarSpec, frames: number, speed: number, surface: (i: number) => number, height: (i: number) => number = () => 0, view: 'chase' | 'hood' = 'chase', dirt?: boolean): number[] {
  const camera = new PerspectiveCamera(), rig = new CameraRig(camera), s: CarState = makeCarState(), out: number[] = [];
  rig.view = view;
  s[S.qw] = 1;
  for (let i = 0; i < frames; i++) {
    s[S.z] = i * speed * DT;
    s[S.y] = spec.cgHeight + height(i);
    s[S.vy] = (height(i) - height(i - 1)) / DT;
    s[S.vz] = s[S.speed] = speed;
    for (let w = 0; w < 4; w++) s[S.wheel + w * S.wheelStride + W.surface] = surface(i);
    rig.update(s, spec, DT, dirt);
    out.push(camera.position.y);
  }
  return out;
}
const span = (x: number[]): number => Math.max(...x) - Math.min(...x);

describe('camera on gravel', () => {
  it.each(['chase', 'hood'] as const)('%s: trembles a little, more with speed, around the same place', (view) => {
    const of = (v: number): number[] => ride(kit, 300, v, () => Surface.Gravel, undefined, view).slice(60);
    const slow = of(8), fast = of(32), calm = ride(kit, 300, 32, () => Surface.Asphalt, undefined, view).slice(60);
    expect(span(calm)).toBeLessThan(1e-3);
    expect(span(fast)).toBeGreaterThan(span(slow) * 1.5);
    expect(span(fast)).toBeGreaterThan(0.006);
    expect(span(fast)).toBeLessThan(0.035);
    const mean = (x: number[]): number => x.reduce((a, b) => a + b, 0) / x.length;
    expect(Math.abs(mean(fast) - mean(calm))).toBeLessThan(0.002);
    // Slow swaying makes sick: over any third of a second the middle stays where it is.
    for (let i = 0; i + 20 < fast.length; i += 5) expect(Math.abs(mean(fast.slice(i, i + 20)) - mean(calm))).toBeLessThan(0.006);
  });

  it('a jump lifts the car out of the picture, a landing nods once and is over soon', () => {
    const T = 36, from = 60, arc = (i: number): number => (i < from || i > from + T ? 0 : 4 * 1.1 * ((i - from) / T) * (1 - (i - from) / T));
    const y = ride(kit, 200, 25, (i) => (i >= from && i <= from + T ? -1 : Surface.Asphalt), arc), rest = y[from - 5];
    const top = from + T / 2;
    // The camera is well below the way the car went.
    expect(y[top] - rest).toBeLessThan(arc(top) * 0.8);
    const after = y.slice(from + T), low = Math.min(...after) - rest;
    expect(low).toBeLessThan(-0.03);
    expect(low).toBeGreaterThan(-0.25);
    expect(Math.max(...after.slice(45).map((v) => Math.abs(v - rest)))).toBeLessThan(0.012);
  });

  it('trembles under a car on road tyres as well', () => {
    expect(span(ride(fjell, 300, 32, () => Surface.Gravel, undefined, 'chase', true).slice(60))).toBeGreaterThan(0.006);
  });

  it('stands still with a replay on hold, and trembles slower in slow motion', () => {
    const y = (raced: number): number[] => {
      const camera = new PerspectiveCamera(), rig = new CameraRig(camera), s: CarState = makeCarState(), out: number[] = [];
      s[S.qw] = 1;
      s[S.speed] = s[S.vz] = 30;
      for (let w = 0; w < 4; w++) s[S.wheel + w * S.wheelStride + W.surface] = Surface.Gravel;
      for (let i = 0; i < 60; i++) rig.update(s, kit, DT, true);
      for (let i = 0; i < 60; i++) {
        rig.update(s, kit, DT, true, raced);
        out.push(camera.position.y);
      }
      return out;
    };
    const way = (x: number[]): number => x.slice(1).reduce((sum, v, i) => sum + Math.abs(v - x[i]), 0);
    expect(way(y(0))).toBeLessThan(1e-9);
    expect(way(y(DT / 4))).toBeLessThan(way(y(DT)) * 0.5);
    expect(way(y(DT / 4))).toBeGreaterThan(0.001);
  });

  it('is the camera of old on every other track', () => {
    const jump = (i: number): number => (i > 60 && i < 90 ? Math.sin(((i - 60) / 30) * Math.PI) : 0);
    expect(ride(fjell, 150, 30, (i) => (jump(i) ? -1 : Surface.Gravel), jump)).toEqual(ride(fjell, 150, 30, () => Surface.Asphalt, jump));
  });
});

it.each(CARS.flatMap((c) => [[c.id, c] as const, [`${c.id} on the gravel kit`, gravelKit(c)] as const]))('the roof of %s leaves the road ahead in sight', (_, spec) => {
  const camera = new PerspectiveCamera(), rig = new CameraRig(camera), s: CarState = makeCarState();
  s[S.qw] = 1;
  s[S.y] = spec.cgHeight;
  for (const speed of [5, 30, 60]) {
    s[S.vz] = s[S.speed] = speed;
    rig.cut();
    rig.update(s, spec, 0);
    const eye = camera.position.y, back = -camera.position.z, roof = spec.body.height + (spec.lift ?? 0);
    // Along the line from the eye over the roof the road is this far ahead of the car.
    expect((back * roof) / (eye - roof), `at ${speed} m/s`).toBeLessThan(17);
    // And the car itself is not pushed out of the picture.
    expect(eye).toBeLessThan(2.2);
  }
});
