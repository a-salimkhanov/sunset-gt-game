/**
 * Finds text that does not fit: opens every screen of the game in a frame of an exact size, in every language, and
 * measures the letters. Runs in the browser, from a page of the dev server that is not the game itself:
 *
 *   npx vite --port 5197 --host 127.0.0.1        then open http://127.0.0.1:5197/package.json and in its console:
 *   const ui = await import('/tools/ui/overflow.js');
 *   await ui.open(1366, 650);
 *   await ui.check();                            // all screens; or ui.check('races') for the names that start so
 *   await ui.show('results/win', 'az');          // puts one screen on the page, to look at
 *   await ui.sheet('results/win');               // the same screen in all languages, side by side
 *   await ui.open(844, 390, true);               // as a phone; upright (390, 844, true) only 'phone/turn' says something
 *
 * It plays with its own career and quick race, so use an address without a save you care for: 127.0.0.1 and
 * localhost keep separate ones.
 */
const LANGS = ['ru', 'en', 'az', 'tr'];
let frame, win, gt, mod, size, phone;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (test, what, limit = 40000) => {
  for (const end = performance.now() + limit; ; await wait(50)) {
    const v = test();
    if (v) return v;
    if (performance.now() > end) throw new Error(`Waited too long for ${what}`);
  }
};

/** The page of the game, told before its own scripts run that it has fingers and no mouse. */
async function asPhone() {
  const page = await (await fetch('/')).text();
  const lie = `<script>{
    const real = matchMedia.bind(window);
    window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q));
  }</script>`;
  return page.replace(/<head[^>]*>/, (head) => head + lie);
}

export async function open(w, h, touch = false) {
  frame?.remove();
  size = [w, h];
  phone = touch;
  // It belongs to the page that goes now, and measures nothing without it.
  width.c = null;
  document.body.replaceChildren();
  document.body.style.cssText = 'margin:0;overflow:hidden;background:#000';
  frame = document.createElement('iframe');
  frame.style.cssText = `border:0;width:${w}px;height:${h}px;transform-origin:0 0;transform:scale(${Math.min(1, innerWidth / w, innerHeight / h)})`;
  if (touch) frame.srcdoc = await asPhone();
  else frame.src = '/';
  document.body.append(frame);
  await until(() => frame.contentWindow.__gt?.app.front.open, 'the title screen');
  win = frame.contentWindow;
  gt = win.__gt;
  gt.app.paused = true;
  if (touch !== win.document.documentElement.classList.contains('touch')) throw new Error('The game has not taken this for a phone');
  const load = (path) => win.eval(`import('/src/${path}.ts')`);
  const names = { i18n: 'i18n/index', keys: 'input/keys', hints: 'input/hints', title: 'ui/screens/title', quick: 'ui/screens/quick', times: 'ui/screens/times', fake: 'debug/online', boards: 'ghost/net', settings: 'ui/screens/settings', town: 'ui/screens/town', market: 'ui/screens/market', dealer: 'ui/screens/dealer', garage: 'ui/screens/garage', workshop: 'ui/screens/workshop', races: 'ui/screens/races', school: 'ui/screens/school', overlays: 'ui/screens/overlays', drive: 'ui/drive', kit: 'ui/kit', dom: 'ui/dom', series: 'career/series', licences: 'career/licences', tune: 'career/tune', cars: 'data/cars/index', tracks: 'data/tracks/index', net: 'net/index', account: 'ui/screens/account', two: 'ui/screens/two' };
  mod = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([k, p]) => [k, await load(p)])));
  await win.document.fonts.ready;
  return `${w}x${h}${touch ? ' phone' : ''} ${gt.info()}`;
}

// -------------------------------------------------------------------- what is on the screens

