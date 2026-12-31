import { erase, load, save } from '../core/storage';
import { CARS, carById } from '../data/cars';
import { HOME_TRACK, trackById } from '../data/tracks';
import type { CarSpec } from '../sim/spec';
import { offer } from './catalog';
import { LICENCES, medalFor, type LicenceTest } from './licences';
import { market, sellPrice, YEAR, type Listing } from './market';
import { broken, hasTurbo, prizeFor, type LimitKey, type Round, type Series } from './series';
import { newCareer, restore, type CareerState, type OwnedCar } from './state';
import { dressed, partPrice, tune, type Fitted, type Slot, type SliderKey } from './tune';

/** Paid once for gold in every test of a licence. */
export const GOLD_BONUS = [3000, 12000, 50000] as const;

export interface Payout {
  place: number;
  prize: number;
  /** Series bonus, paid with the win that completes it. */
  bonus: number;
  car: OwnedCar | null;
}

export interface TestOutcome {
  medal: number;
  /** Faster than ever before. */
  best: boolean;
  /** Set when this pass completed the licence: 1 B, 2 A, 3 S. */
  licence: number;
  bonus: number;
}

/** Rules of the career. Every change goes through here and is saved at once. */
export class Career {
  constructor(public state: CareerState, private readonly persist: (s: CareerState) => void = () => {}) {}

  private done(): void {
    this.persist(this.state);
  }

  // ------------------------------------------------------------------ cars

  get car(): OwnedCar | null {
    return this.find(this.state.current);
  }

  find(uid: string | null): OwnedCar | null {
    return this.state.cars.find((c) => c.uid === uid) ?? null;
  }

  /** The car as it drives now. Its id is its own, so every car keeps its own lap record. */
  spec(car: OwnedCar): CarSpec {
    return { ...tune(carById(car.model), car.fitted, car.setup, car.wear), id: `${car.model}~${this.state.seed.toString(36)}-${car.uid}`, year: car.year, paint: car.paint };
  }

  /** The car as it comes to a round: a gravel kit it owns goes on for a dirt track by itself. */
  specFor(car: OwnedCar, round: Round): CarSpec {
    const spec = this.spec(car);
    return car.fitted.gravel ? dressed(spec, trackById(round.track ?? HOME_TRACK)) : spec;
  }

  /** The round is on dirt and the car has nothing for it. It may start, but it will be slow. */
  lacksKit(car: OwnedCar, round: Round): boolean {
    return !car.fitted.gravel && trackById(round.track ?? HOME_TRACK).road === 'gravel';
  }

  /** Another car of the garage that may enter the series, best one that needs no kit bought for it. */
  otherFor(series: Series, but: OwnedCar | null): OwnedCar | null {
    const able = this.state.cars.filter((c) => c !== but && this.canEnter(series, c));
    return able.find((c) => !series.rounds.some((r) => this.lacksKit(c, r))) ?? able[0] ?? null;
  }

  hasTurbo(car: OwnedCar): boolean {
    return hasTurbo(car.model, car.fitted);
  }

  private add(car: Pick<OwnedCar, 'model' | 'paint' | 'year' | 'km' | 'wear'> & Partial<OwnedCar>, price: number): OwnedCar {
    const s = this.state;
    const uid = `c${s.nextCar++}`;
    const owned: OwnedCar = { races: 0, wins: 0, parts: {}, fitted: {}, setup: {}, ...car, uid, bought: { day: s.day, price } };
    s.cars.push(owned);
    s.firstCar ??= uid;
    return owned;
  }

  private pay(price: number): boolean {
    if (price > this.state.credits) return false;
    this.state.credits -= price;
    this.state.stats.spent += price;
    return true;
  }

  private earn(credits: number): void {
    this.state.credits += credits;
    this.state.stats.earned += credits;
  }

