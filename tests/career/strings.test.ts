import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAMES } from '../../src/ai/rivals';
import { LEVELS } from '../../src/career/arcade';
import { MAKERS } from '../../src/career/catalog';
import { LETTERS, LICENCES, allTests } from '../../src/career/licences';
import { SERIES } from '../../src/career/series';
import { SLIDERS, SLOTS, stagesOf } from '../../src/career/tune';
import { CARS } from '../../src/data/cars';
import { TRACKS } from '../../src/data/tracks';
import { LANGS, LANG_NAMES, T, lang, onLanguage, preferred, speak, turnLanguage, type Lang, type Texts } from '../../src/i18n';
import { az, ordinal as azOrdinal } from '../../src/i18n/az';
import { en, ordinal as enOrdinal } from '../../src/i18n/en';
import { stop } from '../../src/i18n/numbers';
import { plural, ru } from '../../src/i18n/ru';
import { tr } from '../../src/i18n/tr';

const ALL: Record<Lang, Texts> = { en, ru, az, tr };
const CYRILLIC = /[\u0400-\u04ff]/;
const plain = (text: string): string => text.replace(/[\u00a0\u202f]/g, ' ');

/** Calls every function with something it could get in the game, so that the test sees whole sentences. */
const SAMPLES: Record<string, (t: Texts) => string[]> = {
  money: (t) => [0, 1, 950, 12300, 1234567].map(t.money),
  number: (t) => [t.number(12300)],
  decimal: (t) => [t.decimal(3.25, 1)],
  plain: (t) => [t.plain(0.25)],
  rpm: (t) => [t.rpm(5600)],
  km: (t) => [t.km(123456)],
  distance: (t) => [t.distance(84), t.distance(4260)],
  noMoney: (t) => [t.noMoney(500)],
  'menu.careerGoOn': (t) => [t.menu.careerGoOn(3, 1200, 'Piko'), t.menu.careerGoOn(1, 1200, '')],
  'quick.best': (t) => [t.quick.best('Piko')],
  'garage.bought': (t) => [t.garage.bought(3, 5000)],
  'garage.record': (t) => [t.garage.record(0, 0), t.garage.record(1, 1), t.garage.record(5, 2)],
  'garage.sellAsk': (t) => [t.garage.sellAsk('Piko')],
  'garage.sellText': (t) => [t.garage.sellText(5000)],
  'garage.sold': (t) => [t.garage.sold(5000)],
  'garage.parts': (t) => [0, 1, 2, 5].map(t.garage.parts),
  'market.days': (t) => [1, 2, 5].map(t.market.days),
  'market.wear': (t) => [t.market.wear(58, 64)],
  'market.extra': (t) => [t.market.extra([[t.workshop.slots.tires, t.workshop.stages.tires[0]], [t.workshop.slots.exhaust, t.workshop.stages.exhaust[1]]])],
  'market.buyFor': (t) => [t.market.buyFor(12300)],
  'market.ask': (t) => [t.market.ask('Piko, 1994')],
  'market.deal': (t) => [t.market.deal(9000, 1000)],
  'workshop.overhaulNow': (t) => [t.workshop.overhaulNow(6)],
  'workshop.values.spring': (t) => [t.workshop.values.spring('32')],
  'workshop.values.height': (t) => [t.workshop.values.height('+10')],
  'workshop.values.percent': (t) => [t.workshop.values.percent('45')],
  'workshop.values.wing': (t) => [t.workshop.values.wing(40)],
  'races.licence': (t) => [t.races.licence('B')],
  'races.limits.model': (t) => [t.races.limits.model('Nori')],
  'races.limits.maker': (t) => [t.races.limits.maker('Isvald')],
  'races.limits.maxHp': (t) => [t.races.limits.maxHp(150)],
  'races.limits.minHp': (t) => [t.races.limits.minHp(300)],
  'races.limits.minMass': (t) => [t.races.limits.minMass(1400)],
  'races.field': (t) => [t.races.field('Nori, Piko')],
  'races.round': (t) => [t.races.round(1)],
  'races.roundOf': (t) => [t.races.roundOf('Klub 660', 2)],
  'races.roundNote': (t) => [t.races.roundNote(t.tracks['neon-bay'][0], 1, 5), t.races.roundNote(t.tracks['amber-pass'][0], 3, 1)],
  'races.roundNoteGravel': (t) => [t.races.roundNoteGravel(t.tracks['birch-hollow'][0], 3, 5)],
  'races.kitReady': (t) => [t.races.kitReady('Fjell')],
  'races.kitMissing': (t) => [t.races.kitMissing('Fjell')],
  'races.kitBuy': (t) => [t.races.kitBuy(3400)],
  'races.place': (t) => [1, 2, 3, 6].map(t.races.place),
  'races.bonus': (t) => [t.races.bonus(5000)],
  'races.bonusCar': (t) => [t.races.bonusCar('Rook')],
  'races.fits': (t) => [t.races.fits('Piko')],
  'races.fails': (t) => [t.races.fails('Piko')],
  'races.tooStrong': (t) => [t.races.tooStrong('Piko', 166)],
  'races.needLicence': (t) => [t.races.needLicence('A')],
  'school.locked': (t) => [t.school.locked('B')],
  'school.count': (t) => [t.school.count(2, 5)],
  'school.gold': (t) => [t.school.gold(6000)],
  'hud.of': (t) => [t.hud.of(6)],
  'results.place': (t) => [1, 2, 3, 6].map(t.results.place),
  'results.car': (t) => [t.results.car('Rook')],
  'test.licence': (t) => [t.test.licence('S')],
  'test.bonus': (t) => [t.test.bonus(6000)],
  'test.gap': (t) => ([1, 2, 3] as const).map((m) => t.test.gap(m, '0,42')),
  'replay.slow': (t) => [t.replay.slow(0.25)],
};

