import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LANGS, T, speak } from '../src/i18n';
import { Devices, type Action } from '../src/input/devices';
import { hints } from '../src/input/hints';
import { BINDS, DEFAULT_KEYS, Keys, assignable, keyName, keys } from '../src/input/keys';

/** A window that only knows keys. */
function board(): { devices: Devices; press: (code: string, more?: object) => boolean; lift: (code: string) => void; seen: Action[] } {
  const on: Record<string, (e: object) => void> = {};
  const devices = new Devices({ addEventListener: (type: string, fn: (e: object) => void) => void (on[type] = fn) } as unknown as Window);
  const seen: Action[] = [];
  devices.onAction((a) => seen.push(a));
  return {
    devices, seen,
    /** True when the browser was kept from doing its own thing with the key. */
    press: (code, more = {}) => {
      let kept = false;
      on.keydown({ code, repeat: false, preventDefault: () => (kept = true), ...more });
      return kept;
    },
    lift: (code) => on.keyup({ code }),
  };
}

beforeEach(() => speak('ru'));

afterEach(() => {
  keys.reset();
  keys.capture = null;
});

describe('the keys out of the box', () => {
  it('are all different and none belongs to the menus', () => {
    const codes = BINDS.map((b) => DEFAULT_KEYS[b]);
    expect(new Set(codes).size).toBe(BINDS.length);
    for (const code of codes) expect(assignable(code), code).toBe(true);
  });

  it('do what they always did', () => {
    const { press, lift, seen, devices } = board();
    for (const code of ['KeyC', 'KeyR', 'Backspace', 'Escape', 'KeyE', 'KeyQ', 'KeyG', 'KeyT', 'KeyF', 'KeyP', 'KeyA', 'ArrowRight', 'KeyW', 'ArrowDown', 'Enter', 'Space', 'KeyM']) {
      press(code);
      lift(code);
    }
    expect(seen).toEqual(['camera', 'reset', 'restart', 'menu', 'shiftUp', 'shiftDown', 'gearbox', 'traction', 'look', 'replay', 'left', 'right', 'up', 'down', 'confirm', 'confirm']);
    press('KeyA');
    press('ArrowUp');
    press('Space');
    expect(devices.poll()).toMatchObject({ steer: 1, throttle: 1, brake: 0, handbrake: 1 });
  });

  it('have the names the screens show', () => {
    expect(hints.drive()).toBe('Газ W или ↑, руль A и D');
    expect(hints.stuck()).toBe('R вернёт на трассу');
    expect(hints.gearboxManual()).toBe('Ручная коробка: E выше, Q ниже');
    expect(hints.short()).toBe('В заезде: WASD или стрелки, C камера, R вернуть на трассу, Esc меню');
    expect(hints.schoolRules()).toContain('Backspace начинает сразу');
    expect(hints.replay().map(([k]) => k)).toEqual(['Пробел', '← →', '↑ ↓', 'C', 'Q E', 'P']);
  });
});

