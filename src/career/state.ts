import { CARS } from '../data/cars';
import { medalFor } from './licences';
import { SLIDERS, SLOTS, stagesOf, type Fitted, type Setup, type Slot } from './tune';

/** Raise it when the shape changes, and convert the old shape in `restore`. */
export const SAVE_VERSION = 1;
export const START_CREDITS = 10_000;

export interface OwnedCar {
  uid: string;
  /** Id in CARS. */
  model: string;
  paint: string;
  /** Year on the papers. */
  year: number;
  km: number;
  /** Share of power lost to age, 0..0.12. An overhaul brings it back to 0. */
  wear: number;
  bought: { day: number; price: number };
  races: number;
  wins: number;
  /** Bought stages per part group, and the stage on the car now. */
  parts: Partial<Record<Slot, number[]>>;
  fitted: Fitted;
  setup: Setup;
}

export interface RoundResult {
  /** Best finishing place. */
  best: number;
  runs: number;
}

export interface TestResult {
  time: number;
  /** 0 finished too slowly, 1 bronze, 2 silver, 3 gold. */
  medal: number;
}

export interface CareerState {
  version: number;
  /** Decides what the used-car market offers. */
  seed: number;
  day: number;
  credits: number;
  cars: OwnedCar[];
  /** The car the player drives. */
  current: string | null;
  nextCar: number;
  /** The car everything started with, even after it is sold. */
  firstCar: string | null;
  /** Used cars that are gone from the market because the player bought them. */
  taken: string[];
  rounds: Record<string, RoundResult>;
  /** Series whose bonus has been paid. */
  bonuses: string[];
  tests: Record<string, TestResult>;
  stats: { races: number; wins: number; earned: number; spent: number };
}

export function newCareer(seed: number): CareerState {
  return {
    version: SAVE_VERSION,
    seed: seed >>> 0,
    day: 1,
    credits: START_CREDITS,
    cars: [],
    current: null,
    nextCar: 1,
    firstCar: null,
    taken: [],
    rounds: {},
    bonuses: [],
    tests: {},
    stats: { races: 0, wins: 0, earned: 0, spent: 0 },
  };
}

// ------------------------------------------------------------------ reading a save

type Bag = Record<string, unknown>;
const isBag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const int = (v: unknown, min: number, max: number, fallback: number): number => Math.round(num(v, min, max, fallback));
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function readCar(v: unknown): OwnedCar | null {
  if (!isBag(v) || typeof v.uid !== 'string' || !v.uid) return null;
  const spec = CARS.find((c) => c.id === v.model);
  if (!spec) return null;
  const parts: OwnedCar['parts'] = {};
  const fitted: Fitted = {};
  const setup: Setup = {};
  const rawParts = isBag(v.parts) ? v.parts : {}, rawFitted = isBag(v.fitted) ? v.fitted : {}, rawSetup = isBag(v.setup) ? v.setup : {};
  for (const slot of SLOTS) {
    const list = Array.isArray(rawParts[slot]) ? (rawParts[slot] as unknown[]) : [];
    const owned = [...new Set(list.filter((x): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= stagesOf(slot)))].sort((a, b) => a - b);
    if (owned.length) parts[slot] = owned;
    // Only a part that was bought can be on the car.
    if (owned.includes(rawFitted[slot] as number)) fitted[slot] = rawFitted[slot] as number;
  }
  for (const s of SLIDERS) if (typeof rawSetup[s.key] === 'number') setup[s.key] = num(rawSetup[s.key], s.min, s.max, s.neutral);
  const bought = isBag(v.bought) ? v.bought : {};
  return {
    uid: v.uid,
    model: spec.id,
    paint: typeof v.paint === 'string' && /^#[0-9a-f]{6}$/i.test(v.paint) ? v.paint : spec.paint,
    year: int(v.year, 1980, 2010, spec.year),
    km: num(v.km, 0, 2_000_000, 0),
    wear: num(v.wear, 0, 0.12, 0),
    bought: { day: int(bought.day, 1, 1e6, 1), price: int(bought.price, 0, 1e9, 0) },
    races: int(v.races, 0, 1e6, 0),
    wins: int(v.wins, 0, 1e6, 0),
    parts, fitted, setup,
  };
}

/**
 * Turns whatever was found in storage into a career that is safe to play, or null when there
 * is nothing worth keeping. A damaged entry costs that entry, not the whole save.
 */
export function restore(raw: unknown): CareerState | null {
  if (!isBag(raw) || !Number.isInteger(raw.version) || (raw.version as number) < 1 || (raw.version as number) > SAVE_VERSION) return null;
  if (typeof raw.credits !== 'number' || !Number.isFinite(raw.credits) || !Array.isArray(raw.cars)) return null;
  const state = newCareer(int(raw.seed, 0, 2 ** 32 - 1, 1));
  state.day = int(raw.day, 1, 1e6, 1);
  state.credits = int(raw.credits, 0, 1e9, START_CREDITS);
  const seen = new Set<string>();
  for (const c of raw.cars) {
    const car = readCar(c);
    if (car && !seen.has(car.uid)) {
      seen.add(car.uid);
      state.cars.push(car);
    }
  }
  state.current = state.cars.some((c) => c.uid === raw.current) ? (raw.current as string) : (state.cars[0]?.uid ?? null);
  const used = state.cars.map((c) => Number(c.uid.replace(/\D/g, ''))).filter(Number.isFinite);
  state.nextCar = Math.max(int(raw.nextCar, 1, 1e9, 1), ...used.map((n) => n + 1));
  state.firstCar = typeof raw.firstCar === 'string' ? raw.firstCar : null;
  state.taken = strings(raw.taken);
  state.bonuses = strings(raw.bonuses);
  if (isBag(raw.rounds))
    for (const [id, r] of Object.entries(raw.rounds)) if (isBag(r)) state.rounds[id] = { best: int(r.best, 1, 99, 99), runs: int(r.runs, 0, 1e6, 0) };
  if (isBag(raw.tests))
    for (const [id, t] of Object.entries(raw.tests))
      if (isBag(t) && typeof t.time === 'number' && t.time > 0) state.tests[id] = { time: t.time, medal: Math.max(int(t.medal, 0, 3, 0), medalFor(id, t.time)) };
  if (isBag(raw.stats)) {
    const s = raw.stats;
    state.stats = { races: int(s.races, 0, 1e6, 0), wins: int(s.wins, 0, 1e6, 0), earned: int(s.earned, 0, 1e12, 0), spent: int(s.spent, 0, 1e12, 0) };
  }
  return state;
}
