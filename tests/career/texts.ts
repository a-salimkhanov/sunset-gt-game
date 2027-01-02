import type { Texts } from '../../src/i18n';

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
  gearboxManual: (t) => [t.gearboxManual('E', 'Q')],
  helpShort: (t) => [t.helpShort('WASD', 'C', 'R')],
  'menu.careerGoOn': (t) => [t.menu.careerGoOn(3, 1200, 'Piko'), t.menu.careerGoOn(1, 1200, '')],
  'quick.best': (t) => [t.quick.best('Piko')],
  'ghost.placed': (t) => [t.ghost.placed(3)],
  'times.players': (t) => [t.times.players(12)],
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
  'market.ask': (t) => [t.market.ask('Piko', 1994), t.market.ask('Tessaro Tarn')],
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
  'school.rules': (t) => [t.school.rules('Backspace')],
  'settings.keyTaken': (t) => [t.settings.keyTaken('Enter')],
  'settings.keySet': (t) => [t.settings.keySet(t.settings.binds.camera, 'V')],
  'settings.keySwapped': (t) => [t.settings.keySwapped(t.settings.binds.camera, 'R', t.settings.binds.reset, 'C')],
  'account.when': (t) => [t.account.when(new Date(2026, 8, 30, 9, 5)), t.account.when(new Date(new Date().getFullYear(), 0, 2, 14, 5))],
  'account.two.drops': (t) => [t.account.two.drops(t.menu.careerGoOn(10, 9000, 'Piko 16V'))],
  'account.name.done': (t) => [t.account.name.done('Turbo 77')],
  'hud.keys': (t) => [t.hud.keys('W', 'A', 'D')],
  'hud.stuck': (t) => [t.hud.stuck('R')],
  'hud.of': (t) => [t.hud.of(6)],
  'results.place': (t) => [1, 2, 3, 6].map(t.results.place),
  'results.car': (t) => [t.results.car('Rook')],
  'test.licence': (t) => [t.test.licence('S')],
  'test.bonus': (t) => [t.test.bonus(6000)],
  'test.gap': (t) => ([1, 2, 3] as const).map((m) => t.test.gap(m, '0,42')),
  'replay.slow': (t) => [t.replay.slow(0.25)],
};

/** Every text of a language with the path to it. */
export function texts(t: Texts): [path: string, text: string][] {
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
