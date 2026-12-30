import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/career/arcade';
import { MAKERS } from '../../src/career/catalog';
import { allTests } from '../../src/career/licences';
import { SERIES } from '../../src/career/series';
import { SLIDERS, SLOTS, stagesOf } from '../../src/career/tune';
import { CARS } from '../../src/data/cars';
import { TRACKS } from '../../src/data/tracks';
import { T, money, plural, stop } from '../../src/ui/strings';

// A missing text would only show as "undefined" on a screen nobody opened.
describe('Texts', () => {
  it('describe every car and maker', () => {
    for (const c of CARS) expect(T.cars[c.id], c.id).toBeTruthy();
    for (const m of MAKERS) expect([T.dealer.lines[m], T.town.places[m]].every(Boolean), m).toBe(true);
  });

  it('describe every part and slider', () => {
    for (const slot of SLOTS) {
      expect(T.workshop.slots[slot], slot).toBeTruthy();
      expect(T.workshop.about[slot], slot).toBeTruthy();
      expect(T.workshop.stages[slot], slot).toHaveLength(stagesOf(slot));
    }
    for (const s of SLIDERS) expect(T.workshop.sliders[s.key], s.key).toHaveLength(3);
  });

  it('describe every series and licence test', () => {
    for (const s of SERIES) expect(T.races.series[s.id], s.id).toHaveLength(2);
    for (const t of allTests()) expect(T.school.tests[t.id], t.id).toHaveLength(2);
  });

  it('describe every track and level, and every series is announced with its licence', () => {
    for (const t of TRACKS) expect(T.tracks[t.id], t.id).toBeTruthy();
    expect(T.quick.levels).toHaveLength(LEVELS.length);
    for (const s of SERIES) if (s.licence) expect(T.school.opens[s.licence - 1], s.id).toContain(T.races.series[s.id][0]);
  });

  it('count in Russian and end sentences once', () => {
    const laps = [1, 2, 5, 11, 21].map((n) => plural(n, 'круг', 'круга', 'кругов').replace(/\s/, ' '));
    expect(laps).toEqual(['1 круг', '2 круга', '5 кругов', '11 кругов', '21 круг']);
    expect(stop(money(5))).toBe(money(5));
    expect(stop('Мотор как новый')).toBe('Мотор как новый.');
  });
});
