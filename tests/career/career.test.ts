import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Career, openCareer, startCareer } from '../../src/career/career';
import { offer, paintsOf } from '../../src/career/catalog';
import { simulate } from '../../src/career/economy';
import { LICENCES, medalTimes } from '../../src/career/licences';
import { market, sellPrice } from '../../src/career/market';
import { SERIES, broken, fieldOf, hasTurbo, prizeFor } from '../../src/career/series';
import { START_CREDITS, newCareer, restore, type OwnedCar } from '../../src/career/state';
import { horsepower, tune } from '../../src/career/tune';
import { CARS, carById } from '../../src/data/cars';
import { TRACKS } from '../../src/data/tracks';
import { lineOf } from '../helpers';

const owned = (model: string, extra: Partial<OwnedCar> = {}): OwnedCar => ({
  uid: 'c1', model, paint: '#ffffff', year: 1997, km: 0, wear: 0, bought: { day: 1, price: 0 }, races: 0, wins: 0, parts: {}, fitted: {}, setup: {}, ...extra,
});
const series = (id: string) => SERIES.find((s) => s.id === id)!;
/** A career with one car in the garage. */
const withCar = (model: string, extra: Partial<OwnedCar> = {}): Career => {
  const c = new Career(newCareer(1));
  c.state.cars.push(owned(model, extra));
  c.state.current = 'c1';
  c.state.nextCar = 2;
  return c;
};
const pass = (c: Career, level: number, place = 2): void => LICENCES[level].forEach((t) => void c.finishTest(t, medalTimes(t.id)[place]));

describe('market', () => {
  it('lets every beginner choose between a used Nori and a tired Piko, and no more', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const list = market(newCareer(seed));
      const can = list.filter((l) => l.price <= START_CREDITS);
      expect(can.some((l) => l.model === 'nori'), `seed ${seed}`).toBe(true);
      expect(can.some((l) => l.model === 'piko'), `seed ${seed}`).toBe(true);
      expect(can.some((l) => ['vela', 'fjell', 'corvo', 'ostra'].includes(l.model)), `seed ${seed}`).toBe(false);
    }
    expect(CARS.every((c) => offer(c.id).price > START_CREDITS)).toBe(true);
  });

  it('changes with the days and stays the same within one', () => {
    const at = (day: number): string => JSON.stringify(market({ seed: 7, day, taken: [] }).map((l) => l.id));
    expect(at(1)).toBe(at(1));
    expect(at(20)).not.toBe(at(1));
    for (const l of market({ seed: 7, day: 5, taken: [] })) {
      expect(l.days).toBeGreaterThan(0);
      expect(l.wear).toBeLessThanOrEqual(0.12);
      expect(l.year).toBeGreaterThanOrEqual(carById(l.model).year);
      // Trading cars back and forth must not make money.
      expect(sellPrice(owned(l.model, { year: l.year, km: l.km, wear: l.wear }))).toBeLessThan(l.price);
    }
  });

  it('takes a bought car off the lot', () => {
    const c = new Career(newCareer(3));
    const [l] = market(c.state);
    const car = c.buyUsed(l)!;
    expect(c.state.credits).toBe(START_CREDITS - l.price);
    expect(c.car).toBe(car);
    expect(market(c.state).some((x) => x.id === l.id)).toBe(false);
    expect(c.buyUsed(l)).toBeNull();
  });

  it('never sells what the player cannot pay', () => {
    const c = new Career(newCareer(3));
    expect(c.buyNew('rook', '#ffffff')).toBeNull();
    expect(c.state.cars).toHaveLength(0);
    expect(c.state.credits).toBe(START_CREDITS);
  });
});