/** Every text of a language with the path to it. */
function texts(t: Texts): [path: string, text: string][] {
  const out: [string, string][] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') out.push([path, v]);
    else if (typeof v === 'function') {
      if (!SAMPLES[path]) throw new Error(`No sample for "${path}": add one, or nobody reads this text`);
      SAMPLES[path](t).forEach((s) => out.push([path, s]));
    } else for (const [k, x] of Object.entries(v as object)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(t, '');
  return out;
}

// A text that is missing does not compile. These are the ones the compiler cannot see: ids from data, lists that have to fit together.
describe.each(LANGS)('Texts in %s', (l) => {
  const t = ALL[l];

  it('describe every car, maker, track and level', () => {
    for (const c of CARS) expect(t.cars[c.id], c.id).toBeTruthy();
    for (const m of MAKERS) expect([t.dealer.lines[m], t.town.places[m]].every(Boolean), m).toBe(true);
    for (const track of TRACKS) expect(t.tracks[track.id], track.id).toHaveLength(2);
    expect(t.quick.levels).toHaveLength(LEVELS.length);
  });

  it('describe every part and slider', () => {
    for (const slot of SLOTS) expect(t.workshop.stages[slot], slot).toHaveLength(stagesOf(slot));
    for (const s of SLIDERS) expect(t.workshop.sliders[s.key], s.key).toHaveLength(3);
  });

  it('describe every series and licence test, and announce every series with its licence', () => {
    for (const s of SERIES) expect(t.races.series[s.id], s.id).toHaveLength(2);
    for (const test of allTests()) expect(t.school.tests[test.id], test.id).toHaveLength(2);
    expect([t.school.opens.length, LETTERS.length]).toEqual([LICENCES.length, LICENCES.length]);
    for (const s of SERIES) if (s.licence) expect(t.school.opens[s.licence - 1], s.id).toContain(t.races.series[s.id][0]);
  });

  it('are whole: nothing empty, no leftovers of the code, no sentence that ends twice', () => {
    for (const [path, text] of texts(t)) {
      // The column over the places has no name, and what follows the bonus begins with its own space.
      if (path !== 'results.cols.0') expect(text, path).toMatch(path === 'races.bonusCar' ? /^ \S.*\S$/ : /^\S(.*\S)?$/);
      expect(text, path).not.toMatch(/undefined|NaN|\[object|\$\{|\.\.(?!\.)| {2}/);
    }
  });

  it('have the same shape as the English ones', () => {
    const paths = (x: Texts): string[] => [...new Set(texts(x).map(([path]) => path))].sort();
    expect(paths(t)).toEqual(paths(en));
  });

  it('use the letters of the language', () => {
    for (const [path, text] of texts(t)) {
      if (l !== 'ru') expect(text, path).not.toMatch(CYRILLIC);
      // Letters of the neighbours are a slip: an ı in English, an ə in Turkish, a â in Azerbaijani.
      if (l === 'en') expect(text, path).not.toMatch(/[ıİəƏğĞşŞçÇöÖüÜ]/);
      if (l === 'tr') expect(text, path).not.toMatch(/[əƏ]/);
      if (l === 'az') expect(text, path).not.toMatch(/[âîûÂÎÛ]/);
    }
  });
});

describe('Numbers', () => {
  const show = (t: Texts): string[] => [t.money(12300), t.number(1234567), t.decimal(3.25, 2), t.km(980), t.distance(4260), t.distance(84), t.workshop.values.percent('45')].map(plain);

  it('look the way the language writes them', () => {
    expect(show(en)).toEqual(['12,300 cr', '1,234,567', '3.25', '980 km', '4.3 km', '80 m', '45%']);
    expect(show(ru)).toEqual(['12 300 кр.', '1 234 567', '3,25', '980 км', '4,3 км', '80 м', '45 %']);
    expect(show(az)).toEqual(['12 300 kr.', '1 234 567', '3,25', '980 km', '4,3 km', '80 m', '45%']);
    expect(show(tr)).toEqual(['12.300 kr.', '1.234.567', '3,25', '980 km', '4,3 km', '80 m', '%45']);
  });

  it('are in Russian what they were before there were other languages', () => {
    for (const v of [0, 7, 999, 1000, 12300, 999999, 1234567, 1500.4, 1500.6]) expect(plain(ru.number(v)), String(v)).toBe(plain(new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(v)).replace(/\s/g, ' '));
  });

  it('count: plurals in Russian and English, none after a number in Azerbaijani and Turkish', () => {
    expect([1, 2, 5, 11, 21].map((n) => plain(plural(n, 'круг', 'круга', 'кругов')))).toEqual(['1 круг', '2 круга', '5 кругов', '11 кругов', '21 круг']);
    const note = (t: Texts): string[] => [plain(t.races.roundNote('X', 1, 1)), plain(t.races.roundNote('X', 3, 5))];
    expect(note(en)).toEqual(['X: 1 lap, 1 rival', 'X: 3 laps, 5 rivals']);
    expect(note(az)).toEqual(['X: 1 dövrə, 1 rəqib', 'X: 3 dövrə, 5 rəqib']);
    expect(note(tr)).toEqual(['X: 1 tur, 1 rakip', 'X: 3 tur, 5 rakip']);
  });

  it('say which one it is, with the ending of the spoken word', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 16, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 1000].map(azOrdinal)).toEqual([
      '1-ci', '2-ci', '3-cü', '4-cü', '5-ci', '6-cı', '7-ci', '8-ci', '9-cu', '10-cu', '13-cü', '16-cı', '20-ci', '30-cu', '40-cı', '50-ci', '60-cı', '70-ci', '80-ci', '90-cı',
      '100-cü', '200-cü', '1000-ci',
    ]);
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(enOrdinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd', '111th']);
  });

  it('end a sentence once', () => {
    for (const t of [ru, az, tr]) expect(stop(t.money(5))).toBe(t.money(5));
    expect(stop(en.money(5))).toBe(`${en.money(5)}.`);
    expect(stop('Мотор как новый')).toBe('Мотор как новый.');
  });
});

describe('The language of a visit', () => {
  const visit = (saved: unknown, browser: string): Lang => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'sunset-gt.lang' && saved !== undefined ? JSON.stringify(saved) : null) });
    return preferred(browser);
  };
  afterEach(() => vi.unstubAllGlobals());

  it('is the one of the browser if it is ours, otherwise English', () => {
    expect(['ru', 'ru-RU', 'az-Latn-AZ', 'tr-TR', 'TR', 'en-GB', 'de-DE', 'uk', ''].map((b) => visit(undefined, b))).toEqual(['ru', 'ru', 'az', 'tr', 'tr', 'en', 'en', 'en', 'en']);
  });

  it('is the chosen one wherever the browser comes from, and a damaged entry counts for nothing', () => {
    expect(LANGS.map((l) => visit(l, 'ru-RU'))).toEqual([...LANGS]);
    for (const junk of ['xx', 7, null, {}, 'constructor']) expect(visit(junk, 'tr-TR')).toBe('tr');
  });

  it('changes at once for everybody who shows texts, and the last one asked for wins', async () => {
    const html = { lang: '' }, saved: [string, string][] = [];
    vi.stubGlobal('document', { documentElement: html });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: (k: string, v: string) => saved.push([k, v]) });
    const heard: string[] = [], deaf = onLanguage(() => heard.push(T.back));
    await Promise.all([speak('ru'), speak('tr')]);
    expect([lang, html.lang, T, heard]).toEqual(['tr', 'tr', tr, ['Geri']]);
    // Only a choice is kept, not what the browser asked for. After the last language comes the first.
    expect(saved).toEqual([]);
    await turnLanguage(1);
    expect([lang, T, saved]).toEqual(['en', en, [['sunset-gt.lang', '"en"']]]);
    deaf();
    await speak('az');
    expect(heard).toEqual(['Geri', 'Back']);
    await speak('en');
  });

  it('has a name in its own words', () => {
    expect(LANG_NAMES).toEqual({ en: 'English', ru: 'Русский', az: 'Azərbaycanca', tr: 'Türkçe' });
  });
});

describe('Lettering of the world', () => {
  const root = join(import.meta.dirname, '../..');
  /** Without comments: those may say anything. */
  const code = (file: string): string => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<![:'"`])\/\/.*$/gm, '');

  it('is in Latin letters, like everything else outside the texts', () => {
    const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|json|css)$/.test(f) && !/i18n[\\/](ru|index)\.ts$/.test(f));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => CYRILLIC.test(code(join(root, 'src', f))))).toEqual([]);
  });

  it('and the names of the rivals', () => {
    expect(NAMES).toHaveLength(24);
    expect(new Set(NAMES).size).toBe(24);
    expect(NAMES.join()).not.toMatch(CYRILLIC);
  });
});
