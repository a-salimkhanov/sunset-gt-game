import { createRivals } from '../ai/rivals';
import { carById } from '../data/cars';
import type { RaceRules } from '../game/race';
import type { Entry } from '../game/session';
import type { CarSpec, DriveLayout } from '../sim/spec';
import type { RacingLine } from '../track/line';
import { offer, paintsOf, type Maker } from './catalog';
import { dressed, horsepower, tune, type Fitted } from './tune';

/** What a car needs to enter a series. Missing fields do not matter. */
export interface Limits {
  layout?: DriveLayout;
  model?: string;
  maker?: Maker;
  maxHp?: number;
  minHp?: number;
  minMass?: number;
  turbo?: boolean;
}

export type LimitKey = keyof Limits;

export interface Round {
  id: string;
  laps: number;
  rivals: number;
  /** 0 a Sunday driver, 1 the best the AI can do. */
  difficulty: number;
  /** Credits for the first place; the rest get a share of it. */
  prize: number;
  /** Where it is driven. Missing: the home track. */
  track?: string;
}

export interface Series {
  id: string;
  /** Licence that opens it: 0 none, 1 B, 2 A, 3 S. */
  licence: number;
  limits: Limits;
  /** Cars the rivals come in. */
  field: { model: string; fitted?: Fitted }[];
  rounds: Round[];
  /** Paid once, when every round has been won. */
  bonus: number;
  /** A car that comes with the bonus, in a colour nobody sells. */
  prizeCar?: { model: string; paint: string };
}

const rounds = (id: string, ...list: [laps: number, rivals: number, difficulty: number, prize: number][]): Round[] =>
  list.map(([laps, rivals, difficulty, prize], i) => ({ id: `${id}.${i + 1}`, laps, rivals, difficulty, prize }));

/** The same rounds somewhere else than on the home track. */
const at = (track: string, list: Round[]): Round[] => list.map((r) => ({ ...r, track }));