/** A garage with a bit of everything: tuned, worn, stock, and money for nothing or for all. */
function career({ licence = 3, credits = 8450, only = null, day = 128 } = {}) {
  const { front } = gt.app;
  const c = front.newCareer();
  front.greeted = true;
  const { SLOTS, stagesOf } = mod.tune, s = c.state;
  s.seed = 7;
  s.day = day;
  const all = Object.fromEntries(SLOTS.map((x) => [x, stagesOf(x)]));
  const car = (model, extra = {}) => {
    const base = mod.cars.carById(model);
    s.cars.push({ uid: `c${s.nextCar++}`, model, paint: base.paint, year: base.year, km: 123456, wear: 0, bought: { day: 12, price: 13500 }, races: 21, wins: 12, parts: {}, fitted: {}, setup: {}, ...extra });
  };
  car('piko', { wear: 0.09 });
  car('ostra', { parts: Object.fromEntries(SLOTS.map((x) => [x, Array.from({ length: all[x] }, (_, i) => i + 1)])), fitted: all, setup: { springF: 1.2, final: 1.1 } });
  car('corvo', { bought: { day: 40, price: 0 }, races: 0, wins: 0 });
  car('nori', { races: 1, wins: 1 });
  car('fjell');
  car('tarn');
  if (only !== null) s.cars = s.cars.filter((x) => only.includes(x.model));
  s.firstCar = s.cars[0]?.uid ?? null;
  s.current = s.firstCar;
  s.credits = credits;
  mod.licences.LICENCES.forEach((list, l) => list.forEach((t, i) => {
    if (l < licence) s.tests[t.id] = { time: mod.licences.medalTimes(t.id)[i % 3], medal: 3 - (i % 3) };
  }));
  return c;
}
const drive = (model) => {
  const { career: c } = gt.app.front;
  c.state.current = c.state.cars.find((x) => x.model === model).uid;
};
const T = () => mod.i18n.T;
const longest = (all) => all.reduce((a, b) => (width(a) > width(b) ? a : b));
/** What the game says to whoever does not drive: names of keys, or the screen of a phone. */
const advice = () => (phone ? [...Object.values(T().touch.drive), T().touch.stuck] : [mod.hints.hints.drive(), mod.hints.hints.stuck()]);
/** The buttons of a phone. The loop of the game shows them, and it does not run here. */
const buttons = (driving, replay = false) => gt.app.touchBar?.update(driving, replay);
/** Keys with the longest names there are, where they hurt most. */
const longKeys = () => {
  const { keys } = mod.keys;
  keys.reset();
  const names = { steerLeft: 'Backspace', steerRight: 'NumpadEnter', throttle: 'Space', brake: 'NumpadDecimal', handbrake: 'NumpadSubtract', camera: 'NumpadAdd', reset: 'PageDown', restart: 'NumpadMultiply', shiftUp: 'Insert', shiftDown: 'Delete', replay: 'PageUp' };
  for (const [bind, code] of Object.entries(names)) keys.set(bind, code);
};
/** A server that is not there: what the screens would know from it. `state` null: a guest. */
const online = (state, nickname = 'WWWWWWWWWWWWWWWW') => {
  const { online: o, cloud } = mod.net;
  Object.assign(o, { accounts: true, me: state && { nickname }, account: state && 'nobody' });
  const old = career({ only: ['ostra'], credits: 1234567, day: 1288 }).state, now = career().state;
  Object.assign(cloud, { state: state ?? 'off', question: { own: now, ownSaved: null, cloud: old, cloudSaved: '2026-09-30T09:05:00Z' } });
  for (const [k, value] of Object.entries({ saved: '2026-09-30T09:05:00Z', spare: { career: old, saved: null } })) Object.defineProperty(cloud, k, { value, configurable: true });
};
const press = (key) => {
  const { nav } = gt.app.front;
  const node = nav.find(key);
  if (!node) throw new Error(`No item "${key}"`);
  nav.to(node);
};
/** Shows screens over the showroom. The showroom itself is not drawn: this is about text. */
const menu = (...screens) => {
  const { app } = gt;
  if (app.ctx) app.leave();
  buttons(false);
  app.front.reset(new mod.title.TitleScreen(app.front), ...screens);
  app.hud.root.hidden = true;
  app.front.root.hidden = false;
};
/** What the frame loop does when a screen opens over the road. */
const settle = () => {
  gt.app.front.root.hidden = false;
  gt.app.hud.root.hidden = true;
  buttons(false);
};

async function race(track, model = 'ostra') {
  const { front } = gt.app;
  await new mod.drive.QuickDrive(front, mod.cars.carById(model), { track, race: true, level: 2, rivals: 5, laps: 3, paints: {} }).begin();
  gt.app.paused = true;
  front.root.hidden = true;
}
/** The longest name a player can have. */
const LONG = 'W'.repeat(16);
/** The boards, as the screens see them, are the same as the account until a test puts others in their place. */
const alone = () => (alone.was ??= mod.boards.net.online);
const offline = () => Object.assign((mod.boards.net.online = alone()), { accounts: false, me: null, account: null });
/** Laps in six of the cars, told to the screen only: the records of this address stay as they are. */
const driven = () => (gt.app.bestLap = ({ id }) => { const i = mod.cars.CARS.findIndex((c) => c.id === id); return i < 2 ? null : 134.567 + i; });
/** A server inside the page, with more players than the table has room for; the one who plays is below its end. */
const server = () => {
  alone();
  delete gt.app.bestLap;
  const fake = (mod.boards.net.online = new mod.fake.FakeOnline()), cars = mod.cars.CARS;
  for (let i = 0; i < 14; i++) for (const car of new Set([cars[i % cars.length].id, 'ostra'])) fake.add('amber-pass', i % 2 ? `${LONG.slice(2)}${i}` : `Player ${i}`, car, 2094116 + i * 1357);
  fake.me = { nickname: 'Player 12' };
  return fake;
};
const outcome = (place, more) => ({ place, ...more });

