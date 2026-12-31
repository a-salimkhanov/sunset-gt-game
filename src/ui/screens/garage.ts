import { sellPrice } from '../../career/market';
import type { Career } from '../../career/career';
import type { OwnedCar } from '../../career/state';
import { SLOTS, horsepower } from '../../career/tune';
import { carById } from '../../data/cars';
import { T, money, stop } from '../../i18n';
import { el } from '../dom';
import { dyno, figureTable, figures } from '../figures';
import { Screen } from '../front';
import { button, chip, sheet } from '../kit';
import { item } from '../nav';
import { WorkshopScreen } from './workshop';

export class GarageScreen extends Screen {
  private uid: string;

  constructor(front: Screen['front']) {
    super(front, 'garage');
    this.uid = front.career!.car!.uid;
    this.cursor = this.uid;
  }

  private get career(): Career {
    return this.front.career!;
  }

  private get car(): OwnedCar {
    return this.career.find(this.uid) ?? this.career.car!;
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: 0.42, y: 0.26, dist: 11.5 });
    this.present();
  }

  private present(): void {
    void this.front.app.showroom.show(this.career.spec(this.car));
  }

  private look(uid: string): void {
    if (uid === this.uid) return;
    this.uid = uid;
    this.present();
    this.refresh();
  }

  private sell(): void {
    const { career, car, front } = this;
    const price = sellPrice(car);
    const { state } = career;
    if (!career.canSell(car.uid)) return front.say(T.garage.sellStuck);
    const extra = state.cars.length === 1 ? 'sellLast' : state.firstCar === car.uid ? 'sellFirst' : null;
    front.ask(() => ({
      title: T.garage.sellAsk(carById(car.model).name), text: T.garage.sellText(price) + (extra ? ` ${T.garage[extra]}` : ''), yes: T.garage.sell, no: T.cancel, careful: true,
      onYes: () => {
        career.sell(car.uid);
        front.say(T.garage.sold(price));
        if (!career.car) return front.back();
        this.uid = career.car.uid;
        this.cursor = this.uid;
        this.present();
        this.refresh();
      },
    }));
  }

  render(): (Node | string)[] {
    const { career, car, front } = this;
    const { state } = career;
    const rows = el('div.rows', {}, ...state.cars.map((c) => {
      const base = carById(c.model);
      const here = c.uid === state.current;
      return item(
        el(`button.line${c.uid === car.uid ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1' },
          chip(c.paint),
          el('b', {}, base.name, ...(here ? [el('em', {}, T.garage.current)] : [])),
          el('span', {}, `${Math.round(horsepower(career.spec(c)))} ${T.units.power}`),
          el('span', {}, T.km(c.km)),
          el('strong', {}, money(sellPrice(c)))),
        {
          key: c.uid,
          calm: true,
          focus: () => this.look(c.uid),
          pick: () => {
            this.look(c.uid);
            career.drive(c.uid);
            this.refresh();
            // The way down leads through the other cars and would choose the last one: Enter jumps over them.
            const next = front.nav.find('tune');
            if (next) front.nav.to(next);
          },
        },
      );
    }));
    const spec = career.spec(car);
    const base = carById(car.model);
    const parts = SLOTS.filter((s) => car.fitted[s]).length;
    return [
      this.bar(T.garage.title),
      sheet('left', '', rows,
        el('div.about', {},
          el('h3', {}, `${base.maker} ${base.name}, ${car.year}`),
          ...(state.firstCar === car.uid ? [el('p.badge', {}, T.garage.first)] : []),
          el('p', {}, `${stop(car.bought.price ? T.garage.bought(car.bought.day, car.bought.price) : T.garage.gift)} ${T.garage.record(car.races, car.wins)}, ${T.garage.parts(parts)}.`)),
        el('div.row', {},
          button('tune', T.garage.tune, () => {
            career.drive(car.uid);
            front.go(new WorkshopScreen(front));
          }),
          button('test', T.garage.test, () => void front.practice(spec), 'plain'),
          button('sell', T.garage.sell, () => this.sell(), 'plain'))),
      el('aside.data', {}, figureTable(['hp', 'nm', 'mass', 't100', 'topKmh', 'brake100', 'grip80'], figures(spec, this.refresh)), dyno(spec)),
      this.hints(),
    ];
  }
}
