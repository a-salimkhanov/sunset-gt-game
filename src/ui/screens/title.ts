import { carById } from '../../data/cars';
import { T, TITLE } from '../../i18n';
import { el } from '../dom';
import { Screen } from '../front';
import { item } from '../nav';
import { QuickScreen, painted } from './quick';
import { SettingsScreen } from './settings';
import { TimesScreen } from './times';
import { TownScreen } from './town';

/** First screen of the game: free drive, career, lap times, settings. */
export class TitleScreen extends Screen {
  constructor(front: Screen['front']) {
    super(front, 'title');
  }

  override enter(): void {
    const { app, career } = this.front;
    app.showroom.pose({ x: 0.34, dist: 9 });
    app.showroom.setRing();
    // The player's own car waits here once there is one.
    const car = career?.car;
    void app.showroom.show(car ? career.spec(car) : painted(carById(app.settings.car)));
  }

  render(): (Node | string)[] {
    const { career } = this.front;
    const line = (key: string, label: string, note: string, pick: () => void): HTMLElement =>
      item(el('button', { type: 'button', tabindex: '-1' }, el('b', {}, label), el('span', {}, note)), { key, pick });
    const car = career?.car;
    const status = career ? T.menu.careerGoOn(career.state.day, career.state.credits, car ? carById(car.model).name : '') : T.menu.careerNew;
    return [
      el('h1.logo', {}, TITLE),
      el(
        'nav.lines', {},
        line('quick', T.menu.quick, T.menu.quickNote, () => this.front.go(new QuickScreen(this.front))),
        line('career', T.menu.career, status, () => this.career()),
        line('times', T.menu.times, T.menu.timesNote, () => this.front.go(new TimesScreen(this.front))),
        line('settings', T.menu.settings, T.menu.settingsNote, () => this.front.go(new SettingsScreen(this.front))),
      ),
      el('p.foot', {}, T.menu.foot),
    ];
  }

  private career(): void {
    const { front } = this;
    const enter = (): void => front.go(new TownScreen(front));
    if (front.career) return enter();
    const begin = (): void => {
      front.newCareer();
      enter();
    };
    if (!front.damaged) return begin();
    front.ask(() => ({ ...T.damaged, yes: T.damaged.go, no: T.cancel, onYes: begin }));
  }

  override back(): void {}
}

