import { T, type Texts } from '../i18n';
import type { Action } from '../input/devices';
import type { Pedal } from '../input/touch';
import { el } from './dom';

/** What keys do on a computer, as buttons on a phone's screen: at the top on the road and in a replay, and the two pedals in the lower corners. */
export class TouchBar {
  readonly root = el('div.touchbar');
  /** Brake under the left thumb, gas under the right. */
  readonly pedals = el('div.pedals');
  private readonly turnTitle = el('strong');
  private readonly turnNote = el('span');
  /** Shown to whoever holds the phone upright. It covers everything, and the game waits behind it. */
  readonly turn = el('div.turn', {}, el('i'), this.turnTitle, this.turnNote);
  private readonly road: HTMLElement;
  private readonly show: HTMLElement;
  /** What the phone reads out for each button. */
  private readonly labels: [HTMLElement, (t: Texts['touch']) => string][] = [];
  private readonly feet: [HTMLElement, Pedal][] = [];

  constructor(press: (a: Action) => void, pedal: (which: Pedal, down: boolean) => void) {
    const foot = (which: Pedal): HTMLElement => {
      const b = el(`button.${which}` as 'button', { type: 'button' });
      this.feet.push([b, which]);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        // The thumb may slide off the pedal and still hold it.
        b.setPointerCapture?.(e.pointerId);
        b.classList.add('down');
        pedal(which, true);
      });
      const up = (): void => {
        b.classList.remove('down');
        pedal(which, false);
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      return b;
    };
    this.pedals.append(foot('brake'), foot('gas'));
    const button = (a: Action, sign: string, label: (t: Texts['touch']) => string): HTMLElement => {
      const b = el('button', { type: 'button' }, sign);
      this.labels.push([b, label]);
      // On the way down, like a key: a tap must not wait for the finger to leave.
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        press(a);
      });
      return b;
    };
    this.road = el('div', {}, button('menu', 'II', (t) => t.pause), button('camera', '◉', (t) => t.camera), button('reset', '↺', (t) => t.reset));
    this.show = el('div', {}, button('replay', '✕', (t) => t.leave), button('confirm', '▶II', (t) => t.pause), button('camera', '◉', (t) => t.camera), button('shiftUp', '⇄', (t) => t.other));
    this.root.append(this.road, this.show);
    this.relabel();
    this.update(false, false);
  }

  /** Puts the texts in, now and after every change of the language. */
  relabel(): void {
    const t = T.touch;
    this.turnTitle.textContent = t.turn;
    this.turnNote.textContent = t.turnNote;
    for (const [button, label] of this.labels) button.setAttribute('aria-label', label(t));
    for (const [button, which] of this.feet) button.textContent = t[which];
  }

  update(driving: boolean, replay: boolean): void {
    this.road.hidden = this.pedals.hidden = !driving || replay;
    this.show.hidden = !replay;
  }
}
