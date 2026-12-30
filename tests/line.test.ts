import { expect, it } from 'vitest';
import { SpeedPlan } from '../src/ai/plan';
import { CARS } from '../src/data/cars';
import type { CarSpec } from '../src/sim/spec';
import { measurePath, RacingLine, type Path } from '../src/track/line';
import { line, track } from './helpers';

const N = track.count;
const MARGIN = 1.2;

/** Offset at s as a share of the usable half width, + towards the inside of the corner. */
const inside = (s: number, turn: number): number => (line.offsetAt(s) * turn) / (track.half[Math.round(s / track.ds) % N] - MARGIN);

const range = (from: number, to: number): number[] => Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) => from + 2 * i);

/** Lap time the speed plan promises on a line. */
const lapTime = (path: RacingLine, spec: CarSpec): number => {
  const { speed } = new SpeedPlan(path, spec);
  let t = 0;
  for (let i = 0; i < N; i++) t += (2 * track.ds * path.stretch[i]) / (speed[i] + speed[(i + 1) % N]);
  return t;
};

/** The racing line's methods over another offset. */
const follow = (offset: Float64Array): RacingLine => {
  const path: Path = { track, offset, ...measurePath(track, offset) };
  return Object.assign(Object.create(RacingLine.prototype) as RacingLine, path);
};

// Corners with room on both sides, + turns left.
it.each([
  ['first corner', 1, 560, 690, 800],
  ['corner before the hairpin', 1, 1000, 1118, 1230],
  ['hairpin', 1, 1430, 1540, 1620],
  ['long right', -1, 1920, 2044, 2150],
  ['last corner', 1, 3670, 3772, 3880],
])('%s: wide in, inside at the apex, wide out', (_, turn, from, apex, to) => {
  expect(Math.min(...range(from, apex).map((s) => inside(s, turn)))).toBeLessThan(-0.5);
  expect(Math.max(...range(apex - 20, apex + 20).map((s) => inside(s, turn)))).toBeGreaterThan(0.85);
  expect(Math.min(...range(apex, to).map((s) => inside(s, turn)))).toBeLessThan(-0.5);
});

it('opens up the hairpin', () => {
  const tightest = (k: Float64Array): number => Math.max(...range(1430, 1620).map((s) => Math.abs(k[Math.round(s / track.ds)])));
  expect(1 / tightest(line.curvature)).toBeGreaterThan(1.3 / tightest(track.curvature));
});

it.each([MARGIN, 2.5])('keeps %s m from the edge of the asphalt', (margin) => {
  const { offset } = new RacingLine(track, margin);
  for (let i = 0; i < N; i++) expect(Math.abs(offset[i])).toBeLessThanOrEqual(track.half[i] - margin);
});

it('has no kinks and does not weave on the straights', () => {
  let turns = 0;
  for (let i = 0; i < N; i++) {
    const [a, b, c, d] = [0, 1, 2, 3].map((j) => line.offset[(i + j) % N]);
    expect(Math.abs(a - 2 * b + c)).toBeLessThan(0.1);
    expect(Math.abs(a - 3 * b + 3 * c - d)).toBeLessThan(0.02);
    if ((b - a) * (c - b) < 0) turns++;
  }
  expect(turns).toBeLessThan(40);
  // The start straight is one gentle sweep from the last corner to the first.
  for (let i = 0; i < 400 / track.ds; i++) expect(Math.abs(line.curvature[i])).toBeLessThan(0.001);
});

it('is quicker than the middle of the road for every car', () => {
  const middle = follow(new Float64Array(N));
  for (const spec of CARS) expect(lapTime(line, spec)).toBeLessThan(lapTime(middle, spec) - 5);
});

it('measures a path it did not draw', () => {
  const offset = new Float64Array(N).fill(2);
  const m = measurePath(track, offset);
  for (let i = 0; i < N; i += 25) {
    expect(Math.hypot(m.x[i] - track.px[i], m.z[i] - track.pz[i])).toBeCloseTo(2, 6);
    // Two metres to the left is shorter through a left-hander.
    expect(Math.abs(m.stretch[i] - (1 - 2 * track.curvature[i]))).toBeLessThan(0.02);
  }
});
