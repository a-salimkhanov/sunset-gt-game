import { beforeAll, describe, expect, it } from 'vitest';
import { random } from '../../src/career/random';
import { dressed } from '../../src/career/tune';
import { S, W, makeCarState, type CarState } from '../../src/core/carstate';
import { carById } from '../../src/data/cars';
import { TRACKS, trackById } from '../../src/data/tracks';
import { Session } from '../../src/game/session';
import { GHOST_UNPACKED, openGhost, packGhost, type GhostHead } from '../../src/ghost/file';
import { C, CHANNELS, HZ, packFrames, unpackFrames } from '../../src/ghost/frames';
import { Ghost } from '../../src/ghost/ghost';
import { LapRecorder } from '../../src/ghost/recorder';
import { GHOST_LIMIT, TIMES_VERSION } from '../../src/net/types';
import { makeFrame } from '../../src/track/track';
import { KeyboardBot, lineOf } from '../helpers';

interface Driven {
  time: number;
  rows: Float32Array;
  /** What the lap clock said, and the car at that moment. */
  truth: [clock: number, state: CarState][];
}

const specOn = (id: string, car: string) => dressed(carById(car), trackById(id));

/** Flying laps of a human on keys. `meddle` may do something to the car after every step. */
function drive(id: string, car: string, laps: number, meddle?: (session: Session, clock: number) => void): Driven[] {
  const line = lineOf(id), spec = specOn(id, car);
  const session = new Session(line.track, line, [{ spec, driver: new KeyboardBot(spec, 0.72, 12, 1, line) }]), [me] = session.participants;
  const recorder = new LapRecorder(), out: Driven[] = [];
  let truth: Driven['truth'] = [];
  for (let i = 0; i < 120 * 300 * laps && out.length < laps; i++) {
    session.step();
    const state = makeCarState();
    me.car.writeState(state);
    const rows = recorder.step(state, me.laps.running ? me.laps.current : null, me.lapEvent?.time ?? null);
    if (rows) out.push({ time: me.lapEvent!.time, rows, truth });
    if (recorder.began) truth = [];
    if (me.laps.running) truth.push([me.laps.current, state]);
    meddle?.(session, me.laps.running ? me.laps.current : -1);
  }
  expect(out).toHaveLength(laps);
  return out;
}

const headOf = (id: string, car: string, d: Driven): GhostHead => ({ track: id, car, paint: '#d96a1d', ms: Math.round(d.time * 1000), hz: HZ, frames: d.rows.length / CHANNELS });
const fileOf = (id: string, car: string, d: Driven): Promise<Uint8Array> => packGhost(headOf(id, car, d), TIMES_VERSION, packFrames(d.rows));
const apart = (a: CarState, b: CarState): number => Math.hypot(a[S.x] - b[S.x], a[S.y] - b[S.y], a[S.z] - b[S.z]);

describe.each(TRACKS.map((t) => t.id))('a lap on %s as a file', (id) => {
  const car = 'piko', { track } = lineOf(id), { radius } = specOn(id, car).wheel;
  let laps: Driven[], file: Uint8Array, ghost: Ghost;

  beforeAll(async () => {
    laps = drive(id, car, 2);
    file = await fileOf(id, car, laps[0]);
    ghost = (await Ghost.open(file, TIMES_VERSION, track))!;
    expect(ghost).not.toBeNull();
  });

  it('two minutes of it take less than 40 kB', () => {
    expect((file.length / laps[0].time) * 120).toBeLessThan(40 * 1024);
    expect(file.length).toBeLessThan(GHOST_LIMIT);
  });

  it('puts the car where it was, to the centimetre, and its wheels on the road', () => {
    const at = makeCarState();
    let worst = 0, wheels = 0, sum = 0, turned = 0;
    for (const [clock, was] of laps[0].truth) {
      ghost.sample(clock, radius, at);
      worst = Math.max(worst, apart(at, was));
      turned = Math.max(turned, 2 * Math.acos(Math.min(1, Math.abs(at[S.qx] * was[S.qx] + at[S.qy] * was[S.qy] + at[S.qz] * was[S.qz] + at[S.qw] * was[S.qw]))));
      for (let w = 0; w < 4; w++) {
        const o = S.wheel + w * S.wheelStride + W.travel, off = Math.abs(at[S.y] + at[o] - was[S.y] - was[o]);
        wheels = Math.max(wheels, off);
        sum += off;
      }
    }
    expect(worst).toBeLessThan(0.015);
    expect(turned).toBeLessThan(0.02);
    expect(wheels).toBeLessThan(0.03);
    expect(sum / laps[0].truth.length / 4).toBeLessThan(0.004);
  });

  // The clock sees the line a quarter of a step late: 2 ms, or ten centimetres of road.
  it('begins and ends on the line itself, between two steps', () => {
    const f = makeFrame(), at = makeCarState();
    for (const clock of [0, ghost.time]) {
      ghost.sample(clock, radius, at);
      track.project(at[S.x], at[S.z], 0, f);
      expect(Math.abs(track.delta(0, f.s))).toBeLessThan(0.15);
    }
    // The next lap goes on where this one ended.
    const a = laps[0].rows.subarray(-CHANNELS), b = laps[1].rows;
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.05);
  });

  it('knows how far behind it somebody is', () => {
    expect(ghost.when(0)).toBe(0);
    expect(Math.abs(ghost.when(track.length) - ghost.time)).toBeLessThan(0.004);
    const f = makeFrame();
    let guess = 0;
    for (const [clock, was] of laps[0].truth) {
      track.project(was[S.x], was[S.z], guess, f);
      guess = f.s;
      if (clock > 1 && clock < ghost.time - 1) expect(Math.abs(ghost.when(f.s) - clock)).toBeLessThan(0.02);
    }
  });

  it('is no ghost for another track, for other physics or with half of its frames', async () => {
    const other = lineOf(TRACKS[(TRACKS.findIndex((t) => t.id === id) + 1) % TRACKS.length].id).track;
    expect(await Ghost.open(file, TIMES_VERSION, other)).toBeNull();
    expect(await Ghost.open(file, TIMES_VERSION + 1, track)).toBeNull();
    const head = headOf(id, car, laps[0]), { rows } = laps[0];
    expect(Ghost.of({ ...head, track: other.data.id }, rows, other)).toBeNull();
    expect(Ghost.of({ ...head, frames: head.frames - 1 }, rows, track)).toBeNull();
    const half = head.frames >> 1;
    expect(Ghost.of({ ...head, frames: half }, rows.slice(0, half * CHANNELS), track)).toBeNull();
    expect(Ghost.of({ ...head, ms: 9000 }, rows, track)).toBeNull();
  });
});

