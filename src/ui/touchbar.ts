import type { Action } from '../input/devices';
import { el } from './dom';
import { T } from './strings';

/** What keys do on a computer, as buttons at the top of a phone's screen: on the road, and in a replay. */
export class TouchBar {
  readonly root = el('div.touchbar');
  /** Shown to whoever holds the phone upright. It covers everything, and the game waits behind it. */
  readonly turn = el('div.turn', {}, el('i'), el('strong', {}, T.touch.turn), el('span', {}, T.touch.turnNote));
  private readonly road: HTMLElement;
  private readonly show: HTMLElement;

  constructor(press: (a: Action) => void) {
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
    this.road.hidden = !driving || replay;
    this.show.hidden = !replay;
  }
}
