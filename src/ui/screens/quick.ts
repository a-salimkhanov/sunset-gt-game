import { paintsOf } from '../../career/catalog';
import { peaks } from '../../career/measure';
import { CARS } from '../../data/cars';
import { formatTime } from '../../game/laps';
import type { CarSpec } from '../../sim/spec';
import { el } from '../dom';
import { figures, show } from '../figures';
import { Screen } from '../front';
import { MAKER_COLOR, button } from '../kit';
import { item } from '../nav';
import { T } from '../strings';

/** Free drive: every car, no progress. Enter on a car starts right away. */
export class QuickScreen extends Screen {
  private index: number;
  /** Chosen paint per car, for this visit. */
  private readonly paint = new Map<string, string>();

  constructor(front: Screen['front']) {
    super(front, 'quick');
    this.index = Math.max(0, CARS.findIndex((c) => c.id === front.app.settings.car));
    this.cursor = CARS[this.index].id;
  }

  private get car(): CarSpec {
    const car = CARS[this.index];
    return { ...car, paint: this.paint.get(car.id) ?? car.paint };
  }

  override enter(): void {
    this.front.app.showroom.pose({ y: 0.06 });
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
    this.present();
    this.refresh();
  }

  private start(): void {
    void this.front.app.start(this.car);
  }

  render(): (Node | string)[] {
    const { car } = this;
    const f = figures(CARS[this.index], this.refresh);
    const fact = (value: string, unit: string, note: string): HTMLElement => el('div.fact', {}, el('b', {}, value), el('span', {}, unit), el('i', {}, note));
    const colours = paintsOf(CARS[this.index]);
    const paints = el('div.swatches', {}, ...colours.map((p, i) =>
      item(el(`button.swatch${p.color === car.paint ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1', title: p.name, style: `--c:${p.color}` }), {
        key: `paint ${p.color}`,
        // Past the last colour lies the next car, and a held key would run on through all of them.
        slide: (dir) => {
          const next = this.front.nav.find(`paint ${colours[i + dir]?.color}`);
          if (next) this.front.nav.to(next);
        },
        pick: () => {
          this.paint.set(car.id, p.color);
          this.present();
          this.refresh();
        },
      })));
    const cards = el('div.cards', {}, ...CARS.map((c, i) =>
      item(
        el(`button.tab${i === this.index ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1', style: `--maker:${MAKER_COLOR[c.maker]}` },
          el('i', {}, c.maker), el('b', {}, c.name), el('span', {}, `${peaks(c).hp.toFixed(0)} ${T.power}`)),
        // The mouse picks with the first click and starts with the button; keys start from the card.
        { key: c.id, calm: true, focus: () => this.pick(i), pick: () => (this.index === i ? this.start() : this.pick(i)) },
      )));
    return [
      el('header.bar', {}, el('h1', {}, T.menu.quick), el('p', {}, T.pick)),
      el(
        'section.card', {},
        el('p.maker', {}, `${car.maker}, ${car.year}`),
        el('h1', {}, car.name),
        el('p.layout', {}, T.layout[car.layout]),
        el(
          'div.facts', {},
          fact(show('hp', f.hp), T.power, `${f.hpRpm} об/мин`),
          fact(show('nm', f.nm), T.torque, `${f.nmRpm} об/мин`),
          fact(String(car.mass), T.mass, `${T.balance} ${Math.round(car.frontWeight * 100)}:${Math.round(100 - car.frontWeight * 100)}`),
          fact(show('t100', f.t100), 'с', T.zeroTo100),
        ),
        paints,
        el('p.record', {}, `${T.best}: ${formatTime(this.front.app.bestLap(car))}`),
        button('go', T.start, () => this.start(), 'big'),
      ),
      el('dl.help', {}, ...T.help.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      cards,
      this.hints(),
    ];
  }
}
