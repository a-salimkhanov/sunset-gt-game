import type { Ask } from '../src/net/ask';
import { Cloud } from '../src/net/cloud';
import { newCareer, type CareerState } from '../src/career/state';
import type { MeAnswer } from '../src/net/types';
import type { Browser, World } from './server/browser';

/** What the page storage does, with a limit to hit. */
export class Shelf {
  readonly box = new Map<string, string>();
  constructor(entries: Record<string, string> = {}, public room = Infinity) {
    for (const [k, v] of Object.entries(entries)) this.box.set(k, v);
  }
  get length(): number {
    return this.box.size;
  }
  key(i: number): string | null {
    return [...this.box.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.box.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (v.length > this.room) throw new Error('QuotaExceededError');
    this.box.set(k, v);
  }
  removeItem(k: string): void {
    this.box.delete(k);
  }
}

/** A career somebody has played: `races` tells how far. */
export const played = (seed: number, races: number): CareerState => ({
  ...newCareer(seed),
  day: races + 1,
  credits: 1000 * races,
  cars: [{ uid: 'c1', model: 'piko', paint: '#d96a1d', year: 1997, km: 10 * races, wear: 0, bought: { day: 1, price: 9000 }, races, wins: 0, parts: {}, fitted: {}, setup: {} }],
  current: 'c1',
  nextCar: 2,
  firstCar: 'c1',
  stats: { races, wins: 0, earned: 1000 * races, spent: 9000 },
});

/** The game in one tab: its storage, its cookies, and the sync as the page runs it. */
export class Tab {
  readonly cloud: Cloud;
  driving = false;
  questions = 0;
  taken = 0;

  constructor(readonly browser: Browser, readonly shelf = new Shelf()) {
    const ask: Ask = (method, path, body) => this.browser.send(method, `/api/${path}`, body as BodyInit).catch(() => null);
    this.cloud = new Cloud(() => shelf, ask);
    this.cloud.host = { busy: () => this.driving, taken: () => this.taken++, ask: () => this.questions++, signedOut: () => void this.cloud.hear(null, 0) };
  }

  /** A device of the player `sub`, signed in, before the sync has run. */
  static async of(world: World, sub: string, shelf?: Shelf): Promise<Tab> {
    const b = world.browser();
    await b.signIn(sub);
    return new Tab(b, shelf);
  }

  /** The page opens, or comes back to the front. */
  async open(): Promise<this> {
    const me = (await this.browser.send('GET', '/api/me').then((r) => r.json(), () => null)) as MeAnswer | null;
    if (me) await this.cloud.hear(me.account, me.revision);
    return this;
  }

  set(key: string, value: unknown): this {
    if (value === undefined) this.shelf.removeItem(`sunset-gt.${key}`);
    else this.shelf.setItem(`sunset-gt.${key}`, JSON.stringify(value));
    this.cloud.changed(key, value === undefined);
    return this;
  }

  get(key: string): unknown {
    return JSON.parse(this.shelf.getItem(`sunset-gt.${key}`) ?? 'null') ?? undefined;
  }

  /** seed:races of the career here. */
  get career(): string {
    const c = this.get('career') as CareerState | undefined;
    return c ? `${c.seed}:${c.stats.races}` : 'none';
  }
}
