import { SpeedPlan } from '../ai/plan';
import { createRivals } from '../ai/rivals';
import { lerp } from '../core/math';
import { CARS, carById } from '../data/cars';
import { HOME_TRACK, TRACKS } from '../data/tracks';
import type { RaceRules } from '../game/race';
import type { Entry } from '../game/session';
import { WHO, type Who } from '../ghost/who';
import { gravelKit } from '../sim/gravel';
import type { CarSpec } from '../sim/spec';
import type { RacingLine } from '../track/line';
import { paintsOf } from './catalog';
import { tune, type Fitted } from './tune';

/** The quick race: any car, no money, straight to the grid. Everything the player chooses for it, the car itself apart. */
export interface QuickSetup {
  track: string;
  /** False: free drive, alone on the road. */
  race: boolean;
  /** Index into LEVELS. */
  level: number;
  rivals: number;
  laps: number;
  /** Who drives along in a free drive. */
  ghost: Who;
  /** Chosen colour per car. */
  paints: Record<string, string>;
}

/**
 * Easy, normal, hard. `difficulty` is the drivers', `slower` how much slower than the player's their cars may be, share of a lap.
 * Hard is set so that a clean run at the autopilot's pace in the same car beats all of them on both tracks.
 */
export const LEVELS: readonly { difficulty: number; slower: number }[] = [
  { difficulty: 0, slower: 0.03 },
  { difficulty: 0.2, slower: 0.02 },
  { difficulty: 0.4, slower: 0.01 },
];
export const MAX_RIVALS = 5;
export const LAPS: readonly number[] = [1, 2, 3, 5, 10];

/** Reads the last choice back; whatever does not make sense becomes the default. */
export function readSetup(raw: unknown): QuickSetup {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof QuickSetup, unknown>>;
  const paints: Record<string, string> = {};
  if (typeof r.paints === 'object' && r.paints !== null)
    for (const [id, paint] of Object.entries(r.paints)) {
      const car = CARS.find((c) => c.id === id);
      if (car && paintsOf(car).some((p) => p.color === paint)) paints[id] = paint as string;
    }
  return {
    track: TRACKS.some((t) => t.id === r.track) ? (r.track as string) : HOME_TRACK,
    race: r.race !== false,
    // Whoever opens it for the first time starts on easy: a first race lost by a mile is the last one.
    level: LEVELS[r.level as number] ? (r.level as number) : 0,
    rivals: Number.isInteger(r.rivals) ? Math.min(MAX_RIVALS, Math.max(1, r.rivals as number)) : MAX_RIVALS,
    laps: LAPS.includes(r.laps as number) ? (r.laps as number) : 2,
    // A rival from the table is there for one visit: the table may look different tomorrow.
    ghost: WHO.includes(r.ghost as Who) && r.ghost !== 'rival' ? (r.ghost as Who) : 'mine',
    paints,
  };
}

/** What a rival's garage may do to a car, from nothing to everything. */
const KITS: readonly Fitted[] = [
  {},
  { exhaust: 1, tires: 1 },
  { engine: 1, tires: 1, suspension: 1 },
  { engine: 2, exhaust: 2, tires: 2, suspension: 1 },
  { engine: 3, tires: 2, weight: 2, suspension: 2 },
  { engine: 3, turbo: 1, tires: 3, weight: 2, suspension: 2 },
  { engine: 3, turbo: 2, exhaust: 3, tires: 3, weight: 3, suspension: 2, gearbox: 2, brakes: 2, aero: 2 },
];
/** Models a field is drawn from: at most five, and only the first three may be further off than this share of a lap. */
const MODELS = 5, ALWAYS = 3, CLOSE = 0.015;
/** A car that is too quick gets a restrictor: at least this much of its torque is left. */
const RESTRICTED = 0.4;
/** Dirt is won in the corners, where a restrictor does nothing: there the tyres get harder with it, down to this share of their grip. */
const HARD = 0.8;
/** What a car held back to nothing would lose in the choice of the field, share of a lap. */
const HELD = 0.02;

const restrict = (spec: CarSpec, share: number, dirt: boolean): CarSpec => {
  const { engine, tires } = spec;
  const out: CarSpec = { ...spec, engine: { ...engine, torque: engine.torque.map(([rpm, nm]) => [rpm, nm * share]) } };
  if (!dirt) return out;
  const k = lerp(HARD, 1, (share - RESTRICTED) / (1 - RESTRICTED));
  return { ...out, tires: { front: { ...tires.front, mu: tires.front.mu * k }, rear: { ...tires.rear, mu: tires.rear.mu * k } } };
};

/**
 * Cars that lap like the player's, the best matches first: every model with the parts, or the restrictor, that bring
 * it closest to the wanted pace. A Rook gets tuned coupes to race, a Nori the slower half of the garage held back.
 * With a gravel kit on the player's car they all have one, without it nobody has. All of it is settled before the start: during a race nobody's car changes.
 */
export function matching(line: RacingLine, car: CarSpec, slower = 0): CarSpec[] {
  const lap = (spec: CarSpec): number => new SpeedPlan(line, spec).lapTime;
  const aim = lap(car) * (1 + slower);
  const dirt = line.track.data.road === 'gravel';
  const build = (id: string, fitted?: Fitted): CarSpec => (car.kit ? gravelKit(tune(carById(id), fitted)) : tune(carById(id), fitted));
  return CARS.map((base) => {
    let spec = build(base.id);
    let off = lap(spec) - aim, held = 0;
    if (off < 0) {
      let low = RESTRICTED, high = 1;
      for (let i = 0; i < 5; i++) {
        const mid = (low + high) / 2;
        if (lap(restrict(spec, mid, dirt)) > aim) low = mid;
        else high = mid;
      }
      spec = restrict(spec, high, dirt);
      // On dirt anything can be held back to any pace: cars that need little of it come first, so no Rook lines up with a Nori.
      if (dirt) held = (1 - high) * aim * HELD;
      off = lap(spec) - aim;
    } else {
      // Every kit is quicker than the one before it, so the search stops where the match gets worse again.
      for (const kit of KITS.slice(1)) {
        const next = build(base.id, kit), by = lap(next) - aim;
        if (Math.abs(by) > Math.abs(off)) break;
        [spec, off] = [next, by];
      }
    }
    return { spec: { ...spec, id: `${base.id}~q` }, off: Math.abs(off), held };
  })
    .sort((a, b) => a.off + a.held - b.off - b.held)
    .filter((c, i) => i < MODELS && (i < ALWAYS || c.off < aim * CLOSE))
    .map((c) => c.spec);
}

/** Rivals and rules for `app.start`. The same seed gives the same grid. */
export function quickGrid(car: CarSpec, setup: Pick<QuickSetup, 'level' | 'rivals' | 'laps'>, line: RacingLine, seed: number): { rivals: Entry[]; rules: RaceRules } {
  const { difficulty, slower } = LEVELS[setup.level];
  const rivals = createRivals({ line, player: car, pool: matching(line, car, slower), count: setup.rivals, difficulty, seed, paints: (spec) => paintsOf(spec).map((p) => p.color) });
  return { rivals, rules: { laps: setup.laps, countdown: 3 } };
}
