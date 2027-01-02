import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newCareer } from '../../src/career/state';
import { Shelf, Tab, played } from '../net-kit';
import { World } from '../server/browser';

// The sync of the game against the real Worker: every tab has its own cookies, and a device its own storage.
let world: World;
beforeEach(() => {
  world = new World();
  vi.stubGlobal('fetch', world.internet);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2027-01-02T10:00:00Z') });
  return () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});
const device = (races?: number, seed = 1): Promise<Tab> => Tab.of(world, '1001', new Shelf()).then((t) => (races === undefined ? t : t.set('career', played(seed, races))));
/** Lets everything finish that needs no clock: requests, and the lock between the tabs. */
const calm = async (): Promise<void> => {
  for (let quiet = 0; quiet < 6; quiet = world.underway ? 0 : quiet + 1) await new Promise((r) => setImmediate(r));
};
/** Lets seconds go by. The timers are pretended, the server is not: it gets its time after each of them. */
const pass = async (s: number): Promise<void> => {
  while (s-- > 0) {
    vi.advanceTimersByTime(1000);
    await calm();
  }
};
const inCloud = (): string => {
  const [row] = world.db.all<{ data: string }>('SELECT data FROM saves');
  const c = row && JSON.parse(row.data).career;
  return c ? `${c.seed}:${c.stats.races}` : 'none';
};

describe('The first sign-in', () => {
  it('sends what is here to an empty cloud, and nothing of the settings', async () => {
    const pc = (await device(3)).set('best.amber-pass.piko', 130).set('settings', { look: '1999' }).set('raced', true).set('quick', { laps: 3 });
    await pc.open();
    expect([pc.cloud.state, inCloud()]).toEqual(['saved', '1:3']);
    expect(Object.keys(JSON.parse(world.db.all<{ data: string }>('SELECT data FROM saves')[0].data)).sort()).toEqual(['best.amber-pass.piko', 'career']);
    expect(pc.cloud.saved).toMatch(/^2027-01-02T10:00/);
  });

  it('brings the career to an empty browser', async () => {
    await (await device(3)).open();
    const phone = await (await device()).open();
    expect([phone.career, phone.taken, phone.questions, phone.cloud.state]).toEqual(['1:3', 1, 0, 'saved']);
  });

  it('with nothing on either side sends nothing', async () => {
    const pc = await (await device()).open();
    expect([pc.cloud.state, world.db.all('SELECT * FROM saves').length]).toEqual(['saved', 0]);
  });

  it('asks when both have one, and changes nothing until the answer', async () => {
    await (await device(3)).open();
    const phone = await (await device(9, 2)).open();
    expect([phone.questions, phone.cloud.state, phone.career, inCloud()]).toEqual([1, 'ask', '2:9', '1:3']);
    expect(phone.cloud.question).toMatchObject({ own: { seed: 2, day: 10 }, ownSaved: '2027-01-02T10:00:00.000Z', cloud: { seed: 1, day: 4 }, cloudSaved: '2027-01-02T10:00:00.000Z' });
    phone.cloud.later();
    phone.set('career', played(2, 10));
    await pass(3600);
    expect([phone.questions, inCloud()]).toEqual([1, '1:3']);
  });

  it('goes on with the chosen one and puts the other aside', async () => {
    for (const which of ['own', 'cloud'] as const) {
      world.db.sqlite.exec('DELETE FROM saves');
      const pc = (await device(3)).set('best.a.piko', 10).set('best.a.nori', 30);
      await pc.open();
      const phone = await (await device(9, 2)).set('best.a.piko', 12).set('best.a.nori', 20).open();
      expect(await phone.cloud.choose(which)).toBe(true);
      const [kept, aside] = which === 'own' ? ['2:9', 1] : ['1:3', 2];
      expect([phone.career, inCloud(), phone.cloud.spare?.career.seed, phone.cloud.state], which).toEqual([kept, kept, aside, 'saved']);
      // Records come together whatever is chosen.
      expect([phone.get('best.a.piko'), phone.get('best.a.nori')]).toEqual([10, 20]);
      // The other device has not played since: it follows without a question.
      await pc.open();
      expect([pc.career, pc.questions, pc.get('best.a.nori')]).toEqual([kept, 0, 20]);
      // And changing one's mind is possible.
      await phone.cloud.swap();
      expect([phone.career, inCloud(), phone.cloud.spare?.career.seed]).toEqual(which === 'own' ? ['1:3', '1:3', 2] : ['2:9', '2:9', 1]);
    }
  });

  it('keeps both when the browser has no room to put one aside', async () => {
    await (await device(3)).open();
    const phone = await (await device(9, 2)).open();
    phone.shelf.room = 100;
    expect(await phone.cloud.choose('cloud')).toBe(false);
    phone.shelf.room = Infinity;
    expect([phone.career, inCloud(), phone.cloud.spare]).toEqual(['2:9', '1:3', null]);
    expect(await phone.cloud.choose('cloud')).toBe(true);
    expect(phone.career).toBe('1:3');
  });
});

