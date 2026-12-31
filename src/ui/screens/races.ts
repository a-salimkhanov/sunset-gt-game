import type { Career } from '../../career/career';
import type { OwnedCar } from '../../career/state';
import { LETTERS } from '../../career/licences';
import { SERIES, prizeFor, type LimitKey, type Limits, type Series } from '../../career/series';
import { horsepower, partPrice } from '../../career/tune';
import { carById } from '../../data/cars';
import { HOME_TRACK, trackById } from '../../data/tracks';
import { T, money } from '../../i18n';
import { el } from '../dom';
import { RaceDrive } from '../drive';
import { Screen } from '../front';
import { button, plate } from '../kit';
import { item } from '../nav';
import { WorkshopScreen } from './workshop';

const limitTexts = (limits: Limits): [key: LimitKey | null, text: string][] => {
  const t = T.races.limits;
  const out: [LimitKey | null, string][] = [];
  if (limits.model) out.push(['model', t.model(carById(limits.model).name)]);
  if (limits.maker) out.push(['maker', t.maker(limits.maker)]);
  if (limits.layout) out.push(['layout', T.layout[limits.layout]]);
  if (limits.turbo) out.push(['turbo', t.turbo]);
  if (limits.maxHp) out.push(['maxHp', t.maxHp(limits.maxHp)]);
  if (limits.minHp) out.push(['minHp', t.minHp(limits.minHp)]);
  if (limits.minMass) out.push(['minMass', t.minMass(limits.minMass)]);
  return out.length ? out : [[null, t.open]];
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
    const { car } = this.career;
    // The kit has been bought and its button is gone: the race it was for is next, not the top of the list.
    if (this.cursor === 'kit' && car?.fitted.gravel) this.cursor = this.next(this.series);
    this.front.app.showroom.pose({ x: 0.6, y: 0.04, dist: 14 });
    this.present();
  }

  private present(): void {
    const { car } = this.career;
    if (car) void this.front.app.showroom.show(this.career.spec(car));
  }

  private get series(): Series {
    return SERIES.find((s) => s.id === this.id)!;
  }

  /** Item of the first round not won yet. */
  private next(series: Series): string {
    return `round ${(series.rounds.find((r) => this.career.state.rounds[r.id]?.best !== 1) ?? series.rounds[0]).id}`;
  }

  private look(id: string): void {
    if (id === this.id) return;
    this.id = id;
    this.refresh();
  }

  render(): (Node | string)[] {
    const { career, series } = this;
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
          calm: true,
          focus: () => this.look(s.id),
          pick: () => {
            const { nav } = this.front;
            // With the wrong car the way on is to change it, not a round that says no.
            const node = (open ? null : nav.find('swap')) ?? nav.find(this.next(s));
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
    const misses = car ? career.broken(series, car) : [];
    const fits = !!car && misses.length === 0;
    const carName = car ? carById(car.model).name : '';
    // Too much power from parts is the one thing the workshop can undo, so say by how much.
    const overtuned = !!car && misses.includes('maxHp') && career.passesStock(series, car);
    const fails = overtuned ? T.races.tooStrong(carName, Math.round(horsepower(career.spec(car!)))) : T.races.fails(carName);
    const dirt = series.rounds.some((r) => trackById(r.track ?? HOME_TRACK).road === 'gravel');
    // On dirt a car may start without the kit, so this is a warning and not a refusal.
    const lacks = licensed && fits && series.rounds.some((r) => career.lacksKit(car!, r));
    const verdict = lacks ? T.races.kitMissing(carName) : dirt ? T.races.kitReady(carName) : T.races.fits(carName);
    const box = el('div.stages.series', {},
      el('h3', {}, name), el('p', {}, about),
      el('p.limits', {}, ...limitTexts(series.limits).map(([key, t]) => el(`span${key && misses.includes(key) ? '.miss' : ''}` as 'span', {}, t)), el(`span${licensed ? '' : '.miss'}` as 'span', {}, series.licence ? T.races.licence(LETTERS[series.licence - 1]) : T.races.free)),
      el('p.field', {}, T.races.field([...new Set(series.field.map((f) => carById(f.model).name))].join(', '))),
      el(`p.${licensed && fits && !lacks ? 'fine' : 'warn'}` as 'p', {}, !licensed ? T.races.needLicence(LETTERS[series.licence - 1]) : fits ? verdict : fails));

    const other = licensed ? career.otherFor(series, car) : null;
    const swap = (label: string, to: OwnedCar): HTMLElement =>
      button('swap', `${label}: ${carById(to.model).name}`, () => {
        career.drive(to.uid);
        this.cursor = this.next(series);
        this.present();
        this.refresh();
      }, lacks ? 'plain' : '');
    if (lacks && other && !series.rounds.some((r) => career.lacksKit(other, r))) box.append(swap(T.races.swapKit, other));
    if (lacks) box.append(button('kit', T.races.kitBuy(partPrice(car!.model, 'gravel', 1)), () => front.go(new WorkshopScreen(front, 'gravel')), 'plain'));
    if (licensed && !fits) {
      if (other) box.append(swap(T.races.swap, other));
      else if (!overtuned) box.append(el('p', {}, T.races.swapNone));
    }
    series.rounds.forEach((round, i) => {
      const done = career.state.rounds[round.id];
      const won = done?.best === 1;
      const ready = licensed && fits;
      const track = round.track ?? HOME_TRACK;
      box.append(
        item(
          el(`button.stage.round${ready ? '' : '.dear'}` as 'button', { type: 'button', tabindex: '-1' },
            el('b', {}, T.races.round(i + 1), ...(done ? [el('em', {}, won ? T.races.won : T.races.place(done.best))] : [])),
            el('span', {}, (trackById(track).road === 'gravel' ? T.races.roundNoteGravel : T.races.roundNote)(T.tracks[track][0], round.laps, round.rivals)),
            el('strong', {}, money(prizeFor(round, 1, won)))),
          {
            key: `round ${round.id}`,
            pick: () => {
              if (!ready) return front.say(licensed ? fails : T.races.needLicence(LETTERS[series.licence - 1]));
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
