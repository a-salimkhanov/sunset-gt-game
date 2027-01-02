import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeAnswer } from '../../src/net/types';
import { World } from './browser';

let world: World;
beforeEach(() => {
  world = new World();
  vi.stubGlobal('fetch', world.internet);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  };
});
const me = async (b: ReturnType<World['browser']>): Promise<MeAnswer> => (await b.send('GET', '/api/me')).json() as Promise<MeAnswer>;

describe('The shared login', () => {
  it('stands before everything, the server of the game too', async () => {
    const b = world.browser();
    for (const path of ['/', '/assets/x.js', '/api/me', '/api/auth/google', '/api/auth/callback?state=1']) {
      expect((await b.send('GET', path, undefined, { Authorization: '' })).status, path).toBe(401);
      expect((await b.send('GET', path, undefined, { Authorization: `Basic ${btoa('name:wrong')}` })).status, path).toBe(401);
    }
    expect(await (await b.send('GET', '/index.html')).text()).toBe('file /index.html');
  });

  it('lets nobody in before it is set', async () => {
    world.env.BASIC_AUTH = undefined;
    expect((await world.browser().send('GET', '/')).status).toBe(401);
  });
});

describe('A server without accounts', () => {
  it('answers 404 to everything of theirs, and the game comes as before', async () => {
    const full = world.env;
    for (const missing of ['DB', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const) {
      world.env = { ...full, [missing]: undefined };
      const b = world.browser();
      for (const path of ['/api/me', '/api/auth/google', '/api/times?track=amber-pass']) expect((await b.send('GET', path)).status, `${missing} ${path}`).toBe(404);
      expect((await b.send('GET', '/')).status).toBe(200);
    }
  });
});

describe('Sign-in with Google', () => {
  it('goes there and back, and the browser is signed in', async () => {
    const b = world.browser();
    expect(await me(b)).toEqual({ accounts: true, me: null, account: null, revision: 0 });
    expect(await b.signIn('1001')).toBe('/#signed-in');
    expect(await me(b)).toMatchObject({ accounts: true, me: { nickname: null }, revision: 0 });
    expect([...b.cookies.keys()]).toEqual(['__Host-sunset-gt']);
    expect(world.asked).toEqual(['https://oauth2.googleapis.com/token']);
  });

  it('asks for as little as Google allows, and comes back to the registered address', async () => {
    const to = new URL((await world.browser().send('GET', '/api/auth/google')).headers.get('Location')!);
    expect(to.origin + to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(to.searchParams.get('scope')).toBe('openid profile');
    expect(to.searchParams.get('redirect_uri')).toBe('https://game.example/api/auth/callback');
    expect(to.search).not.toContain('secret');
  });

  it('keeps the number of the account and nothing else of Google', async () => {
    await world.browser().signIn('1001');
    const everything = JSON.stringify(['players', 'sessions', 'saves', 'laps', 'ghosts'].map((t) => world.db.all(`SELECT * FROM ${t}`)));
    expect(everything).toContain('1001');
    for (const word of ['Nobody', 'face', 'pretended', 'token']) expect(everything).not.toContain(word);
  });

  it('keeps only a fingerprint of the cookie, which scripts cannot read', async () => {
    const b = world.browser();
    const line = vi.spyOn(Headers.prototype, 'append');
    await b.signIn('1001');
    const cookies = line.mock.calls.filter(([k]) => k === 'Set-Cookie').map(([, v]) => v);
    expect(cookies.length).toBeGreaterThan(2);
    for (const c of cookies) expect(c).toMatch(/^__Host-.*; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=\d+$/);
    const [token] = b.cookies.values();
    expect(token.length).toBe(43);
    expect(JSON.stringify(world.db.all('SELECT * FROM sessions'))).not.toContain(token);
  });

  it('knows the same account on another device, and another one as another', async () => {
    const [a, b, c] = [world.browser(), world.browser(), world.browser()];
    await a.signIn('1001');
    await b.signIn('1001');
    await c.signIn('1002');
    const [x, y, z] = [await me(a), await me(b), await me(c)];
    expect(x.account).toBe(y.account);
    expect(z.account).not.toBe(x.account);
    expect(world.db.all('SELECT id FROM players')).toHaveLength(2);
  });

  it('is refused when the answer belongs to another question', async () => {
    const b = world.browser();
    const ask = async (): Promise<URL> => new URL((await b.send('GET', '/api/auth/google')).headers.get('Location')!);
    const back = async (to: string): Promise<string | null> => (await b.send('GET', to)).headers.get('Location');
    // Another state; no state; a state without the browser that asked; the answer to an older question.
    const forged = new URL(world.google.choose(await ask(), '1001'));
    forged.searchParams.set('state', 'x'.repeat(43));
    expect(await back(forged.href)).toBe('/#sign-in-failed');
    await ask();
    expect(await back('/api/auth/callback?code=1')).toBe('/#sign-in-failed');
    const stolen = world.google.choose(await ask(), '1001');
    expect((await world.browser().send('GET', stolen)).headers.get('Location')).toBe('/#sign-in-failed');
    const old = world.google.choose(await ask(), '1001');
    await ask();
    expect(await back(old)).toBe('/#sign-in-failed');
    // And what the browser kept for the trip is good for one answer.
    const good = world.google.choose(await ask(), '1001');
    expect(await back(good)).toBe('/#signed-in');
    expect(await back(good)).toBe('/#sign-in-failed');
    expect(world.db.all('SELECT id FROM players')).toHaveLength(1);
  });

  it('is refused with an ID token that was made for something else', async () => {
    const wrong: Record<string, unknown>[] = [
      { nonce: 'another' }, { nonce: undefined }, { aud: 'another-client' }, { aud: [world.env.GOOGLE_CLIENT_ID] }, { iss: 'https://accounts.example.com' },
      { exp: Math.floor(Date.now() / 1000) - 1 }, { exp: undefined }, { sub: '' }, { sub: 7 }, { sub: undefined },
    ];
    for (const spoil of wrong) {
      const b = world.browser();
      world.google.spoil = spoil;
      expect(await b.signIn('1001'), JSON.stringify(spoil)).toBe('/#sign-in-failed');
      expect(b.cookies.size).toBe(0);
    }
    expect(world.db.all('SELECT id FROM players')).toEqual([]);
  });

  it('is refused when Google does not trade the code, or is not there', async () => {
    world.env.GOOGLE_CLIENT_SECRET = 'another';
    expect(await world.browser().signIn('1001')).toBe('/#sign-in-failed');
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('no network')));
    expect(await world.browser().signIn('1001')).toBe('/#sign-in-failed');
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 200 }));
    expect(await world.browser().signIn('1001')).toBe('/#sign-in-failed');
  });

  it('says so when the player has changed his mind', async () => {
    const b = world.browser();
    expect(await b.signIn(null)).toBe('/#sign-in-off');
    expect([b.cookies.size, (await me(b)).me]).toEqual([0, null]);
  });

  it('comes back to the game and nowhere else, whatever the address asks for', async () => {
    const b = world.browser();
    const away = new URL((await b.send('GET', '/api/auth/google?return=https://evil.example&redirect_uri=https://evil.example')).headers.get('Location')!);
    expect(away.href).not.toContain('evil');
    expect((await b.send('GET', `${world.google.choose(away, '1001')}&return=https://evil.example`)).headers.get('Location')).toBe('/#signed-in');
  });

  it('never goes to a pretended Google from a real address, and may on this machine', async () => {
    world.env.GOOGLE_STAND_IN = 'http://localhost:5202';
    const real = world.browser();
    expect((await real.send('GET', '/api/auth/google')).headers.get('Location')).toMatch(/^https:\/\/accounts\.google\.com\//);
    await real.signIn('1001');
    expect(world.asked).toEqual(['https://oauth2.googleapis.com/token']);
    for (const home of ['https://localhost', 'http://localhost.evil.example', 'http://127.0.0.1.example'])
      expect((await world.browser(home).send('GET', '/api/auth/google')).headers.get('Location'), home).toMatch(/^https:\/\/accounts\.google\.com\//);
    const here = world.browser('http://localhost:5195');
    expect((await here.send('GET', '/api/auth/google')).headers.get('Location')).toMatch(/^http:\/\/localhost:5202\/auth\?/);
    expect(await here.signIn('1001')).toBe('/#signed-in');
    expect([world.asked.at(-1), ...here.cookies.keys()]).toEqual(['http://localhost:5202/token', 'sunset-gt']);
  });

  it('writes nothing about the player to the log', async () => {
    const said: unknown[] = [];
    for (const how of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, how).mockImplementation((...a) => void said.push(...a));
    const b = world.browser();
    await b.signIn('1001');
    world.google.spoil = { nonce: 'another' };
    await world.browser().signIn('1002');
    world.env.DB = { prepare: () => { throw new Error('the table is gone'); }, batch: async () => [] };
    expect((await b.send('GET', '/api/me')).status).toBe(500);
    expect(said).toEqual(['sign-in: the ID token is not for this sign-in', 'GET /api/me:', 'the table is gone']);
  });
});