describe('a lap with a visit to the recovery service', () => {
  const id = 'amber-pass';

  it('jumps, and is nowhere in between', async () => {
    let moved = false;
    const [lap] = drive(id, 'vela', 1, (session, clock) => {
      if (moved || clock < 40) return;
      moved = true;
      const [me] = session.participants;
      session.placeAt(0, me.car.ground.s - 30, 0);
    });
    const ghost = (await Ghost.open(await fileOf(id, 'vela', lap), TIMES_VERSION, lineOf(id).track))!, at = makeCarState();
    const places = lap.truth.map(([, s]) => s);
    for (let t = 39.8; t < 40.5; t += 0.004) {
      ghost.sample(t, 0.3, at);
      expect(Math.min(...places.slice(39 * 120, 42 * 120).map((p) => apart(p, at))), t.toFixed(3)).toBeLessThan(0.35);
    }
  });
});

describe('a file from a stranger', () => {
  const id = 'neon-bay', { track } = lineOf(id);
  let head: GhostHead, rows: Float32Array, body: Uint8Array;

  beforeAll(() => {
    const [lap] = drive(id, 'rook', 1);
    ({ rows } = lap);
    head = headOf(id, 'rook', lap);
    body = packFrames(rows);
  });

  it('with spoilt bytes is refused, or drives with whole numbers', async () => {
    const dice = random(7), at = makeCarState();
    for (let i = 0; i < 60; i++) {
      const bad = body.slice();
      for (let n = 1 + Math.floor(dice() * 5); n > 0; n--) bad[Math.floor(dice() * bad.length)] = Math.floor(dice() * 256);
      const ghost = await Ghost.open(await packGhost(head, TIMES_VERSION, bad), TIMES_VERSION, track);
      if (!ghost) continue;
      for (let t = -1; t < ghost.time + 2; t += 0.37) expect(ghost.sample(t, 0.3, at).every(Number.isFinite)).toBe(true);
    }
  });

  it('is refused when it is cut, when something is left over, or when a number does not end', () => {
    expect(unpackFrames(body, head.frames)).not.toBeNull();
    expect(unpackFrames(body.slice(0, -1), head.frames)).toBeNull();
    expect(unpackFrames(Uint8Array.from([...body, 0]), head.frames)).toBeNull();
    expect(unpackFrames(body, head.frames + 1)).toBeNull();
    expect(unpackFrames(new Uint8Array(), 2)).toBeNull();
    expect(unpackFrames(new Uint8Array(4000).fill(255).fill(1, 0, 1), 2)).toBeNull();
    // Every frame at the same place: no quaternion is all zeros.
    expect(unpackFrames(new Uint8Array(1 + 100 * CHANNELS).fill(1, 0, 1), 100)).toBeNull();
  });

  it('is refused when the car leaves the world, flies above the road or hops all over it', () => {
    const spoil = (fn: (o: number, k: number) => void): Ghost | null => {
      const keep = rows.slice();
      for (let k = 0; k < head.frames; k++) fn(k * CHANNELS, k);
      const ghost = Ghost.of(head, rows.slice(), track);
      rows.set(keep);
      return ghost;
    };
    expect(spoil(() => {})).not.toBeNull();
    expect(spoil((o, k) => k > 500 && k < 900 && (rows[o + C.x] += 4000))).toBeNull();
    expect(spoil((o, k) => k > 500 && k < 900 && (rows[o + C.y] += 300))).toBeNull();
    expect(spoil((o, k) => k % 2 && (rows[o + C.z] += 20))).toBeNull();
  });

  it('a made-up head does not make room for more than the file can hold', async () => {
    const file = await packGhost({ ...head, frames: 100_000 }, TIMES_VERSION, body);
    expect(file.length).toBeLessThan(GHOST_UNPACKED);
    expect((await openGhost(file))?.head.frames).toBe(100_000);
    expect(await Ghost.open(file, TIMES_VERSION, track)).toBeNull();
  });
});
