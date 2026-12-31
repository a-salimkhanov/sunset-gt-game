import type { Payout, TestOutcome } from '../../career/career';
import { LETTERS, medalFor, medalTimes, type LicenceTest, type TestFail } from '../../career/licences';
import { carById } from '../../data/cars';
import { formatTime } from '../../game/laps';
import type { Race } from '../../game/race';
import { T, money } from '../../i18n';
import { el } from '../dom';
import type { RaceJob, TestDrive } from '../drive';
import { Screen } from '../front';
import { button, chip, medal, seconds } from '../kit';

/** Pause in a race or a test. The session stands still below it. `way` names the way out. */
export class PauseScreen extends Screen {
  constructor(front: Screen['front'], private readonly drive: { again(): void; leave(): void }, private readonly way: () => string, private readonly note?: () => string) {
    super(front, 'pause');
  }

  override enter(): void {
    this.front.app.held = true;
  }

  private close(then?: () => void): void {
    this.front.app.held = false;
    this.front.reset();
    then?.();
  }

  override back(): void {
    this.close();
  }

  override replay(): void {
    this.front.replay();
  }

  render(): (Node | string)[] {
    return [
      el('section.sheet.ask', {}, el('h2', {}, T.pause.title),
        el('div.column', {},
          button('go', T.pause.go, () => this.close()),
          button('again', T.pause.again, () => this.close(() => this.drive.again()), 'plain'),
          button('leave', this.way(), () => this.close(() => this.drive.leave()), 'plain')),
        ...(this.note ? [el('p', {}, this.note())] : [])),
    ];
  }
}

/** How a race ended for the player. Without `pay` it was driven for fun. */
export interface Outcome {
  place: number;
  pay?: Payout;
  /** The round had been won before. */
  repeat?: boolean;
}

/** Table and money after the flag, over the cars that are still racing. */
export class ResultsScreen extends Screen {
  private readonly table = el('tbody');
  /** Everybody was in when the table was last drawn. */
  private settled = false;

  constructor(front: Screen['front'], private readonly drive: RaceJob, private readonly outcome: Outcome) {
    super(front, 'results');
    this.cursor = outcome.pay ? 'next' : 'again';
  }

  /** Only the table changes while the others come in: a button redrawn under the mouse would lose its click. */
  update(race: Race): void {
    if (this.settled) return;
    this.settled = race.complete;
    this.draw(race);
  }

  private draw(race: Race): void {
    const { participants } = this.front.app.ctx!.session;
    this.table.replaceChildren(...race.results().map((r) => {
      const { spec, paint } = participants[r.index].entry;
      const time = !r.finished ? T.results.racing : r.position === 1 ? formatTime(r.time) : `+${T.decimal(r.gap, 3)}`;
      return el(`tr${r.index === 0 ? '.me' : ''}${r.finished ? '' : '.racing'}` as 'tr', {},
        el('td', {}, String(r.position)), el('td', {}, r.name || T.results.you),
        el('td', {}, chip(paint ?? spec.paint), spec.name), el('td', {}, time), el('td', {}, formatTime(r.bestLap)));
    }));
  }

  render(): (Node | string)[] {
    const { drive, front, outcome: { place, pay } } = this;
    const race = front.app.ctx?.session.race;
    if (!race) return [];
    this.draw(race);
    const leave = (label: string, cls: string): HTMLElement => button('next', label, () => drive.leave(), cls);
    const again = (cls: string): HTMLElement => button('again', T.results.again, () => drive.again(), cls);
    return [
      el('section.sheet', {},
        el(`h2${place === 1 ? '.win' : ''}` as 'h2', {}, T.results.place(place), el('small', {}, drive.title)),
        el('table', {}, el('thead', {}, el('tr', {}, ...T.results.cols.map((c) => el('th', {}, c)))), this.table),
        ...(pay ? [this.sums(pay)] : []),
        el('div.row', {},
          // Whoever races for fun wants another go; a career goes on.
          ...(pay ? [leave(T.results.next, ''), again('plain')] : [again(''), leave(T.quick.change, 'plain')]),
          button('replay', T.results.replay, () => front.replay(), 'plain'))),
    ];
  }

  private sums(pay: Payout): HTMLElement {
    const line = (label: string, value: string, cls = ''): HTMLElement => el(`div${cls && `.${cls}`}` as 'div', {}, el('span', {}, label), el('b', {}, value));
    const sums = el('div.sums', {}, pay.prize ? line(this.outcome.repeat ? T.results.repeat : T.results.prize, `+${money(pay.prize)}`) : line(T.results.nothing, ''));
    if (pay.bonus) sums.append(line(T.results.bonus, `+${money(pay.bonus)}`, 'gold'));
    if (pay.car) sums.append(line(T.results.carLabel, T.results.car(carById(pay.car.model).name), 'gold'));
    sums.append(line(T.results.total, money(this.front.career!.state.credits), 'total'));
    return sums;
  }

  override back(): void {
    this.drive.leave();
  }

  override restart(): void {
    this.drive.again();
  }

  override replay(): void {
    this.front.replay();
  }
}

/** Medal or mistake at the end of a licence test. Enter tries again at once unless there is something better to do. */
export class TestResultScreen extends Screen {
  constructor(front: Screen['front'], private readonly drive: TestDrive, private readonly test: LicenceTest, private readonly time: number, private readonly fail: TestFail | null, private readonly outcome: TestOutcome | null) {
    super(front, 'verdict');
    this.cursor = outcome?.medal && drive.following ? 'next' : 'again';
  }

  render(): (Node | string)[] {
    const { drive, test, time, fail, outcome } = this;
    const got = outcome ? medalFor(test.id, time) : 0;
    const times = medalTimes(test.id);
    const head = fail ? T.test.fail[fail] : got ? T.school.medals[got] : T.test.slow;
    const box = el('section.sheet.ask', {}, el('h2', {}, ...(got ? [medal(got)] : []), head));
    if (!fail) {
      box.append(el('p.clock', {}, seconds(time)));
      if (got < 3) box.append(el('p', {}, T.test.gap((got + 1) as 1 | 2 | 3, seconds(time - times[2 - got]))));
      if (outcome?.best && got) box.append(el('p.fine', {}, T.test.best));
      if (outcome?.licence) box.append(el('p.big', {}, T.test.licence(LETTERS[outcome.licence - 1])));
      if (outcome?.bonus) box.append(el('p.fine', {}, T.test.bonus(outcome.bonus)));
    }
    const row = el('div.row', {}, button('again', T.test.again, () => drive.again(), this.cursor === 'again' ? '' : 'plain'));
    if (got && drive.following) row.append(button('next', T.test.next, () => drive.next()));
    row.append(button('list', T.test.list, () => drive.leave(), 'plain'));
    box.append(row);
    return [box];
  }

  override back(): void {
    this.drive.leave();
  }

  override restart(): void {
    this.drive.again();
  }

  override replay(): void {
    this.front.replay();
  }
}
