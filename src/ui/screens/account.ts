import { carById } from '../../data/cars';
import { T } from '../../i18n';
import { cloud, online } from '../../net';
import { readNickname } from '../../net/nickname';
import { NICKNAME_LENGTH } from '../../net/types';
import { el } from '../dom';
import { Screen, type Front } from '../front';
import { button } from '../kit';
import { item } from '../nav';
import { TwoScreen } from './two';

/** Sign-in, and what there is with an account: a name for the boards, the save in the cloud, the way out. */
export class AccountScreen extends Screen {
  constructor(front: Front) {
    super(front, 'account');
  }

  override enter(): void {
    this.front.app.showroom.pose({ x: 0.5, y: 0.1, dist: 12 });
  }

  render(): (Node | string)[] {
    const t = T.account;
    return [
      this.bar(t.title),
      online.me
        ? el('section.sheet', {}, el('h2', {}, online.me.nickname ?? t.welcome), el('div.choices', {}, ...this.rows(online.me.nickname)), el('p.stored', {}, t.what))
        : el('section.sheet', {}, el('p', {}, t.why), button('in', t.signIn, () => void this.signIn()), ...this.spare(), el('p.stored', {}, t.what)),
      this.hints(),
    ];
  }

  private row(key: string, label: string, value: string, pick: () => void, cls = ''): HTMLElement {
    return item(el(`button.choice${cls}` as 'button', { type: 'button', tabindex: '-1' }, el('span', {}, label), ...(value ? [el('b', {}, value)] : [])), { key, pick });
  }

  private rows(nickname: string | null): HTMLElement[] {
    const t = T.account, { front } = this, { state, saved } = cloud;
    const there = state === 'saved' ? (saved ? t.when(new Date(saved)) : t.nothing) : t.states[state === 'off' ? 'waiting' : state];
    return [
      this.row('name', t.nickname, nickname ?? t.nameless, () => front.go(new NameScreen(front))),
      this.row('cloud', t.cloud, there, () => (state === 'ask' ? front.go(new TwoScreen(front)) : void cloud.sync())),
      ...this.spare(),
      el(
        'div.progress', {},
        this.row('out', t.signOut, '', () => void this.end(() => online.signOut(), t.signOutDone)),
        this.row('erase', t.erase, '', () =>
          front.ask(() => ({
            title: T.account.eraseAsk, text: T.account.eraseText, yes: T.settings.resetYes, no: T.settings.resetNo, careful: true,
            onYes: () =>
              void this.end(async () => {
                const gone = await online.erase();
                if (gone) cloud.forget();
                return gone;
              }, T.account.eraseDone),
          })), '.danger'),
      ),
    ];
  }

  /** The career that lost the choice between two. Signed out or not, it is in this browser. */
  private spare(): HTMLElement[] {
    const t = T.account, { spare } = cloud;
    if (!spare) return [];
    const { day, credits, cars, current } = spare.career, car = cars.find((c) => c.uid === current);
    return [
      this.row('spare', t.spare, T.menu.careerGoOn(day, credits, car ? carById(car.model).name : ''), () =>
        this.front.ask(() => ({
          title: T.account.spareAsk, text: T.account.spareText, yes: T.account.spareYes, no: T.cancel,
          onYes: () => void cloud.swap().then((done) => this.front.say(done ? T.account.spareDone : T.settings.importFailed)),
        }))),
    ];
  }

  /** Asks the server first: without it the browser would leave the game for an error page. */
  private async signIn(): Promise<void> {
    if (await online.refresh()) online.signIn();
    else this.front.say(T.account.noNet);
  }

  private async end(how: () => Promise<boolean>, done: string): Promise<void> {
    // What has not been sent yet belongs to this account.
    await cloud.sync();
    this.front.say((await how()) ? done : T.account.noNet);
  }
}

/** The name for the boards: the only place in the game where somebody types. */
class NameScreen extends Screen {
  private readonly input = el('input.field', { type: 'text', maxlength: String(NICKNAME_LENGTH.max * 2), autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'done' });
  private busy = false;

  constructor(front: Front) {
    super(front, 'dialog');
    const { input } = this;
    input.value = online.me?.nickname ?? '';
    input.addEventListener('keydown', (e) => {
      // Up and down lead to the buttons. Everything else is for the letters, not for the menus and their cursor.
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') return input.blur();
      e.stopPropagation();
      // `isComposing`: this Enter only ends a word of an input method.
      if (e.code === 'Escape') this.back();
      else if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter') && !e.isComposing) void this.save();
    });
  }

  render(): (Node | string)[] {
    const t = T.account.name;
    this.input.setAttribute('aria-label', T.account.nickname);
    // Every redraw takes the field out of the page for a moment, and the cursor with it.
    queueMicrotask(() => this.input.isConnected && this.input.focus());
    return [
      el(
        'section.sheet.ask', {},
        el('h2', {}, T.account.nickname),
        item(this.input, { key: 'field', pick: () => this.input.focus() }),
        el('p', {}, t.note),
        el('div.row', {}, button('save', t.save, () => void this.save()), button('cancel', T.cancel, () => this.back(), 'plain')),
      ),
    ];
  }

  private async save(): Promise<void> {
    const { front } = this, t = T.account;
    const name = readNickname(this.input.value);
    if (!name) return front.say(t.name.bad);
    if (this.busy) return;
    this.busy = true;
    const why = await online.rename(name);
    this.busy = false;
    if (why === null) {
      if (front.top === this) this.back();
      front.say(t.name.done(name));
    } else front.say(why === 'nickname-taken' ? t.name.taken : why === 'nickname-bad' ? t.name.bad : why === 'too-often' ? t.name.often : t.noNet);
  }
}
