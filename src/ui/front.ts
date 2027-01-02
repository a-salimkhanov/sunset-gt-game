import type { App } from '../app/app';
import { music } from '../audio/music';
import type { CareerModule } from '../career';
import { eraseCareer, openCareer, startCareer, type Career } from '../career/career';
import { HOME_TRACK } from '../data/tracks';
import { T, money } from '../i18n';
import type { Action } from '../input/devices';
import type { CarSpec } from '../sim/spec';
import { el } from './dom';
import { button, plate } from './kit';
import { Nav } from './nav';

/** One page of the menus. `render` returns its whole content; `refresh` draws it again around the same cursor. */
export abstract class Screen {
  readonly root: HTMLElement;
  /** Item the cursor stands on, remembered while the screen is covered. */
  cursor: string | null = null;

  constructor(readonly front: Front, cls: string) {
    this.root = el(`div.screen.${cls}` as 'div');
  }

  abstract render(): (Node | string)[];

  /** Shown for the first time or again: the place to move the showroom. */
  enter(): void {}

  back(): void {
    this.front.back();
  }

  /** Backspace: one step back in the menus, another go after a drive. */
  restart(): void {
    this.back();
  }

  replay(): void {}

  /** Bound, so it can be handed to `figures` and stays one listener. */
  readonly refresh = (): void => {
    // The new lists start at the top; a long one has to stay where the player left it, or it runs away from the mouse.
    const lists = (): HTMLElement[] => [...this.root.querySelectorAll<HTMLElement>('.sliders, .rows, .groups, .stages')];
    const scrolled = lists().map((n) => n.scrollTop);
    this.root.replaceChildren(...this.render());
    lists().forEach((n, i) => scrolled[i] && (n.scrollTop = scrolled[i]));
    this.front.settle(this);
  };

  /** Career screens: title on the left, day, licences and money on the right. */
  protected bar(title: string, note = ''): HTMLElement {
    const { career } = this.front;
    const bar = el('header.bar', {}, el('h1', {}, title), el('p', {}, note));
    if (career)
      bar.append(
        el(
          'div.ticket', {},
          el('span', {}, T.day, el('b', {}, String(career.state.day))),
          el('span.plates', {}, ...[1, 2, 3].map((l) => plate(l, career.licence >= l))),
          el('span.cash', {}, el('b', {}, money(career.state.credits))),
        ),
      );
    return bar;
  }

  /** Key hints at the bottom; "back" is a button for the mouse. */
  protected hints(slide = false): HTMLElement {
    const back = el('button', { type: 'button', tabindex: '-1' }, el('kbd', {}, 'Esc'), T.hint.back);
    back.addEventListener('click', () => this.back());
    const key = (k: string, text: string): HTMLElement => el('span', {}, el('kbd', {}, k), text);
    return el('footer.hints', {}, back, key('↑ ↓ ← →', T.hint.move), ...(slide ? [key('← →', T.hint.slide)] : []), key('Enter', T.hint.ok));
  }
}

export interface Question {
  title: string;
  text: string;
  yes: string;
  no?: string;
  /** The cursor starts on "no". */
  careful?: boolean;
  onYes: () => void;
  onNo?: () => void;
}

class Dialog extends Screen {
  /** `ask` is a function, so an open question follows the language. */
  constructor(front: Front, private readonly ask: () => Question) {
    super(front, 'dialog');
    this.cursor = this.q.careful ? 'no' : 'yes';
  }

  private get q(): Question {
    return this.ask();
  }

  render(): (Node | string)[] {
    const { q } = this;
    const buttons = el('div.row', {}, button('yes', q.yes, () => this.close(q.onYes), q.careful ? 'plain' : ''));
    if (q.no !== undefined) buttons.append(button('no', q.no, () => this.close(q.onNo), q.careful ? '' : 'plain'));
    return [el('section.sheet.ask', { role: 'alertdialog' }, el('h2', {}, q.title), el('p', {}, q.text), buttons)];
  }

  private close(then?: () => void): void {
    this.front.back();
    then?.();
  }

  override back(): void {
    if (this.q.no !== undefined) this.close(this.q.onNo);
  }
}

/** The menus: a stack of screens over the showroom or over a running session, one cursor, dialogs and notes. */
export class Front {
  readonly root = el('div.front');
  readonly nav = new Nav(this.root);
  career: Career | null;
  /** A save was found but could not be read. Told once, when the player opens the career. */
  damaged: boolean;
  /** The welcome to a new career has been said. */
  greeted = false;
  private stack: Screen[] = [];
  /** Screens that wait for the end of a drive. */
  private parked: Screen[] = [];
  /** Another tab has changed the save while a drive here still needed the old one. */
  private behind = false;
  private readonly note = el('div.note', { role: 'status' });
  private noteTimer = 0;
  private deaf = 0;

  constructor(readonly app: App, readonly module: CareerModule) {
    ({ career: this.career, damaged: this.damaged } = openCareer());
    this.root.append(this.note);
  }