describe('workshop', () => {
  it('buys a part once and swaps between owned stages for free', () => {
    const c = withCar('piko');
    c.state.credits = 5000;
    expect(c.buyPart('c1', 'tires', 1)).toBe(true);
    expect(c.buyPart('c1', 'tires', 2)).toBe(true);
    const left = c.state.credits;
    expect(c.buyPart('c1', 'tires', 1)).toBe(false);
    expect(c.fit('c1', 'tires', 1)).toBe(true);
    expect(c.fit('c1', 'tires', 0)).toBe(true);
    expect(c.fit('c1', 'tires', 3)).toBe(false);
    expect(c.state.credits).toBe(left);
    expect(c.buyPart('c1', 'turbo', 2)).toBe(false);
  });

  it('gives every car and every state of tune the same id for its records', () => {
    const c = withCar('piko');
    const id = c.spec(c.car!).id;
    c.buyPart('c1', 'exhaust', 1);
    expect(c.spec(c.car!).id).toBe(id);
    expect(id).not.toBe('piko');
  });
});

describe('series limits', () => {
  const check = (id: string, model: string, fitted = {}): string[] => broken(series(id).limits, tune(carById(model), fitted), model, hasTurbo(model, fitted));

  it('read the tuned car', () => {
    expect(check('sunday', 'nori')).toEqual([]);
    expect(check('sunday', 'piko')).toEqual([]);
    expect(check('sunday', 'piko', { engine: 2 })).toEqual(['maxHp']);
    expect(check('small', 'piko')).toEqual(['model', 'maxHp']);
    expect(check('front', 'tarn')).toEqual(['layout']);
    expect(check('front', 'piko')).toEqual([]);
    expect(check('club', 'tarn')).toEqual([]);
    expect(check('club', 'vela')).toEqual(['maxHp']);
    expect(check('rear', 'vela')).toEqual([]);
    expect(check('turbo', 'vela')).toEqual(['turbo']);
    expect(check('turbo', 'vela', { turbo: 1 })).toEqual([]);
    expect(check('awd', 'fjell')).toEqual([]);
    expect(check('big', 'corvo')).toEqual(['minMass']);
    expect(check('big', 'ostra')).toEqual([]);
    expect(check('open', 'nori')).toEqual([]);
    expect(check('grand', 'vela')).toEqual(['minHp']);
    expect(check('grand', 'rook')).toEqual([]);
  });

  it('hold for every rival as well', () => {
    for (const s of SERIES)
      fieldOf(s).forEach((spec, i) => {
        const { model, fitted = {} } = s.field[i];
        expect(broken(s.limits, spec, model, hasTurbo(model, fitted)), `${s.id}: ${model} ${horsepower(spec).toFixed(0)} hp`).toEqual([]);
        // The grid is drawn from this list, so there must be a car for every slot or a repeat.
        expect(s.rounds.every((r) => r.rivals <= 5)).toBe(true);
      });
  });

  it('need the licence', () => {
    const c = withCar('piko');
    expect(c.canEnter(series('sunday'), c.car)).toBe(true);
    expect(c.canEnter(series('front'), c.car)).toBe(false);
    pass(c, 0);
    expect(c.canEnter(series('front'), c.car)).toBe(true);
    expect(c.canEnter(series('front'), null)).toBe(false);
  });

  it('advises to take parts off only when that helps', () => {
    const c = withCar('piko');
    const piko = { ...c.car!, wear: 0, fitted: { engine: 2 } };
    expect(c.broken(series('sunday'), piko)).toEqual(['maxHp']);
    expect(c.passesStock(series('sunday'), piko)).toBe(true);
    expect(c.passesStock(series('small'), piko)).toBe(false);
  });
});

describe('races', () => {
  it('pay by place, half for a repeated win, and the bonus once', () => {
    const c = withCar('piko');
    const s = series('sunday');
    const [r] = s.rounds;
    expect(c.finishRace(s, r, 1, 8).prize).toBe(r.prize);
    expect(c.finishRace(s, r, 1, 8).prize).toBe(r.prize / 2);
    expect(c.state.day).toBe(3);
    expect(c.car!.km).toBe(16);
    expect(c.finishRace(s, s.rounds[1], 1, 8).bonus).toBe(0);
    expect(c.finishRace(s, s.rounds[2], 1, 8).bonus).toBe(s.bonus);
    expect(c.finishRace(s, s.rounds[2], 1, 8).bonus).toBe(0);
    expect(c.car!.wins).toBe(5);
    expect(prizeFor(r, 7)).toBe(0);
  });

  it('hand over the prize car', () => {
    const c = withCar('tarn');
    const s = series('club');
    for (const r of s.rounds) c.finishRace(s, r, 1, 8);
    expect(c.state.cars).toHaveLength(2);
    expect(c.state.cars[1].paint).toBe(s.prizeCar!.paint);
    expect(c.car!.uid).toBe('c1');
  });
});

