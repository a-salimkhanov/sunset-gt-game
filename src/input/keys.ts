import { load, save } from '../core/storage';
import { T } from '../i18n';
import type { Action } from './devices';

/** What the player can put on a key of his own. The order is the order in the settings. */
export const BINDS = [
  'steerLeft', 'steerRight', 'throttle', 'brake', 'handbrake', 'camera', 'reset', 'restart',
  'shiftUp', 'shiftDown', 'gearbox', 'traction', 'look', 'replay', 'sound',
] as const;
export type Bind = (typeof BINDS)[number];

/** Key codes are physical positions, so any keyboard layout works. No Ctrl here: Ctrl+W with the throttle down would close the tab. */
export const DEFAULT_KEYS: Readonly<Record<Bind, string>> = {
  steerLeft: 'KeyA',
  steerRight: 'KeyD',
  throttle: 'KeyW',
  brake: 'KeyS',
  handbrake: 'Space',
  camera: 'KeyC',
  reset: 'KeyR',
  restart: 'Backspace',
  shiftUp: 'KeyE',
  shiftDown: 'KeyQ',
  gearbox: 'KeyG',
  traction: 'KeyT',
  look: 'KeyF',
  replay: 'KeyP',
  sound: 'KeyM',
};

/** These belong to the menus and stay where they are. The arrows drive as well. */
const FIXED: Readonly<Record<string, Action>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Enter: 'confirm',
  Escape: 'menu',
};

/** What a key of the player's does besides driving: the driving keys move the cursor in menus. The sound has a listener of its own. */
const ACTION: Readonly<Record<Bind, Action | null>> = {
  steerLeft: 'left',
  steerRight: 'right',
  throttle: 'up',
  brake: 'down',
  handbrake: 'confirm',
  camera: 'camera',
  reset: 'reset',
  restart: 'restart',
  shiftUp: 'shiftUp',
  shiftDown: 'shiftDown',
  gearbox: 'gearbox',
  traction: 'traction',
  look: 'look',
  replay: 'replay',
  sound: null,
};

/** Keys the browser or the system keeps for itself, or that only work together with another. */
const TAKEN = /^(Shift|Control|Alt|Meta|OS|CapsLock|NumLock|ScrollLock|Tab|ContextMenu|PrintScreen|Pause|F\d+|Unidentified|$)/;

/** True for a key the player may give to an action. */
export const assignable = (code: string): boolean => !(code in FIXED) && !TAKEN.test(code);

const NAMES: Record<string, string> = {
  Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Enter: 'Enter', Escape: 'Esc',
  Minus: '−', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`',
  Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter',
};

/**
 * What stands on the key of a US keyboard: codes are places, and that is how the keys have always been named here.
 * The space bar has nothing on it and is called by a word.
 */
export function keyName(code: string): string {
  return code === 'Space' ? T.space : NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}

/** What became of a wish for a key. `swapped` names the action that had it and took the old key in exchange. */
export type Assigned = { ok: true; swapped: Bind | null } | { ok: false };

/** The player's keys. Two actions never share one: a key that is taken changes places with the old one. */
export class Keys {
  readonly map: Record<Bind, string> = { ...DEFAULT_KEYS };
  /** Set while the settings wait for a key: the next one pressed goes here and does nothing else. */
  capture: ((code: string) => void) | null = null;
  private byCode = new Map<string, Bind>();

  constructor(saved: unknown = {}, private readonly keep: (map: Record<Bind, string>) => void = () => {}) {
    // A save from another version, or one made by hand: take what makes sense and leave the rest as it was.
    const wish = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
    const seen = new Set<string>();
    let whole = true;
    for (const bind of BINDS) {
      const code = wish[bind] ?? DEFAULT_KEYS[bind];
      if (typeof code !== 'string' || !assignable(code) || seen.has(code)) whole = false;
      else seen.add((this.map[bind] = code));
    }
    if (!whole) Object.assign(this.map, DEFAULT_KEYS);
    this.index();
  }

  private index(): void {
    this.byCode = new Map(BINDS.map((b) => [this.map[b], b]));
  }

  /** The action of the player's that sits on this key. */
  bindOf(code: string): Bind | undefined {
    return this.byCode.get(code);
  }

  /** What a key does in the game and in the menus. */
  actionOf(code: string): Action | undefined {
    const bind = this.byCode.get(code);
    return FIXED[code] ?? (bind ? (ACTION[bind] ?? undefined) : undefined);
  }

  /** Keys that hold a driving control down, the fixed arrow first. */
  held(bind: 'steerLeft' | 'steerRight' | 'throttle' | 'brake'): [string, string] {
    return [{ steerLeft: 'ArrowLeft', steerRight: 'ArrowRight', throttle: 'ArrowUp', brake: 'ArrowDown' }[bind], this.map[bind]];
  }

  name(bind: Bind): string {
    return keyName(this.map[bind]);
  }

  get changed(): boolean {
    return BINDS.some((b) => this.map[b] !== DEFAULT_KEYS[b]);
  }

  set(bind: Bind, code: string): Assigned {
    if (!assignable(code)) return { ok: false };
    const other = this.byCode.get(code) ?? null, old = this.map[bind];
    if (other === bind) return { ok: true, swapped: null };
    if (other) this.map[other] = old;
    this.map[bind] = code;
    this.index();
    this.keep(this.map);
    return { ok: true, swapped: other };
  }

  reset(): void {
    Object.assign(this.map, DEFAULT_KEYS);
    this.index();
    this.keep(this.map);
  }
}

export const keys = new Keys(load<unknown>('keys', {}), (map) => save('keys', map));
