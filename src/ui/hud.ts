import { S } from '../core/carstate';
import { load } from '../core/storage';
import { formatTime } from '../game/laps';
import { hundredths, type TestRun } from '../career/licences';
import type { Participant, Session } from '../game/session';
import type { Company } from '../ghost/module';
import { T } from '../i18n';
import { hints } from '../input/hints';
import { el, setText, svg } from './dom';
import { chip, medal, seconds } from './kit';
import { trackShape } from './map';

/** Dial geometry: degrees clockwise from straight down. */
const DIAL_FROM = 50;
const DIAL_SPAN = 250;
const R = 84;

const polar = (deg: number, r: number): [number, number] => {
  const a = ((deg + 90) * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};

const arc = (from: number, to: number, r: number): string => {
  const [x0, y0] = polar(from, r), [x1, y1] = polar(to, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** Text changes at most this often, s: repainting it every frame costs whole milliseconds. */
const TEXT_PERIOD = 0.045;

/** The gap to a ghost changes this often, s: hundredths that run with the clock cannot be read. */
const GAP_PERIOD = 0.2;

/** Seconds the green lamps stay after the start. */
const GREEN = 1.3;

/** Whoever stands still for this long, s, does not know what to press. */
const IDLE = 4;

interface RaceBlock {
  session: Session;
  /** Rows of the order, first place on top. */
  rows: { root: HTMLElement; chip: HTMLElement; name: HTMLElement; gap: HTMLElement }[];
  dots: HTMLElement[];
  lastLap: boolean;
}

/** Overlay on the road: tachometer with speed and gear, lap times, map, and the race or the licence test. */
export class Hud {
  readonly root = el('div.hud');
  /** Set on a phone: what steers there. The hints name the screen instead of keys. */
  touch: 'finger' | 'tilt' | null = null;
  private readonly speed = el('b.speed', {}, '0');
  private readonly gear = el('b.gear', {}, 'N');
  private readonly mode = el('span.mode');
  private readonly now = el('b');
  private readonly best = el('b');
  private readonly last = el('b');
  private readonly lapNo = el('b');
  private readonly message = el('div.message');
  /** The needle and the dot are layers of their own, so moving them repaints nothing. */
  private readonly needle = svg('svg', { viewBox: '-100 -100 200 200', class: 'needle' });
  private readonly dot = el('i.me');
  /** World position to percent of the map width. */
  private toMap: (x: number, z: number) => [number, number] = () => [0, 0];
  private textIn = 0;
  private readonly dial: HTMLElement;
  private readonly map: HTMLElement;
  private messageLeft = 0;
  private maxRpm = 8000;

  private readonly times: HTMLElement;
  private readonly place = el('b');
  private readonly field = el('span');
  private readonly raceLap = el('b');
  private readonly order = el('div.order');
  private readonly raceBox: HTMLElement;
  private readonly lamps = el('div.lamps', {}, el('i'), el('i'), el('i'));
  private readonly testBox = el('div.test');
  /** Name of the test and times of its medals. */
  private testCard: (() => (Node | string)[]) | null = null;
  private readonly clock = el('b.clock');
  private readonly aim = el('div.aim');
  private aimText = '';
  private clockAt = -1;
  private raceBlock: RaceBlock | null = null;
  /** How far the ghost is ahead or behind, and where it is on the map. */
  private readonly gapName = el('span');
  private readonly gapTime = el('b');
  private readonly gapBox = el('div.gap', {}, this.gapName, this.gapTime);
  private readonly ghostDot = el('i.ghost');
  private gapIn = 0;
  /** Seconds the player has been standing still. */
  private idle = 0;
  /** Words that stay on the glass from the start to the end, and where they come from. */
  private readonly labels: [node: HTMLElement, read: () => string][] = [];

  constructor() {
    const label = (cls: string, read: () => string): HTMLElement => {
      const node = el(`span${cls}` as 'span', {}, read());
      this.labels.push([node, read]);
      return node;
    };
    const row = (name: () => string, value: HTMLElement, cls = ''): HTMLElement => el(`div.row${cls}` as 'div', {}, label('', name), value);
    this.dial = el('div.dial');
    this.map = el('div.map');
    this.times = el('div.times', {}, row(() => T.lap, this.lapNo), row(() => T.time, this.now, '.now'), row(() => T.best, this.best, '.best'), row(() => T.last, this.last));
    this.raceBox = el('div.race', {}, el('div.place', {}, this.place, this.field), el('div.lap', {}, label('', () => T.lap), this.raceLap), this.order);
    this.root.append(
      this.times,
      this.raceBox,
      this.testBox,
      this.map,
      this.lamps,
      this.aim,
      this.gapBox,
      this.message,
      el('div.cluster', {}, this.dial, el('div.readout', {}, this.speed, label('.unit', () => T.units.speed)), el('div.gearbox', {}, this.gear, this.mode)),
    );
  }

  /** Builds the dial and the map for the car and track of this session. */
  attach(session: Session, me: Participant): void {
    const { engine } = me.car.spec;
    this.maxRpm = Math.ceil((engine.limiterRpm + 500) / 1000) * 1000;
    const at = (rpm: number): number => DIAL_FROM + (rpm / this.maxRpm) * DIAL_SPAN;
    const face = svg('svg', { viewBox: '-100 -100 200 200' });
    face.append(
      svg('circle', { r: 97, class: 'face' }),
      svg('path', { d: arc(DIAL_FROM, at(this.maxRpm), R), class: 'scale' }),
      svg('path', { d: arc(at(engine.redlineRpm), at(this.maxRpm), R - 3), class: 'red' }),
    );
    for (let rpm = 0; rpm <= this.maxRpm; rpm += 500) {
      const major = rpm % 1000 === 0;
      const [x0, y0] = polar(at(rpm), R), [x1, y1] = polar(at(rpm), R - (major ? 13 : 7));
      const hot = rpm >= engine.redlineRpm;
      face.append(svg('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: `tick${major ? ' major' : ''}${hot ? ' hot' : ''}` }));
      if (major) {
        const [tx, ty] = polar(at(rpm), R - 24);
        const label = svg('text', { x: tx, y: ty + 5.5, class: hot ? 'hot' : '' });
        label.textContent = String(rpm / 1000);
        face.append(label);
      }
    }
    this.needle.replaceChildren(svg('path', { d: 'M-2.6 -14L-1 79L1 79L2.6 -14Z' }), svg('circle', { r: 7 }));
    this.dial.replaceChildren(face, this.needle);

    const { track } = session;
    const shape = trackShape(track);
    this.toMap = (x, z) => [((x - shape.x) / shape.w) * 100, ((z - shape.z) / shape.w) * 100];
    const view = svg('svg', { viewBox: `${shape.x} ${shape.z} ${shape.w} ${shape.h}` });
    const lx = track.tz[0], lz = -track.tx[0];
    view.append(
      svg('path', { d: shape.d, class: 'halo' }),
      svg('path', { d: shape.d, class: 'road' }),
      svg('line', { x1: track.px[0] - lx * 26, y1: track.pz[0] - lz * 26, x2: track.px[0] + lx * 26, y2: track.pz[0] + lz * 26, class: 'line' }),
    );
    this.map.replaceChildren(view, this.ghostDot, this.dot);
    this.textIn = 0;
    this.message.classList.remove('on');
    this.messageLeft = 0;
    this.raceBlock = null;
    this.testCard = null;
    this.idle = 0;
    this.times.hidden = false;
    this.times.classList.remove('short');
    this.raceBox.hidden = this.testBox.hidden = this.lamps.hidden = this.aim.hidden = this.gapBox.hidden = this.ghostDot.hidden = true;
  }

  /** Everything that is not written anew in every frame, in the language of now. A message that is up runs out by itself. */
  relabel(): void {
    for (const [node, read] of this.labels) setText(node, read());
    if (this.raceBlock) setText(this.field, T.hud.of(this.raceBlock.session.participants.length));
    if (this.testCard) this.testBox.replaceChildren(...this.testCard());
    this.clockAt = -1;
    this.textIn = this.gapIn = 0;
  }

  /** Switches the overlay to a race. Call after `attach`. */
  race(session: Session): void {
    if (!session.race) return;
    const rows = session.participants.map(() => {
      const row = { root: el('div'), chip: chip('#000'), name: el('span'), gap: el('b') };
      row.root.append(row.chip, row.name, row.gap);
      return row;
    });
    this.order.replaceChildren(...rows.map((r) => r.root));
    const dots = session.participants.slice(1).map((p) => el('i.rival', { style: `--c:${p.entry.paint ?? p.entry.spec.paint}` }));
    this.dot.before(...dots);
    this.raceBlock = { session, rows, dots, lastLap: false };
    setText(this.field, T.hud.of(session.participants.length));
    this.times.classList.add('short');
    this.raceBox.hidden = this.lamps.hidden = false;
    this.updateRace(this.raceBlock);
    if (!load('raced', false)) this.say(this.touch ? T.touch.drive[this.touch] : hints.drive(), session.race.rules.countdown);
  }

  private updateRace(block: RaceBlock): void {
    const { session, rows, dots } = block;
    const race = session.race!;
    const at = race.standings.findIndex((st) => st.index === 0);
    const me = race.standings[at];
    // Gaps are from the player: that is what matters while driving. They add up from car to car, so the
    // neighbours show the time that lies between them and the player right now.
    const gaps = race.standings.map(() => 0);
    for (let i = at - 1; i >= 0; i--) gaps[i] = gaps[i + 1] - race.standings[i + 1].interval;
    for (let i = at + 1; i < gaps.length; i++) gaps[i] = gaps[i - 1] + race.standings[i].interval;
    setText(this.place, String(me.position));
    setText(this.raceLap, `${me.lap}/${race.rules.laps}`);
    race.standings.forEach((st, i) => {
      const row = rows[i];
      const { entry } = session.participants[st.index];
      row.chip.style.setProperty('--c', entry.paint ?? entry.spec.paint);
      row.root.className = st.index === 0 ? 'me' : '';
      setText(row.name, entry.name ?? T.results.you);
      // Behind the wheel a tenth is exact enough.
      setText(row.gap, i === at || race.phase === 'grid' ? '' : `${i < at ? '−' : '+'}${T.decimal(Math.abs(gaps[i]), 1)}`);
    });
    dots.forEach((dot, i) => {
      const { state } = session.participants[i + 1];
      const [x, y] = this.toMap(state[S.x], state[S.z]);
      dot.style.transform = `translate(${x.toFixed(2)}cqw, ${y.toFixed(2)}cqw)`;
    });
    const green = race.phase !== 'grid';
    this.lamps.hidden = green && race.time > GREEN;
    this.lamps.classList.toggle('green', green);
    [...this.lamps.children].forEach((lamp, i) => lamp.classList.toggle('on', green || race.countdown <= race.rules.countdown - i * (race.rules.countdown / 3) - 0.01));
    if (green && race.time < 0.1) this.say(T.hud.go, GREEN);
    const lastLap = race.rules.laps > 1 && me.lap === race.rules.laps;
    if (lastLap && !block.lastLap) this.say(T.hud.finalLap, 2.5);
    block.lastLap = lastLap;
  }

  /** Switches the overlay to a licence test: its name and the times of gold, silver and bronze. */
  test(run: TestRun, title: () => string, medals: readonly number[]): void {
    this.times.hidden = true;
    this.testBox.hidden = false;
    this.testCard = () => [el('p', {}, title()), this.clock, el('div.medals', {}, ...medals.map((t, i) => el('span', {}, medal(3 - i), seconds(t))))];
    this.testBox.replaceChildren(...this.testCard());
    this.aimText = '';
    this.clockAt = -1;
    this.message.classList.remove('on');
    this.messageLeft = 0;
    this.showTest(run, 0, medals);
  }

  /** Once a frame while a test runs. */
  showTest(run: TestRun, speed: number, medals: readonly number[]): void {
    if (run.phase === 'running' && run.time - this.clockAt < TEXT_PERIOD) return;
    this.clockAt = run.done ? -1 : run.time;
    const { zone } = run.test;
    const left = run.distance - run.progress;
    this.aim.hidden = run.done;
    const inZone = zone !== undefined && left <= 0;
    const text = run.phase === 'ready' ? T.hud.ready : inZone ? T.hud.inZone : `${zone === undefined ? T.hud.toFinish : T.hud.toZone} ${T.distance(left)}`;
    if (text !== this.aimText) setText(this.aim, (this.aimText = text));
    this.aim.classList.toggle('hot', inZone && speed > 0.3);
    setText(this.clock, seconds(run.time));
    const shown = hundredths(run.time);
    this.testBox.querySelectorAll('.medals span').forEach((n, i) => n.classList.toggle('gone', shown > medals[i]));
  }

  /** Once a frame: the ghost that drives along, if there is one. */
  meet({ gap, name, x, z }: Company, dt: number): void {
    this.ghostDot.hidden = Number.isNaN(x);
    if (!this.ghostDot.hidden) {
      const [mx, my] = this.toMap(x, z);
      this.ghostDot.style.transform = `translate(${mx.toFixed(2)}cqw, ${my.toFixed(2)}cqw)`;
    }
    const shown = !this.gapBox.hidden;
    this.gapBox.hidden = gap === null;
    if (gap === null || ((this.gapIn -= dt) > 0 && shown)) return;
    this.gapIn = GAP_PERIOD;
    const off = Math.round(gap * 100);
    setText(this.gapName, name ?? T.ghost.name);
    setText(this.gapTime, `${off < 0 ? '−' : off ? '+' : ''}${T.decimal(Math.abs(off) / 100, 2)}`);
    this.gapBox.classList.toggle('ahead', off < 0);
  }

  say(text: string, seconds = 2.2): void {
    setText(this.message, text);
    this.message.classList.add('on');
    this.messageLeft = seconds;
  }

  /** Tells whoever stands still on the road what to press: the keys, or the way out if the gas does not help. A test says it by itself. */
  private watchIdle({ state, car }: Participant, dt: number): void {
    const race = this.raceBlock?.session.race;
    const waits = !this.testBox.hidden || (race && race.phase !== 'racing');
    // A car on its roof gets up by itself: nothing to press.
    this.idle = waits || car.up.y < 0.5 || Math.abs(state[S.speed]) > 0.5 ? 0 : this.idle + dt;
    if (this.idle < IDLE) return;
    this.idle = 0;
    if (this.touch) this.say(car.controls.throttle > 0.3 ? T.touch.stuck : T.touch.drive[this.touch], IDLE - 1);
    else this.say(car.controls.throttle > 0.3 ? hints.stuck() : hints.drive(), IDLE - 1);
  }

  update(me: Participant, dt: number): void {
    const { state, laps, car } = me;
    const deg = DIAL_FROM + (Math.min(state[S.rpm], this.maxRpm) / this.maxRpm) * DIAL_SPAN;
    this.needle.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    const [mx, my] = this.toMap(state[S.x], state[S.z]);
    this.dot.style.transform = `translate(${mx.toFixed(2)}cqw, ${my.toFixed(2)}cqw)`;
    if (this.messageLeft > 0 && (this.messageLeft -= dt) <= 0) this.message.classList.remove('on');
    this.watchIdle(me, dt);
    if ((this.textIn -= dt) > 0) return;
    this.textIn = TEXT_PERIOD;
    if (this.raceBlock) this.updateRace(this.raceBlock);
    setText(this.speed, String(Math.round(Math.abs(state[S.speed]) * 3.6)));
    const gear = state[S.gear];
    setText(this.gear, gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear));
    setText(this.mode, `${car.assists.automatic ? T.auto : T.manual}${car.assists.tractionControl > 0 ? ` ${T.tc}` : ''}`);
    this.dial.classList.toggle('shift', state[S.rpm] > car.spec.engine.redlineRpm * 0.97);
    setText(this.now, laps.running ? formatTime(laps.current) : this.raceBlock ? formatTime(0) : T.outLap);
    setText(this.best, formatTime(laps.best));
    setText(this.last, formatTime(laps.last));
    setText(this.lapNo, String(laps.laps + (laps.running ? 1 : 0)));
  }
}