describe('Playing on', () => {
  it('sends changes after a pause, and not each of them', async () => {
    const pc = await (await device(1)).open();
    const puts = vi.spyOn(pc.browser, 'send');
    await pass(30);
    for (let i = 2; i < 60; i++) {
      pc.set('career', played(1, i));
      await pass(1);
    }
    await pass(30);
    expect([inCloud(), pc.cloud.state]).toEqual(['1:59', 'saved']);
    expect(puts.mock.calls.length).toBeLessThan(6);
  });

  it('on another device goes on from there, without a question', async () => {
    const pc = await (await device(1)).open(), phone = await (await device()).open();
    for (let i = 2; i < 8; i++) {
      const [now, next] = i % 2 ? [pc, phone] : [phone, pc];
      await pass(60);
      await now.open();
      now.set('career', played(1, i));
      await pass(60);
      await next.open();
      expect([next.career, next.questions]).toEqual([`1:${i}`, 0]);
    }
  });

  it('on both at once asks, once they meet', async () => {
    const pc = await (await device(1)).open(), phone = await (await device()).open();
    pc.set('career', played(1, 2));
    await pass(30);
    phone.set('career', played(1, 5));
    await pass(30);
    expect([phone.cloud.state, phone.questions, phone.career, inCloud()]).toEqual(['ask', 1, '1:5', '1:2']);
    await phone.cloud.choose('own');
    expect(inCloud()).toBe('1:5');
  });

  it('does not ask about lap records, whoever drove them', async () => {
    const pc = await (await device(1)).open(), phone = await (await device()).open();
    pc.set('best.a.piko', 10);
    await pass(30);
    phone.set('best.a.piko', 9).set('best.a.nori', 20).set('career', played(1, 2));
    await pass(30);
    await pc.open();
    expect([phone.questions, pc.questions, pc.career, pc.get('best.a.piko'), pc.get('best.a.nori'), phone.get('best.a.piko')]).toEqual([0, 0, '1:2', 9, 20, 9]);
  });

  it('changes nothing under a drive, and asks nothing', async () => {
    const pc = await (await device(1)).open(), phone = await (await device()).open();
    pc.set('career', played(1, 2));
    await pass(30);
    phone.driving = true;
    await phone.open();
    expect([phone.cloud.state, phone.career]).toEqual(['later', '1:1']);
    phone.driving = false;
    phone.cloud.settle();
    await calm();
    expect([phone.cloud.state, phone.career, phone.taken]).toEqual(['saved', '1:2', 2]);
    // The race itself is booked here, while the other device went on as well.
    pc.set('career', played(1, 3));
    await pass(30);
    phone.driving = true;
    phone.set('career', played(1, 8));
    await pass(30);
    expect([phone.cloud.state, phone.questions, phone.career]).toEqual(['ask', 0, '1:8']);
    phone.driving = false;
    phone.cloud.settle();
    await calm();
    expect(phone.questions).toBe(1);
  });

  it('erases the career everywhere when the player does, and brings back one that the browser has lost', async () => {
    const pc = await (await device(5)).open(), phone = await (await device()).open();
    pc.shelf.removeItem('sunset-gt.career');
    pc.cloud.leave();
    await pc.open();
    expect([pc.career, inCloud()]).toEqual(['1:5', '1:5']);
    pc.set('career', undefined);
    await pass(30);
    expect(inCloud()).toBe('none');
    pc.set('career', newCareer(3));
    await pass(30);
    await phone.open();
    expect([phone.career, phone.questions]).toEqual(['3:0', 0]);
  });

  it('takes a career from a file as the player’s choice', async () => {
    const pc = await (await device(5)).open();
    pc.cloud.brought();
    pc.shelf.setItem('sunset-gt.career', JSON.stringify(played(4, 2)));
    const again = await new Tab(pc.browser, pc.shelf).open();
    expect([again.career, again.questions, inCloud()]).toEqual(['4:2', 0, '4:2']);
  });
});

describe('A bad connection', () => {
  it('holds nobody up, and everything arrives later', async () => {
    const pc = await (await device(1)).open();
    pc.browser.offline = true;
    pc.set('career', played(1, 2));
    await pass(30);
    expect([pc.cloud.state, inCloud()]).toEqual(['offline', '1:1']);
    pc.browser.offline = false;
    await pass(60);
    expect([pc.cloud.state, inCloud()]).toEqual(['saved', '1:2']);
  });

  it('may lose the answer after the save has arrived: that is no reason to ask', async () => {
    const pc = await (await device(1)).open();
    pc.browser.deaf = true;
    pc.set('career', played(1, 2));
    await pass(21);
    expect([pc.cloud.state, inCloud()]).toEqual(['offline', '1:2']);
    pc.set('career', played(1, 3));
    await pass(60);
    expect([pc.questions, pc.cloud.state, inCloud()]).toEqual([0, 'saved', '1:3']);
  });

  it('may lose it for a page that closes, and the game goes on without the server before they meet again', async () => {
    const pc = await (await device(1)).open();
    pc.browser.deaf = true;
    pc.set('career', played(1, 2));
    pc.cloud.leave();
    await calm();
    expect(inCloud()).toBe('1:2');
    pc.set('career', played(1, 4));
    const again = await new Tab(pc.browser, pc.shelf).open();
    expect([again.questions, again.career, inCloud()]).toEqual([0, '1:4', '1:4']);
  });
});

