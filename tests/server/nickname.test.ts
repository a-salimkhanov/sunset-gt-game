import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readNickname } from '../../src/net/nickname';
import { nicknameKey } from '../../worker/nickname';
import { World } from './browser';

describe('A name for the boards', () => {
  it('may be in any letters, and is tidied up', () => {
    expect(['Turbo', 'Əli', 'Ёж 7', 'Şimşek', 'a.b-c_d', '山田', '  two   words ', 'ｗｉｄｅ', '77'].map(readNickname)).toEqual(['Turbo', 'Əli', 'Ёж 7', 'Şimşek', 'a.b-c_d', '山田', 'two words', 'wide', '77']);
  });

  it('is refused when it is no name', () => {
    for (const bad of ['', 'x', ' x ', 'seventeen letters', '-dash', 'dash-', 'a--b', 'a<b>', 'a\u200bb', 'ab\u0000', '\u3164\u3164\u3164', 'a\u202eb', '😀😀', 'a@b.c', null, 7, {}, ['ab'], 'x'.repeat(1e6)])
      expect(readNickname(bad), JSON.stringify(bad)?.slice(0, 40)).toBeNull();
  });

  it('is taken when another one looks like it', () => {
    const same = (a: string, b: string): void => expect(nicknameKey(a), `${a} ${b}`).toBe(nicknameKey(b));
    same('Ivan', 'IVAN');
    same('Ivan', 'lvan');
    same('Ivan', 'Іvаn');
    same('Poma', 'Рома');
    same('Turbo 1', 'turbo-l');
    same('T.u.r.b.o', 'Turbo');
    same('Zero0', 'zeroO');
    same('İlqar', 'Ilqar');
    same('ışık', 'isik');
    same('Ёлка', 'Елка');
    same('Əli', 'Әlі');
    for (const [a, b] of [['Turbo', 'Turba'], ['Əli', 'Eli'], ['Nori', 'Mori'], ['山田', '山口'], ['Piko 2', 'Piko 3']]) expect(nicknameKey(a), `${a} ${b}`).not.toBe(nicknameKey(b));
  });
});

describe('Choosing one', () => {
  let world: World;
  beforeEach(() => {
    world = new World();
    vi.stubGlobal('fetch', world.internet);
    return () => vi.unstubAllGlobals();
  });
  const choose = async (b: ReturnType<World['browser']>, nickname: unknown): Promise<[number, unknown]> => {
    const r = await b.json('PUT', '/api/me', { nickname });
    return [r.status, await r.json()];
  };

  it('goes to the first who asks, and can be changed', async () => {
    const [a, b] = [world.browser(), world.browser()];
    await a.signIn('1001');
    await b.signIn('1002');
    expect(await choose(a, ' Fast  One ')).toMatchObject([200, { me: { nickname: 'Fast One' } }]);
    expect(await choose(b, 'FAST ОNE')).toEqual([409, { refusal: 'nickname-taken' }]);
    expect(await choose(a, 'fast one')).toMatchObject([200, { me: { nickname: 'fast one' } }]);
    expect(await choose(a, 'Another')).toMatchObject([200, {}]);
    expect(await choose(b, 'Fast One')).toMatchObject([200, { me: { nickname: 'Fast One' } }]);
  });

  it('needs an account and a name', async () => {
    const b = world.browser();
    expect(await choose(b, 'Turbo')).toEqual([401, { refusal: 'signed-out' }]);
    await b.signIn('1001');
    for (const bad of ['x', null, { a: 1 }]) expect(await choose(b, bad)).toEqual([422, { refusal: 'nickname-bad' }]);
    expect((await b.send('PUT', '/api/me', 'not json')).status).toBe(422);
    expect((await b.send('PUT', '/api/me', `{"nickname":"Turbo","x":"${'x'.repeat(2000)}"}`)).status).toBe(422);
  });
});
