import { describe, expect, it } from 'vitest';
import { Quality } from '../src/render/quality';

/** Runs `seconds` of frames; `cost(scale)` is the frame time at that resolution. */
function play(q: Quality, seconds: number, cost: (scale: number) => number): number {
  let changes = 0;
  for (let t = 0; t < seconds; ) {
    const dt = cost(q.scale);
    t += dt;
    if (q.frame(dt)) changes++;
  }
  return changes;
}

describe('automatic sharpness', () => {
  it('leaves a fast picture alone, single hitches included', () => {
    const q = new Quality();
    let n = 0;
    expect(play(q, 60, () => (++n % 100 === 0 ? 0.15 : 1 / 60))).toBe(0);
    expect(q.scale).toBe(1);
  });

  it('draws fewer pixels when the graphics chip is too slow, and stays there', () => {
    const q = new Quality();
    expect(play(q, 60, (s) => (s < 1 ? 1 / 60 : 1 / 42))).toBe(1);
    expect(q.scale).toBeLessThan(1);
  });

  it('gives the full picture back when fewer pixels do not help', () => {
    const q = new Quality();
    expect(play(q, 120, () => 1 / 30)).toBe(2);
    expect(q.scale).toBe(1);
  });

  it('does nothing on its own once the player has chosen', () => {
    for (const mode of ['full', 'light'] as const) {
      const q = new Quality(mode);
      const { scale } = q;
      expect(play(q, 30, () => 1 / 25)).toBe(0);
      expect(q.scale).toBe(scale);
    }
  });
});