describe('A page that closes', () => {
  it('sends what has not been sent, once', async () => {
    const pc = await (await device(1)).open();
    const puts = vi.spyOn(pc.browser, 'send');
    pc.cloud.leave();
    pc.set('career', played(1, 2));
    pc.cloud.leave();
    pc.cloud.leave();
    await calm();
    expect([puts.mock.calls.length, inCloud(), pc.cloud.state]).toEqual([1, '1:2', 'saved']);
    await pass(60);
    expect(puts.mock.calls.length).toBe(1);
  });
});

describe('Two tabs of one browser', () => {
  it('do not disturb each other', async () => {
    const one = await device(1), two = new Tab(one.browser, one.shelf);
    await Promise.all([one.open(), two.open()]);
    for (let i = 2; i < 12; i++) {
      (i % 2 ? one : two).set('career', played(1, i));
      if (i % 3 === 0) two.cloud.leave();
      await pass(i % 4 ? 2 : 25);
    }
    await pass(60);
    await Promise.all([one.open(), two.open()]);
    expect([one.questions, two.questions, one.career, inCloud(), one.cloud.state, two.cloud.state]).toEqual([0, 0, '1:11', '1:11', 'saved', 'saved']);
  });

  it('take one answer to the question for both', async () => {
    await (await device(3)).open();
    const one = await device(9, 2), two = new Tab(one.browser, one.shelf);
    await Promise.all([one.open(), two.open()]);
    expect([one.questions, two.questions]).toEqual([1, 1]);
    await one.cloud.choose('own');
    await two.cloud.choose('cloud');
    expect([one.career, inCloud(), two.cloud.state, one.cloud.spare?.career.seed]).toEqual(['2:9', '2:9', 'saved', 1]);
  });
});

describe('Accounts', () => {
  it('a sign-out on the server stops the sync, and the same player goes on without a question', async () => {
    const pc = await (await device(1)).open();
    pc.browser.cookies.clear();
    pc.set('career', played(1, 2));
    await pass(30);
    expect([pc.cloud.state, inCloud(), pc.career]).toEqual(['off', '1:1', '1:2']);
    pc.set('career', played(1, 3));
    await pc.browser.signIn('1001');
    await pc.open();
    expect([pc.questions, inCloud()]).toEqual([0, '1:3']);
  });

  it('another player in the same browser is asked', async () => {
    const pc = await (await device(1)).open();
    const other = await Tab.of(world, '1002', new Shelf());
    await other.set('career', played(2, 2)).open();
    await pc.browser.signIn('1002');
    await pc.open();
    expect([pc.questions, pc.career]).toEqual([1, '1:1']);
  });

  it('an erased account leaves the browser as it is, and begins anew', async () => {
    const pc = await (await device(4)).open();
    await pc.browser.send('DELETE', '/api/me');
    pc.cloud.forget();
    await pc.cloud.hear(null, 0);
    expect([pc.career, inCloud()]).toEqual(['1:4', 'none']);
    await pc.browser.signIn('1001');
    await pc.open();
    expect([pc.questions, inCloud()]).toEqual([0, '1:4']);
  });
});

describe('The career put aside', () => {
  it('can be taken back without an account, too', async () => {
    const pc = new Tab(world.browser(), new Shelf()).set('career', played(1, 3));
    expect([pc.cloud.spare, await pc.cloud.swap()]).toEqual([null, false]);
    pc.shelf.setItem('sunset-gt.cloud.spare', JSON.stringify({ career: played(2, 9), saved: null }));
    expect(await pc.cloud.swap()).toBe(true);
    expect([pc.career, pc.cloud.spare?.career.seed, pc.taken]).toEqual(['2:9', 1, 1]);
    // In the place of a career that nobody has played nothing is left behind.
    pc.set('career', newCareer(5));
    await pc.cloud.swap();
    expect([pc.career, pc.cloud.spare]).toEqual(['1:3', null]);
  });
});

describe('What cannot be saved', () => {
  it('a save from a newer game stays as it is', async () => {
    const pc = await (await device(1)).open();
    world.db.sqlite.exec(`UPDATE saves SET revision = 7, data = '{"career":{"version":99}}'`);
    pc.set('career', played(1, 2));
    await pass(300);
    expect([pc.cloud.state, pc.career]).toEqual(['newer', '1:2']);
    expect(world.db.all<{ revision: number }>('SELECT revision FROM saves')[0].revision).toBe(7);
  });

  it('a browser that keeps nothing sends nothing', async () => {
    await (await device(3)).open();
    const shut = new Shelf();
    shut.room = 0;
    const pc = await (await Tab.of(world, '1001', shut)).open();
    expect([pc.cloud.state, inCloud()]).toEqual(['blocked', '1:3']);
  });
});