describe('advice for a car that is too strong', () => {
  it('sees that a series for turbos would take it with less engine', () => {
    const c = withCar('vela');
    Object.assign(c.car!, { parts: { turbo: [2], engine: [3] }, fitted: { turbo: 2, engine: 3 } });
    const s = SERIES.find((x) => x.id === 'turbo')!;
    expect(c.broken(s, c.car!)).toContain('maxHp');
    expect(c.passesStock(s, c.car!)).toBe(true);
  });
});

describe('the last car', () => {
  it('stays when the money would not buy another one', () => {
    const c = withCar('nori');
    const { uid } = c.car!;
    c.state.credits = 0;
    c.car!.km = 200_000;
    c.car!.wear = 0.12;
    expect(c.canSell(uid)).toBe(false);
    expect(c.sell(uid)).toBe(0);
    expect(c.car?.uid).toBe(uid);
    c.state.credits = 20_000;
    expect(c.canSell(uid)).toBe(true);
    expect(c.sell(uid)).toBeGreaterThan(0);
    expect(c.car).toBeNull();
  });
});

describe('licences', () => {
  it('come in order and keep the best time', () => {
    const c = withCar('piko');
    pass(c, 1);
    expect(c.licence).toBe(0);
    pass(c, 0);
    expect(c.licence).toBe(2);
    const [t] = LICENCES[0];
    expect(c.finishTest(t, 999)).toMatchObject({ medal: 0, best: false });
    expect(c.state.tests[t.id].medal).toBe(1);
    expect(c.finishTest(t, medalTimes(t.id)[0])).toMatchObject({ medal: 3, best: true, licence: 0 });
  });

  it('keep a medal and a time apart, because medal times may change with an update', () => {
    const c = withCar('piko');
    const [t] = LICENCES[0];
    const [gold, , bronze] = medalTimes(t.id);
    // Won when the times were easier.
    c.state.tests[t.id] = { time: bronze + 2, medal: 1 };
    expect(c.finishTest(t, bronze + 1)).toMatchObject({ medal: 0, best: true });
    expect(c.state.tests[t.id]).toEqual({ time: bronze + 1, medal: 1 });
    // Driven when the times were harder: a save is worth what it would be today.
    const old = restore({ ...newCareer(1), tests: { [t.id]: { time: gold, medal: 0 } } })!;
    expect(old.tests[t.id]).toEqual({ time: gold, medal: 3 });
  });

  it('pay for gold in every test, once', () => {
    const c = withCar('piko');
    const { credits } = c.state;
    pass(c, 0, 0);
    expect(c.state.credits).toBe(credits + 3000);
    pass(c, 0, 0);
    expect(c.state.credits).toBe(credits + 3000);
  });
});

