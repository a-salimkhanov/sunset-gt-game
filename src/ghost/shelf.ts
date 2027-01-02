import { TIMES_VERSION, type GhostShelf } from '../net/types';

/** The best lap of the player with one car on one track, as it lies in the browser. */
export interface Kept {
  track: string;
  car: string;
  ms: number;
  /** TIMES_VERSION it was driven under. */
  times: number;
  /** The boards have it. */
  sent: boolean;
  file: Uint8Array;
}

/** A place for laps. `swap` reads and writes in one go, so two tabs cannot undo each other's best lap. */
export interface Store {
  all(): Promise<unknown[]>;
  get(key: string): Promise<unknown>;
  swap(key: string, fn: (old: unknown) => Kept | null): Promise<void>;
}

/** Laps of a page that may keep nothing: a private window, blocked storage, a full disk. They live until it closes. */
export class Memory implements Store {
  private readonly laps = new Map<string, unknown>();

  async all(): Promise<unknown[]> {
    return [...this.laps.values()];
  }

  async get(key: string): Promise<unknown> {
    return this.laps.get(key);
  }

  async swap(key: string, fn: (old: unknown) => Kept | null): Promise<void> {
    const next = fn(this.laps.get(key));
    if (next) this.laps.set(key, next);
  }
}

const NAME = 'sunset-gt', LAPS = 'ghosts';

/** IndexedDB: a ghost is as large as everything else the game keeps, and localStorage goes into the file with the progress. */
class Disk implements Store {
  constructor(private readonly base: IDBDatabase) {}

  static open(): Promise<Disk> {
    return new Promise((done, fail) => {
      const ask = indexedDB.open(NAME, 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore(LAPS);
      ask.onsuccess = () => {
        // A newer game in another tab wants to change it: let go, or that tab waits for ever.
        ask.result.onversionchange = () => ask.result.close();
        done(new Disk(ask.result));
      };
      ask.onerror = ask.onblocked = () => fail(ask.error ?? new Error('blocked'));
    });
  }

  private run<T>(mode: IDBTransactionMode, work: (laps: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((done, fail) => {
      const deal = this.base.transaction(LAPS, mode), ask = work(deal.objectStore(LAPS));
      deal.oncomplete = () => done(ask.result);
      deal.onerror = deal.onabort = () => fail(deal.error ?? new Error('aborted'));
    });
  }

  all(): Promise<unknown[]> {
    return this.run('readonly', (laps) => laps.getAll());
  }

  get(key: string): Promise<unknown> {
    return this.run('readonly', (laps) => laps.get(key));
  }

  async swap(key: string, fn: (old: unknown) => Kept | null): Promise<void> {
    await this.run('readwrite', (laps) => {
      const ask = laps.get(key);
      ask.onsuccess = () => {
        const next = fn(ask.result);
        if (next) laps.put(next, key);
      };
      return ask;
    });
  }
}

const keyOf = (track: string, car: string): string => `${track}.${car}`;
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** An entry of today's physics, or null: an older game may have left another one, and then it is as if there were none. */
function read(v: unknown): Kept | null {
  const k = v as Partial<Kept> | null | undefined;
  return k && typeof k.track === 'string' && typeof k.car === 'string' && Number.isInteger(k.ms) && k.file instanceof Uint8Array && k.times === TIMES_VERSION ? (k as Kept) : null;
}

/** The player's own best ghosts: one for every car on every track. Nothing here throws. */
export class Shelf implements GhostShelf {
  private store: Promise<Store> | null = null;

  constructor(private readonly open: () => Promise<Store> = () => Disk.open()) {}

  /** Asks the store, and goes on in memory from the moment it fails. */
  private async use<T>(work: (store: Store) => Promise<T>): Promise<T> {
    this.store ??= this.open().catch(() => new Memory());
    const store = await this.store;
    try {
      return await work(store);
    } catch {
      if (store instanceof Memory) throw new Error('Memory does not fail');
      const memory = new Memory();
      // What can still be read moves along.
      for (const v of await store.all().catch(() => [])) {
        const kept = read(v);
        if (kept) await memory.swap(keyOf(kept.track, kept.car), () => kept);
      }
      this.store = Promise.resolve(memory);
      return work(memory);
    }
  }

  async best(track: string, car: string): Promise<Kept | null> {
    return read(await this.use((s) => s.get(keyOf(track, car))));
  }

  /** Puts a lap in the place of a slower one, or `over` whatever lies there. False if that one is as quick. */
  async keep(track: string, car: string, ms: number, file: Uint8Array, over = false): Promise<boolean> {
    let better = false;
    await this.use((s) =>
      s.swap(keyOf(track, car), (v) => {
        const old = read(v);
        better = over || !old || ms < old.ms;
        return better ? { track, car, ms, times: TIMES_VERSION, sent: false, file } : null;
      }),
    );
    return better;
  }

  async unsent(): Promise<{ track: string; car: string; file: Uint8Array }[]> {
    const all = await this.use((s) => s.all());
    return all.map(read).filter((k) => k !== null && !k.sent).map((k) => ({ track: k!.track, car: k!.car, file: k!.file }));
  }

  /** `file` tells which lap it was: a better one may lie there by now, and that one still has to go. */
  async sent(track: string, car: string, file: Uint8Array): Promise<void> {
    await this.use((s) =>
      s.swap(keyOf(track, car), (v) => {
        const old = read(v);
        return old && same(old.file, file) ? { ...old, sent: true } : null;
      }),
    );
  }
}
