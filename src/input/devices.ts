/** Raw devices. Key codes are physical positions, so any keyboard layout works. */
export interface RawInput {
  /** -1..1, + left. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  digitalSteer: boolean;
  digitalPedals: boolean;
}

export type Action = 'camera' | 'reset' | 'restart' | 'menu' | 'shiftUp' | 'shiftDown' | 'gearbox' | 'traction' | 'look' | 'replay' | 'left' | 'right' | 'confirm';

/** No Ctrl here: Ctrl+W with the throttle down would close the tab. */
const KEY_ACTIONS: Record<string, Action> = {
  KeyC: 'camera',
  KeyR: 'reset',
  Backspace: 'restart',
  Escape: 'menu',
  KeyE: 'shiftUp',
  KeyQ: 'shiftDown',
  KeyG: 'gearbox',
  KeyT: 'traction',
  KeyF: 'look',
  KeyP: 'replay',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Enter: 'confirm',
  Space: 'confirm',
};

/** Standard gamepad mapping: button index to action. */
const PAD_ACTIONS: Record<number, Action> = {
  0: 'confirm',
  2: 'shiftDown',
  3: 'camera',
  1: 'shiftUp',
  8: 'reset',
  9: 'menu',
  14: 'left',
  15: 'right',
};

const DEADZONE = 0.09;

export class Devices {
  private readonly down = new Set<string>();
  private readonly padDown = new Set<number>();
  private readonly listeners = new Set<(a: Action) => void>();
  readonly raw: RawInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true };

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (e.metaKey || e.altKey || e.ctrlKey) return;
      if (/^(Arrow|Space|Backspace)/.test(e.code)) e.preventDefault();
      this.down.add(e.code);
      if (e.repeat) return;
      const action = KEY_ACTIONS[e.code];
      if (action) this.fire(action);
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    target.addEventListener('blur', () => this.down.clear());
  }

  onAction(fn: (a: Action) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private fire(a: Action): void {
    for (const fn of [...this.listeners]) fn(a);
  }

  private key(...codes: string[]): number {
    return codes.some((c) => this.down.has(c)) ? 1 : 0;
  }

  /** Reads all devices. Call once per frame. */
  poll(): RawInput {
    const r = this.raw;
    const keySteer = this.key('KeyA', 'ArrowLeft') - this.key('KeyD', 'ArrowRight');
    const keyThrottle = this.key('KeyW', 'ArrowUp');
    const keyBrake = this.key('KeyS', 'ArrowDown');
    r.steer = keySteer;
    r.throttle = keyThrottle;
    r.brake = keyBrake;
    r.handbrake = this.key('Space');
    r.digitalSteer = true;
    r.digitalPedals = true;

    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard') ?? navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) return r;
    const x = pad.axes[0] ?? 0;
    const stick = Math.abs(x) < DEADZONE ? 0 : (Math.sign(x) * (Math.abs(x) - DEADZONE)) / (1 - DEADZONE);
    if (stick !== 0 || keySteer === 0) {
      r.steer = -stick;
      r.digitalSteer = false;
    }
    const rt = pad.buttons[7]?.value ?? 0, lt = pad.buttons[6]?.value ?? 0;
    if (rt > 0.02 || lt > 0.02) {
      r.throttle = Math.max(rt, keyThrottle);
      r.brake = Math.max(lt, keyBrake);
      r.digitalPedals = false;
    }
    if (pad.buttons[5]?.pressed) r.handbrake = 1;
    for (const [index, action] of Object.entries(PAD_ACTIONS)) {
      const i = Number(index);
      if (pad.buttons[i]?.pressed) {
        if (!this.padDown.has(i)) {
          this.padDown.add(i);
          this.fire(action);
        }
      } else this.padDown.delete(i);
    }
    return r;
  }
}