/** name, how to get there once, and what to do again after every change of language. */
function* scenes() {
  const f = () => gt.app.front;
  yield ['title/new', () => { f().forgetCareer(); menu(); }];
  yield ['title/career', () => { career(); drive('ostra'); menu(); }];
  yield ['title/damaged', () => { f().forgetCareer(); f().damaged = true; menu(); f().top.career(); }];
  for (const { id } of mod.tracks.TRACKS)
    for (const { id: car } of mod.cars.CARS)
      if (id === 'amber-pass' || car === 'ostra') yield [`quick/${id}/${car}`, () => {
        gt.app.change({ car });
        const q = new mod.quick.QuickScreen(f());
        menu(q);
        q.change({ track: id, race: true, level: 2, rivals: 5, laps: 10 });
      }];
  yield ['quick/free', () => { const q = new mod.quick.QuickScreen(f()); menu(q); q.change({ race: false }); }];
  for (const ghost of ['none', 'mine', 'best', 'rival']) yield [`quick/ghost-${ghost}`, async () => {
    server();
    if (ghost === 'rival') {
      await mod.quick.challenge(f(), 'amber-pass', 'ostra', { nickname: LONG, car: 'ostra', ghost: '0', track: 'amber-pass' });
      gt.app.paused = true;
    }
    const q = new mod.quick.QuickScreen(f());
    menu(q);
    q.change({ race: false, track: 'amber-pass', ghost });
  }];
  const times = async (car = null) => {
    const s = new mod.times.TimesScreen(f(), 'amber-pass', car), { net } = mod.boards;
    menu(s);
    if (net.online.accounts && net.online.delay < 1000) await until(() => s.boards.has(s.key), 'the table of times');
    return s;
  };
  yield ['times/own', async () => { offline(); driven(); await times(); }];
  yield ['times/own-none', () => { f().top.choose(7); }];
  yield ['times/board', async () => { server(); await times(); }];
  yield ['times/rival', () => { f().top.choose(3); }];
  yield ['times/far', () => { const s = f().top, b = s.boards.get(s.key); b.mine = { ...b.mine, place: 12345 }; b.players = 23456; s.refresh(); }];
  yield ['times/car', async () => { server(); await times('ostra'); }];
  yield ['times/guest', async () => { server().me = null; await times(); }];
  yield ['times/nameless', async () => { server().me = { nickname: null }; await times(); }];
  yield ['times/empty', async () => { server().laps.length = 0; await times(); }];
  yield ['times/empty-guest', async () => { const s = server(); s.me = null; s.laps.length = 0; await times(); }];
  yield ['times/wait', async () => { server().delay = 1e6; await times(); }];
  yield ['times/lost', async () => { server().down = true; await times(); }];
  yield ['times/end', () => { offline(); delete gt.app.bestLap; menu(); }];
  for (const look of ['modern', '1999']) for (const sharpness of ['light', 'auto'])
    yield [`settings/${look}-${sharpness}`, () => { career(); Object.assign(gt.app.settings, { look, sharpness, automatic: look === 'modern' }); menu(new mod.settings.SettingsScreen(f())); }];
  yield ['settings/reset', () => { career(); menu(new mod.settings.SettingsScreen(f())); clickItem('reset'); }];
  yield ['settings/account', () => { online('saved'); menu(new mod.settings.SettingsScreen(f())); }];
  yield ['settings/guest', () => { online(null); menu(new mod.settings.SettingsScreen(f())); }];
  yield ['settings/reset-both', () => { online('saved'); menu(new mod.settings.SettingsScreen(f())); clickItem('reset'); }, () => offline()];
  yield ['account/guest', () => { online(null); menu(new mod.account.AccountScreen(f())); }];
  for (const state of ['saved', 'waiting', 'offline', 'ask', 'later', 'newer', 'full', 'blocked']) yield [`account/${state}`, () => { online(state, state === 'saved' ? undefined : null); menu(new mod.account.AccountScreen(f())); }];
  for (const ask of ['erase', 'spare', 'name']) yield [`account/${ask}-ask`, () => { online('saved'); menu(new mod.account.AccountScreen(f())); clickItem(ask); }];
  yield ['account/two', () => { online('ask'); menu(new mod.two.TwoScreen(f())); }];
  yield ['account/note', () => { online('saved'); menu(new mod.account.AccountScreen(f())); }, () => {
    const { name, two, ...t } = T().account;
    f().say(longest([t.welcome, t.failed, t.off, t.noNet, t.taken, t.spareDone, t.signOutDone, t.eraseDone, name.bad, name.taken, name.often, name.done('WWWWWWWWWWWWWWWW'), two.kept]));
  }];
  yield ['account/gone', () => { offline(); menu(); }];
  yield ['town/first', () => { career({ only: [], credits: 10000, day: 1 }); f().greeted = false; menu(new mod.town.TownScreen(f())); }];
  yield ['town/empty', () => { career({ only: [], credits: 10000, day: 1 }); menu(new mod.town.TownScreen(f())); }];
  yield ['town/car', () => { career(); drive('ostra'); menu(new mod.town.TownScreen(f())); }];
  yield ['town/market', () => { press('market'); }];
  yield ['market/list', () => { career({ credits: 900000 }); menu(new mod.market.MarketScreen(f())); }];
  for (let i = 1; i < 6; i++) yield [`market/ad${i}`, () => { const m = f().top; if (m.list[i]) press(m.list[i].id); }];
  // An ad for a car with everything on it is the longest there is.
  yield ['market/full', () => { const m = f().top; m.list[0].fitted = { engine: 2, exhaust: 1, suspension: 1, tires: 2 }; m.list[0].wear = 0.09; m.list[0].model = 'ostra'; m.id = m.list[0].id; m.refresh(); }];
  yield ['market/ask', () => clickItem('buy')];
  for (const maker of ['Nomi', 'Tessaro', 'Isvald']) {
    yield [`dealer/${maker}`, () => { career({ credits: 900000 }); menu(new mod.dealer.DealerScreen(f(), maker)); }];
    for (let i = 1; i < 3; i++) yield [`dealer/${maker}${i}`, () => { const d = f().top; if (d.cars[i]) d.look(i); }];
  }
  yield ['dealer/colours', () => { menu(new mod.dealer.DealerScreen(f(), 'Isvald')); }, () => { const d = f().top; d.longest = 1; }];
  yield ['dealer/ask', () => clickItem('buy')];
  for (const m of ['piko', 'ostra', 'corvo', 'nori']) yield [`garage/${m}`, () => { career(); drive(m); menu(new mod.garage.GarageScreen(f())); }];
  yield ['garage/sell-first', () => { career(); drive('piko'); menu(new mod.garage.GarageScreen(f())); clickItem('sell'); }];
  yield ['garage/sell-last', () => { career({ only: ['ostra'], credits: 90000 }); menu(new mod.garage.GarageScreen(f())); clickItem('sell'); }];
  for (const g of mod.tune.SLOTS) yield [`workshop/${g}`, () => { career({ credits: 1000 }); drive('piko'); menu(new mod.workshop.WorkshopScreen(f(), g)); press(`stage ${g === 'gravel' ? 1 : mod.tune.stagesOf(g)}`); }];
  yield ['workshop/full', () => { career(); drive('ostra'); menu(new mod.workshop.WorkshopScreen(f(), 'gravel')); }];
  yield ['workshop/overhaul', () => { career(); drive('piko'); menu(new mod.workshop.WorkshopScreen(f(), 'tires')); press('group overhaul'); }];
  yield ['workshop/no-setup', () => { career(); drive('nori'); menu(new mod.workshop.WorkshopScreen(f())); f().top.open('setup'); }];
  yield ['workshop/setup', () => { career(); drive('ostra'); menu(new mod.workshop.WorkshopScreen(f())); f().top.open('setup'); }];
  for (const s of mod.tune.SLIDERS) yield [`workshop/setup-${s.key}`, () => { const n = f().nav.find(`slider ${s.key}`); if (n) press(`slider ${s.key}`); }];
  yield ['workshop/setup-turbo', () => { career(); drive('ostra'); f().career.car.fitted = { turbo: 1, gearbox: 1 }; menu(new mod.workshop.WorkshopScreen(f())); f().top.open('setup'); }];
  for (const s of mod.series.SERIES) {
    yield [`races/${s.id}`, () => { career(); const c = f().career; drive('piko'); s.rounds.forEach((r, i) => (c.state.rounds[r.id] = { best: i ? 3 : 1, runs: 2 })); menu(new mod.races.RacesScreen(f(), s.id)); }];
    yield [`races/${s.id}-strong`, () => { career({ licence: 1 }); drive('piko'); f().career.car.fitted = { engine: 3, turbo: 2 }; menu(new mod.races.RacesScreen(f(), s.id)); }];
  }
  yield ['races/won', () => { career(); const s = mod.series.SERIES.find((x) => x.prizeCar); s.rounds.forEach((r) => (f().career.state.rounds[r.id] = { best: 1, runs: 1 })); f().career.state.bonuses.push(s.id); menu(new mod.races.RacesScreen(f(), s.id)); }];
  for (const t of mod.licences.allTests()) yield [`school/${t.id}`, () => { career({ licence: 1 }); menu(new mod.school.SchoolScreen(f(), t)); }];
  yield ['school/done', () => { career(); menu(new mod.school.SchoolScreen(f())); }];
  yield ['card/loading', () => overlay(() => [el('strong', {}, T().tracks['birch-hollow'][0]), el('span', {}, T().loading)]), redraw];
  yield ['card/broken', () => overlay(() => [el('strong', {}, mod.i18n.TITLE), el('span', {}, T().gate.broken)]), () => redraw()];
  // Notes in the title bar, the longest ones over the fullest bar.
  yield ['note/menu', () => { cover(null); career(); menu(new mod.workshop.WorkshopScreen(f())); }, () => {
    const t = T();
    const all = [t.noMoney(12340), t.garage.sellStuck, t.garage.sold(123400), t.market.bought, t.results.noReplay, t.settings.exportDone, t.settings.importBad, t.settings.importFailed, t.settings.languageFailed, t.settings.resetDone, t.town.needCar, t.races.tooStrong('Piko', 212), t.races.needLicence('S'), t.school.locked('A'), t.workshop.overhaulDone];
    if (phone) all.push(t.touch.noTilt);
    f().say(longest(all));
  }];

  yield ['hud/free', async () => { await gt.start('vela', true, 'amber-pass'); gt.run(2400); f().root.hidden = true; }, () => { buttons(true); gt.app.hud.say(longest([mod.hints.hints.gearboxManual(), T().gearboxAuto, T().tcOn, ...advice(), T().newBest, T().ghost.lost, T().ghost.placed(1234)])); gt.app.hud.update(gt.app.ctx.focus, 0); }];
  // The gap to a ghost, under everything else that stands at the top.
  for (const [name, gap, who] of [['mine', -123.45, null], ['rival', 123.45, LONG]])
    yield [`hud/ghost-${name}`, () => {}, () => { buttons(true); const { hud, ctx } = gt.app; hud.say(longest([...advice(), T().ghost.lost]), 9); hud.update(ctx.focus, 0); hud.meet({ gap, name: who, x: 0, z: 0 }, 1); }];
  // The second the lights are on: they, the hint and the buttons of a phone share the top of the screen.
  const say = (text) => { buttons(true); gt.app.hud.say(text(), 9); gt.app.hud.update(gt.app.ctx.focus, 0); };
  yield ['hud/grid', async () => { await race('neon-bay'); gt.run(120); }, () => say(() => longest(advice().slice(0, 2)))];
  if (phone) for (const by of ['finger', 'tilt']) yield [`hud/phone-${by}`, () => {}, () => say(() => T().touch.drive[by])];
  const underway = async () => { await race('neon-bay'); gt.run(1500); };
  // Asked for alone, without the scenes before it, a group needs its own race.
  const racing = async () => { if (!gt.app.ctx?.session.race) await underway(); };
  yield ['hud/race', underway, () => { gt.app.change({ automatic: false, tractionControl: 1 }); say(() => longest(advice())); }];
  yield ['pause/quick', async () => { await racing(); f().reset(new mod.overlays.PauseScreen(f(), { again() {}, leave() {} }, () => T().quick.change)); settle(); }];
  yield ['pause/race', () => { f().reset(new mod.overlays.PauseScreen(f(), { again() {}, leave() {} }, () => T().pause.leave, () => T().pause.note)); settle(); }];
  yield ['pause/test', () => { f().reset(new mod.overlays.PauseScreen(f(), { again() {}, leave() {} }, () => T().pause.leaveTest)); settle(); }];
  const title = () => T().races.roundOf(T().races.series.midnight[0], 3);
  const job = { get title() { return title(); }, again() {}, leave() {} };
  yield ['results/quick', async () => { await racing(); f().reset(new mod.overlays.ResultsScreen(f(), gt.app.front.module.job, outcome(6))); settle(); }];
  yield ['results/win', () => { career(); f().reset(new mod.overlays.ResultsScreen(f(), job, outcome(1, { repeat: true, pay: { place: 1, prize: 12300, bonus: 16000, car: { model: 'rook' } } }))); settle(); }];
  yield ['results/none', () => { f().reset(new mod.overlays.ResultsScreen(f(), job, outcome(5, { pay: { place: 5, prize: 0, bonus: 0, car: null } }))); settle(); }];
  yield ['replay/play', async () => { await racing(); f().reset(); gt.key('KeyP', true); gt.app.devices.poll(); gt.key('KeyP', false); if (!gt.app.ctx.playback) gt.app.send('replay'); gt.app.frame(0.016); }, () => gt.app.frame(0.016)];
  yield ['replay/long', () => {}, () => { gt.app.frame(0.016); win.document.querySelector('.replay header b').textContent = longest(mod.cars.CARS.map((c) => `${c.maker} ${c.name}`)); }];
  yield ['replay/slow', () => { gt.app.send('back'); }, () => gt.app.frame(0)];
  yield ['test/ready', async () => { career({ licence: 1 }); gt.app.leave(); const t = mod.licences.allTests().find((x) => x.id === 'a2'); await new mod.drive.TestDrive(f(), t).begin(); gt.app.paused = true; f().root.hidden = true; }, () => { gt.app.hud.showTest(gt.app.front.module.job.run, 0, mod.licences.medalTimes('a2')); }];
  for (const t of mod.licences.allTests()) yield [`test/${t.id}`, () => { const { hud } = gt.app; hud.root.hidden = false; hud.test(gt.app.front.module.job.run, () => `S-5. ${T().school.tests[t.id][0]}`, mod.licences.medalTimes(t.id)); }, () => gt.app.hud.showTest(gt.app.front.module.job.run, 0, mod.licences.medalTimes(t.id))];
  for (const [name, test, time, fail, out] of [
    ['off', 'b1', 9, 'off', null], ['late', 'b1', 9, 'late', null], ['slow', 'b1', 99, null, { medal: 0 }],
    ['bronze', 'b2', null, null, { medal: 1, best: true, licence: 0, bonus: 0 }], ['gold', 'a5', 1, null, { medal: 3, best: true, licence: 2, bonus: 12000 }],
  ]) yield [`verdict/${name}`, () => {
    const t = mod.licences.allTests().find((x) => x.id === test), times = mod.licences.medalTimes(test);
    f().reset(new mod.overlays.TestResultScreen(f(), { following: t, again() {}, leave() {}, next() {} }, t, time ?? times[2] - 0.01, fail, out));
    settle();
  }];

  // Every text with a key in it, with long names. The computer only: a phone hides them.
  if (!phone) {
    yield ['keys/settings', () => { longKeys(); career(); menu(new mod.settings.SettingsScreen(f())); }];
    // The widest name beside each of the labels.
    yield ['keys/widest', () => {}, () => win.document.querySelectorAll('.binds kbd').forEach((k) => (k.textContent = 'Num Enter'))];
    yield ['keys/wait', () => { f().top.refresh(); press('key-reset'); clickItem('key-reset'); }];
    yield ['keys/taken', () => { f().top.back(); }, () => f().say(longest(['Enter', 'Num Enter'].map(T().settings.keyTaken)))];
    yield ['keys/swapped', () => {}, () => {
      const { binds, keySwapped } = T().settings, [a, b] = Object.values(binds).sort((x, y) => width(y) - width(x));
      f().say(keySwapped(a, 'Num Enter', b, 'Backspace'));
    }];
    yield ['keys/quick', () => { const q = new mod.quick.QuickScreen(f()); menu(q); q.change({ race: true }); }];
    yield ['keys/school', () => { career({ licence: 1 }); menu(new mod.school.SchoolScreen(f())); }];
    yield ['keys/hud', async () => { await race('neon-bay'); gt.run(1500); }, () => { gt.app.hud.say(longest([...advice(), mod.hints.hints.gearboxManual()]), 9); gt.app.hud.update(gt.app.ctx.focus, 0); }];
    yield ['keys/replay', () => { f().reset(); gt.app.send('replay'); gt.app.frame(0.016); }, () => gt.app.frame(0.016)];
    yield ['keys/reset', () => { mod.keys.keys.reset(); menu(new mod.settings.SettingsScreen(f())); }, () => f().say(longest([T().settings.keysResetDone, T().settings.keysAlready]))];
  } else {
    yield ['phone/tilt', () => { career(); gt.app.settings.steerBy = 'tilt'; menu(new mod.settings.SettingsScreen(f())); }];
    yield ['phone/finger', () => { gt.app.settings.steerBy = 'finger'; f().top.refresh(); }];
    yield ['phone/turn', () => {}];
  }
}