export const SERIES: readonly Series[] = [
  {
    id: 'sunday', licence: 0, limits: { maxHp: 125 },
    field: [{ model: 'nori' }, { model: 'nori', fitted: { exhaust: 1 } }, { model: 'nori', fitted: { tires: 1 } }, { model: 'piko' }],
    rounds: rounds('sunday', [2, 3, 0, 1600], [2, 4, 0.08, 1900], [3, 5, 0.3, 2700]), bonus: 2500,
  },
  {
    id: 'small', licence: 0, limits: { model: 'nori', maxHp: 90 },
    field: [{ model: 'nori' }, { model: 'nori', fitted: { engine: 1, tires: 1 } }, { model: 'nori', fitted: { engine: 1, weight: 1 } }, { model: 'nori', fitted: { engine: 2, tires: 1 } }],
    rounds: rounds('small', [2, 4, 0.3, 2000], [3, 5, 0.5, 2900]), bonus: 3000,
  },
  {
    id: 'front', licence: 1, limits: { layout: 'FWD', maxHp: 170 },
    field: [{ model: 'piko' }, { model: 'piko', fitted: { engine: 1 } }, { model: 'nori', fitted: { engine: 3, tires: 2, weight: 2 } }, { model: 'piko', fitted: { exhaust: 2, tires: 1 } }, { model: 'piko', fitted: { engine: 2, suspension: 1 } }],
    rounds: rounds('front', [2, 4, 0.25, 2800], [3, 5, 0.45, 3800], [3, 5, 0.65, 4600]), bonus: 4000,
  },
  {
    id: 'club', licence: 1, limits: { maxHp: 150 },
    field: [{ model: 'piko', fitted: { engine: 1, tires: 1 } }, { model: 'tarn' }, { model: 'tarn', fitted: { suspension: 1, tires: 1 } }, { model: 'piko', fitted: { engine: 2, weight: 1 } }, { model: 'tarn', fitted: { exhaust: 2 } }],
    rounds: rounds('club', [2, 5, 0.4, 3000], [3, 5, 0.6, 4200], [4, 5, 0.75, 5600]), bonus: 5000,
    prizeCar: { model: 'tarn', paint: '#d9831f' },
  },
  {
    id: 'rear', licence: 1, limits: { layout: 'RWD', maxHp: 280 },
    field: [{ model: 'tarn', fitted: { turbo: 1, tires: 2 } }, { model: 'vela' }, { model: 'tarn', fitted: { engine: 3, tires: 2, weight: 1 } }, { model: 'vela', fitted: { exhaust: 1 } }, { model: 'vela', fitted: { tires: 1 } }],
    rounds: rounds('rear', [2, 5, 0.35, 4600], [3, 5, 0.55, 6400], [4, 5, 0.7, 8200]), bonus: 8000,
  },
  {
    id: 'lights', licence: 1, limits: { maxHp: 200 },
    field: [{ model: 'piko', fitted: { engine: 2, exhaust: 2, tires: 2 } }, { model: 'tarn', fitted: { engine: 2, tires: 1 } }, { model: 'nori', fitted: { engine: 3, turbo: 1, tires: 2, weight: 1 } }, { model: 'piko', fitted: { engine: 3, tires: 1, weight: 1 } }, { model: 'tarn', fitted: { engine: 3, tires: 2 } }],
    rounds: at('neon-bay', rounds('lights', [2, 4, 0.35, 5000], [3, 5, 0.5, 7000], [4, 5, 0.7, 9500])), bonus: 15000,
  },
  {
    id: 'leaves', licence: 1, limits: { maxHp: 210 },
    // Parts do little on gravel, so against a Tarn a Piko stays a Piko: there are enough other cars for it to race with.
    field: [{ model: 'piko' }, { model: 'nori', fitted: { engine: 3, turbo: 1, weight: 1 } }, { model: 'piko', fitted: { engine: 2, exhaust: 1 } }, { model: 'piko', fitted: { engine: 3, turbo: 1 } }, { model: 'tarn' }, { model: 'piko', fitted: { weight: 2 } }, { model: 'nori', fitted: { engine: 3, turbo: 2, weight: 3 } }],
    rounds: at('birch-hollow', rounds('leaves', [2, 4, 0.2, 3400], [2, 5, 0.3, 4000], [3, 5, 0.35, 5900])), bonus: 6500,
  },
  {
    id: 'turbo', licence: 2, limits: { turbo: true, maxHp: 380 },
    field: [{ model: 'fjell' }, { model: 'piko', fitted: { engine: 2, turbo: 2, tires: 3, weight: 2 } }, { model: 'vela', fitted: { turbo: 1 } }, { model: 'tarn', fitted: { engine: 2, turbo: 2, tires: 2 } }, { model: 'fjell', fitted: { exhaust: 2, tires: 1 } }],
    rounds: rounds('turbo', [2, 5, 0.4, 5600], [3, 5, 0.6, 7800], [4, 5, 0.75, 10000]), bonus: 10000,
  },
  {
    id: 'awd', licence: 2, limits: { layout: 'AWD' },
    field: [{ model: 'fjell' }, { model: 'fjell', fitted: { exhaust: 1 } }, { model: 'fjell', fitted: { tires: 1 } }, { model: 'fjell', fitted: { engine: 1, suspension: 1 } }, { model: 'fjell', fitted: { engine: 2, tires: 1 } }],
    rounds: rounds('awd', [3, 5, 0.5, 8200], [4, 5, 0.75, 11000]), bonus: 10000,
    prizeCar: { model: 'fjell', paint: '#e8a21a' },
  },
  {
    id: 'class300', licence: 2, limits: { maxHp: 320 },
    field: [{ model: 'vela', fitted: { engine: 2, tires: 2 } }, { model: 'corvo' }, { model: 'fjell', fitted: { exhaust: 2, tires: 1 } }, { model: 'corvo', fitted: { tires: 1 } }, { model: 'vela', fitted: { engine: 2, weight: 2, tires: 2 } }],
    rounds: rounds('class300', [2, 5, 0.5, 7000], [3, 5, 0.7, 9800], [5, 5, 0.85, 15500]), bonus: 12000,
  },
  {
    id: 'big', licence: 2, limits: { minMass: 1350, minHp: 270 },
    field: [{ model: 'ostra' }, { model: 'fjell', fitted: { engine: 1, tires: 1 } }, { model: 'ostra', fitted: { exhaust: 1, tires: 1 } }, { model: 'ostra', fitted: { engine: 1, suspension: 1, tires: 1 } }, { model: 'fjell', fitted: { turbo: 1, tires: 2 } }],
    rounds: rounds('big', [3, 5, 0.5, 10500], [4, 5, 0.7, 14500], [5, 5, 0.85, 19000]), bonus: 16000,
  },
  {
    id: 'midnight', licence: 2, limits: { minHp: 240, maxHp: 400 },
    field: [{ model: 'vela', fitted: { engine: 2, turbo: 1, tires: 1 } }, { model: 'fjell', fitted: { engine: 1, tires: 2 } }, { model: 'corvo', fitted: { engine: 1, tires: 1 } }, { model: 'ostra', fitted: { tires: 1, weight: 1 } }, { model: 'corvo', fitted: { exhaust: 2, tires: 2 } }],
    rounds: at('neon-bay', rounds('midnight', [2, 5, 0.5, 10500], [3, 5, 0.7, 16000], [5, 5, 0.85, 25000])), bonus: 26000,
    prizeCar: { model: 'vela', paint: '#d8327c' },
  },
  {
    id: 'timber', licence: 2, limits: { minHp: 240, maxHp: 400 },
    field: [{ model: 'fjell' }, { model: 'vela', fitted: { engine: 1 } }, { model: 'corvo' }, { model: 'fjell', fitted: { engine: 2, suspension: 1 } }, { model: 'ostra', fitted: { diff: 1 } }],
    rounds: at('birch-hollow', rounds('timber', [2, 5, 0.25, 6300], [3, 5, 0.35, 9800], [4, 5, 0.45, 13900])), bonus: 11000,
    prizeCar: { model: 'fjell', paint: '#e9edf2' },
  },
  {
    id: 'open', licence: 3, limits: {},
    field: [{ model: 'corvo', fitted: { engine: 3, tires: 3, weight: 2 } }, { model: 'ostra', fitted: { engine: 3, tires: 3, weight: 3 } }, { model: 'fjell', fitted: { engine: 3, turbo: 1, tires: 3 } }, { model: 'corvo', fitted: { turbo: 2, tires: 3, aero: 2 } }, { model: 'vela', fitted: { engine: 3, turbo: 2, tires: 3, weight: 3 } }],
    rounds: rounds('open', [3, 5, 0.6, 15000], [4, 5, 0.8, 21000], [5, 5, 0.95, 27000]), bonus: 30000,
  },
  {
    id: 'grand', licence: 3, limits: { minHp: 400 },
    field: [{ model: 'rook' }, { model: 'corvo', fitted: { engine: 3, turbo: 2, tires: 3, weight: 3 } }, { model: 'ostra', fitted: { engine: 3, turbo: 2, tires: 3, weight: 3 } }, { model: 'fjell', fitted: { engine: 3, turbo: 2, tires: 3, weight: 3 } }, { model: 'rook', fitted: { tires: 1 } }],
    rounds: rounds('grand', [5, 5, 0.8, 34000], [5, 5, 1, 42000]), bonus: 60000,
  },
];

