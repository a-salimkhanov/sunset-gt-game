import type { Entry } from '../game/session';
import type { CarSpec } from '../sim/spec';
import type { RacingLine } from '../track/line';
import { Autopilot } from './autopilot';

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

/** Opponents for one race, first grid slot first. For now they just follow the line and ignore each other. */
export function createRivals({ line, pool, count, difficulty, seed }: RivalOptions): Entry[] {
  return Array.from({ length: count }, (_, i) => {
    const spec = pool[(seed + i) % pool.length];
    return { spec, driver: new Autopilot(line, spec, 0.7 + 0.2 * difficulty - 0.015 * i), grid: i };
  });
}