const el = (...a) => mod.dom.el(...a);
const clickItem = (key) => gt.app.front.nav.find(key).click();
let card = null, fill = null;
const cover = (node) => { card?.remove(); card = node; if (node) win.document.querySelector('#ui').append(node); };
const redraw = () => card.replaceChildren(...fill());
const overlay = (make) => { fill = make; cover(el('div.loading')); redraw(); };
/** Width of a note, to find the longest one. */
function width(text) {
  const c = (width.c ??= win.document.createElement('canvas').getContext('2d'));
  c.font = 'italic 780 30px "Sofia Sans Extra Condensed Variable"';
  const w = c.measureText(text).width;
  if (!w) throw new Error('No width for a text: the canvas is gone');
  return w;
}

// -------------------------------------------------------------------- measuring

const shown = (node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
const path = (n) => {
  const own = (x) => x.tagName.toLowerCase() + (x.className && typeof x.className === 'string' ? `.${x.className.trim().split(/\s+/).filter((c) => c !== 'cur' && c !== 'on').join('.')}` : '');
  return `${n.parentElement ? `${own(n.parentElement)} > ` : ''}${own(n)}`;
};

/** What a phone held upright shows instead of the game. */
const upright = () => [...win.document.querySelectorAll('.turn')].find((n) => shown(n) && n.getBoundingClientRect().width) ?? null;

/** Every piece of text on show, with the box of each of its lines. */
function pieces() {
  const { document } = win, out = [];
  const turn = upright();
  // Only what the player can read now: the page below a dialog is measured on its own.
  const top = gt.app.front.open && !gt.app.front.root.hidden ? gt.app.front.top.root : null;
  const walker = document.createTreeWalker(document.body, 4);
  while (walker.nextNode()) {
    const text = walker.currentNode, node = text.parentElement;
    if (!text.data.trim() || !node || node.closest('script,style,svg') || !shown(node)) continue;
    if (turn ? !turn.contains(node) : card ? !card.contains(node) : top && node.closest('.screen') && !top.contains(node)) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = [], list = node.closest('.rows, .sliders'), view = list && DOMRect.fromRect(list.getBoundingClientRect());
    // A line that stays at the foot of its list covers the ones below it.
    const foot = list?.querySelector('.own');
    if (foot && !foot.contains(node)) view.height = foot.getBoundingClientRect().top - view.top;
    for (const r of range.getClientRects()) {
      // Scrolled out of its list.
      if (r.width < 0.5 || (view && (r.bottom > view.bottom + 2 || r.top < view.top - 2))) continue;
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.top - r.top) < 2) last.right = Math.max(last.right, r.right);
      else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    if (lines.length) out.push({ text: text.data.trim(), node, lines });
  }
  return out;
}

