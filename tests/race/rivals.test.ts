import { describe, expect, it } from 'vitest';
import { Autopilot } from '../../src/ai/autopilot';
import { NEUTRAL } from '../../src/ai/character';
import { createRivals, type Rival } from '../../src/ai/rivals';
import { CARS, carById } from '../../src/data/cars';
import { autopilotLap } from '../../src/debug/lap';
import { Session } from '../../src/game/session';
import { line, track } from '../helpers';

const field = (seed: number, over: Partial<Parameters<typeof createRivals>[0]> = {}): Rival[] =>
  createRivals({ line, player: carById('vela'), pool: CARS, count: 5, difficulty: 0.5, seed, ...over });
const look = (r: Rival) => [r.name, r.spec.id, r.paint, r.grid, r.driver.skill, r.driver.who];

describe('createRivals', () => {
  it('gives the same field for the same seed and another one for another seed', () => {
    expect(field(3).map(look)).toEqual(field(3).map(look));
    expect(field(3).map(look)).not.toEqual(field(4).map(look));
  });

  it('names everybody differently, fills the grid from the front and gives them different tempers', () => {
    for (let seed = 0; seed < 30; seed++) {
      const f = field(seed);
      expect(new Set(f.map((r) => r.name)).size).toBe(5);
      expect(f.map((r) => r.grid)).toEqual([0, 1, 2, 3, 4]);
      expect(new Set(f.map((r) => r.driver.who.aggression)).size).toBe(5);
      const looks = f.map((r) => `${r.spec.id} ${r.paint}`);
      expect(new Set(looks).size).toBe(5);
      expect(looks).not.toContain(`vela ${carById('vela').paint}`);
    }
  });

  it('prefers cars that suit the player and keeps to the pool', () => {
    const count = (player: string): Record<string, number> => {
      const n: Record<string, number> = {};
      for (let seed = 0; seed < 40; seed++) for (const r of field(seed, { player: carById(player) })) n[r.spec.id] = (n[r.spec.id] ?? 0) + 1;
      return n;
    };
    const slow = count('piko'), fast = count('corvo');
    expect(slow.tarn + slow.piko).toBeGreaterThan(100);
    expect(slow.rook ?? 0).toBe(0);
    expect(fast.nori ?? 0).toBe(0);
    expect((fast.corvo ?? 0) + (fast.ostra ?? 0) + (fast.fjell ?? 0)).toBeGreaterThan(100);
    const pool = [carById('nori'), carById('rook')];
    expect(field(1, { pool }).every((r) => pool.includes(r.spec))).toBe(true);
  });

  it('copes with odd events: a crowd, one car for all, no car at all', () => {
    for (const [count, pool] of [[30, CARS], [14, [carById('vela')]], [3, []]] as const) {
      const f = field(1, { count, pool });
      expect(f.length).toBe(count);
      for (const r of f) {
        expect(r.name).toBeTruthy();
        expect(r.paint).toMatch(/^#/);
      }
    }
  });

  it('harder rivals lap clearly faster', () => {
    const pool = [carById('vela')];
    const lap = (difficulty: number): number => {
      const [r] = field(5, { pool, difficulty, count: 1 });
      return autopilotLap(r.spec, track, line, r.driver.skill).time;
    };
    const [easy, middle, hard] = [lap(0), lap(0.5), lap(1)];
    expect(easy - middle).toBeGreaterThan(2);
    expect(middle - hard).toBeGreaterThan(2);
    expect(easy - hard).toBeLessThan(20);
  });
});

/** Puts a quicker driver behind a slower one and returns the seconds until he is clear ahead. */
function chase(a: [string, number], b: [string, number], at: number): { time: number; worst: number } {
  const slow = new Autopilot(line, carById(a[0]), a[1], NEUTRAL, 3);
  const quick = new Autopilot(line, carById(b[0]), b[1], { ...NEUTRAL, aggression: 0.8 }, 4);
  const s = new Session(track, line, [{ spec: carById(a[0]), driver: slow }, { spec: carById(b[0]), driver: quick }]);
  const v = Math.min(slow.plan.at(at), quick.plan.at(at - 25)) * 0.95;
  [at, at - 20].forEach((where, i) => {
    s.placeAt(i, where, line.offsetAt(where));
    s.participants[i].car.launchAt(v);
  });
  let clear = 0, worst = 0;
  for (let i = 0; i < 120 * 130; i++) {
    s.step();
    for (const e of s.events) if (e.type === 'impact' && e.with === 'car') worst = Math.max(worst, e.speed);
    clear = track.delta(s.participants[0].car.ground.s, s.participants[1].car.ground.s) > 6 ? clear + 1 : 0;
    if (clear > 240) return { time: i / 120, worst };
  }
  return { time: Infinity, worst };
}

describe('overtaking', () => {
  it.each([200, 1000, 1700, 2700])('a quicker driver gets past from s = %i without barging', (at) => {
    const r = chase(['vela', 0.8], ['vela', 0.92], at);
    expect(r.time).toBeLessThan(90);
    expect(r.worst).toBeLessThan(6);
  });

  it('a stronger car gets past on power', () => {
    const r = chase(['tarn', 0.9], ['vela', 0.9], 1700);
    expect(r.time).toBeLessThan(60);
    expect(r.worst).toBeLessThan(6);
  });
});
