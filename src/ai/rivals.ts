import { colourDistance } from '../core/colour';
import { clamp, lerp, makeRng } from '../core/math';
import type { Entry } from '../game/session';
import type { CarSpec } from '../sim/spec';
import type { RacingLine } from '../track/line';
import { Autopilot } from './autopilot';
import type { Character } from './character';
import { SpeedPlan } from './plan';

export interface RivalOptions {
  line: RacingLine;
  /** The player's car, so the field can be matched to it. */
  player: CarSpec;
  /** Cars the event allows. */
  pool: readonly CarSpec[];
  count: number;
  /** 0 is a Sunday driver, 1 the best the AI can do. */
  difficulty: number;
  /** Same seed, same field. */
  seed: number;
  /** Factory colours of a car. Left out: a mixed bag that suits any car. */
  paints?: (spec: CarSpec) => readonly string[];
}

/** A computer opponent: an entry whose driver has a name and a temper. */
export interface Rival extends Entry {
  name: string;
  driver: Autopilot;
}

/** Invented people. In a race of the game `T.drivers` gives them names in the letters of the language. */
export const NAMES: readonly string[] = [
  'Tim Orkel', 'Ria Solan', 'Marek Dubren', 'Yuna Holzer', 'Kasper Lindal', 'Niko Falver', 'Sayo Mirenn', 'Dante Corvell',
  'Agnes Thornby', 'Jason Velidi', 'Milosh Granik', 'Freya Askholm', 'Raul Sendero', 'Inga Vestrin', 'Theo Marchand', 'Keiji Aramoto',
  'Liv Estergor', 'Bruno Talassi', 'Emil Rostek', 'Noriko Hayase', 'Otto Breider', 'Stella Viren', 'Pavel Zorich', 'Maurice Delgar',
];

const PAINTS = ['#e8e6df', '#8d949b', '#1d3f73', '#7a1626', '#d96a1d', '#1f6d63', '#4b2f6b', '#17181b', '#c9b46a', '#5b7f3a', '#2f8fc4', '#b8b9bd'];

/** Tempers. Every field gets a mix of them. */
const TEMPERS: readonly Character[] = [
  // The steady one: predictable and hard to rattle.
  { aggression: 0.4, errors: 0.12, room: 0.3, reaction: 0.22, waver: 0.003 },
  // The hothead: fills every gap, pays for it.
  { aggression: 1, errors: 0.8, room: 0.1, reaction: 0.08, waver: 0.01 },
  // The veteran: picks his moment.
  { aggression: 0.7, errors: 0.06, room: 0.22, reaction: 0.16, waver: 0.004 },
  // The rookie: careful with others, not with the car.
  { aggression: 0.2, errors: 1, room: 0.45, reaction: 0.4, waver: 0.014 },
  // The sprinter: off the line like a shot, pace comes and goes.
  { aggression: 0.85, errors: 0.4, room: 0.16, reaction: 0.03, waver: 0.016 },
  // The gentleman: quick, but leaves the door open.
  { aggression: 0.3, errors: 0.2, room: 0.5, reaction: 0.25, waver: 0.006 },
];

/** Takes one item out of the list; an empty one is filled up from `all` first. */
function draw<T>(list: T[], all: readonly T[], rng: () => number): T {
  if (!list.length) list.push(...all);
  return list.splice(Math.floor(rng() * list.length), 1)[0];
}

/** Colours at least this far apart are told from each other at a glance. */
const CLEAR = 0.2;

/** A colour nobody in the field has yet: from the factory if it has one left, else from the mixed bag. */
function choosePaint(factory: readonly string[], used: readonly string[], rng: () => number): string {
  const alone = (p: string): number => Math.min(1, ...used.map((u) => colourDistance(p, u)));
  const left = factory.filter((p) => alone(p) >= CLEAR);
  if (left.length) return left[Math.floor(rng() * left.length)];
  return [...factory, ...PAINTS].reduce((a, b) => (alone(b) > alone(a) ? b : a));
}

/**
 * Opponents for one race, first grid slot first. Cars are drawn from the pool with a strong preference for
 * those that lap like the player's car; what difference is left the drivers' skill evens out a little.
 */
export function createRivals({ line, player, pool, count, difficulty, seed, paints = (spec) => [spec.paint, ...PAINTS] }: RivalOptions): Rival[] {
  const rng = makeRng(Math.imul(seed + 1, 0x9e3779b1));
  const lap = (spec: CarSpec): number => new SpeedPlan(line, spec).lapTime;
  const mine = lap(player);
  // An event nobody's car fits still gets its field.
  const cars = (pool.length ? pool : [player]).map((spec) => ({ spec, off: lap(spec) - mine, taken: 0 }));
  const closest = Math.min(...cars.map((c) => Math.abs(c.off)));

  const names: string[] = [], tempers: Character[] = [];
  const used = [player.paint];
  const field = Array.from({ length: count }, (_, i) => {
    const weights = cars.map((c) => Math.exp(-(((Math.abs(c.off) - closest) / 4) ** 2)) * 0.4 ** c.taken);
    let at = rng() * weights.reduce((a, b) => a + b, 0);
    const pick = Math.max(0, weights.findIndex((w) => (at -= w) <= 0));
    const { spec, off } = cars[pick];
    cars[pick].taken++;
    const temper = draw(tempers, TEMPERS, rng);
    // The very first races are for somebody who has never driven here.
    const level = lerp(0.74, 0.96, clamp(difficulty, 0, 1)) - 0.06 * clamp(1 - difficulty * 5, 0, 1);
    // Beginners differ more from each other than masters do: somebody in an easy race can always be caught.
    const spread = lerp(0.11, 0.05, clamp(difficulty * 2, 0, 1));
    const skill = clamp(level + (rng() - 0.6) * spread + clamp((off / mine) * 0.6, -0.04, 0.04), 0.62, 0.98);
    const who: Character = { ...temper, errors: temper.errors * (1.35 - difficulty), reaction: temper.reaction * (1.4 - 0.8 * difficulty) };
    const paint = choosePaint(paints(spec), used, rng);
    used.push(paint);
    return {
      spec, name: draw(names, NAMES, rng), paint,
      driver: new Autopilot(line, spec, skill, who, Math.imul(seed + 7, 2654435761) + i),
      form: new SpeedPlan(line, spec, skill).lapTime + (rng() - 0.5) * 6,
    };
  });
  // The quicker ones tend to start further up, but never in strict order: somebody always has to pass somebody.
  return field.sort((a, b) => a.form - b.form).map(({ form: _, ...entry }, grid) => ({ ...entry, grid }));
}
