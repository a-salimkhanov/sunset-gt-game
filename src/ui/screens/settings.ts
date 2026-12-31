import { pack, replace, unpack } from '../../career/backup';
import { LANG_NAMES, T, chosen, lang, turnLanguage } from '../../i18n';
import { LOOKS } from '../../render/post';
import { SHARPNESS } from '../../render/quality';
import { el } from '../dom';
import { Screen } from '../front';
import { item } from '../nav';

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
      // The texts may have to be fetched first; the screen draws itself again when they are there.
      choice('language', s.language, LANG_NAMES[lang], (dir) => void turnLanguage(dir).catch(() => this.front.say(T.settings.languageFailed))),
      choice('gearbox', s.gearbox, settings.automatic ? s.automatic : s.manual, () => app.change({ automatic: !settings.automatic })),
      choice('traction', s.traction, settings.tractionControl > 0 ? s.on : s.off, () => app.change({ tractionControl: settings.tractionControl > 0 ? 0 : 1 })),
      choice('look', s.look, s.looks[settings.look] ?? settings.look, (dir) => app.setLook(LOOKS[(LOOKS.indexOf(settings.look) + dir + LOOKS.length) % LOOKS.length])),
      choice('sharpness', s.sharpness, s.sharp[settings.sharpness], (dir) => app.change({ sharpness: SHARPNESS[(SHARPNESS.indexOf(settings.sharpness) + dir + SHARPNESS.length) % SHARPNESS.length] })),
    ];
    const act = (key: string, label: string, pick: () => void, cls = ''): HTMLElement =>
      item(el(`button.choice${cls}` as 'button', { type: 'button', tabindex: '-1' }, el('span', {}, label)), { key, pick });
    // One row for all three: with a row each the keys below would not fit on a small laptop.
    const progress = el('div.progress', {}, act('export', s.export, () => this.export()), act('import', s.import, () => this.import()));
    if (career)
      progress.append(
        act('reset', s.reset, () =>
          this.front.ask(() => ({
            title: T.settings.resetAsk, text: T.settings.resetText, yes: T.settings.resetYes, no: T.settings.resetNo, careful: true,
            onYes: () => {
              this.front.forgetCareer();
              this.refresh();
              this.front.say(T.settings.resetDone);
            },
          })), '.danger'),
      );
    const list = el('div.choices', {}, ...rows, progress);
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

  /** The whole save as a download. */
  private export(): void {
    const url = URL.createObjectURL(new Blob([pack(localStorage)], { type: 'application/json' }));
    el('a', { href: url, download: `sunset-gt-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    this.front.say(T.settings.exportDone);
  }

  private import(): void {
    const { front } = this;
    const input = el('input', { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', async () => {
      const data = unpack((await input.files?.[0]?.text()) ?? '');
      if (!data) return front.say(T.settings.importBad);
      const own = chosen();
      front.ask(() => ({
        title: T.settings.importAsk, text: T.settings.importText, yes: T.settings.importYes, no: T.settings.resetNo, careful: true,
        // Everything on the page was made from the old save, so start over with the new one. A file from the time before
        // there were languages says nothing about them: the choice made here stays.
        onYes: () => (replace(localStorage, { ...(own && { lang: own }), ...data }) ? location.reload() : front.say(T.settings.importFailed)),
      }));
    });
    input.click();
  }
}
