import { LAPS, LEVELS, MAX_RIVALS, readSetup, type QuickSetup } from '../../career/arcade';
import { paintsOf } from '../../career/catalog';
import { peaks } from '../../career/measure';
import { dressed } from '../../career/tune';
import { load, save } from '../../core/storage';
import { CARS, carById } from '../../data/cars';
import { TRACKS, trackById } from '../../data/tracks';
import { formatTime } from '../../game/laps';
import { net } from '../../ghost/net';
import type { Rival, Who } from '../../ghost/who';
import { T } from '../../i18n';
import { hints } from '../../input/hints';
import type { CarSpec } from '../../sim/spec';
import { arrows, choice, turn } from '../choice';
import { el, svg } from '../dom';
import { QuickDrive } from '../drive';
import { figures, show } from '../figures';
import { Screen, type Front } from '../front';
import { MAKER_COLOR, button, paintName } from '../kit';
import { trackShape } from '../map';
import { item } from '../nav';
import { TimesScreen } from './times';

/** The choice of this visit: it outlives the screen even if the browser keeps nothing. */
let last: QuickSetup | null = null;
/** Taken from the table of times, for as long as the page is open. */
let rival: Rival | null = null;

export const chosen = (): QuickSetup => last ?? readSetup(load('quick', null));

function choose(s: Partial<QuickSetup>): QuickSetup {
  save('quick', (last = { ...chosen(), ...s }));
  return last;
}

/** The colour a car was last driven in here, or its own. */
export const painted = (car: CarSpec): CarSpec => ({ ...car, paint: chosen().paints[car.id] ?? car.paint });

/** Whom a free drive may meet there: the table needs a server, and its rival belongs to one track. */
function company(track: string): Who[] {
  return ['none', 'mine', ...(net.online.accounts ? (['best'] as const) : []), ...(rival?.track === track ? (['rival'] as const) : [])];
}

/** The choice, or the player's own ghost where that one cannot come. */
const met = ({ ghost, track }: QuickSetup): Who => (company(track).includes(ghost) ? ghost : 'mine');

async function freeDrive({ app }: Front, car: CarSpec, setup: QuickSetup): Promise<void> {
  await app.goTo(setup.track);
  app.ghosts.meet(met(setup), rival);
  await app.start(dressed(car, trackById(setup.track)));
}

/** From the table of times straight to the road, against that lap or against one's own. */
export function challenge(front: Front, track: string, car: string, against: Rival | null): Promise<void> {
  if (against) rival = against;
  return freeDrive(front, painted(carById(car)), choose({ track, race: false, ghost: against ? 'rival' : 'mine' }));
}

/** A race or a free drive with any car, no progress. The last choice stands ready: Enter on the car starts right away. */
export class QuickScreen extends Screen {
  private index: number;
  private setup = chosen();

  constructor(front: Screen['front']) {
    super(front, 'quick');
    this.index = Math.max(0, CARS.findIndex((c) => c.id === front.app.settings.car));
    this.cursor = CARS[this.index].id;
  }