function measure() {
  const { document, innerWidth: W, innerHeight: H } = win, found = [], all = pieces();
  const say = (kind, p, more = '') => found.push(`${kind} [${path(p.node)}] "${p.text.slice(0, 70)}"${more}`);
  for (const p of all) {
    for (const l of p.lines) {
      if (l.left < 1 || l.right > W - 1 || l.top < -2 || l.bottom > H + 2) { say('OFF SCREEN', p); break; }
      // Out of its own box: a column that is too narrow for a word.
      let box = p.node;
      while (win.getComputedStyle(box).display === 'inline') box = box.parentElement;
      const b = box.getBoundingClientRect();
      if (l.right > b.right + 1.5 || l.left < b.left - 1.5) { say('STICKS OUT', p, ` by ${Math.max(l.right - b.right, b.left - l.left).toFixed(0)}`); break; }
      let cut = false;
      for (let a = p.node; a && a !== document.body; a = a.parentElement) {
        const o = win.getComputedStyle(a);
        if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
        const c = a.getBoundingClientRect(), scrolls = /auto|scroll/.test(o.overflowY);
        if (l.right > c.right + 1 || l.left < c.left - 1 || (!scrolls && (l.bottom > c.bottom + 3 || l.top < c.top - 3))) { say('CUT', p, ` by ${path(a)}`); cut = true; break; }
        if (scrolls) break;
      }
      if (cut) break;
    }
  }
  // One text over another. Lines are set tight, so a little of the empty room above the letters may be shared.
  for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) {
    const a = all[i], b = all[k];
    if (a.node.contains(b.node) && a.node !== b.node ? false : a.node === b.node) continue;
    if (/note/.test(a.node.className + b.node.className) && !/slider|keys/.test(a.node.className + b.node.className)) continue;
    const hit = a.lines.some((x) => b.lines.some((y) => {
      const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
      return w > 2 && h > 0.45 * Math.min(x.bottom - x.top, y.bottom - y.top);
    }));
    if (hit) say('OVER', a, ` over "${b.text.slice(0, 40)}"`);
  }
  // Sheets, signs and panels that touch each other.
  const boxes = [...document.querySelectorAll('.sheet, .data, .sign, .nameplate, .card, .cards, .ticket, .hud > .times, .hud > .race, .hud > .test, .hud > .map, .hud > .cluster, .hud > .aim, .hud > .gap, .hud > .message.on, .lamps, .readout, .hints > *, .replay header, .replay footer, .replay .note, .touchbar button, .pedals button, .binds, .binds-foot > *')]
    .filter((n) => !upright() && shown(n) && n.getBoundingClientRect().width && (!card || card.contains(n)) && !(gt.app.front.open && !gt.app.front.root.hidden && !gt.app.front.top.root.contains(n)));
  for (let i = 0; i < boxes.length; i++) for (let k = i + 1; k < boxes.length; k++) {
    const [a, b] = [boxes[i], boxes[k]];
    if (a.contains(b) || b.contains(a)) continue;
    const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
    const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (w > 1.5 && h > 1.5) found.push(`TOUCH [${path(a)}] and [${path(b)}] ${w.toFixed(0)}x${h.toFixed(0)}`);
  }
  // Lists that need a scroll bar, and sheets whose end is cut off.
  const scrolls = [...document.querySelectorAll('.rows, .sliders, .groups, .stages, .sheet, .data, .screen')]
    .filter((n) => !upright() && shown(n) && (!card || card.contains(n)) && n.scrollHeight > n.clientHeight + 2 && (!gt.app.front.open || gt.app.front.top.root.contains(n)));
  for (const n of scrolls) found.push(`${/auto|scroll/.test(win.getComputedStyle(n).overflowY) ? 'SCROLLS' : 'TOO TALL'} [${path(n)}] ${n.scrollHeight - n.clientHeight}`);
  return { found, all };
}

