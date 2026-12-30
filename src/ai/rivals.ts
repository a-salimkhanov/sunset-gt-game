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
}

/** A computer opponent: an entry whose driver has a name and a temper. */
export interface Rival extends Entry {
  name: string;
  driver: Autopilot;
}

/** Invented people. */
const NAMES = [
  'Тим Оркель', 'Рия Солан', 'Марек Дубрен', 'Юна Хольцер', 'Каспер Линдаль', 'Нико Фальвер', 'Сайо Миренн', 'Данте Корвелл',
  'Агнес Торнби', 'Ясон Велиди', 'Милош Граник', 'Фрея Аскольм', 'Рауль Сендеро', 'Инга Вестрин', 'Тео Маршан', 'Кейдзи Арамото',
  'Лив Эстергор', 'Бруно Таласси', 'Эмиль Ростек', 'Норико Хаясэ', 'Отто Брейдер', 'Стелла Вирен', 'Павел Зорич', 'Морис Дельгар',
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

/**
 * Opponents for one race, first grid slot first. Cars are drawn from the pool with a strong preference for
 * those that lap like the player's car; what difference is left the drivers' skill evens out a little.
 */
export function createRivals({ line, player, pool, count, difficulty, seed }: RivalOptions): Rival[] {
  const rng = makeRng(Math.imul(seed + 1, 0x9e3779b1));
  const lap = (spec: CarSpec): number => new SpeedPlan(line, spec).lapTime;
  const mine = lap(player);
  // An event nobody's car fits still gets its field.
  const cars = (pool.length ? pool : [player]).map((spec) => ({ spec, off: lap(spec) - mine, taken: 0 }));
  const closest = Math.min(...cars.map((c) => Math.abs(c.off)));

  const colours = PAINTS.filter((p) => p !== player.paint);
  const names: string[] = [], paints: string[] = [], tempers: Character[] = [];
  const field = Array.from({ length: count }, (_, i) => {
    const weights = cars.map((c) => Math.exp(-(((Math.abs(c.off) - closest) / 4) ** 2)) * 0.4 ** c.taken);
    let at = rng() * weights.reduce((a, b) => a + b, 0);
    const pick = Math.max(0, weights.findIndex((w) => (at -= w) <= 0));
    const { spec, off } = cars[pick];
    const plain = cars[pick].taken++ === 0 && spec.id !== player.id;
    const temper = draw(tempers, TEMPERS, rng);
    const level = lerp(0.74, 0.96, clamp(difficulty, 0, 1));
    const skill = clamp(level + (rng() - 0.6) * 0.05 + clamp((off / mine) * 0.6, -0.04, 0.04), 0.68, 0.98);
    const who: Character = { ...temper, errors: temper.errors * (1.35 - difficulty), reaction: temper.reaction * (1.4 - 0.8 * difficulty) };
    return {
      spec, name: draw(names, NAMES, rng), paint: plain ? spec.paint : draw(paints, colours, rng),
      driver: new Autopilot(line, spec, skill, who, Math.imul(seed + 7, 2654435761) + i),
      form: new SpeedPlan(line, spec, skill).lapTime + (rng() - 0.5) * 6,
    };
  });
  // The quicker ones tend to start further up, but never in strict order: somebody always has to pass somebody.
  return field.sort((a, b) => a.form - b.form).map(({ form: _, ...entry }, grid) => ({ ...entry, grid }));
}