describe('a key of the player\'s own', () => {
  it('drives, and the old one no longer does; the arrows always do', () => {
    keys.set('throttle', 'KeyI');
    keys.set('steerLeft', 'KeyJ');
    keys.set('handbrake', 'KeyN');
    const { press, lift, devices, seen } = board();
    press('KeyW');
    press('KeyA');
    press('Space');
    expect(devices.poll()).toMatchObject({ steer: 0, throttle: 0, handbrake: 0 });
    expect(seen).toEqual([]);
    for (const code of ['KeyW', 'KeyA', 'Space']) lift(code);
    press('KeyI');
    press('KeyJ');
    press('KeyN');
    expect(devices.poll()).toMatchObject({ steer: 1, throttle: 1, handbrake: 1 });
    // In the menus they move the cursor as W, A and the space bar did.
    expect(seen).toEqual(['up', 'left', 'confirm']);
    for (const code of ['KeyI', 'KeyJ']) lift(code);
    press('ArrowUp');
    press('ArrowRight');
    expect(devices.poll()).toMatchObject({ steer: -1, throttle: 1 });
  });

  it('changes places with the action that had it', () => {
    expect(keys.set('camera', 'KeyR')).toEqual({ ok: true, swapped: 'reset' });
    expect(keys.map).toMatchObject({ camera: 'KeyR', reset: 'KeyC' });
    expect(new Set(Object.values(keys.map)).size).toBe(BINDS.length);
    const { press, seen } = board();
    press('KeyR');
    press('KeyC');
    expect(seen).toEqual(['camera', 'reset']);
    expect(hints.stuck()).toBe('C вернёт на трассу');
  });

  it.each(['Escape', 'Enter', 'ArrowUp', 'ArrowLeft', 'ShiftLeft', 'ControlRight', 'AltLeft', 'MetaLeft', 'Tab', 'F5', 'F11', 'CapsLock', ''])('cannot be %s', (code) => {
    expect(keys.set('camera', code)).toEqual({ ok: false });
    expect(keys.map.camera).toBe('KeyC');
  });

  it('is kept from the browser: a slash would open its search', () => {
    const { press } = board();
    expect(press('Slash')).toBe(false);
    keys.set('camera', 'Slash');
    expect(press('Slash')).toBe(true);
    // With Ctrl it is the browser's again, and no action.
    expect(press('Slash', { ctrlKey: true })).toBe(false);
  });

  it('shows in every text that names a key', () => {
    keys.set('throttle', 'KeyI');
    keys.set('steerLeft', 'KeyJ');
    keys.set('steerRight', 'KeyL');
    keys.set('brake', 'KeyK');
    keys.set('shiftUp', 'Period');
    keys.set('shiftDown', 'Comma');
    keys.set('replay', 'Digit1');
    expect(hints.drive()).toBe('Газ I или ↑, руль J и L');
    expect(hints.gearboxManual()).toBe('Ручная коробка: . выше, , ниже');
    expect(hints.short()).toContain('I J K L или стрелки');
    expect(hints.replay().map(([k]) => k)).toEqual(['Пробел', '← →', '↑ ↓', 'C', ', .', '1']);
  });

  it.each(LANGS)('shows in the texts of every language (%s)', async (lang) => {
    await speak(lang);
    const mine = { throttle: 'KeyI', steerLeft: 'KeyJ', brake: 'KeyK', steerRight: 'KeyL', camera: 'Digit7', reset: 'Digit8', restart: 'Digit9', shiftUp: 'BracketRight', shiftDown: 'BracketLeft', replay: 'Home' } as const;
    for (const [bind, code] of Object.entries(mine)) keys.set(bind as keyof typeof mine, code);
    const named: [string, string[]][] = [
      [hints.drive(), ['I', 'J', 'L']],
      [hints.stuck(), ['8']],
      [hints.gearboxManual(), [']', '[']],
      [hints.short(), ['I J K L', '7', '8']],
      [hints.schoolRules(), ['9']],
      [hints.replay().map(([key]) => key).join(' | '), [T.space, '7', '[ ]', 'Home']],
    ];
    for (const [text, names] of named) {
      // In the order the text gives them, so that no two have changed places.
      let from = 0;
      for (const name of names) {
        const at = text.indexOf(name, from);
        expect(at, `${name} in "${text}"`).toBeGreaterThanOrEqual(from);
        from = at + name.length;
      }
      expect(text).not.toMatch(/WASD|Backspace|undefined/);
    }
  });
});

describe('the settings waiting for a key', () => {
  it('get the next key, and the game does nothing with it', () => {
    const { press, seen, devices } = board();
    const got: string[] = [];
    keys.capture = (code) => got.push(code);
    expect(press('KeyW')).toBe(true);
    press('Escape');
    expect(got).toEqual(['KeyW', 'Escape']);
    expect(seen).toEqual([]);
    expect(devices.poll().throttle).toBe(0);
  });
});

describe('keys from a save', () => {
  const made = (saved: unknown): Record<string, string> => new Keys(saved).map;

  it('are taken as they are', () => {
    expect(made({ ...DEFAULT_KEYS, camera: 'KeyV' }).camera).toBe('KeyV');
    // A save from before an action existed: the rest stays.
    expect(made({ camera: 'KeyV' })).toEqual({ ...DEFAULT_KEYS, camera: 'KeyV' });
  });

  it.each([
    ['two actions on one key', { camera: 'KeyR' }],
    ['a key of the menus', { camera: 'Enter' }],
    ['no key at all', { camera: 7 }],
    ['nonsense', 'keys'],
    ['nothing', null],
  ])('with %s give way to the keys out of the box', (_, saved) => {
    expect(made(saved)).toEqual(DEFAULT_KEYS);
  });

  it('are written down when one changes, and when all go back', () => {
    const kept: string[] = [];
    const k = new Keys({}, (map) => kept.push(map.camera));
    k.set('camera', 'KeyV');
    k.set('camera', 'Enter');
    k.reset();
    expect(kept).toEqual(['KeyV', 'KeyC']);
    expect(k.changed).toBe(false);
  });
});

it('every key has a short name', async () => {
  expect(['KeyQ', 'Digit7', 'Space', 'Numpad4', 'NumpadAdd', 'Semicolon', 'Backspace'].map(keyName)).toEqual(['Q', '7', 'Пробел', 'Num 4', 'Num +', ';', 'Backspace']);
  const space: string[] = [];
  for (const l of LANGS) {
    await speak(l);
    space.push(keyName('Space'));
  }
  expect(space).toEqual(['Space', 'Пробел', 'Boşluq', 'Boşluk']);
});
