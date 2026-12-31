import { describe, expect, it } from 'vitest';
import type { Autopilot } from '../../src/ai/autopilot';
import { SpeedPlan } from '../../src/ai/plan';
import { LEVELS, matching, quickGrid } from '../../src/career/arcade';
import { Career } from '../../src/career/career';
import { paintsOf } from '../../src/career/catalog';
import { sellPrice } from '../../src/career/market';
import { LICENCES } from '../../src/career/licences';
import { SERIES, fieldOf, gridOf } from '../../src/career/series';
import { newCareer, restore } from '../../src/career/state';
import { dressed, partPrice, stagesOf, tune } from '../../src/career/tune';
import { CARS, carById } from '../../src/data/cars';
import { TRACKS, trackById } from '../../src/data/tracks';
import type { CarSpec } from '../../src/sim/spec';
import { lineOf } from '../helpers';

const dirt = lineOf('birch-hollow');
const lap = (spec: CarSpec): number => new SpeedPlan(dirt, spec).lapTime;
const series = (id: string) => SERIES.find((s) => s.id === id)!;

const garage = (model: string, credits = 20_000): Career => {
  const c = new Career({ ...newCareer(1), credits: 1e6 });
  c.buyNew(model, carById(model).paint);
  c.state.credits = credits;
  return c;
};

describe('the gravel kit in the career', () => {
  const [round] = series('leaves').rounds, [paved] = series('sunday').rounds;

  it('sends the player to the car that has it, not to the first one that may start', () => {
    const c = garage('tarn'), [bare] = c.state.cars, leaves = series('leaves');
    c.state.credits = 1e6;
    const piko = c.buyNew('piko', carById('piko').paint)!, vela = c.buyNew('vela', carById('vela').paint)!;
    for (const t of LICENCES[0]) c.state.tests[t.id] = { time: 1, medal: 1 };
    expect(c.canEnter(leaves, vela)).toBe(false);
    expect(c.otherFor(leaves, vela)).toBe(bare);
    c.buyPart(piko.uid, 'gravel', 1);
    expect(c.otherFor(leaves, vela)).toBe(piko);
    expect(c.otherFor(leaves, bare)).toBe(piko);
    expect(c.otherFor(leaves, piko)).toBe(bare);
  });

  it('is bought once and goes on by itself for a round on dirt, and only there', () => {
    const c = garage('piko'), car = c.car!, before = c.spec(car);
    expect(c.lacksKit(car, round)).toBe(true);
    expect(c.lacksKit(car, paved)).toBe(false);
    expect(c.specFor(car, round)).toEqual(before);
    expect(stagesOf('gravel')).toBe(1);
    expect(c.buyPart(car.uid, 'gravel', 1)).toBe(true);
    expect(c.state.credits).toBe(20_000 - partPrice('piko', 'gravel', 1));
    expect(c.buyPart(car.uid, 'gravel', 1)).toBe(false);
    expect(c.lacksKit(car, round)).toBe(false);
    expect(c.specFor(car, round).kit).toBe('gravel');
    // On asphalt the car is the one it was, to the last figure.
    expect(c.spec(car)).toEqual(before);
    expect(c.specFor(car, paved)).toEqual(before);
  });

  it('is saved with the car, and part of its price comes back with it', () => {
    const c = garage('tarn'), car = c.car!, bare = sellPrice(car);
    c.buyPart(car.uid, 'gravel', 1);
    expect(sellPrice(car)).toBeGreaterThan(bare);
    expect(restore(JSON.parse(JSON.stringify(c.state)))!.cars[0]).toEqual(car);
  });

  it.each(CARS.map((c) => c.id))('%s is allowed on dirt without it, but it is seconds slower', (id) => {
    expect(lap(dressed(carById(id), dirt.track.data))).toBeLessThan(lap(carById(id)) - 4);
  });

  it('racing tyres for asphalt do not stand in for it', () => {
    for (const { id } of CARS) {
      const slicks = tune(carById(id), { tires: 3 });
      expect(Math.abs(lap(slicks) - lap(carById(id))), id).toBeLessThan(1.5);
      expect(Math.abs(lap(dressed(slicks, dirt.track.data)) - lap(dressed(carById(id), dirt.track.data))), `${id} with the kit`).toBeLessThan(1);
    }
  });

  it('leaves every other track alone', () => {
    const spec = carById('vela');
    for (const t of TRACKS) expect(dressed(spec, t) === spec, t.id).toBe(t.road !== 'gravel');
  });
});

describe('the gravel series', () => {
  const dirty = SERIES.filter((s) => s.rounds.some((r) => trackById(r.track ?? TRACKS[0].id).road === 'gravel'));

  it('one opens with licence B, one with A, every round on dirt', () => {
    expect(dirty.map((s) => [s.id, s.licence])).toEqual([['leaves', 1], ['timber', 2]]);
    for (const s of dirty) for (const r of s.rounds) expect(r.track).toBe('birch-hollow');
  });

  it('every rival comes with a kit', () => {
    for (const s of dirty) for (const r of s.rounds) for (const { spec } of gridOf(s, r, carById('piko'), dirt, 1).rivals) expect(spec.kit).toBe('gravel');
    // Which the limits do not see: they are about the car as it stands in the garage.
    for (const s of dirty) for (const c of fieldOf(s)) expect(c.kit).toBeUndefined();
  });

  it('can be won by a good driver in a factory car, because parts do next to nothing on gravel', () => {
    const pace = (spec: CarSpec, skill: number): number => new SpeedPlan(dirt, spec, skill).lapTime;
    for (const [id, models] of [['leaves', ['piko', 'tarn']], ['timber', ['vela', 'fjell', 'corvo', 'ostra']]] as const) {
      const s = series(id);
      for (const model of models) {
        const car = dressed(carById(model), dirt.track.data);
        for (const r of s.rounds) {
          const laps = [1, 2, 3].flatMap((seed) => gridOf(s, r, car, dirt, seed).rivals).map((e) => (e.driver as Autopilot).plan.lapTime).sort((a, b) => a - b);
          expect(pace(car, 0.87), `${model} in ${r.id}`).toBeLessThan(laps[laps.length >> 1] * 0.99);
        }
      }
    }
  });

  it('the prize car comes in a colour nobody sells', () => {
    const { model, paint } = series('timber').prizeCar!;
    expect(paintsOf(carById(model)).map((p) => p.color)).not.toContain(paint);
  });
});

describe('the quick race on dirt', () => {
  it('puts a kit on every rival when the player has one, and on nobody when not', () => {
    for (const kit of [true, false]) {
      const car = kit ? dressed(carById('nori'), dirt.track.data) : carById('nori');
      for (const { spec } of quickGrid(car, { level: 1, rivals: 5, laps: 2 }, dirt, 4).rivals) expect(spec.kit === 'gravel').toBe(kit);
    }
  });

  it.each(CARS.map((c) => c.id))('%s with its kit meets cars of its own pace', (id) => {
    const car = dressed(carById(id), dirt.track.data), mine = lap(car);
    for (const { slower } of LEVELS) {
      const field = matching(dirt, car, slower);
      expect(field.length).toBeGreaterThanOrEqual(3);
      for (const c of field) expect(Math.abs(lap(c) / mine - 1 - slower)).toBeLessThan(0.035);
    }
  });

  it('a Nori does not race a Rook held back to its pace while there are smaller cars', () => {
    const [first, second] = matching(dirt, dressed(carById('nori'), dirt.track.data)).map((c) => c.id.split('~')[0]);
    expect([first, second].sort()).toEqual(['nori', 'piko']);
  });
});
