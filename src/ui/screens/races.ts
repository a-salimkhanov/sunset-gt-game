import type { Career } from '../../career/career';
import { SERIES, prizeFor, type Limits, type Series } from '../../career/series';
import { carById } from '../../data/cars';
import { el } from '../dom';
import { RaceDrive } from '../drive';
import { Screen } from '../front';
import { button, plate } from '../kit';
import { item } from '../nav';
import { T, money } from '../strings';

const limitText = (limits: Limits): string[] => {
  const t = T.races.limits;
  const out: string[] = [];
  if (limits.model) out.push(t.model(carById(limits.model).name));
  if (limits.maker) out.push(t.maker(limits.maker));
  if (limits.layout) out.push(T.layout[limits.layout]);
  if (limits.turbo) out.push(t.turbo);
  if (limits.maxHp) out.push(t.maxHp(limits.maxHp));
  if (limits.minHp) out.push(t.minHp(limits.minHp));
  if (limits.minMass) out.push(t.minMass(limits.minMass));
  return out.length ? out : [t.open];
};

/** Series, their conditions and rounds. */
export class RacesScreen extends Screen {
  private id: string;

  constructor(front: Screen['front'], id?: string) {
    super(front, 'races');
    const career = front.career!;
    // Open on something the player can race right now and has not finished yet.
    const ready = SERIES.filter((s) => career.canEnter(s, career.car));
    this.id = id ?? (ready.find((s) => career.won(s) < s.rounds.length) ?? ready[0] ?? SERIES[0]).id;
    this.cursor = `series ${this.id}`;
  }

  private get career(): Career {
    return this.front.career!;
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: 0.6, y: 0.04, dist: 14 });
    this.present();
  }

  private present(): void {
    const { car } = this.career;
    if (car) void this.front.app.showroom.show(this.career.spec(car));
  }

  private look(id: string): void {
    if (id === this.id) return;
    this.id = id;
    this.refresh();
  }

  render(): (Node | string)[] {
    const { career } = this;
    const series = SERIES.find((s) => s.id === this.id)!;
    const list = el('div.groups', {}, ...SERIES.map((s) => {
      const won = career.won(s);
      const open = career.canEnter(s, career.car);
      return item(
        el(`button.group${s.id === this.id ? '.on' : ''}${open ? '' : '.shut'}` as 'button', { type: 'button', tabindex: '-1' },
          s.licence ? plate(s.licence, career.licence >= s.licence) : el('span.plate.free', {}, '•'),
          el('b', {}, T.races.series[s.id][0]),
          el('span.dots', {}, ...s.rounds.map((_, i) => el(`i.${i < won ? 'fit' : 'none'}` as 'i')))),
        {
          key: `series ${s.id}`,
          focus: () => this.look(s.id),
          pick: () => {
            const { nav } = this.front;
            const node = nav.find(`round ${s.rounds.find((r) => career.state.rounds[r.id]?.best !== 1)?.id ?? s.rounds[0].id}`) ?? nav.find('swap');
            if (node) nav.to(node);
          },
        },
      );
    }));
    return [
      this.bar(T.races.title),
      el('section.sheet.left.wide', {}, el('div.columns', {}, list, this.detail(series))),
      this.hints(),
    ];
  }

  private detail(series: Series): HTMLElement {
    const { career, front } = this;
    const { car } = career;
    const [name, about] = T.races.series[series.id];
    const licensed = career.licence >= series.licence;
    const fits = !!car && career.broken(series, car).length === 0;
    const carName = car ? carById(car.model).name : '';
    const box = el('div.stages.series', {},
      el('h3', {}, name), el('p', {}, about),
      el('p.limits', {}, ...limitText(series.limits).map((t) => el('span', {}, t)), el('span', {}, series.licence ? T.races.licence(T.licences[series.licence - 1]) : T.races.free)),
      el('p.field', {}, T.races.field([...new Set(series.field.map((f) => carById(f.model).name))].join(', '))),
      el(`p.${licensed && fits ? 'fine' : 'warn'}` as 'p', {}, !licensed ? T.races.needLicence(T.licences[series.licence - 1]) : fits ? T.races.fits(carName) : T.races.fails(carName)));

    if (licensed && !fits) {
      const other = career.state.cars.find((c) => career.canEnter(series, c));
      if (other)
        box.append(button('swap', `${T.races.swap}: ${carById(other.model).name}`, () => {
          career.drive(other.uid);
          this.present();
          this.refresh();
        }));
      else box.append(el('p', {}, T.races.swapNone));
    }
    series.rounds.forEach((round, i) => {
      const done = career.state.rounds[round.id];
      const won = done?.best === 1;
      const ready = licensed && fits;
      box.append(
        item(
          el(`button.stage.round${ready ? '' : '.dear'}` as 'button', { type: 'button', tabindex: '-1' },
            el('b', {}, T.races.round(i + 1), ...(done ? [el('em', {}, won ? T.races.won : T.races.place(done.best))] : [])),
            el('span', {}, T.races.roundNote(round.laps, round.rivals), won ? el('small', {}, ` ${T.races.repeat}`) : ''),
            el('strong', {}, money(prizeFor(round, 1, won)))),
          {
            key: `round ${round.id}`,
            pick: () => {
              if (!ready) return front.say(licensed ? T.races.fails(carName) : T.races.needLicence(T.licences[series.licence - 1]));
              void new RaceDrive(front, series, round).begin();
            },
          },
        ),
      );
    });
    const paid = career.state.bonuses.includes(series.id);
    box.append(el(`p.bonus${paid ? '.paid' : ''}` as 'p', {}, paid ? T.races.bonusDone : T.races.bonus(series.bonus) + (series.prizeCar ? T.races.bonusCar(carById(series.prizeCar.model).name) : '')));
    return box;
  }
}
