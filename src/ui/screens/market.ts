import type { Career } from '../../career/career';
import { market, type Listing } from '../../career/market';
import { SLOTS, horsepower, tune } from '../../career/tune';
import { carById } from '../../data/cars';
import type { CarSpec } from '../../sim/spec';
import { el } from '../dom';
import { figureTable, figures } from '../figures';
import { Screen } from '../front';
import { button, chip, sheet } from '../kit';
import { item } from '../nav';
import { T, money, number, stop } from '../strings';

/** Used cars, printed like a page of small ads. */
export class MarketScreen extends Screen {
  private list: Listing[] = [];
  private id = '';

  constructor(front: Screen['front']) {
    super(front, 'market');
    this.list = market(this.career.state);
    this.id = this.list[0]?.id ?? '';
    this.cursor = this.id;
  }

  private get career(): Career {
    return this.front.career!;
  }

  private get ad(): Listing | undefined {
    return this.list.find((l) => l.id === this.id) ?? this.list[0];
  }

  private spec(l: Listing): CarSpec {
    return { ...tune(carById(l.model), l.fitted, {}, l.wear), paint: l.paint };
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: 0.42, y: 0.26, dist: 11.5 });
    this.list = market(this.career.state);
    this.present();
  }

  private present(): void {
    if (this.ad) void this.front.app.showroom.show(this.spec(this.ad));
  }

  private look(id: string): void {
    if (id === this.id) return;
    this.id = id;
    this.present();
    this.refresh();
  }

  private buy(l: Listing): void {
    const { front, career } = this;
    const left = career.state.credits - l.price;
    if (left < 0) return front.say(T.noMoney(-left));
    const { name } = carById(l.model);
    front.ask({
      title: T.market.ask(`${name}, ${l.year}`), text: T.market.deal(l.price, left), yes: T.market.buy, no: T.cancel,
      onYes: () => {
        if (!career.buyUsed(l)) return;
        front.say(T.market.bought);
        front.back();
      },
    });
  }

  render(): (Node | string)[] {
    const { ad, career } = this;
    const rows = el('div.rows', {}, ...this.list.map((l) => {
      const base = carById(l.model);
      return item(
        el(`button.line${l.id === ad?.id ? '.on' : ''}${l.price > career.state.credits ? '.dear' : ''}` as 'button', { type: 'button', tabindex: '-1' },
          chip(l.paint), el('b', {}, base.name), el('span', {}, String(l.year)), el('span', {}, T.km(l.km)), el('strong', {}, money(l.price))),
        { key: l.id, calm: true, focus: () => this.look(l.id), pick: () => (this.id === l.id ? this.buy(l) : this.look(l.id)) },
      );
    }));
    const page: (Node | string)[] = [this.bar(T.market.title, T.market.note), sheet('left', T.market.head, rows)];
    if (ad) {
      const base = carById(ad.model);
      const spec = this.spec(ad);
      const hp = Math.round(horsepower(spec)), was = Math.round(horsepower(tune(base, ad.fitted)));
      const extras = SLOTS.filter((s) => ad.fitted[s]).map((s) => `${T.workshop.slots[s].toLowerCase()}, «${T.workshop.stages[s][ad.fitted[s]! - 1]}»`);
      page.push(
        el('aside.data', {},
          el('h3', {}, `${base.maker} ${base.name}`, el('small', {}, T.market.days(ad.days))),
          el('p', {}, T.cars[base.id] ?? ''),
          el('p.wear', {}, stop(hp < was ? T.market.wear(hp, was) : T.market.fresh), ...(extras.length ? [` ${T.market.extra} ${extras.join(', ')}.`] : [])),
          figureTable(['hp', 'mass', 't100', 'topKmh', 'brake100', 'grip80'], figures(spec, this.refresh)),
          el('div.row', {}, button('buy', `${T.market.buy} за ${number(ad.price)}`, () => this.buy(ad), ad.price > career.state.credits ? 'poor' : ''))),
      );
    }
    page.push(this.hints());
    return page;
  }
}