  buyUsed(l: Listing): OwnedCar | null {
    if (this.state.taken.includes(l.id) || !this.pay(l.price)) return null;
    const parts: OwnedCar['parts'] = {};
    for (const [slot, stage] of Object.entries(l.fitted)) parts[slot as Slot] = [stage];
    const car = this.add({ model: l.model, paint: l.paint, year: l.year, km: l.km, wear: l.wear, parts, fitted: { ...l.fitted } }, l.price);
    this.state.taken.push(l.id);
    this.state.current = car.uid;
    this.done();
    return car;
  }

  buyNew(model: string, paint: string): OwnedCar | null {
    const { price } = offer(model);
    if (!this.pay(price)) return null;
    const car = this.add({ model, paint, year: YEAR, km: 0, wear: 0 }, price);
    this.state.current = car.uid;
    this.done();
    return car;
  }

  /** False for the last car when the money would not buy another one: without a car nothing can be earned. */
  canSell(uid: string): boolean {
    const car = this.find(uid);
    if (!car) return false;
    if (this.state.cars.length > 1) return true;
    const cheapest = Math.min(...market(this.state).map((l) => l.price), ...CARS.map((c) => offer(c.id).price));
    return this.state.credits + sellPrice(car) >= cheapest;
  }

  sell(uid: string): number {
    const car = this.find(uid);
    if (!car || !this.canSell(uid)) return 0;
    const price = sellPrice(car);
    const s = this.state;
    s.cars = s.cars.filter((c) => c !== car);
    s.credits += price;
    if (s.current === uid) s.current = s.cars[0]?.uid ?? null;
    this.done();
    return price;
  }

  drive(uid: string): void {
    if (!this.find(uid)) return;
    this.state.current = uid;
    this.done();
  }

  // ------------------------------------------------------------------ workshop

  owns(car: OwnedCar, slot: Slot, stage: number): boolean {
    return stage === 0 || !!car.parts[slot]?.includes(stage);
  }

  /** Buys a part and puts it on. */
  buyPart(uid: string, slot: Slot, stage: number): boolean {
    const car = this.find(uid);
    if (!car || this.owns(car, slot, stage) || !this.pay(partPrice(car.model, slot, stage))) return false;
    car.parts[slot] = [...(car.parts[slot] ?? []), stage].sort((a, b) => a - b);
    return this.fit(uid, slot, stage);
  }

  /** Swaps to a stage the car already has; 0 is the factory part. */
  fit(uid: string, slot: Slot, stage: number): boolean {
    const car = this.find(uid);
    if (!car || !this.owns(car, slot, stage)) return false;
    if (stage) car.fitted[slot] = stage;
    else delete car.fitted[slot];
    this.done();
    return true;
  }

  adjust(uid: string, key: SliderKey, value: number | null): void {
    const car = this.find(uid);
    if (!car) return;
    if (value === null) delete car.setup[key];
    else car.setup[key] = value;
    this.done();
  }

  overhaulPrice(car: OwnedCar): number {
    return Math.round((offer(car.model).price * (0.02 + car.wear * 0.5)) / 10) * 10;
  }

  /** Rebuilds the engine and the brakes of a used car: back to factory power. */
  overhaul(uid: string): boolean {
    const car = this.find(uid);
    if (!car || car.wear <= 0 || !this.pay(this.overhaulPrice(car))) return false;
    car.wear = 0;
    this.done();
    return true;
  }

  // ------------------------------------------------------------------ licences and races

  /** Highest licence held: 0 none, 1 B, 2 A, 3 S. They have to be earned in order. */
  get licence(): number {
    let n = 0;
    while (n < LICENCES.length && LICENCES[n].every((t) => (this.state.tests[t.id]?.medal ?? 0) > 0)) n++;
    return n;
  }

  finishTest(test: LicenceTest, time: number): TestOutcome {
    const before = this.licence;
    const medal = medalFor(test.id, time);
    const old = this.state.tests[test.id];
    const best = !old || time < old.time;
    // Two records of their own: medal times may change with an update, and a medal once won stays.
    this.state.tests[test.id] = { time: best ? time : old.time, medal: Math.max(medal, old?.medal ?? 0) };
    const level = LICENCES.findIndex((l) => l.includes(test));
    let bonus = 0;
    const key = `gold.${level}`;
    if (!this.state.bonuses.includes(key) && LICENCES[level].every((t) => this.state.tests[t.id]?.medal === 3)) {
      bonus = GOLD_BONUS[level];
      this.state.bonuses.push(key);
      this.earn(bonus);
    }
    this.done();
    return { medal, best, licence: this.licence > before ? this.licence : 0, bonus };
  }

