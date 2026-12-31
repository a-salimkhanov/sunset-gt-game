import { keys } from './keys';

/** Raw devices. Which key does what is the player's choice: see `keys`. */
export interface RawInput {
  /** -1..1, + left. */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  digitalSteer: boolean;
  digitalPedals: boolean;
}

export type Action =
  | 'camera' | 'reset' | 'restart' | 'menu' | 'shiftUp' | 'shiftDown' | 'gearbox' | 'traction' | 'look' | 'replay'
  | 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back';

/** Actions that repeat while held, but only in menus. */
const REPEATS = new Set<Action>(['left', 'right', 'up', 'down']);
const REPEAT_DELAY = 380, REPEAT_EVERY = 95;

/** Standard gamepad mapping: button index to actions. B shifts up on the road and goes back in menus. */
const PAD_ACTIONS: Record<number, Action[]> = {
  0: ['confirm'],
  2: ['shiftDown'],
  3: ['camera'],
  1: ['shiftUp', 'back'],
  8: ['reset'],
  9: ['menu'],
  12: ['up'],
  13: ['down'],
  14: ['left'],
  15: ['right'],
};

const DEADZONE = 0.09;

export class Devices {
  private readonly down = new Set<string>();
  /** Held buttons and stick directions, with the time of their next repeat. */
  private readonly padDown = new Map<string, number>();
  private padSteers = false;
  /** Keys that were already down when the menu opened: their repeats are still about steering. */
  private readonly stale = new Set<string>();
  private inMenu = false;
  private readonly listeners = new Set<(a: Action) => void>();
  /** The screen of a phone, when there is one. */
  touch: import('./touch').TouchWheel | null = null;
  readonly raw: RawInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true };

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (e.metaKey || e.altKey || e.ctrlKey) return;
      // The settings wait for a key: it goes there and does nothing else. It is held when they close, so it counts as let go.
      if (keys.capture) {
        e.preventDefault();
        if (!e.repeat) keys.capture(e.code);
        this.stale.add(e.code);
        return;
      }
      // Enter as well: a focused button would otherwise be pressed twice, by the browser and by `confirm`.
      // And every key of the player's: the browser has plans of its own for a slash or a quote.
      if (/^(Arrow|Space|Backspace|Enter)/.test(e.code) || keys.bindOf(e.code)) e.preventDefault();
      this.down.add(e.code);
      const action = keys.actionOf(e.code);
      if (!action || (e.repeat && !(this.menu && REPEATS.has(action) && !this.stale.has(e.code)))) return;
      this.fire(action);
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.stale.delete(e.code);
    });
    target.addEventListener('blur', () => {
      this.down.clear();
      this.stale.clear();
    });
  }

  /** Set while a menu is open: directions repeat, and the left stick moves the cursor. Whatever is held at that moment has to be let go first. */
  get menu(): boolean {
    return this.inMenu;
  }

  set menu(open: boolean) {
    if (open && !this.inMenu) {
      for (const code of this.down) this.stale.add(code);
      for (const id of this.padDown.keys()) this.padDown.set(id, Infinity);
    }
    this.inMenu = open;
  }

  /** What a button on the screen does: the same as its key. */
  press(a: Action): void {
    this.fire(a);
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
    const keySteer = this.key(...keys.held('steerLeft')) - this.key(...keys.held('steerRight'));
    const keyThrottle = this.key(...keys.held('throttle'));
    const keyBrake = this.key(...keys.held('brake'));
    r.steer = keySteer;
    r.throttle = keyThrottle;
    r.brake = keyBrake;
    r.handbrake = this.key(keys.map.handbrake);
    r.digitalSteer = true;
    r.digitalPedals = true;

    // A phone: the screen steers and brakes, and the car gives gas by itself. Whoever braked to a stop goes backwards, as with keys.
    const { touch } = this;
    if (touch) touch.live = !this.menu;
    // After a menu the car waits for the first touch again.
    if (touch && this.menu) touch.used = false;
    if (touch?.used && !this.menu && keySteer === 0 && keyThrottle === 0 && keyBrake === 0) {
      r.steer = touch.steer;
      r.brake = touch.brake;
      r.throttle = touch.brake > 0 ? 0 : 1;
      r.digitalSteer = false;
      // A finger that pulls down is a pedal with travel; a finger that only touches is a key.
      r.digitalPedals = touch.by === 'tilt';
    }

    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard') ?? navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) return r;
    const x = pad.axes[0] ?? 0;
    const stick = Math.abs(x) < DEADZONE ? 0 : (Math.sign(x) * (Math.abs(x) - DEADZONE)) / (1 - DEADZONE);
    // Whoever steered last: a pad that only lies on the desk must not change how the keys feel.
    if (stick !== 0) this.padSteers = true;
    else if (keySteer !== 0) this.padSteers = false;
    if (this.padSteers) {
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
    for (const [index, actions] of Object.entries(PAD_ACTIONS)) this.hold(index, !!pad.buttons[Number(index)]?.pressed, actions);
    const y = pad.axes[1] ?? 0;
    this.hold('stick left', x < -0.6, ['left'], true);
    this.hold('stick right', x > 0.6, ['right'], true);
    this.hold('stick up', y < -0.6, ['up'], true);
    this.hold('stick down', y > 0.6, ['down'], true);
    return r;
  }

  /** Fires when a pad control goes down, and again while it is held in a menu. A stick steers, so outside menus it is only watched. */
  private hold(id: string, pressed: boolean, actions: Action[], stick = false): void {
    if (!pressed) {
      this.padDown.delete(id);
      return;
    }
    if (stick && !this.menu) {
      this.padDown.set(id, Infinity);
      return;
    }
    const now = performance.now();
    const next = this.padDown.get(id);
    if (next !== undefined && (now < next || !this.menu || !REPEATS.has(actions[0]))) return;
    this.padDown.set(id, now + (next === undefined ? REPEAT_DELAY : REPEAT_EVERY));
    for (const a of actions) this.fire(a);
  }
}
