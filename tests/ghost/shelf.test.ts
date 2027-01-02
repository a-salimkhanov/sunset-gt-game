import { describe, expect, it } from 'vitest';
import { Memory, Shelf, type Kept, type Store } from '../../src/ghost/shelf';
import { TIMES_VERSION } from '../../src/net/types';

const file = (...bytes: number[]): Uint8Array => Uint8Array.from(bytes);
const shelfOn = (store: Store): Shelf => new Shelf(async () => store);

describe('the shelf of the best laps', () => {
  it('keeps one lap for every car on every track, and only a better one takes its place', async () => {
    const shelf = shelfOn(new Memory());
    expect(await shelf.best('a', 'piko')).toBeNull();
    expect(await shelf.keep('a', 'piko', 90_000, file(1))).toBe(true);
    expect(await shelf.keep('a', 'piko', 91_000, file(2))).toBe(false);
    expect(await shelf.keep('a', 'piko', 90_000, file(3))).toBe(false);
    expect((await shelf.best('a', 'piko'))?.file).toEqual(file(1));
    expect(await shelf.keep('a', 'piko', 89_999, file(4))).toBe(true);
    expect(await shelf.keep('a', 'rook', 95_000, file(5))).toBe(true);
    expect(await shelf.keep('b', 'piko', 99_000, file(6))).toBe(true);
    expect(await shelf.best('a', 'piko')).toMatchObject({ ms: 89_999, sent: false, file: file(4) });
    expect((await shelf.best('b', 'piko'))?.ms).toBe(99_000);
  });

  it('a lap that turned out to be of no use makes way for a slower one', async () => {
    const shelf = shelfOn(new Memory());
    await shelf.keep('a', 'piko', 90_000, file(1));
    expect(await shelf.keep('a', 'piko', 95_000, file(2), true)).toBe(true);
    expect((await shelf.best('a', 'piko'))?.ms).toBe(95_000);
  });

  it('knows what the boards still have to get', async () => {
    const shelf = shelfOn(new Memory());
    await shelf.keep('a', 'piko', 90_000, file(1));
    await shelf.keep('b', 'rook', 80_000, file(2));
    expect(await shelf.unsent()).toEqual([{ track: 'a', car: 'piko', file: file(1) }, { track: 'b', car: 'rook', file: file(2) }]);
    await shelf.sent('a', 'piko', file(1));
    expect((await shelf.unsent()).map((u) => u.track)).toEqual(['b']);
    // Beaten while the old one was on its way: the new one has to go too.
    await shelf.keep('b', 'rook', 79_000, file(3));
    await shelf.sent('b', 'rook', file(2));
    expect(await shelf.unsent()).toEqual([{ track: 'b', car: 'rook', file: file(3) }]);
    await shelf.sent('c', 'nobody', file(9));
    expect(await shelf.best('c', 'nobody')).toBeNull();
  });

  it('two tabs on one store do not undo each other', async () => {
    const store = new Memory(), one = shelfOn(store), two = shelfOn(store);
    await Promise.all([one.keep('a', 'piko', 90_000, file(1)), two.keep('a', 'piko', 88_000, file(2)), one.keep('a', 'piko', 89_000, file(3))]);
    expect((await one.best('a', 'piko'))?.ms).toBe(88_000);
  });

  it('does not show laps of other physics, or things that are none', async () => {
    const store = new Memory(), shelf = shelfOn(store);
    const put = (v: unknown): Promise<void> => store.swap('a.piko', () => v as Kept);
    const good: Kept = { track: 'a', car: 'piko', ms: 90_000, times: TIMES_VERSION, sent: false, file: file(1) };
    for (const bad of [{ ...good, times: TIMES_VERSION + 1 }, { ...good, ms: 'fast' }, { ...good, file: 'x' }, {}, 7, 'x']) {
      await put(bad);
      expect(await shelf.best('a', 'piko')).toBeNull();
      expect(await shelf.unsent()).toEqual([]);
    }
    // A slower lap of today is worth more than any of them.
    expect(await shelf.keep('a', 'piko', 120_000, file(2))).toBe(true);
    expect((await shelf.best('a', 'piko'))?.ms).toBe(120_000);
  });
});

describe('a browser that keeps nothing', () => {
  it('the laps live until the page is closed', async () => {
    const shelf = new Shelf(() => Promise.reject(new Error('blocked')));
    expect(await shelf.best('a', 'piko')).toBeNull();
    expect(await shelf.keep('a', 'piko', 90_000, file(1))).toBe(true);
    expect((await shelf.best('a', 'piko'))?.ms).toBe(90_000);
  });

  it('there is no IndexedDB at all', async () => {
    expect(typeof indexedDB).toBe('undefined');
    const shelf = new Shelf();
    expect(await shelf.keep('a', 'piko', 90_000, file(1))).toBe(true);
    expect(await shelf.unsent()).toHaveLength(1);
  });

  it('the disk fills up in the middle of it: what was there can still be read', async () => {
    class Full implements Store {
      full = false;
      private readonly laps = new Memory();
      all = (): Promise<unknown[]> => this.laps.all();
      get = (key: string): Promise<unknown> => this.laps.get(key);
      async swap(key: string, fn: (old: unknown) => Kept | null): Promise<void> {
        if (this.full) throw new DOMException('full', 'QuotaExceededError');
        await this.laps.swap(key, fn);
      }
    }
    const store = new Full(), shelf = shelfOn(store);
    await shelf.keep('a', 'piko', 90_000, file(1));
    store.full = true;
    expect(await shelf.keep('a', 'rook', 80_000, file(2))).toBe(true);
    expect((await shelf.best('a', 'rook'))?.ms).toBe(80_000);
    expect((await shelf.best('a', 'piko'))?.ms).toBe(90_000);
    expect(await shelf.keep('a', 'piko', 91_000, file(3))).toBe(false);
  });
});