  /** Why this car may not start in the series; an empty list means it may. */
  broken(series: Series, car: OwnedCar): LimitKey[] {
    return broken(series.limits, this.spec(car), car.model, this.hasTurbo(car));
  }

  /** True if the car would pass with parts taken off, the turbo apart: then the workshop can help. */
  passesStock(series: Series, car: OwnedCar): boolean {
    const bare: Fitted[] = [{}, car.fitted.turbo ? { turbo: car.fitted.turbo } : {}];
    return bare.some((fitted) => broken(series.limits, this.spec({ ...car, fitted }), car.model, hasTurbo(car.model, fitted)).length === 0);
  }

  canEnter(series: Series, car: OwnedCar | null): boolean {
    return !!car && this.licence >= series.licence && this.broken(series, car).length === 0;
  }

  won(series: Series): number {
    return series.rounds.filter((r) => this.state.rounds[r.id]?.best === 1).length;
  }

  /** Books a finished race: prize, mileage, the day, and the bonus when the series is complete. */
  finishRace(series: Series, round: Round, place: number, km: number): Payout {
    const s = this.state;
    const car = this.car;
    const old = s.rounds[round.id];
    const prize = prizeFor(round, place, old?.best === 1);
    this.earn(prize);
    s.rounds[round.id] = { best: Math.min(old?.best ?? 99, place), runs: (old?.runs ?? 0) + 1 };
    s.stats.races++;
    if (place === 1) s.stats.wins++;
    if (car) {
      car.races++;
      car.km += km;
      if (place === 1) car.wins++;
    }
    s.day++;
    // Forget sold lots the market no longer remembers either.
    if (s.taken.length > 200) s.taken = s.taken.slice(-100);
    const out: Payout = { place, prize, bonus: 0, car: null };
    if (!s.bonuses.includes(series.id) && this.won(series) === series.rounds.length) {
      s.bonuses.push(series.id);
      out.bonus = series.bonus;
      this.earn(series.bonus);
      if (series.prizeCar) out.car = this.add({ ...series.prizeCar, year: YEAR, km: 0, wear: 0 }, 0);
    }
    this.done();
    return out;
  }
}

// ------------------------------------------------------------------ storage

const KEY = 'career';

/** The saved career, or null. `damaged` means a save was there but could not be read; a copy of it is kept. */
export function openCareer(): { career: Career | null; damaged: boolean } {
  const nothing = {};
  const raw = load<unknown>(KEY, nothing);
  // `load` also falls back on broken JSON, so ask the storage whether something was there.
  const found = raw !== nothing || hasRaw();
  const state = found ? restore(raw) : null;
  if (found && !state) keepCopy();
  return { career: state && new Career(state, (s) => save(KEY, s)), damaged: found && !state };
}

export function startCareer(seed: number): Career {
  const career = new Career(newCareer(seed), (s) => save(KEY, s));
  save(KEY, career.state);
  return career;
}

/** The lap records of the old cars stay under their own ids: a new career has another seed, so they never clash. */
export const eraseCareer = (): void => erase(KEY);

/** Name of the save in the storage, for whoever listens to it. */
export const CAREER_KEY = `sunset-gt.${KEY}`;

function hasRaw(): boolean {
  try {
    return localStorage.getItem(CAREER_KEY) !== null;
  } catch {
    return false;
  }
}

function keepCopy(): void {
  try {
    localStorage.setItem(`${CAREER_KEY}.damaged`, localStorage.getItem(CAREER_KEY) ?? '');
    localStorage.removeItem(CAREER_KEY);
  } catch {
    // Storage is blocked: there is nothing to keep.
  }
}

