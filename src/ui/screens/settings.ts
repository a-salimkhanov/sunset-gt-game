import { pack, replace, unpack } from '../../career/backup';
import { LANG_NAMES, T, chosen, lang, turnLanguage } from '../../i18n';
import { BINDS, keys, keyName, type Bind } from '../../input/keys';
import { cloud, online } from '../../net';
import { LOOKS } from '../../render/post';
import { SHARPNESS } from '../../render/quality';
import { STEER_BY, TOUCH } from '../../input/touch';
import { el } from '../dom';
import { Screen } from '../front';
import { item } from '../nav';
import { AccountScreen } from './account';

/** Whoever is signed in has the same progress in the cloud. */
const alsoThere = (text: string): string => (online.me ? `${text} ${T.account.alsoThere}` : text);

export class SettingsScreen extends Screen {
  /** The action that waits for its new key. */
  private waiting: Bind | null = null;

  constructor(front: Screen['front']) {
    super(front, 'settings');
  }

  /** The next key pressed goes to `bind`. Esc, or anything a pad or the mouse does, calls it off. */
  private listen(bind: Bind): void {
    this.waiting = bind;
    keys.capture = (code) => {
      // Not at once: other listeners of this very key press must still see that it was spoken for.
      setTimeout(() => this.hush());
      if (code === 'Escape') return;
      const s = T.settings;
      const old = keys.name(bind), done = keys.set(bind, code);
      if (!done.ok) this.front.say(s.keyTaken(keyName(code)));
      else if (done.swapped) this.front.say(s.keySwapped(s.binds[bind], keyName(code), s.binds[done.swapped], old));
      else this.front.say(s.keySet(s.binds[bind], keyName(code)));
    };
    this.refresh();
  }

  private hush(): void {
    if (!this.waiting) return;
    this.waiting = null;
    keys.capture = null;
    this.refresh();
  }

  override back(): void {
    if (this.waiting) this.hush();
    else super.back();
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
    // Only where the game has a server.
    if (online.accounts)
      rows.unshift(item(el('button.choice', { type: 'button', tabindex: '-1' }, el('span', {}, T.account.title), el('b', {}, online.me ? (online.me.nickname ?? T.account.nameless) : T.account.guest)), { key: 'account', pick: () => this.front.go(new AccountScreen(this.front)) }));
    // A phone: what the wheel is. Asked here, where a finger has just touched: an iPhone lets nobody else ask for its sensors.
    if (TOUCH)
      rows.splice(
        online.accounts ? 2 : 1, 0,
        choice('steer', T.touch.steer, T.touch.by[settings.steerBy], (dir) => {
          const by = STEER_BY[(STEER_BY.indexOf(settings.steerBy) + dir + STEER_BY.length) % STEER_BY.length];
          void app.steerBy(by).then((ok) => {
            if (!ok) this.front.say(T.touch.noTilt);
            this.refresh();
          });
        }),
      );
    const act = (key: string, label: string, pick: () => void, cls = ''): HTMLElement =>
      item(el(`button.choice${cls}` as 'button', { type: 'button', tabindex: '-1' }, el('span', {}, label)), { key, pick });
    // One row for all three: with a row each the keys below would not fit on a small laptop.
    const progress = el('div.progress', {}, act('export', s.export, () => this.export()), act('import', s.import, () => this.import()));
    if (career)
      progress.append(
        act('reset', s.reset, () =>
          this.front.ask(() => ({
            title: T.settings.resetAsk, text: alsoThere(T.settings.resetText), yes: T.settings.resetYes, no: T.settings.resetNo, careful: true,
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
        el(
          'div.binds', {},
          ...BINDS.map((b) =>
            item(
              el(`button.bind${this.waiting === b ? '.wait' : ''}` as 'button', { type: 'button', tabindex: '-1' }, el('span', {}, this.waiting === b ? s.press : s.binds[b]), el('kbd', {}, this.waiting === b ? '?' : keys.name(b))),
              { key: `key-${b}`, pick: () => (this.waiting === b ? this.hush() : this.listen(b)) },
            ),
          ),
        ),
        el(
          'div.binds-foot', {},
          // Always there, so that nobody has to look for the way back; pale while there is nothing to undo.
          item(el(`button.bind${keys.changed ? '' : '.mute'}` as 'button', { type: 'button', tabindex: '-1' }, el('span', {}, s.keysReset)), {
            key: 'keys-reset',
            pick: () => {
              this.hush();
              if (!keys.changed) return this.front.say(s.keysAlready);
              keys.reset();
              this.refresh();
              this.front.say(s.keysResetDone);
            },
          }),
          el('p.binds-note', {}, s.keysNote),
        ),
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
        title: T.settings.importAsk, text: alsoThere(T.settings.importText), yes: T.settings.importYes, no: T.settings.resetNo, careful: true,
        // Everything on the page was made from the old save, so start over with the new one. A file from the time before
        // there were languages says nothing about them: the choice made here stays.
        onYes: () => {
          cloud.brought();
          if (replace(localStorage, { ...(own && { lang: own }), ...data })) location.reload();
          else front.say(T.settings.importFailed);
        },
      }));
    });
    input.click();
  }
}