  get open(): boolean {
    return this.stack.length > 0;
  }

  get top(): Screen | undefined {
    return this.stack[this.stack.length - 1];
  }

  /** Replaces the whole stack; the last screen is the one on show. */
  reset(...screens: Screen[]): void {
    for (const s of this.stack) s.root.remove();
    this.stack = [];
    for (const s of screens) this.push(s);
    this.show();
  }

  go(screen: Screen): void {
    this.remember();
    this.push(screen);
    this.show();
  }

  back(): void {
    if (this.stack.length < 2 && !this.app.ctx) return;
    this.stack.pop()?.root.remove();
    this.show();
  }

  /** A screen that opens by itself in the middle of driving. Whatever is pressed at that moment was meant for the car. */
  interrupt(screen: Screen): void {
    this.reset(screen);
    this.deaf = performance.now() + 350;
  }

  /** A screen that opens by itself over the menus. */
  over(screen: Screen): void {
    this.go(screen);
    this.deaf = performance.now() + 350;
  }

  /** Whether such a screen is open, on show or covered. */
  holds(kind: new (...args: never[]) => Screen): boolean {
    return this.stack.some((s) => s instanceof kind);
  }

  /** Clears the way for a session. */
  park(): void {
    this.remember();
    if (!this.app.ctx) this.parked = [...this.stack];
    this.reset();
  }

  /** Back to where the drive was started from. */
  unpark(): void {
    this.reset(...this.parked);
  }

  /** A free drive with a car of the career. The town lies on the home track, wherever the last race was. */
  async practice(spec: CarSpec): Promise<void> {
    await this.app.goTo(HOME_TRACK);
    await this.app.start(spec);
  }

  /** Asks the modules for a replay; the menus come back when it ends. */
  replay(): void {
    this.app.send('replay');
    if (!this.app.ctx?.playback) this.say(T.results.noReplay);
  }

  private push(screen: Screen): void {
    this.stack.push(screen);
    this.root.insertBefore(screen.root, this.note);
  }

  private show(): void {
    const { top } = this;
    // A dialog leaves the page below it in sight, anything else covers it.
    const lowest = this.stack.findLastIndex((s) => !(s instanceof Dialog));
    this.stack.forEach((s, i) => (s.root.hidden = i < lowest));
    if (!top) {
      this.nav.attach(null);
      return;
    }
    if (!this.app.ctx) music.play('menu');
    top.enter();
    top.refresh();
  }

  /** Called after a screen has redrawn itself. */
  settle(screen: Screen): void {
    if (screen !== this.top) return;
    const old = this.nav.current?.dataset.k;
    // The item under the cursor may be gone, like a part that is bought only once: the screen knows where to go then.
    const keep = this.nav.root === screen.root && this.nav.find(old) ? old : screen.cursor;
    this.nav.attach(screen.root, keep, this.nav.root === screen.root);
    this.remember();
  }

  private remember(): void {
    const { top, nav } = this;
    // While screens change, the cursor may still stand on the one before.
    if (top && nav.root === top.root) top.cursor = nav.current?.dataset.k ?? top.cursor;
  }

  ask(question: () => Question): void {
    this.go(new Dialog(this, question));
  }

  /** Every open screen in the language of now. The ones that are covered may show through a dialog. */
  reread(): void {
    for (const s of this.stack) s.refresh();
  }

  say(text: string): void {
    this.note.textContent = text;
    this.note.classList.add('on');
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('on'), 2600);
  }

  handle(a: Action): void {
    if (performance.now() < this.deaf) return;
    if (this.nav.handle(a)) {
      this.remember();
      return;
    }
    if (a === 'menu' || a === 'back') this.top?.back();
    else if (a === 'restart') this.top?.restart();
    else if (a === 'replay') this.top?.replay();
  }

  /** Erases the career for good. */
  forgetCareer(): void {
    eraseCareer();
    this.career = null;
  }

  newCareer(): Career {
    this.career = startCareer(Math.floor(Math.random() * 2 ** 32));
    this.damaged = false;
    this.greeted = false;
    return this.career;
  }

  /** Reads the save again. False if this tab has to go on with what it has. */
  reload(): boolean {
    const { career } = openCareer();
    const needs = this.app.ctx && this.module.job?.needs;
    this.behind = !!needs && !(needs === 'car' ? career?.car : career);
    if (this.behind) return false;
    this.career = career;
    // The town and the garage that wait behind a drive have nothing to show without a car.
    if (!career?.car) this.parked.length = Math.min(1, this.parked.length);
    return true;
  }

  /** Back from a race or a test of the career. When another tab has erased it in the meantime, only the title is left. */
  home(...screens: Screen[]): void {
    const gone = this.behind && this.reload() && !this.career?.car;
    this.reset(...(gone ? screens.slice(0, 1) : screens));
  }
}
