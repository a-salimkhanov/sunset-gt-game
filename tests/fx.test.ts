import { ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { makeCarState } from '../src/core/carstate';
import { CARS } from '../src/data/cars';
import { trackById } from '../src/data/tracks';
import { Tap, dustRate, footOf, markOf, smokeRate, sparksOf } from '../src/fx/emit';
import { PUFFS, Puffs } from '../src/fx/puffs';
import { PIECES, Skids } from '../src/fx/skids';
import { Surface } from '../src/sim/types';
import { World } from '../src/sim/world';
import { Track } from '../src/track/track';

const up = { x: 0, y: 1, z: 0 };

describe('what a wheel makes', () => {
  it('grip leaves nothing, a slide leaves rubber and smoke, more of it the wilder it is', () => {
    for (const s of [0, 0.15]) expect([markOf(s, 0), smokeRate(s, 0)]).toEqual([0, 0]);
    expect(markOf(0.9, 0)).toBeGreaterThan(markOf(0.4, 0));
    expect(smokeRate(0.9, 0)).toBeGreaterThan(smokeRate(0.5, 0));
    expect(markOf(1, 0)).toBe(1);
  });
  it('the verge gives dust and ruts instead, the air nothing', () => {
    expect(smokeRate(1, Surface.Grass)).toBe(0);
    expect(dustRate(0, Surface.Grass, 20)).toBeGreaterThan(5);
    expect(dustRate(0, Surface.Grass, 1)).toBe(0);
    expect(dustRate(1, Surface.Asphalt, 40)).toBe(0);
    expect(markOf(1, -1) + smokeRate(1, -1) + dustRate(1, -1, 30)).toBe(0);
  });
  it('sparks need speed along the rail', () => {
    expect(sparksOf(5, 2)).toBe(0);
    expect(sparksOf(6, 30)).toBeGreaterThan(sparksOf(1, 30));
    expect(sparksOf(50, 80)).toBeLessThanOrEqual(14);
  });
  it('a rate becomes the right number of pieces at any frame rate', () => {
    for (const fps of [30, 60, 144]) {
      const tap = new Tap();
      let n = 0;
      for (let i = 0; i < fps * 2; i++) n += tap.take(26, 1 / fps);
      expect(Math.abs(n - 52)).toBeLessThanOrEqual(1);
    }
  });
});

it('finds the ground under every wheel from the state alone', () => {
  const track = new Track(trackById('amber-pass')), world = new World(track), p = { x: 0, y: 0, z: 0 };
  for (const spec of CARS) {
    const car = world.addCar(spec);
    track.point(700, 0, p);
    car.place(track, p.x, p.z, track.yawAt(700), 700);
    const state = makeCarState();
    car.writeState(state);
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i];
      const hub = { x: 0, y: 0, z: 0 };
      car.localToWorld(hub, w.x, -spec.cgHeight, w.z);
      footOf(state, spec, i, p);
      expect(Math.hypot(p.x - hub.x, p.y - hub.y, p.z - hub.z), `${spec.id} ${i}`).toBeLessThan(0.02);
    }
  }
});

describe('marks on the road', () => {
  const make = (): Skids => new Skids(new ShaderMaterial());
  const drive = (s: Skids, metres: number, from = 0): void => {
    for (let z = from; z < from + metres; z += 0.25) s.draw(0, 0, 0, z, up, 0.2, 0.8, false);
  };
  it('are one strip of the width of the tyre without gaps', () => {
    const s = make();
    drive(s, 20);
    const p = s.mesh.geometry.getAttribute('position');
    expect(s.used).toBeGreaterThan(20);
    for (let i = 0; i < s.used; i++) {
      expect(Math.abs(p.getX(i * 4) - p.getX(i * 4 + 1))).toBeCloseTo(0.2, 5);
      if (i) expect(p.getZ(i * 4)).toBeCloseTo(p.getZ(i * 4 - 2), 5);
    }
    // It fades in where the slide began.
    expect(s.mesh.geometry.getAttribute('tone').getX(0)).toBe(0);
  });
  it('face up, whichever way the car slides', () => {
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0.4], [0.3, -1]]) {
      const s = make();
      for (let d = 0; d < 4; d += 0.3) s.draw(0, dx * d, 0, dz * d, up, 0.2, 1, false);
      const p = s.mesh.geometry.getAttribute('position'), ix = s.mesh.geometry.getIndex()!;
      const v = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, ix.getX(k + 6)));
      expect(v[1].sub(v[0]).cross(v[2].sub(v[0])).y).toBeGreaterThan(0);
    }
  });
  it('a lifted tyre or a jump starts a new strip', () => {
    const s = make();
    drive(s, 5);
    const n = s.used;
    drive(s, 5, 400);
    const p = s.mesh.geometry.getAttribute('position');
    for (let i = 0; i < s.used; i++) expect(Math.abs(p.getZ(i * 4) - p.getZ(i * 4 + 2))).toBeLessThan(1);
    expect(s.used).toBeGreaterThan(n);
  });
  it('never outgrow their buffer', () => {
    const s = make();
    drive(s, 2000);
    expect(s.used).toBe(PIECES);
    s.clear();
    expect(s.used).toBe(0);
  });
});

it('smoke lives in a fixed pool and disappears by itself', () => {
  const p = new Puffs(new Vector3(0, 0, 1));
  const puff = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1.5, size: 0.3, grown: 2, r: 1, g: 1, b: 1, alpha: 0.3, sun: 1 };
  for (let i = 0; i < PUFFS * 3; i++) p.add(puff, 0.5);
  p.update(0.1);
  expect(p.mesh.visible).toBe(true);
  expect(p.mesh.geometry.getAttribute('start').count).toBe(PUFFS);
  p.update(2);
  expect(p.mesh.visible).toBe(false);
  p.add(puff, 0.5);
  p.clear();
  p.update(0.1);
  expect(p.mesh.visible).toBe(false);
});
