import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newCareer } from '../../src/career/state';
import { SAVE_LIMIT, type CloudSave } from '../../src/net/types';
import { BURST } from '../../worker/limit';
import { World, type Browser } from './browser';

let world: World, a: Browser, b: Browser;
beforeEach(async () => {
  world = new World();
  vi.stubGlobal('fetch', world.internet);
  [a, b] = [world.browser(), world.browser()];
  await a.signIn('1001');
  await b.signIn('1001');
  return () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});
const put = async (from: Browser, base: unknown, data: unknown): Promise<[number, CloudSave]> => {
  const r = await from.json('PUT', '/api/save', { base, data });
  return [r.status, (await r.json()) as CloudSave];
};
const one = { career: newCareer(1), 'best.amber-pass.piko': 130.25 }, two = { career: newCareer(2) };

describe('The save in the cloud', () => {
  it('comes back as it went in, on every device of the player', async () => {
    expect((await a.send('GET', '/api/save')).status).toBe(204);
    expect(await put(a, 0, one)).toMatchObject([200, { revision: 1, data: one }]);
    const back = (await (await b.send('GET', '/api/save')).json()) as CloudSave;
    expect(back).toEqual({ revision: 1, saved: expect.stringMatching(/^\d{4}-.*Z$/), data: one });
    expect(await put(b, 1, two)).toMatchObject([200, { revision: 2, data: two }]);
    expect(await (await a.send('GET', '/api/me')).json()).toMatchObject({ revision: 2 });
  });

  it('is not replaced by a device that does not know the last one', async () => {
    await put(a, 0, one);
    for (const base of [0, 2, 99]) expect(await put(b, base, two)).toMatchObject([409, { revision: 1, data: one }]);
    expect((await put(b, 1, two))[0]).toBe(200);
  });

  it('has one winner when two save at the same moment', async () => {
    const both = await Promise.all([put(a, 0, one), put(b, 0, two)]);
    expect(both.map(([status]) => status).sort()).toEqual([200, 409]);
    expect(both[0][1]).toEqual(both[1][1]);
  });

  it('belongs to its player alone', async () => {
    await put(a, 0, one);
    const other = world.browser(), guest = world.browser();
    await other.signIn('1002');
    expect((await other.send('GET', '/api/save')).status).toBe(204);
    expect((await guest.send('GET', '/api/save')).status).toBe(401);
    expect((await put(guest, 1, two))[0]).toBe(401);
  });

  it('holds progress only', async () => {
    const bad: unknown[] = [null, [], 'x', { settings: {} }, { lang: 'en' }, { career: null }, { career: [] }, { career: 'x' }, { 'best.a.b': '1' }, { 'best.a.b': -1 }, { 'best.a.b': null }, { [`best.${'x'.repeat(200)}`]: 1 }];
    for (const data of bad) expect((await put(a, 0, data))[0], JSON.stringify(data)).toBe(400);
    for (const base of [-1, 1.5, '0', null, undefined]) expect((await put(a, base, one))[0], String(base)).toBe(400);
    for (const body of ['', '{', '[]', '[['.repeat(50_000), '\xff']) expect((await a.send('PUT', '/api/save', body)).status).toBe(400);
    expect(world.db.all('SELECT * FROM saves')).toEqual([]);
  });

  it('has a limit, whatever length was promised', async () => {
    const big = JSON.stringify({ base: 0, data: { career: { x: 'x'.repeat(SAVE_LIMIT) } } });
    expect((await a.send('PUT', '/api/save', big)).status).toBe(413);
    expect((await a.send('PUT', '/api/save', big, { 'Content-Length': '10' })).status).toBe(413);
    const fits = JSON.stringify({ base: 0, data: { career: { x: 'x'.repeat(SAVE_LIMIT - 200) } } });
    expect((await a.send('PUT', '/api/save', fits)).status).toBe(200);
  });

  it('is taken so many times, and again after a while; others are not held up', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let n = 0;
    while ((await put(a, n, one))[0] === 200) n++;
    expect(n).toBe(BURST);
    expect((await put(b, n, one))[0]).toBe(429);
    const other = world.browser();
    await other.signIn('1002');
    expect((await put(other, 0, one))[0]).toBe(200);
    vi.advanceTimersByTime(21_000);
    expect([(await put(a, n, one))[0], (await put(a, n + 1, one))[0], (await put(a, n + 2, one))[0]]).toEqual([200, 200, 429]);
  });
});

describe('The server', () => {
  it('knows its addresses and no others', async () => {
    for (const [method, path] of [['GET', '/api/'], ['GET', '/api/players'], ['POST', '/api/me'], ['DELETE', '/api/save'], ['PUT', '/api/times/amber-pass'], ['GET', '/api/ghosts/'], ['GET', '/api/auth/out']])
      expect((await a.send(method, path)).status, `${method} ${path}`).toBe(404);
  });
});
