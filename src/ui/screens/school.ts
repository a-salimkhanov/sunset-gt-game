import type { Career } from '../../career/career';
import { GOLD_BONUS } from '../../career/career';
import { LETTERS, LICENCES, distanceOf, medalTimes, schoolCar, type LicenceTest } from '../../career/licences';
import { HOME_TRACK } from '../../data/tracks';
import { T } from '../../i18n';
import { hints } from '../../input/hints';
import { el, svg } from '../dom';
import { TestDrive } from '../drive';
import { Screen } from '../front';
import { button, medal, plate, seconds } from '../kit';
import { stretchPath, trackShape } from '../map';
import { item } from '../nav';

/** Licences: three columns of tests and the card of the one under the cursor. */
export class SchoolScreen extends Screen {
  private test: LicenceTest;

  constructor(front: Screen['front'], test?: LicenceTest) {
    super(front, 'school');
    const { state, licence } = front.career!;
    const level = LICENCES[Math.min(licence, 2)];
    this.test = test ?? level.find((t) => !state.tests[t.id]?.medal) ?? level[0];
    this.cursor = this.test.id;
  }

  private get career(): Career {
    return this.front.career!;
  }

  private get level(): number {
    return LICENCES.findIndex((l) => l.includes(this.test));
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: 0.6, y: 0.4, dist: 14.5 });
    this.present();
  }

  private present(): void {
    void this.front.app.showroom.show(schoolCar(this.test));
  }

  private look(test: LicenceTest): void {
    if (test === this.test) return;
    const old = this.test.car;
    this.test = test;
    if (old !== test.car) this.present();
    this.refresh();
  }

  private start(): void {
    if (this.level > this.career.licence) return this.front.say(T.school.locked(LETTERS[this.level - 1]));
    void new TestDrive(this.front, this.test).begin();
  }

  render(): (Node | string)[] {
    const { career, test, level } = this;
    const { tests } = career.state;
    const columns = el('div.licences', {}, ...LICENCES.map((list, l) => {
      const have = career.licence > l;
      return el(`div.licence${l > career.licence ? '.shut' : ''}` as 'div', {},
        el('header', {}, plate(l + 1, have), el('span', {}, have ? T.school.have : l > career.licence ? T.school.locked(LETTERS[l - 1]) : T.school.count(list.filter((t) => tests[t.id]?.medal).length, list.length))),
        ...list.map((t) =>
          item(
            el(`button.group${t === test ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1' },
              medal(tests[t.id]?.medal ?? 0), el('b', {}, T.school.tests[t.id][0]), el('span', {}, tests[t.id] ? seconds(tests[t.id].time) : '')),
            { key: t.id, calm: true, focus: () => this.look(t), pick: () => (t === this.test ? this.start() : this.look(t)) },
          )));
    }));

    // The tests are driven at home, wherever the last race was.
    const { track } = this.front.app.venueOf(HOME_TRACK);
    const shape = trackShape(track, 60);
    const map = svg('svg', { viewBox: `${shape.x} ${shape.z} ${shape.w} ${shape.h}`, class: 'part-map' });
    map.append(svg('path', { d: shape.d, class: 'road' }), svg('path', { d: stretchPath(track, test.from, distanceOf(test, track)), class: 'part' }));
    const [name, about] = T.school.tests[test.id];
    const best = tests[test.id];
    const times = medalTimes(test.id);
    const car = schoolCar(test);
    return [
      this.bar(T.school.title, T.school.opens[level]),
      el('section.sheet.left.wide', {}, columns, el('p.bonus', {}, T.school.gold(GOLD_BONUS[level]))),
      el('aside.data', {},
        el('h3', {}, name, el('small', {}, `${car.maker} ${car.name}`)),
        el('p', {}, about),
        el('div.test-card', {}, map,
          el('dl.times-list', {},
            ...[3, 2, 1].flatMap((m) => [el('dt', {}, medal(m), T.school.medals[m]), el('dd', {}, seconds(times[3 - m]))]),
            el('dt', {}, T.school.yourTime), el('dd.mine', {}, best ? seconds(best.time) : T.school.none))),
        el('p.rules', {}, hints.schoolRules()),
        el('div.row', {}, button('go', T.school.go, () => this.start(), level > career.licence ? 'poor' : ''))),
      this.hints(),
    ];
  }
}
