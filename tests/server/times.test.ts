import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CARS } from '../../src/data/cars';
import { TRACKS } from '../../src/data/tracks';
import { paces } from '../../src/debug/pace';
import { packGhost, type GhostHead } from '../../src/ghost/file';
import { BOARD_TOP, GHOST_LIMIT, TIMES_VERSION, type Board, type TimeAnswer } from '../../src/net/types';
import PACE from '../../worker/pace.json';
import { World, type Browser } from './browser';

let world: World;
beforeEach(() => {
  world = new World();
  vi.stubGlobal('fetch', world.internet);
  return () => vi.unstubAllGlobals();
});

const player = async (n: number, nickname = `Driver ${n}`): Promise<Browser> => {
  const b = world.browser();
  await b.signIn(String(n));
  if (nickname) await b.json('PUT', '/api/me', { nickname });
  return b;
};
const ghost = (car: string, ms: number, more: Partial<GhostHead> = {}, times = TIMES_VERSION, body = new Uint8Array(900).fill(7)): Promise<Uint8Array> =>
  packGhost({ track: 'amber-pass', car, paint: '#d96a1d', ms, hz: 15, frames: Math.round((ms * 15) / 1000), ...more }, times, body);
const send = async (from: Browser, car: string, ms: number, file?: Uint8Array): Promise<[number, TimeAnswer]> => {
  const r = await from.send('PUT', `/api/times/amber-pass/${car}`, (file ?? (await ghost(car, ms))) as Uint8Array<ArrayBuffer>);
  return [r.status, (await r.json()) as TimeAnswer];
};
const board = async (from: Browser, car = ''): Promise<Board> => (await (await from.send('GET', `/api/times?track=amber-pass${car && `&car=${car}`}`)).json()) as Board;
const rows = ({ top }: Board): unknown[] => top.map((r) => [r.place, r.nickname, r.car, r.ms, r.mine]);

