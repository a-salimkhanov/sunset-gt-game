import { CARS, carById } from '../data/cars';
import { offer, paintsOf } from './catalog';
import { mix, random } from './random';
import type { CareerState, OwnedCar } from './state';
import { SLOTS, partPrice, type Fitted, type Slot } from './tune';

/** The year the game is set in. */
export const YEAR = 1999;

/** A used car for sale. */
export interface Listing {
  id: string;
  model: string;
  paint: string;
  year: number;
  km: number;
  wear: number;
  price: number;
  /** Parts the last owner left on the car. */
  fitted: Fitted;
  /** Days until it is gone. */
  days: number;
}

/** What stands on each lot of the market. The first two always hold something a beginner can afford. */
const LOTS: { models: string[]; tired?: boolean }[] = [
  { models: ['nori'] },
  { models: ['piko'], tired: true },
  { models: ['nori', 'piko'] },
  { models: ['piko', 'tarn'] },
  { models: ['tarn'] },
  { models: ['vela', 'tarn'] },
  { models: ['fjell', 'vela'] },
  { models: ['ostra', 'corvo'] },
  { models: ['nori', 'piko', 'tarn', 'vela', 'fjell', 'ostra', 'corvo'] },
];

/** Price ceiling of the two beginner lots, so that a new career always has a choice. */
const BEGINNER_PRICE = 9900;

/** What a car is worth used: age and mileage eat the price. */
export function usedValue(model: string, year: number, km: number, wear: number): number {
  const age = Math.max(0, YEAR - year);
  const share = 0.8 - 0.05 * age - (0.18 * km) / 100_000 - 0.6 * wear;
  return offer(model).price * Math.max(0.22, share);
}

const round = (v: number, step = 50): number => Math.round(v / step) * step;

function listing(seed: number, lot: number, day: number): Listing {
  const { models, tired } = LOTS[lot];
  const life = 8 + (lot * 5) % 7;
  const shifted = day + ((mix(seed, lot) >>> 3) % life);
  const turn = Math.floor(shifted / life);
  const r = random(mix(seed, lot, turn, 77));
  const model = models[Math.floor(r() * models.length)];
  const spec = carById(model);
  const newest = Math.max(spec.year, YEAR - 1);
  const year = Math.min(newest, spec.year + Math.floor(r() * (newest - spec.year + 1)));
  const age = YEAR - year;
  const km = round(tired ? 88_000 + r() * 55_000 : 6_000 + age * (9_000 + r() * 16_000) + r() * 12_000, 1000);
  const wear = Math.round(Math.min(0.12, 0.01 + (km / 1_300_000) * (0.7 + r() * 0.6)) * 1000) / 1000;
  const fitted: Fitted = {};
  let extras = 0;
  if (r() < 0.3) {
    const slot = (['exhaust', 'tires', 'suspension', 'engine', 'weight'] as Slot[])[Math.floor(r() * 5)];
    fitted[slot] = 1;
    extras = partPrice(model, slot, 1) * 0.5;
  }
  const paints = paintsOf(spec);
  const paint = paints[Math.floor(r() * paints.length)].color;
  let price = round(usedValue(model, year, km, wear) * (0.94 + r() * 0.14) + extras);
  if (lot < 2) price = Math.min(price, BEGINNER_PRICE);
  return { id: `${lot}.${turn}`, model, paint, year, km, wear, price, fitted, days: life - (shifted % life) };
}

/** Everything for sale today, cheapest first. Depends only on the seed and the day, so nothing has to be saved. */
export function market(state: Pick<CareerState, 'seed' | 'day' | 'taken'>): Listing[] {
  return LOTS.map((_, lot) => listing(state.seed, lot, state.day))
    .filter((l) => !state.taken.includes(l.id))
    .sort((a, b) => a.price - b.price);
}

/** What the market pays for the player's car: a dealer's cut below its value, and a third for the parts. */
export function sellPrice(car: OwnedCar): number {
  let parts = 0;
  for (const slot of SLOTS) for (const stage of car.parts[slot] ?? []) parts += partPrice(car.model, slot, stage);
  return round(usedValue(car.model, car.year, car.km, car.wear) * 0.75 + parts * 0.3, 10);
}

/** New cars of one maker, cheapest first. */
export const newCars = (maker: string): typeof CARS =>
  CARS.filter((c) => c.maker === maker).sort((a, b) => offer(a.id).price - offer(b.id).price);