  private get car(): CarSpec {
    return painted(CARS[this.index]);
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: -0.07, y: 0.04, dist: 13 });
    // The table of times may have sent the player elsewhere in the meantime.
    this.setup = chosen();
    this.index = Math.max(0, CARS.findIndex((c) => c.id === this.front.app.settings.car));
    this.present();
  }

  private present(): void {
    const { showroom } = this.front.app;
    showroom.setRing(MAKER_COLOR[this.car.maker]);
    void showroom.show(this.car);
  }

  private pick(i: number): void {
    if (i === this.index) return;
    this.index = i;
    this.front.app.change({ car: CARS[i].id });
    this.present();
    this.refresh();
  }

  private change(s: Partial<QuickSetup>): void {
    this.setup = choose(s);
    this.refresh();
  }

  private start(): Promise<void> {
    const { front, car, setup } = this;
    return setup.race ? new QuickDrive(front, car, setup).begin() : freeDrive(front, car, setup);
  }

  /** Where and how: the track with its map, then one line per choice. */
  private race(): HTMLElement {
    const { setup, front } = this;
    const q = T.quick;
    const { track } = front.app.venueOf(setup.track);
    const shape = trackShape(track, 60);
    const place = (dir: number): void => this.change({ track: turn(TRACKS.map((t) => t.id), setup.track, dir) });
    const only = (change: (dir: number) => void): ((dir: number) => void) | null => (setup.race ? change : null);
    const counts = Array.from({ length: MAX_RIVALS }, (_, i) => i + 1);
    const who = met(setup);
    return el('section.sheet.setup', {},
      item(el(`button.place${track.data.road === 'gravel' ? '.dirt' : ''}` as 'button', { type: 'button', tabindex: '-1' },
        svg('svg', { viewBox: `${shape.x} ${shape.z} ${shape.w} ${shape.h}` }, svg('path', { d: shape.d, class: 'casing' }), svg('path', { d: shape.d, class: 'road' })),
        arrows(T.tracks[setup.track][0], place),
        el('span', {}, `${T.tracks[setup.track][1]}, ${T.distance(track.length)}`),
        ...(track.data.road === 'gravel' ? [el('em', {}, T.quick.kit)] : [])),
      { key: 'track', pick: () => place(1), slide: place }),
      el('div.choices', {},
        choice('mode', q.mode, setup.race ? q.race : q.free, () => this.change({ race: !setup.race })),
        setup.race
          ? choice('level', q.level, q.levels[setup.level], (dir) => this.change({ level: turn(LEVELS.map((_, i) => i), setup.level, dir) }))
          : choice('ghost', T.ghost.name, who === 'rival' ? rival!.nickname : T.ghost.who[who], (dir) => this.change({ ghost: turn(company(setup.track), who, dir) })),
        choice('rivals', q.rivals, String(setup.rivals), only((dir) => this.change({ rivals: turn(counts, setup.rivals, dir) }))),
        choice('laps', q.laps, String(setup.laps), only((dir) => this.change({ laps: turn(LAPS, setup.laps, dir) })))),
      // The sheet stands between half of the cars and their colours: left from here leads to them.
      item(button('go', setup.race ? q.go : q.goFree, () => {}, 'big'), { key: 'go', pick: () => void this.start(), slide: (dir) => {
        const paint = dir < 0 && front.nav.find(`paint ${this.car.paint}`);
        if (paint) front.nav.to(paint);
      } }));
  }

  render(): (Node | string)[] {
    const { car } = this;
    const f = figures(CARS[this.index], this.refresh);
    const fact = (value: string, unit: string, note: string): HTMLElement => el('div.fact', {}, el('b', {}, value), el('span', {}, unit), el('i', {}, note));
    const colours = paintsOf(CARS[this.index]);
    const paints = el('div.swatches', {}, ...colours.map((p, i) =>
      item(el(`button.swatch${p.color === car.paint ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1', title: paintName(p.name), style: `--c:${p.color}` }), {
        key: `paint ${p.color}`,
        // Past the last colour lies the next car, and a held key would run on through all of them.
        slide: (dir) => {
          const next = this.front.nav.find(`paint ${colours[i + dir]?.color}`);
          if (next) this.front.nav.to(next);
        },
        pick: () => {
          this.change({ paints: { ...this.setup.paints, [car.id]: p.color } });
          this.present();
        },
      })));
    const cards = el('div.cards', {}, ...CARS.map((c, i) =>
      item(
        el(`button.tab${i === this.index ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1', style: `--maker:${MAKER_COLOR[c.maker]}` },
          el('i', {}, c.maker), el('b', {}, c.name), el('span', {}, `${peaks(c).hp.toFixed(0)} ${T.units.power}`)),
        // The mouse picks with the first click and starts with the button; keys start from the card.
        { key: c.id, calm: true, focus: () => this.pick(i), pick: () => (this.index === i ? void this.start() : this.pick(i)) },
      )));
    const foot = this.hints(true);
    foot.append(el('span.keys-note', {}, hints.short()));
    return [
      el('header.bar', {}, el('h1', {}, T.menu.quick), el('p', {}, T.quick.pick)),
      el(
        'section.card', {},
        el('p.maker', {}, `${car.maker}, ${car.year}`),
        el('h1', {}, car.name),
        el('p.layout', {}, T.layout[car.layout]),
        el(
          'div.facts', {},
          fact(show('hp', f.hp), T.units.power, T.rpm(f.hpRpm ?? 0)),
          fact(show('nm', f.nm), T.units.torque, T.rpm(f.nmRpm ?? 0)),
          fact(String(car.mass), T.units.mass, `${T.balance} ${Math.round(car.frontWeight * 100)}:${Math.round(100 - car.frontWeight * 100)}`),
          fact(show('t100', f.t100), T.units.second, T.zeroTo100),
        ),
        paints,
        el('p.record', {}, `${T.quick.best(car.name)}: ${formatTime(this.front.app.bestLap(car, this.setup.track))}`),
        button('times', T.menu.times, () => this.front.go(new TimesScreen(this.front, this.setup.track, car.id)), 'plain'),
      ),
      this.race(),
      cards,
      foot,
    ];
  }
}