/** Texts that break into more lines than the Russian ones, which the screens were drawn for. Running text may. */
const RUNNING = /^(p|dd)$/;

/**
 * Steps through the screens. What is reported once is not repeated for the next screen, and what the Russian screen has
 * in the same place is reported only for Russian.
 */
export async function check(only = '') {
  const out = [], seen = new Set();
  let n = 0;
  mod.keys.keys.reset();
  for (const [name, setup, again] of scenes()) {
    const wanted = name.startsWith(only);
    // Later screens are built on earlier ones of the same group.
    if (only && name.split('/')[0] !== only.split('/')[0]) continue;
    try {
      cover(null);
      await setup();
      let base = null, old = null;
      for (const l of LANGS) {
        await gt.lang(l);
        again?.();
        // Roman letters of a new language may still be on their way.
        await win.document.fonts.ready;
        const { found, all } = measure();
        n++;
        const lines = Object.fromEntries(all.map((p, i) => [`${path(p.node)} ${all.filter((q, k) => k < i && path(q.node) === path(p.node)).length}`, p]));
        base ??= lines;
        for (const [k, p] of Object.entries(lines)) if (!RUNNING.test(p.node.tagName.toLowerCase()) && base[k] && p.lines.length > base[k].lines.length) found.push(`WRAPS [${path(p.node)}] "${p.text.slice(0, 70)}" ${p.lines.length} lines, Russian ${base[k].lines.length}`);
        const kinds = found.map((text) => text.replace(/"[^"]*"/g, '').replace(/\d+/g, ''));
        old ??= new Set(kinds);
        if (wanted) for (const [i, text] of found.entries()) {
          if (l !== 'ru' && old.has(kinds[i])) continue;
          if (seen.has(`${l} ${text}`)) continue;
          seen.add(`${l} ${text}`);
          out.push(`${l} ${name}: ${text}`);
        }
      }
    } catch (e) {
      out.push(`!! ${name}: ${e.stack?.split('\n').slice(0, 3).join(' | ')}`);
    }
  }
  cover(null);
  return { size: size.join('x'), measured: n, found: out };
}

/** Draws what lies under the page. A background tab does not do it by itself. */
const picture = () => {
  const { ctx } = gt.app;
  if (!ctx) gt.app.frame(0.5);
  else if (ctx.playback) gt.app.post.render(gt.app.scene, gt.app.camera);
  else gt.app.present(0);
};

/** One screen in one language, to look at. */
export async function show(name, l) {
  mod.keys.keys.reset();
  for (const [key, setup, again] of scenes()) {
    if (key.split('/')[0] !== name.split('/')[0]) continue;
    if (key !== name && !/^(times|town|market|dealer|workshop|hud|pause|results|replay|test|keys|phone)/.test(key)) continue;
    cover(null);
    await setup();
    if (key !== name) continue;
    await gt.lang(l);
    again?.();
    await win.document.fonts.ready;
    // Cars and pictures of the showroom come a little later.
    for (let i = 0; i < 8; i++) {
      await wait(60);
      picture();
    }
    again?.();
    return `${name} ${l}`;
  }
  throw new Error(`No screen "${name}"`);
}
/** Four copies of a screen, one per language: the picture of the canvas and the page over it, without the game. */
export async function sheet(name, scale = Math.min(innerWidth / 2 / size[0], innerHeight / 2 / size[1])) {
  const copies = [];
  for (const l of LANGS) {
    await show(name, l);
    picture();
    const image64 = win.document.querySelector('#view').toDataURL('image/jpeg', 0.9);
    const page = win.document.documentElement.cloneNode(true);
    page.querySelectorAll('script').forEach((n) => n.remove());
    const image = page.querySelector('#view');
    image.replaceWith(Object.assign(document.createElement('img'), { src: image64, style: 'position:fixed;inset:0;width:100%;height:100%' }));
    copies.push(`<!doctype html>${page.outerHTML}`);
  }
  document.querySelector('#copies')?.remove();
  const box = Object.assign(document.createElement('div'), { id: 'copies' });
  box.style.cssText = 'position:fixed;inset:0;background:#000;z-index:9';
  const loaded = copies.map((srcdoc, i) => {
    const f = document.createElement('iframe');
    f.style.cssText = `border:0;position:absolute;width:${size[0]}px;height:${size[1]}px;transform-origin:0 0;transform:scale(${scale});left:${(i % 2) * size[0] * scale}px;top:${Math.floor(i / 2) * size[1] * scale}px`;
    f.srcdoc = srcdoc;
    box.append(f);
    return new Promise((done) => (f.onload = done));
  });
  document.body.append(box);
  await Promise.all(loaded);
  await Promise.all([...box.children].map((f) => f.contentDocument.fonts.ready));
  return name;
}
export const names = () => [...scenes()].map(([name]) => name);
export const game = () => gt;