describe('The boards', () => {
  it('show the best lap of every player with a car, and the best of all cars', async () => {
    const [a, b, guest] = [await player(1), await player(2), world.browser()];
    expect(await send(a, 'piko', 130_000)).toEqual([200, { better: true, place: 1, ms: 130_000 }]);
    expect(await send(b, 'piko', 125_000)).toEqual([200, { better: true, place: 1, ms: 125_000 }]);
    expect(await send(a, 'piko', 128_000)).toEqual([200, { better: true, place: 2, ms: 128_000 }]);
    expect(await send(a, 'rook', 99_000)).toEqual([200, { better: true, place: 1, ms: 99_000 }]);
    expect(rows(await board(a, 'piko'))).toEqual([[1, 'Driver 2', 'piko', 125_000, false], [2, 'Driver 1', 'piko', 128_000, true]]);
    expect(rows(await board(guest))).toEqual([[1, 'Driver 1', 'rook', 99_000, false], [2, 'Driver 2', 'piko', 125_000, false]]);
    expect(await board(guest, 'nori')).toEqual({ track: 'amber-pass', car: 'nori', top: [], mine: null, players: 0 });
  });

  it('keep the faster lap and its ghost', async () => {
    const a = await player(1), fast = await ghost('piko', 120_000);
    await send(a, 'piko', 130_000);
    await send(a, 'piko', 120_000, fast);
    expect(await send(a, 'piko', 120_000)).toEqual([200, { better: false, place: 1, ms: 120_000 }]);
    expect(await send(a, 'piko', 125_000)).toEqual([200, { better: false, place: 1, ms: 120_000 }]);
    const [row] = (await board(a, 'piko')).top;
    const r = await world.browser().send('GET', `/api/ghosts/${row.ghost}`);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(fast);
    expect(r.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(world.db.all('SELECT id FROM ghosts')).toHaveLength(1);
    expect((await a.send('GET', '/api/ghosts/nobody')).status).toBe(404);
  });

  it('give equal times the same place, and say where a player below them is', async () => {
    const drivers: Browser[] = [];
    for (let i = 0; i < BOARD_TOP + 3; i++) {
      drivers.push(await player(i + 1));
      await send(drivers[i], 'piko', 120_000 + Math.floor(i / 2) * 1000);
    }
    const last = drivers.at(-1)!;
    for (const car of ['piko', '']) {
      const all = await board(last, car);
      expect(all.top.map((r) => r.place)).toEqual([1, 1, 3, 3, 5, 5, 7, 7, 9, 9]);
      // Of two equal times the earlier one comes first.
      expect(all.top[0].nickname).toBe('Driver 1');
      expect([all.mine?.place, all.mine?.nickname, all.mine?.mine, all.players]).toEqual([13, 'Driver 13', true, 13]);
      expect((await board(drivers[0], car)).mine).toBeNull();
    }
    expect((await send(last, 'piko', 119_000))[1].place).toBe(1);
  });

  it('take laps only from players with a name', async () => {
    expect((await send(world.browser(), 'piko', 130_000))[0]).toBe(401);
    expect(await send(await player(1, ''), 'piko', 130_000)).toEqual([422, { refusal: 'nickname-bad' }]);
  });

  it('refuse laps that were not driven, or not like this', async () => {
    const a = await player(1), ms = 130_000;
    const wrong: [string, Uint8Array][] = [
      ['too fast', await ghost('piko', 97_000)],
      ['another car', await ghost('rook', ms)],
      ['another track', await ghost('piko', ms, { track: 'neon-bay' })],
      ['too few frames', await ghost('piko', ms, { frames: 1500 })],
      ['too many frames', await ghost('piko', ms, { frames: 2100 })],
      ['other physics', await ghost('piko', ms, {}, TIMES_VERSION + 1)],
      ['nothing in it', await ghost('piko', ms, {}, TIMES_VERSION, new Uint8Array())],
      ['not a ghost', new Uint8Array(500)],
      ['nothing', new Uint8Array()],
    ];
    for (const [why, file] of wrong) expect((await send(a, 'piko', ms, file))[0], why).toBe(400);
    expect((await send(a, 'piko', ms, new Uint8Array(GHOST_LIMIT + 1)))[0]).toBe(413);
    for (const car of ['constructor', '__proto__', 'nobody']) expect((await send(a, car, ms, await ghost('piko', ms)))[0], car).toBe(400);
    for (const q of ['', 'track=nowhere', 'track=constructor', 'track=amber-pass&car=', 'track=amber-pass&car=toString']) expect((await a.send('GET', `/api/times?${q}`)).status, q).toBe(400);
    expect(world.db.all('SELECT * FROM laps')).toEqual([]);
  });

  it('let a player go with everything he drove', async () => {
    const [a, b] = [await player(1), await player(2)];
    await send(a, 'piko', 120_000);
    await send(b, 'piko', 125_000);
    await a.send('DELETE', '/api/me');
    expect(rows(await board(b, 'piko'))).toEqual([[1, 'Driver 2', 'piko', 125_000, true]]);
    expect(world.db.all('SELECT player FROM ghosts')).toHaveLength(1);
  });

  it('forget laps of older physics', async () => {
    const a = await player(1);
    await send(a, 'piko', 120_000);
    world.db.sqlite.exec('UPDATE laps SET version = version - 1');
    expect((await board(a)).top).toEqual([]);
    await send(a, 'piko', 130_000);
    expect((await board(a)).top).toHaveLength(1);
    expect([world.db.all('SELECT * FROM laps').length, world.db.all('SELECT * FROM ghosts').length]).toEqual([1, 1]);
  });

  it('are read through their indexes, never row by row', async () => {
    const a = await player(1), asked: string[] = [];
    await send(a, 'piko', 130_000);
    const { db } = world, prepare = db.prepare.bind(db);
    db.prepare = (sql) => {
      asked.push(sql);
      return prepare(sql);
    };
    await board(a);
    await board(a, 'piko');
    await send(a, 'piko', 129_000);
    await a.send('GET', '/api/save');
    await a.send('DELETE', '/api/me');
    expect(asked.length).toBeGreaterThan(20);
    for (const sql of new Set(asked)) {
      const plan = db.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => String(r.detail));
      // The one sort that is left puts the player's own cars on one track in order, eight at most.
      expect(plan.filter((d) => /^SCAN (?!CONSTANT)/.test(d) || (/TEMP B-TREE/.test(d) && !sql.startsWith('UPDATE laps SET best'))), sql).toEqual([]);
    }
  });
});

describe('The pace the server knows', () => {
  it('is that of the game: after a change to the physics, a car or a track run `npm run pace` and raise TIMES_VERSION', () => {
    const now = paces();
    expect(Object.keys(PACE)).toEqual(TRACKS.map((t) => t.id));
    for (const [track, cars] of Object.entries(PACE)) {
      expect(Object.keys(cars)).toEqual(CARS.map((c) => c.id));
      for (const [car, t] of Object.entries(cars)) expect(Math.abs(t / now[track][car] - 1), `${track} ${car}`).toBeLessThan(0.01);
    }
  });
});
