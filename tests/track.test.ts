import { expect, it } from 'vitest';
import { makeFrame } from '../src/track/track';
import { makeGroundSample, Surface } from '../src/sim/types';
import { line, track } from './helpers';

const frames = Array.from({ length: Math.floor(track.length / 5) }, (_, i) => track.frameAt(i * 5, makeFrame()));

it('matches the brief: length, relief, tunnel, hairpin, fast corners', () => {
  expect(track.length).toBeGreaterThan(3500);
  expect(track.length).toBeLessThan(4500);
  const ys = frames.map((f) => f.y);
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(50);
  expect(Math.min(...frames.map((f) => 1 / Math.abs(f.curvature || 1e-9)))).toBeLessThan(25);
  expect(frames.some((f) => track.tunnelAt(f.s) === 1)).toBe(true);
  expect(Math.max(...frames.map((f) => Math.abs(f.grade)))).toBeLessThan(0.1);
});

it('projects points back to their (s, lateral), with and without a hint', () => {
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };
  for (let s = 3; s < track.length; s += 37)
    for (const lat of [-7, -2, 0, 3, 7]) {
      track.point(s, lat, p);
      for (const hint of [NaN, s + 1.5]) {
        const got = track.project(p.x, p.z, hint, f);
        expect(Math.abs(track.delta(f.s, s))).toBeLessThan(0.02);
        expect(got).toBeCloseTo(lat, 2);
      }
    }
});

it('the ground is continuous along and across the road', () => {
  const g = makeGroundSample();
  const p = { x: 0, y: 0, z: 0 };
  for (const lat of [-4, 0, 4]) {
    let last = NaN, jump = 0;
    for (let s = 0; s < track.length; s += 0.5) {
      track.point(s, lat, p);
      track.sample(p.x, p.z, s, g);
      if (s > 0) jump = Math.max(jump, Math.abs(g.height - last));
      expect(g.surface).toBe(Surface.Asphalt);
      last = g.height;
    }
    expect(jump).toBeLessThan(0.08);
  }
});

it('parts of the lap keep clear of each other', () => {
  let gap = Infinity;
  for (const a of frames)
    for (const b of frames)
      if (Math.abs(track.delta(a.s, b.s)) > 120) gap = Math.min(gap, Math.hypot(a.x - b.x, a.z - b.z) - (a.barrierLeft - a.barrierRight));
  expect(gap).toBeGreaterThan(4);
});

it('the racing line stays on the asphalt and is straighter than the road', () => {
  let road = 0, best = 0;
  for (let i = 0; i < track.count; i++) {
    expect(Math.abs(line.offset[i])).toBeLessThan(track.half[i]);
    road += track.curvature[i] ** 2;
    best += line.curvature[i] ** 2;
  }
  // The line is drawn for lap time (tests/line.test.ts), so it gives a little of this away on purpose.
  expect(best).toBeLessThan(road * 0.92);
});

it('the corner after the crest has a paved run-off outside, and it ends in grass before the rail', () => {
  const g = makeGroundSample();
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };
  const surfaceAt = (s: number, lateral: number): Surface => {
    track.point(s, lateral, p);
    track.sample(p.x, p.z, s, g);
    return g.surface;
  };
  for (let s = 1935; s <= 2055; s += 10) {
    track.frameAt(s, f);
    expect(surfaceAt(s, f.half + 3), `run-off at ${s}`).toBe(Surface.Asphalt);
    expect(f.barrierLeft).toBeGreaterThan(f.half + f.pavedLeft + 0.3);
  }
  track.frameAt(1800, f);
  expect(surfaceAt(1800, f.half + 1.5)).toBe(Surface.Grass);
});
