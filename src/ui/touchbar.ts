import type { Action } from '../input/devices';
import type { Pedal } from '../input/touch';
import { el } from './dom';
import { T } from './strings';

/** What keys do on a computer, as buttons on a phone's screen: at the top on the road and in a replay, and the two pedals in the lower corners. */
export class TouchBar {
  readonly root = el('div.touchbar');
  /** Brake under the left thumb, gas under the right. */
  readonly pedals = el('div.pedals');
  /** Shown to whoever holds the phone upright. It covers everything, and the game waits behind it. */
  readonly turn = el('div.turn', {}, el('i'), el('strong', {}, T.touch.turn), el('span', {}, T.touch.turnNote));
  private readonly road: HTMLElement;
  private readonly show: HTMLElement;

  constructor(press: (a: Action) => void, pedal: (which: Pedal, down: boolean) => void) {
    const foot = (which: Pedal, label: string): HTMLElement => {
      const b = el(`button.${which}` as 'button', { type: 'button' }, label);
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
    this.pedals.append(foot('brake', T.touch.brake), foot('gas', T.touch.gas));
    const button = (a: Action, sign: string, label: string): HTMLElement => {
      const b = el('button', { type: 'button', 'aria-label': label }, sign);
      // On the way down, like a key: a tap must not wait for the finger to leave.
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        press(a);
      });
      return b;
    };
    const t = T.touch;
    this.road = el('div', {}, button('menu', 'II', t.pause), button('camera', '◉', t.camera), button('reset', '↺', t.reset));
    this.show = el('div', {}, button('replay', '✕', t.leave), button('confirm', '▶II', t.pause), button('camera', '◉', t.camera), button('shiftUp', '⇄', t.other));
    this.root.append(this.road, this.show);
    this.update(false, false);
  }

  update(driving: boolean, replay: boolean): void {
    this.road.hidden = this.pedals.hidden = !driving || replay;
    this.show.hidden = !replay;
  }
}
