import type { Career } from '../../career/career';
import { offer, paintsOf } from '../../career/catalog';
import { newCars } from '../../career/market';
import { T, money } from '../../i18n';
import type { CarSpec } from '../../sim/spec';
import { el } from '../dom';
import { dyno, figureTable, figures } from '../figures';
import { Screen } from '../front';
import { MAKER_COLOR, button, makerMark, paintName } from '../kit';
import { item } from '../nav';

/** Showroom of one maker: a brochure page per model. */
export class DealerScreen extends Screen {
  private readonly cars: readonly CarSpec[];
  private index = 0;
  private paint: string;

  constructor(front: Screen['front'], private readonly maker: string) {
    super(front, 'dealer');
    this.cars = newCars(maker);
    this.paint = this.cars[0].paint;
    this.cursor = this.cars[0].id;
    this.root.style.setProperty('--maker', MAKER_COLOR[maker]);
  }

  private get career(): Career {
    return this.front.career!;
  }

  private get car(): CarSpec {
    return { ...this.cars[this.index], paint: this.paint };
  }

  override enter(): void {
    const { showroom } = this.front.app;
    showroom.pose({ x: 0.42, y: 0.26, dist: 11.5 });
    showroom.setRing(MAKER_COLOR[this.maker]);
    void showroom.show(this.car);
  }

  override back(): void {
    this.front.app.showroom.setRing();
    super.back();
  }

  private look(i: number): void {
    if (i === this.index) return;
    this.index = i;
    this.paint = this.cars[i].paint;
    void this.front.app.showroom.show(this.car);
    this.refresh();
  }

  private buy(): void {
    const { front, career, car } = this;
    const { price } = offer(car.id);
    const left = career.state.credits - price;
    if (left < 0) return front.say(T.noMoney(-left));
    front.ask(() => ({
      title: T.market.ask(`${car.maker} ${car.name}`), text: T.market.deal(price, left), yes: T.dealer.buy, no: T.cancel,
      onYes: () => {
        if (!career.buyNew(car.id, car.paint)) return;
        front.app.showroom.setRing();
        front.say(T.market.bought);
        front.back();
      },
    }));
  }

  render(): (Node | string)[] {
    const { car, career } = this;
    const { credits, cars } = career.state;
    const models = el('div.rows', {}, ...this.cars.map((c, i) =>
      item(
        el(`button.line${i === this.index ? '.on' : ''}${offer(c.id).price > credits ? '.dear' : ''}` as 'button', { type: 'button', tabindex: '-1' },
          el('b', {}, c.name, ...(cars.some((o) => o.model === c.id) ? [el('em', {}, T.dealer.have)] : [])),
          el('span', {}, T.layout[c.layout]), el('strong', {}, money(offer(c.id).price))),
        {
          key: c.id,
          calm: true,
          focus: () => this.look(i),
          // On to the colours of this car: the way down would lead through the other cars and choose the last one.
          pick: () => {
            this.look(i);
            const next = this.front.nav.find(`paint ${this.paint}`);
            if (next) this.front.nav.to(next);
          },
        },
      )));
    const paints = paintsOf(this.cars[this.index]);
    const swatches = el('div.swatches', {}, ...paints.map((p) =>
      item(el(`button.swatch${p.color === this.paint ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1', title: paintName(p.name), style: `--c:${p.color}` }), {
        key: `paint ${p.color}`,
        calm: true,
        focus: () => {
          if (this.paint === p.color) return;
          this.paint = p.color;
          void this.front.app.showroom.show(this.car);
          this.refresh();
        },
      })), el('span', {}, paintName(paints.find((p) => p.color === this.paint)?.name)));
    return [
      this.bar(this.maker, T.dealer.lines[this.maker]),
      el('section.sheet.left.brochure', {},
        el('div.brand', {}, makerMark(this.maker), el('b', {}, this.maker)),
        models,
        el('div.about', {}, el('h3', {}, car.name), el('p', {}, T.cars[car.id] ?? '')),
        swatches,
        el('div.row', {}, button('buy', T.dealer.buy, () => this.buy(), offer(car.id).price > credits ? 'poor' : ''))),
      el('aside.data', {}, figureTable(['hp', 'nm', 'mass', 't100', 'topKmh', 'brake100', 'grip80'], figures(this.cars[this.index], this.refresh)), dyno(car)),
      this.hints(),
    ];
  }
}
