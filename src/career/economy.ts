import { Autopilot } from '../ai/autopilot';
import { SpeedPlan } from '../ai/plan';
import { CARS } from '../data/cars';
import { HOME_TRACK } from '../data/tracks';
import type { Entry } from '../game/session';
import type { CarSpec } from '../sim/spec';
import type { RacingLine } from '../track/line';
import { Career } from './career';
import { offer } from './catalog';
import { LICENCES, distanceOf, medalTimes } from './licences';
import { market, sellPrice } from './market';
import { mix, random } from './random';
import { SERIES, gridOf, prizeFor, type Round, type Series } from './series';
import { newCareer, type OwnedCar } from './state';
import { SLOTS, partPrice, stagesOf, type Fitted, type Slot } from './tune';

/**
 * Plays a whole career without driving: lap times come from the speed plan of each car, a
 * made-up player gets better with practice, and buys whatever pays off soonest. It answers
 * the questions that decide whether the economy is fun: how long to the first tuning part,
 * to the second car, to the Rook.
 */
export interface Milestones {
  /** Hours of play, menus included. */
  log: { hours: number; races: number; credits: number; what: string }[];
  firstPart: number | null;
  secondCar: number | null;
  /** First car bought new from a dealer. */
  newCar: number | null;
  licences: (number | null)[];
  rook: number | null;
  racesToSecondCar: number | null;
  racesToRook: number | null;
}

/** Seconds a race costs besides driving: menus, grid, results. */
const MENUS = 75;
const TEST_TRIES = 2.6;

/** Lap time a plan promises, s. The autopilot drives about 1.5 % slower than that. */
export function planTime(line: RacingLine, speed: Float64Array): number {
  let t = 0;
  for (let i = 0; i < speed.length; i++) t += (line.track.ds * line.stretch[i]) / Math.max(5, speed[i]);
  return t * 1.015;
}

/** A saver keeps every credit for a new car from the dealer; a tuner improves what stands in the garage. */
export type Style = 'saver' | 'tuner';

