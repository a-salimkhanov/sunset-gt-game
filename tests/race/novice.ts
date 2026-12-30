import { expect, it } from 'vitest';
import { Career } from '../../src/career/career';
import { market } from '../../src/career/market';
import { SERIES, gridOf } from '../../src/career/series';
import { newCareer } from '../../src/career/state';
import { Session } from '../../src/game/session';
import { KeyboardBot, line, track } from '../helpers';

/** Final place of a keyboard driver in the cheapest used `model`, as bought, in a round of the first series. */
function place(model: string, round: number, skill: number, seed: number): number {
  const career = new Career(newCareer(seed));
  career.buyUsed(market(career.state).filter((l) => l.model === model).sort((a, b) => a.price - b.price)[0]);
  const spec = career.spec(career.car!);
  const event = SERIES[0].rounds[round];
  const { rivals, rules } = gridOf(SERIES[0], event, spec, line, seed);
  const s = new Session(track, line, [{ spec, driver: new KeyboardBot(spec, skill), grid: rivals.length }, ...rivals], rules);
  const race = s.race!;
  for (let i = 0; i < 200 * rules.laps * 120 && !race.finished(0); i++) s.step();
  expect(race.finished(0), `${model}, round ${round + 1}: did not finish`).toBe(true);
  return race.results().find((r) => r.index === 0)!.position;
}

/** Skill 0.7 brakes far too early and loses 13 s a lap to the autopilot; 0.8 is a careful player. */
export function firstRound(model: string): void {
  it(`${model}: a beginner reaches the podium of the very first race, a careful player wins it`, () => {
    const beginner = [1, 2].map((seed) => place(model, 0, 0.7, seed));
    expect(Math.min(...beginner)).toBeLessThanOrEqual(3);
    expect(Math.max(...beginner)).toBeLessThanOrEqual(4);
    expect(place(model, 0, 0.8, 1)).toBeLessThanOrEqual(2);
  }, 120_000);
}
