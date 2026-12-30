import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { colourDistance } from '../src/core/colour';
import { S, makeCarState } from '../src/core/carstate';
import type { SessionContext } from '../src/app/module';
import { ownerOf } from '../src/audio/orchestra';
import { CarSound } from '../src/audio/mixer';
import { voiceOf } from '../src/audio/voices';
import { paintsOf } from '../src/career/catalog';
import { SERIES, gridOf } from '../src/career/series';
import { newCareer, restore } from '../src/career/state';
import { SLIDERS, stagesOf, tune } from '../src/career/tune';
import { CARS, carById } from '../src/data/cars';
import { Session } from '../src/game/session';
import { PAINTS } from '../src/render/cars/paints';
import { createReplay } from '../src/replay';
import { now } from '../src/replay/now';
import { rig } from '../src/sim/bench';
import { Devices, type Action } from '../src/input/devices';
import { KeyboardBot, line, track } from './helpers';

/** Places where the work of the four threads meets. */
describe('replay and session', () => {
  const run = (): { ctx: SessionContext; steps(n: number): void; frame(dt: number): void; replay: ReturnType<typeof createReplay> } => {
    const spec = carById('piko');
    const session = new Session(track, line, [{ spec, driver: new KeyboardBot(spec) }]);
    const ctx = { session, track, focus: session.participants[0], view: 'chase', playback: null } as unknown as SessionContext;
    const replay = createReplay();
    replay.onSessionStart!(ctx);
    return {
      ctx, replay,
      steps(n) {
        for (let i = 0; i < n; i++) {
          session.step();
          replay.onStep!(ctx, session.events);
        }
      },
      frame: (dt) => replay.onFrame!(ctx, dt),
    };
  };

  it('a restart begins a new recording and cuts the smoke', () => {
    const { ctx, replay, steps, frame } = run();
    steps(600);
    frame(1 / 60);
    frame(1 / 60);
    expect(now.cut).toBe(false);
    ctx.session.restart();
    // Nothing recorded yet: there is no replay of the attempt before.
    expect(replay.onAction!(ctx, 'replay')).toBe(false);
    steps(30);
    frame(1 / 60);
    expect(now.cut).toBe(true);
    frame(1 / 60);
    expect(now.cut).toBe(false);
    expect(replay.onAction!(ctx, 'replay')).toBe(false);
  });

  it('nothing moves or sounds while the game is on hold', () => {
    const { steps, frame } = run();
    steps(60);
    frame(1 / 60);
    expect(now.pace).toBe(1);
    frame(0);
    expect([now.pace, now.dt]).toEqual([0, 0]);
    frame(1 / 60);
    expect(now.pace).toBe(1);
  });
});