/** `lineOf` gives the racing line of a track by its id: every round counts on the track it is driven on. */
export function simulate(lineOf: (track: string) => RacingLine, seed: number, hours = 40, first: 'nori' | 'piko' = 'nori', style: Style = 'tuner'): Milestones {
  const r = random(mix(seed, 99));
  const career = new Career(newCareer(seed));
  const out: Milestones = { log: [], firstPart: null, secondCar: null, newCar: null, licences: [null, null, null], rook: null, racesToSecondCar: null, racesToRook: null };
  const home = lineOf(HOME_TRACK).track;
  let clock = 0, races = 0;
  const say = (what: string): void => void out.log.push({ hours: clock / 3600, races, credits: career.state.credits, what });

  const laps = new Map<string, number>();
  const lap = (spec: CarSpec, skill: number, track = HOME_TRACK): number => {
    // The plan only reads these numbers, so cars that share them share a time.
    const key = [track, spec.mass, spec.tires.front.mu, spec.tires.rear.mu, spec.kit, spec.tires.front.gravel, spec.aero.cdA, spec.gearbox.efficiency, spec.layout, skill.toFixed(2), ...spec.engine.torque.flat()].join();
    let t = laps.get(key);
    if (t === undefined) {
      const line = lineOf(track);
      laps.set(key, (t = planTime(line, new SpeedPlan(line, spec, Number(skill.toFixed(2))).speed)));
    }
    return t;
  };
  const rivalLaps = new Map<string, number[]>();
  const fieldLaps = (series: Series, round: Round): number[] => {
    let laps = rivalLaps.get(round.id);
    if (!laps) {
      const line = lineOf(round.track ?? HOME_TRACK);
      const { rivals } = gridOf(series, round, CARS[0], line, 1);
      laps = rivals.map((e: Entry) => (e.driver instanceof Autopilot ? planTime(line, e.driver.plan.speed) : lap(e.spec, 0.7 + 0.2 * round.difficulty, round.track)));
      rivalLaps.set(round.id, laps);
    }
    return laps;
  };
  const trialCar = (model: string, km: number, wear: number, year: number, fitted = {}): OwnedCar =>
    ({ uid: 'x', model, paint: '#000000', year, km, wear, bought: { day: 1, price: 0 }, races: 0, wins: 0, parts: {}, fitted, setup: {} });
  /** Some races only open up with a whole racing kit, not with one part at a time. */
  const kitFor = (model: string, have: Fitted): { cost: number; fitted: Fitted } => {
    const fitted: Fitted = { ...have };
    let cost = 0;
    for (const slot of ['engine', 'turbo', 'weight', 'tires'] as const) {
      const stage = stagesOf(slot);
      if (fitted[slot] !== stage) cost += partPrice(model, slot, stage);
      fitted[slot] = stage;
    }
    return { cost, fitted };
  };
  /** Keyboard beginner to good regular over the first evenings. */
  const skill = (): number => 0.75 + 0.12 * (1 - Math.exp(-clock / 3600 / 4));
  /** Expected place; the player starts last and loses about a second getting past each rival. */
  const place = (mine: number, series: Series, round: Round, noise = 0): number => {
    const total = mine * round.laps + round.rivals * 1.2 + noise;
    return 1 + fieldLaps(series, round).filter((l) => l * round.laps < total).length;
  };

  /** Best credits per second this car can earn now, with the round that gives them. */
  const best = (car: OwnedCar, skillNow: number, licence = career.licence): { rate: number; series: Series; round: Round; mine: number } | null => {
    let top: ReturnType<typeof best> = null;
    for (const series of SERIES) {
      if (licence < series.licence || career.broken(series, car).length) continue;
      for (const round of series.rounds) {
        const mine = lap(career.specFor(car, round), skillNow, round.track);
        const p = place(mine, series, round);
        const rate = prizeFor(round, p, career.state.rounds[round.id]?.best === 1) / (mine * round.laps + MENUS);
        if (!top || rate > top.rate) top = { rate, series, round, mine };
      }
    }
    return top;
  };

  const beginner = market(career.state).filter((l) => l.model === first).sort((a, b) => b.price - a.price).find((l) => l.price <= career.state.credits)!;
  career.buyUsed(beginner);
  say(`buys a used ${first}, ${beginner.km} km, for ${beginner.price}`);

  while (clock < hours * 3600 && out.rook === null) {
    // Licences: B after a few races, the next ones when a better car is there to use them.
    const next = career.licence;
    const rich = [0, 24_000, 90_000];
    const worth = career.state.cars.reduce((sum, c) => sum + sellPrice(c), career.state.credits);
    if (next < 3 && (next === 0 ? races >= 4 : worth > rich[next])) {
      for (const test of LICENCES[next]) {
        clock += TEST_TRIES * (distanceOf(test, home) / 28 + 14);
        career.finishTest(test, medalTimes(test.id)[r() < 0.4 ? 1 : 2]);
      }
      out.licences[next] = clock / 3600;
      say(`licence ${'BAS'[next]}`);
      continue;
    }

    const now = skill();
    const options = career.state.cars.map((car) => ({ car, top: best(car, now) })).filter((o) => o.top !== null);
    options.sort((a, b) => b.top!.rate - a.top!.rate);
    const rate = options[0]?.top!.rate ?? 0;

    if (style === 'saver' && out.newCar === null) {
      const old = career.state.cars[0];
      const dream = CARS.filter((c) => offer(c.id).price <= career.state.credits + sellPrice(old) && c.id !== old.model)
        .find((c) => (best(trialCar(c.id, 0, 0, c.year), now)?.rate ?? 0) > rate * 1.1);
      if (dream) {
        if (offer(dream.id).price > career.state.credits) say(`sells the ${old.model} for ${career.sell(old.uid)}`);
        career.buyNew(dream.id, dream.paint);
        out.newCar = out.secondCar = clock / 3600;
        out.racesToSecondCar = races;
        say(`buys a new ${dream.id}`);
        continue;
      }
    }

    // Shopping: anything that pays for itself within a couple of hours, best deal first.
    const { credits } = career.state;
    let deal: { gain: number; buy: () => void; what: string } | null = null;
    const consider = (cost: number, newRate: number, buy: () => void, what: string, patience = 1.5): void => {
      const gain = (newRate - rate) / cost;
      if (style === 'saver' && out.newCar === null && cost > 800) return;
      if (cost > credits - 200 || newRate <= rate * 1.02 || cost / (newRate - rate) > patience * 3600) return;
      if (!deal || gain > deal.gain) deal = { gain, buy, what };
    };
    for (const { car } of options.slice(0, 2)) {
      for (const slot of SLOTS) {
        const stage = (car.fitted[slot] ?? 0) + 1;
        if (stage > stagesOf(slot)) continue;
        const trial: OwnedCar = { ...car, fitted: { ...car.fitted, [slot]: stage } };
        consider(partPrice(car.model, slot, stage), best(trial, now)?.rate ?? 0, () => {
          career.buyPart(car.uid, slot, stage);
          out.firstPart ??= clock / 3600;
        }, `${car.model}: ${slot} ${stage}`);
      }
      const { cost, fitted } = kitFor(car.model, car.fitted);
      if (cost) consider(cost, best({ ...car, fitted }, now)?.rate ?? 0, () => {
        for (const [slot, stage] of Object.entries(fitted)) career.buyPart(car.uid, slot as Slot, stage);
        out.firstPart ??= clock / 3600;
      }, `${car.model}: the full racing kit`, 5);
      if (car.wear > 0.02) consider(career.overhaulPrice(car), best({ ...car, wear: 0 }, now)?.rate ?? 0, () => void career.overhaul(car.uid), `${car.model}: overhaul`);
    }
    const second = (isNew: boolean): void => {
      out.secondCar ??= clock / 3600;
      out.racesToSecondCar ??= races;
      if (isNew) out.newCar ??= clock / 3600;
    };
    const ownedModels = new Set(career.state.cars.map((c) => c.model));
    for (const spec of CARS) {
      const { price } = offer(spec.id);
      if (ownedModels.has(spec.id) || price > credits) continue;
      if (spec.id === 'rook') {
        career.buyNew('rook', spec.paint);
        out.rook = clock / 3600;
        out.racesToRook = races;
        say('buys the Rook');
        break;
      }
      consider(price, best(trialCar(spec.id, 0, 0, spec.year), now)?.rate ?? 0, () => {
        career.buyNew(spec.id, spec.paint);
        second(true);
      }, `new ${spec.id}`, 6);
      const kit = kitFor(spec.id, {});
      consider(price + kit.cost, best(trialCar(spec.id, 0, 0, spec.year, kit.fitted), now)?.rate ?? 0, () => {
        const car = career.buyNew(spec.id, spec.paint)!;
        for (const [slot, stage] of Object.entries(kit.fitted)) career.buyPart(car.uid, slot as Slot, stage);
        second(true);
      }, `new ${spec.id} with the full racing kit`, 8);
    }
    for (const l of market(career.state))
      if (!ownedModels.has(l.model)) consider(l.price, best(trialCar(l.model, l.km, l.wear, l.year, l.fitted), now)?.rate ?? 0, () => {
        career.buyUsed(l);
        second(false);
      }, `used ${l.model} ${l.km} km`, 5);
    if (out.rook !== null) break;
    if (deal) {
      const d = deal as { buy: () => void; what: string };
      d.buy();
      say(`buys ${d.what}`);
      continue;
    }

    if (!options.length) {
      // No race for these cars: sell one and look again.
      say('stuck: no race for any car');
      break;
    }
    const { car, top } = options[0];
    career.drive(car.uid);
    const { series, round, mine } = top!;
    const p = place(mine, series, round, (r() - 0.5) * 2 * 1.6 * round.laps);
    const pay = career.finishRace(series, round, p, (round.laps * lineOf(round.track ?? HOME_TRACK).track.length) / 1000);
    clock += mine * round.laps + MENUS;
    races++;
    say(`${round.id} in ${car.model}, place ${p}, +${pay.prize}${pay.bonus ? ` +${pay.bonus} bonus` : ''}${pay.car ? ` + ${pay.car.model}` : ''}`);
  }
  return out;
}