describe('A session', () => {
  it('lasts 90 days after the last visit, and is written at most once a day', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00Z') });
    const b = world.browser(), until = (): number => world.db.all<{ expires: number }>('SELECT expires FROM sessions')[0]?.expires;
    await b.signIn('1001');
    const first = until();
    vi.setSystemTime(new Date('2027-01-01T20:00:00Z'));
    await me(b);
    expect(until()).toBe(first);
    vi.setSystemTime(new Date('2027-03-30T00:00:00Z'));
    expect((await me(b)).me).not.toBeNull();
    expect(until() - first).toBe(88 * 86_400);
    vi.setSystemTime(new Date('2027-06-27T00:00:00Z'));
    expect((await me(b)).me).not.toBeNull();
    vi.setSystemTime(new Date('2027-09-26T00:00:00Z'));
    expect((await me(b)).me).toBeNull();
    // The next sign-in sweeps out what has run out.
    await world.browser().signIn('1002');
    expect(world.db.all('SELECT hash FROM sessions')).toHaveLength(1);
  });

  it('ends with a sign-out, on this device only', async () => {
    const [a, b] = [world.browser(), world.browser()];
    await a.signIn('1001');
    await b.signIn('1001');
    const old = new Map(a.cookies);
    expect((await a.send('POST', '/api/auth/out')).status).toBe(204);
    expect(a.cookies.size).toBe(0);
    old.forEach((v, k) => a.cookies.set(k, v));
    expect((await me(a)).me).toBeNull();
    expect((await me(b)).me).not.toBeNull();
  });

  it('of the account before ends when somebody else signs in', async () => {
    const b = world.browser();
    await b.signIn('1001');
    await b.signIn('1002');
    expect(world.db.all('SELECT hash FROM sessions')).toHaveLength(1);
  });

  it('cannot be made up', async () => {
    const b = world.browser();
    for (const token of ['x', "' OR 1=1 --", 'a'.repeat(43)]) {
      b.cookies.set('__Host-sunset-gt', token);
      expect((await me(b)).me, token).toBeNull();
      expect((await b.send('GET', '/api/save')).status).toBe(401);
    }
  });
});