describe('a menu that opens while the player is steering', () => {
  /** A window that only knows events, and one pad. */
  const setup = (): { fired: Action[]; devices: Devices; key(type: 'keydown' | 'keyup', code: string, repeat?: boolean): void; pad: { axes: number[] } } => {
    const target = new EventTarget();
    const devices = new Devices(target as unknown as Window);
    const fired: Action[] = [];
    devices.onAction((a) => fired.push(a));
    const pad = { connected: true, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    return { fired, devices, pad, key: (type, code, repeat = false) => void target.dispatchEvent(Object.assign(new Event(type), { code, repeat })) };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('does not take a held key for a command until it is pressed again', () => {
    const { fired, devices, key } = setup();
    key('keydown', 'ArrowRight');
    fired.length = 0;
    devices.menu = true;
    key('keydown', 'ArrowRight', true);
    expect(fired).toEqual([]);
    key('keyup', 'ArrowRight');
    key('keydown', 'ArrowRight');
    key('keydown', 'ArrowRight', true);
    expect(fired).toEqual(['right', 'right']);
  });

  it('nor a stick that is still over', () => {
    const { fired, devices, pad } = setup();
    pad.axes[0] = 0.9;
    devices.poll();
    devices.menu = true;
    devices.poll();
    expect(fired).toEqual([]);
    pad.axes[0] = 0;
    devices.poll();
    pad.axes[0] = 0.9;
    devices.poll();
    expect(fired).toEqual(['right']);
  });
});

describe('sound', () => {
  it('two cars that touch make one bang, and the player hears it as his own', () => {
    const pair = [{ car: 2, other: 4 }, { car: 4, other: 2 }];
    expect(pair.map((k) => ownerOf(k, 0))).toEqual([2, 2]);
    expect(pair.map((k) => ownerOf(k, 4))).toEqual([4, 4]);
    expect(ownerOf({ car: 3 }, 0)).toBe(3);
  });

  it('the wind calms down in a slipstream', () => {
    const spec = carById('vela'), sound = new CarSound(spec, voiceOf(spec.model)), state = makeCarState();
    state[S.speed] = 55;
    state[S.rpm] = 5000;
    const wind = [0, 0.2, 0.42].map((draft) => {
      state[S.draft] = draft;
      sound.update(state, 1 / 60);
      return sound.wind;
    });
    expect(wind[1]).toBeLessThan(wind[0]);
    expect(wind[2]).toBeLessThan(wind[1] * 0.7);
    expect(wind[2]).toBeGreaterThan(0);
  });
});

describe('colours', () => {
  it('there is one list, and the factory colour is on it', () => {
    for (const c of CARS) {
      expect(paintsOf(c)).toBe(PAINTS[c.id]);
      expect(paintsOf({ ...c, id: `${c.id}~r1` })).toBe(PAINTS[c.id]);
    }
  });

  it('every car on the grid can be told from the others', () => {
    for (const series of SERIES)
      for (const round of series.rounds)
        for (let seed = 1; seed <= 4; seed++) {
          const player = carById(series.field[0].model);
          const { rivals } = gridOf(series, round, player, line, seed);
          const all = [player.paint, ...rivals.map((r) => r.paint!)];
          all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(colourDistance(a, b), `${round.id}, seed ${seed}: ${a} ${b}`).toBeGreaterThan(0.12)));
        }
  });

  it('a car saved with a colour that is no longer sold keeps it', () => {
    const c = { uid: 'c1', model: 'nori', paint: '#e8d04a', year: 1996, km: 5, wear: 0, bought: { day: 1, price: 1 }, races: 0, wins: 0, parts: {}, fitted: {}, setup: {} };
    expect(PAINTS.nori.some((p) => p.color === c.paint)).toBe(false);
    expect(restore({ ...newCareer(1), cars: [c], current: 'c1' })!.cars[0]).toEqual(c);
  });
});

describe('tuning keeps a tall car on its wheels', () => {
  it('no part and no slider raises the centre of mass', () => {
    const height = SLIDERS.find((s) => s.key === 'height')!;
    for (const base of CARS)
      for (let suspension = 0; suspension <= stagesOf('suspension'); suspension++)
        for (const h of [height.min, 0, height.max]) expect(tune(base, { suspension, tires: 3, weight: 3 }, { height: h }).cgHeight, base.id).toBeLessThanOrEqual(base.cgHeight);
    // Measured: a Nori rolls over with it at 0.55 m.
    expect(carById('nori').cgHeight).toBeLessThan(0.52);
  });

  it.each([['soft and high', 0.6, 0.02, 0.3], ['stiff and high', 1.5, 0.02, 2]] as const)('a Nori on slicks set up %s slides instead of rolling over', (_, spring, height, bar) => {
    const spec = tune(carById('nori'), { suspension: 2, bars: 1, tires: 3, weight: 3, engine: 3 }, { springF: spring, springR: spring, height, barF: bar, barR: bar });
    for (const v of [15, 22, 30]) {
      const { world, car } = rig(spec);
      car.launchAt(v);
      let up = 1;
      for (let i = 0; i < 360; i++) {
        car.controls.steer = i < 100 ? 1 : -1;
        car.controls.throttle = 0.4;
        world.step();
        up = Math.min(up, car.up.y);
      }
      expect((Math.acos(up) * 180) / Math.PI, `${v} m/s`).toBeLessThan(30);
    }
  });
});

describe('menus and tracks', () => {
  // The current track is wherever the last drive was: a page that draws it shows the city to a player who stands on the pass.
  it('no page draws the track the last drive was on', () => {
    const dir = new URL('../src/ui/screens/', import.meta.url);
    for (const file of readdirSync(dir)) {
      const code = readFileSync(new URL(file, dir), 'utf8');
      expect(code, file).not.toMatch(/app\.(track|line)\b|\{[^}]*\b(track|line)\b[^}]*\} = (this\.)?(front\.)?app;/);
    }
  });
});
