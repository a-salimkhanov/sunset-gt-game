import { LOOKS } from '../../render/post';
import { SHARPNESS } from '../../render/quality';
import { el } from '../dom';
import { Screen } from '../front';
import { item } from '../nav';
import { T } from '../strings';

export class SettingsScreen extends Screen {
  constructor(front: Screen['front']) {
    super(front, 'settings');
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: 0.5, y: 0.1, dist: 12 });
  }

  render(): (Node | string)[] {
    const { app, career } = this.front;
    const { settings } = app;
    const s = T.settings;
    const choice = (key: string, label: string, value: string, turn: (dir: number) => void): HTMLElement =>
      item(el('button.choice', { type: 'button', tabindex: '-1' }, el('span', {}, label), el('b', {}, value)), {
        key,
        pick: () => {
          turn(1);
          this.refresh();
        },
        slide: (dir) => {
          turn(dir);
          this.refresh();
        },
      });
    const rows = [
      choice('gearbox', s.gearbox, settings.automatic ? s.automatic : s.manual, () => app.change({ automatic: !settings.automatic })),
      choice('traction', s.traction, settings.tractionControl > 0 ? s.on : s.off, () => app.change({ tractionControl: settings.tractionControl > 0 ? 0 : 1 })),
      choice('look', s.look, s.looks[settings.look] ?? settings.look, (dir) => app.setLook(LOOKS[(LOOKS.indexOf(settings.look) + dir + LOOKS.length) % LOOKS.length])),
      choice('sharpness', s.sharpness, s.sharp[settings.sharpness], (dir) => app.change({ sharpness: SHARPNESS[(SHARPNESS.indexOf(settings.sharpness) + dir + SHARPNESS.length) % SHARPNESS.length] })),
    ];
    const list = el('div.choices', {}, ...rows);
    if (career)
      list.append(
        item(el('button.choice.danger', { type: 'button', tabindex: '-1' }, el('span', {}, s.reset), el('b', {}, '')), {
          key: 'reset',
          pick: () =>
            this.front.ask({
              title: s.resetAsk, text: s.resetText, yes: s.resetYes, no: s.resetNo, careful: true,
              onYes: () => {
                this.front.forgetCareer();
                this.refresh();
                this.front.say(s.resetDone);
              },
            }),
        }),
      );
    return [
      this.bar(s.title),
      el(
        'section.sheet', {}, list,
        el('h3', {}, s.controls),
        el('dl.keys', {}, ...T.help.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))),
      ),
      this.hints(true),
    ];
  }
}
