import { expect, it } from 'vitest';
import { quickGrid } from '../../src/career/arcade';
import { dressed } from '../../src/career/tune';
import { carById } from '../../src/data/cars';
import { Session } from '../../src/game/session';
import { KeyboardBot, lineOf } from '../helpers';

/** Final place of a keyboard driver in a quick race of two laps against five rivals, from the back of the grid. */
function place(model: string, track: string, level: number, skill: number, seed: number): number {
  const line = lineOf(track), spec = dressed(carById(model), line.track.data);
  const { rivals, rules } = quickGrid(spec, { level, rivals: 5, laps: 2 }, line, seed);
  const s = new Session(line.track, line, [{ spec, driver: new KeyboardBot(spec, skill, 12, 1, line), grid: rivals.length }, ...rivals], rules);
  const race = s.race!;
  for (let i = 0; i < 200 * rules.laps * 120 && !race.finished(0); i++) s.step();
  expect(race.finished(0), `${model}, ${track}: did not finish`).toBe(true);
  return race.results().find((r) => r.index === 0)!.position;
}

/** Skill 0.7 brakes far too early and loses 13 s a lap to the autopilot. */
export const easy = (model: string, track: string): void =>
  it(`${model} on ${track}: a beginner wins on easy or comes second`, () => expect(place(model, track, 0, 0.7, 1)).toBeLessThanOrEqual(2), 240_000);