describe('saved game', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('survives a reload', () => {
    const c = startCareer(5);
    c.buyUsed(market(c.state)[0]);
    c.state.credits = 9000;
    c.buyPart(c.car!.uid, 'suspension', 2);
    c.adjust(c.car!.uid, 'springF', 1.25);
    c.finishRace(series('sunday'), series('sunday').rounds[0], 2, 8);
    const again = openCareer();
    expect(again.damaged).toBe(false);
    expect(again.career!.state).toEqual(c.state);
    expect(again.career!.spec(again.career!.car!)).toEqual(c.spec(c.car!));
  });

  it('opens a career from before the night series: everything won is still there, and the new series wait', () => {
    const night = ['lights', 'midnight'];
    const old = newCareer(3);
    const won = SERIES.filter((s) => !night.includes(s.id)).flatMap((s) => s.rounds.map((r) => r.id));
    const state = { ...old, credits: 4321, cars: [owned('vela', { uid: 'c1' })], current: 'c1', nextCar: 2, rounds: Object.fromEntries(won.map((id) => [id, { best: 1, runs: 2 }])), bonuses: ['sunday', 'big'] };
    store.set('sunset-gt.career', JSON.stringify(state));
    const { career, damaged } = openCareer();
    expect(damaged).toBe(false);
    expect(career!.state).toEqual(state);
    for (const s of SERIES) expect(career!.won(s), s.id).toBe(night.includes(s.id) ? 0 : s.rounds.length);
  });

  it('starts clean when there is nothing', () => {
    expect(openCareer()).toEqual({ career: null, damaged: false });
  });

  it.each([
    ['not JSON', '{"version":1,"cre'],
    ['null', 'null'],
    ['a number', '42'],
    ['another shape', '{"hello":"world"}'],
    ['a newer version', '{"version":99,"credits":5,"cars":[]}'],
    ['credits are not a number', '{"version":1,"credits":"many","cars":[]}'],
  ])('puts a save aside when it is %s', (_, raw) => {
    store.set('sunset-gt.career', raw);
    expect(openCareer()).toEqual({ career: null, damaged: true });
    expect(store.get('sunset-gt.career.damaged')).toBe(raw);
    // The next start is clean.
    expect(openCareer().damaged).toBe(false);
  });

  it('drops a broken car and keeps the rest', () => {
    const good = owned('tarn', { uid: 'c4', parts: { tires: [1] }, fitted: { tires: 1 } });
    const state = restore({
      ...newCareer(1), credits: 777.4, current: 'c9', nextCar: 1,
      cars: [good, null, 5, { uid: 'c5', model: 'unknown' }, { uid: 'c4', model: 'piko' }, { uid: 'c6', model: 'piko', wear: 40, km: 'far', paint: 'javascript:', parts: { tires: [9, 'x'], bogus: [1] }, fitted: { engine: 3 }, setup: { final: 1e9, nope: 1 } }],
      rounds: { 'sunday.1': { best: 1, runs: 2 }, x: null }, tests: { b1: { time: -4, medal: 3 } }, stats: 'none',
    })!;
    expect(state.credits).toBe(777);
    expect(state.cars.map((c) => c.uid)).toEqual(['c4', 'c6']);
    expect(state.cars[0]).toEqual(good);
    expect(state.cars[1]).toMatchObject({ wear: 0.12, km: 0, paint: carById('piko').paint, parts: {}, fitted: {}, setup: { final: 1.25 } });
    expect(state.current).toBe('c4');
    expect(state.nextCar).toBe(7);
    expect(state.tests).toEqual({});
    expect(state.rounds).toEqual({ 'sunday.1': { best: 1, runs: 2 } });
    expect(() => new Career(state).spec(state.cars[1])).not.toThrow();
  });
});

describe('the night series', () => {
  const night = SERIES.filter((s) => s.rounds.some((r) => r.track));

  it('one opens with licence B, one with A, every round in the city', () => {
    expect(night.map((s) => [s.id, s.licence])).toEqual([['lights', 1], ['midnight', 2]]);
    for (const s of night) for (const r of s.rounds) expect(TRACKS.map((t) => t.id)).toContain(r.track);
  });

  it('the prize car comes in a colour nobody sells', () => {
    for (const s of night) if (s.prizeCar) expect(paintsOf(carById(s.prizeCar.model)).map((p) => p.color)).not.toContain(s.prizeCar.paint);
  });
});

describe('economy', () => {
  it.each([1, 2, 3])('leads to a new car in about an hour, seed %i', (seed) => {
    const m = simulate(lineOf, seed, 6, 'nori', 'saver');
    expect(m.newCar).toBeGreaterThan(0.6);
    expect(m.newCar).toBeLessThan(2);
  });

  it.each([['nori'], ['piko']] as const)('buys the first part within the first hour and keeps the Rook a dream, starting with a %s', (first) => {
    const m = simulate(lineOf, 2, 60, first);
    expect(m.firstPart).toBeLessThan(1);
    expect(m.rook).toBeGreaterThan(6);
    expect(m.rook).toBeLessThan(25);
  });
});