describe('Requests from other sites', () => {
  it('change nothing', async () => {
    const b = world.browser();
    await b.signIn('1001');
    for (const Origin of ['https://evil.example', 'null', '', 'http://game.example', 'https://game.example.evil.example'])
      for (const [method, path] of [['PUT', '/api/me'], ['DELETE', '/api/me'], ['POST', '/api/auth/out'], ['PUT', '/api/save'], ['PUT', '/api/times/amber-pass/piko']])
        expect((await b.send(method, path, '{"nickname":"Evil","base":0,"data":{}}', { Origin })).status, `${method} ${path} ${Origin}`).toBe(403);
    expect((await me(b)).me).toEqual({ nickname: null });
  });
});

describe('Erasing an account', () => {
  it('leaves nothing on the server and signs every device out', async () => {
    const [a, b, other] = [world.browser(), world.browser(), world.browser()];
    await a.signIn('1001');
    await b.signIn('1001');
    await other.signIn('1002');
    await a.json('PUT', '/api/me', { nickname: 'Fast One' });
    await other.json('PUT', '/api/me', { nickname: 'Slow One' });
    await a.json('PUT', '/api/save', { base: 0, data: { 'best.amber-pass.piko': 130 } });
    await other.json('PUT', '/api/save', { base: 0, data: { 'best.amber-pass.piko': 140 } });
    expect((await a.send('DELETE', '/api/me')).status).toBe(204);
    expect([a.cookies.size, (await me(b)).me]).toEqual([0, null]);
    for (const table of ['players', 'sessions', 'saves']) expect(world.db.all(`SELECT * FROM ${table}`), table).toHaveLength(1);
    // The name is free again, and whoever comes back begins anew.
    expect((await other.json('PUT', '/api/me', { nickname: 'Fast One' })).status).toBe(200);
    await a.signIn('1001');
    expect(await me(a)).toMatchObject({ me: { nickname: null }, revision: 0 });
  });
});
