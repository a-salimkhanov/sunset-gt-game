import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packGhost } from '../../src/ghost/file';
import { moment } from '../../src/i18n/numbers';
import { Client } from '../../src/net';
import type { Ask } from '../../src/net/ask';
import { TIMES_VERSION } from '../../src/net/types';
import { World, type Browser } from '../server/browser';

// What the rest of the game gets from `src/net`, against the real Worker.
let world: World, browser: Browser, laps: { track: string; car: string; file: Uint8Array }[], news: number;
beforeEach(() => {
  world = new World();
  browser = world.browser();
  laps = [];
  news = 0;
  vi.stubGlobal('fetch', world.internet);
  return () => vi.unstubAllGlobals();
});
const ask: Ask = (method, path, body) => browser.send(method, `/api/${path}`, body as BodyInit).catch(() => null);
const client = (by: Ask = ask): Client => {
  const c = new Client(by, () => ({ unsent: async () => [...laps], sent: async (track, car, file) => void (laps = laps.filter((l) => l.track !== track || l.car !== car || l.file !== file)) }));
  c.watch(() => news++);
  return c;
};
const lap = async (car: string, ms: number, times = TIMES_VERSION): Promise<(typeof laps)[number]> => ({
  track: 'amber-pass',
  car,
  file: await packGhost({ track: 'amber-pass', car, paint: '#d96a1d', ms, hz: 15, frames: Math.round((ms * 15) / 1000) }, times, new Uint8Array(900).fill(7)),
});
const signedIn = async (nickname?: string): Promise<Client> => {
  await browser.signIn('1001');
  const c = client();
  await c.refresh();
  if (nickname) await c.rename(nickname);
  return c;
};

describe('Who is signed in', () => {
  it('is not asked about on a host without accounts', async () => {
    const answers = { nothing: new Response(null, { status: 404 }), page: new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }), other: Response.json({ hello: 1 }) };
    for (const answer of Object.values(answers)) {
      const c = client(async () => answer);
      expect([await c.refresh(), c.accounts, c.me, news]).toEqual([false, false, null, 0]);
    }
  });

  it('stays as it was without an answer', async () => {
    const c = await signedIn('Night Rider');
    browser.offline = true;
    expect([await c.refresh(), c.accounts, c.me]).toEqual([null, true, { nickname: 'Night Rider' }]);
    expect(await client(async () => new Response(null, { status: 500 })).refresh()).toBe(null);
  });

  it('is told once for every change', async () => {
    const c = client();
    await c.refresh();
    expect([c.accounts, c.me, news]).toEqual([true, null, 1]);
    await c.refresh();
    await browser.signIn('1001');
    await c.refresh();
    expect([c.me, news]).toEqual([{ nickname: null }, 2]);
    await c.rename('Night Rider');
    await c.refresh();
    expect([c.me, news]).toEqual([{ nickname: 'Night Rider' }, 3]);
    expect([await c.signOut(), c.me, c.account, news]).toEqual([true, null, null, 4]);
  });

  it('does not change when the way out has no answer', async () => {
    const c = await signedIn('Night Rider');
    browser.offline = true;
    expect([await c.signOut(), await c.erase(), c.me]).toEqual([false, false, { nickname: 'Night Rider' }]);
    browser.offline = false;
    expect([await c.erase(), c.me, world.db.all('SELECT * FROM players')]).toEqual([true, null, []]);
    // Somebody was faster in another tab.
    expect(await c.erase()).toBe(true);
  });
});

describe('A name', () => {
  it('says why it was not taken', async () => {
    const other = world.browser();
    await other.signIn('1002');
    await other.json('PUT', '/api/me', { nickname: 'Night Rider' });
    const c = await signedIn();
    expect(await c.rename('night-rider')).toBe('nickname-taken');
    expect(await c.rename('!')).toBe('nickname-bad');
    browser.offline = true;
    expect(await c.rename('Dawn')).toBe('offline');
    browser.offline = false;
    expect([await c.rename('Dawn'), c.me]).toEqual([null, { nickname: 'Dawn' }]);
    browser.cookies.clear();
    expect([await c.rename('Dusk'), c.me, c.accounts]).toEqual(['signed-out', null, true]);
  });
});

describe('Laps driven before the sign-in', () => {
  it('wait for a name, and go with it', async () => {
    laps = [await lap('piko', 130_000), await lap('rook', 99_000)];
    const c = await signedIn();
    await c.sendLaps();
    expect([laps.length, await c.send('amber-pass', 'piko', laps[0].file)]).toEqual([2, null]);
    await c.rename('Night Rider');
    await vi.waitFor(() => expect(laps).toEqual([]));
    expect((await c.board('amber-pass', null))?.top.map((r) => [r.car, r.ms, r.mine])).toEqual([['rook', 99_000, true]]);
  });

  it('stay when there is no connection, and one the server will never take does not hold up the rest', async () => {
    const c = await signedIn('Night Rider');
    laps = [await lap('piko', 130_000, TIMES_VERSION + 1), await lap('rook', 99_000)];
    browser.offline = true;
    await c.sendLaps();
    expect(laps).toHaveLength(2);
    browser.offline = false;
    await c.sendLaps();
    expect([laps, (await c.board('amber-pass', 'piko'))?.players, (await c.board('amber-pass', 'rook'))?.players]).toEqual([[], 0, 1]);
  });

  it('bring back their ghost', async () => {
    const c = await signedIn('Night Rider'), { file } = await lap('piko', 130_000);
    expect(await c.send('amber-pass', 'piko', file)).toEqual({ better: true, place: 1, ms: 130_000 });
    const board = await c.board('amber-pass', 'piko');
    expect(await c.ghost(board!.top[0].ghost)).toEqual(file);
    expect([await c.ghost('nobody'), await c.board('nowhere', null)]).toEqual([null, null]);
  });
});

it('The date of a save names the year only when it is another one', () => {
  const months = 'a b c d e f g h i j k l', now = new Date(2027, 0, 2, 12);
  expect(moment(months, new Date(2027, 0, 2, 9, 5), now)).toBe('2\u00a0a, 09:05');
  expect(moment(months, new Date(2026, 11, 31, 23, 59), now)).toBe('31\u00a0l 2026, 23:59');
});