/** Share of the first prize by finishing place. */
const SHARES = [1, 0.55, 0.35, 0.22, 0.14, 0.1];
/** A round that has been won before pays half: the way forward is another race, not the same one again. */
export const REPEAT_SHARE = 0.5;
export const prizeFor = (round: Round, place: number, won = false): number =>
  Math.round((round.prize * (SHARES[place - 1] ?? 0) * (won ? REPEAT_SHARE : 1)) / 10) * 10;

export const seriesOf = (roundId: string): Series | undefined => SERIES.find((s) => s.rounds.some((r) => r.id === roundId));

/** The limits this car breaks. Empty means it may race. `spec` is the tuned car, `turbo` whether it has one. */
export function broken(limits: Limits, spec: CarSpec, model: string, turbo: boolean): LimitKey[] {
  const hp = Math.round(horsepower(spec));
  const out: LimitKey[] = [];
  if (limits.layout && spec.layout !== limits.layout) out.push('layout');
  if (limits.model && model !== limits.model) out.push('model');
  if (limits.maker && spec.maker !== limits.maker) out.push('maker');
  if (limits.maxHp !== undefined && hp > limits.maxHp) out.push('maxHp');
  if (limits.minHp !== undefined && hp < limits.minHp) out.push('minHp');
  if (limits.minMass !== undefined && spec.mass < limits.minMass) out.push('minMass');
  if (limits.turbo && !turbo) out.push('turbo');
  return out;
}

export const hasTurbo = (model: string, fitted: Fitted): boolean => !!offer(model).turbo || (fitted.turbo ?? 0) > 0;

/** The cars of a series as specs. Ids differ from the player's cars, so records never mix. */
export const fieldOf = (series: Series): CarSpec[] => series.field.map(({ model, fitted }, i) => ({ ...tune(carById(model), fitted), id: `${model}~r${i}` }));

/** Rivals and rules for `app.start`. The same seed gives the same grid. On dirt every rival comes with a gravel kit. */
export function gridOf(series: Series, round: Round, player: CarSpec, line: RacingLine, seed: number): { rivals: Entry[]; rules: RaceRules } {
  const pool = fieldOf(series).map((c) => dressed(c, line.track.data));
  const rivals = createRivals({ line, player, pool, count: round.rivals, difficulty: round.difficulty, seed, paints: (spec) => paintsOf(spec).map((p) => p.color) });
  return { rivals, rules: { laps: round.laps, countdown: 3 } };
}
