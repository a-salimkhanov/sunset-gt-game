import { describe, expect, it } from 'vitest';
import type { Autopilot } from '../../src/ai/autopilot';
import { SpeedPlan } from '../../src/ai/plan';
import { LAPS, LEVELS, MAX_RIVALS, matching, quickGrid, readSetup } from '../../src/career/arcade';
import { paintsOf } from '../../src/career/catalog';
import { colourDistance } from '../../src/core/colour';
import { CARS, carById } from '../../src/data/cars';
import { HOME_TRACK, TRACKS } from '../../src/data/tracks';
import { lineOf } from '../helpers';

describe.each(TRACKS.map((t) => t.id))('rivals of the quick race on %s', (id) => {
  const line = lineOf(id);
  const lap = (spec: ConstructorParameters<typeof SpeedPlan>[1]): number => new SpeedPlan(line, spec).lapTime;

  it.each(CARS.map((c) => [c.id, c] as const))('%s meets cars of its own pace', (model, car) => {
    const mine = lap(car);
    for (const { slower } of LEVELS) {
      const off = matching(line, car, slower).map((c) => lap(c) / mine - 1 - slower);
      expect(off.length).toBeGreaterThanOrEqual(3);
      // Nothing else in the garage keeps up with a Rook, tuned or not: the quickest coupes have to do.
      off.forEach((o) => expect(Math.abs(o)).toBeLessThan(model === 'rook' ? 0.09 : 0.035));
      expect(Math.min(...off.map(Math.abs))).toBeLessThan(0.01);
    }
  });

  it('every level brings quicker rivals than the one before', () => {
    const pace = LEVELS.map((_, level) => {
      const field = [1, 2, 3].flatMap((seed) => quickGrid(carById('fjell'), { level, rivals: MAX_RIVALS, laps: 1 }, line, seed).rivals);
      return field.reduce((sum, r) => sum + (r.driver as Autopilot).plan.lapTime, 0) / field.length;
    });
    for (let i = 1; i < pace.length; i++) expect(pace[i]).toBeLessThan(pace[i - 1] * 0.98);
  });

  it('nobody has the id of a player\'s car, so the records stay his own', () => {
    for (const c of matching(line, carById('vela'))) expect(CARS.some((x) => x.id === c.id), c.id).toBe(false);
  });

  it('the same seed gives the same grid, and every car can be told from the others', () => {
    const car = carById('nori');
    const grid = (seed: number) => quickGrid(car, { level: 1, rivals: MAX_RIVALS, laps: 3 }, line, seed);
    const show = (seed: number) => grid(seed).rivals.map((r) => `${r.spec.id} ${r.paint}`);
    expect(show(5)).toEqual(show(5));
    expect(show(5)).not.toEqual(show(6));
    expect(grid(5).rules.laps).toBe(3);
    const paints = [car.paint, ...grid(5).rivals.map((r) => r.paint!)];
    paints.forEach((a, i) => paints.slice(i + 1).forEach((b) => expect(colourDistance(a, b)).toBeGreaterThan(0.12)));
  });
});

describe('the last choice', () => {
  const choice = { track: TRACKS[1].id, race: false, level: 2, rivals: 3, laps: 5, ghost: 'best', paints: { vela: paintsOf(carById('vela'))[1].color } };

  it('comes back as it was', () => expect(readSetup(JSON.parse(JSON.stringify(choice)))).toEqual(choice));

  it('a rival from the table stays only for the visit', () => {
    expect(readSetup({ ...choice, ghost: 'rival' }).ghost).toBe('mine');
    for (const ghost of [undefined, 'toString', 1]) expect(readSetup({ ...choice, ghost }).ghost).toBe('mine');
    expect(readSetup({ ...choice, ghost: 'none' }).ghost).toBe('none');
  });

  it('the first race ever is on easy', () => expect(readSetup(null).level).toBe(0));

  it.each([null, 7, 'x', [], { track: 'moon', race: 'yes', level: 9, rivals: -4, laps: 1e9, paints: { vela: 'url(x)', kart: '#fff' } }, { level: '1', rivals: 2.5, paints: null }])('makes sense of %j', (raw) => {
    const s = readSetup(raw);
    expect(s.track).toBe(HOME_TRACK);
    expect(LEVELS[s.level]).toBeDefined();
    expect(LAPS).toContain(s.laps);
    expect(s.rivals).toBeGreaterThanOrEqual(1);
    expect(s.rivals).toBeLessThanOrEqual(MAX_RIVALS);
    expect(s.paints).toEqual({});
  });
});
