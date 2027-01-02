import { progress, putProgress, type Store } from '../career/backup';
import { restore, type CareerState } from '../career/state';
import { PREFIX } from '../core/storage';
import { told, type Ask } from './ask';
import { blank, joined, merge, sum, type Base } from './merge';
import { SAVE_LIMIT, type CloudSave, type Progress } from './types';

/** From a change to sending it, and from one sending to the next, ms. A tab that closes sends at once. */
const PAUSE = 4_000, EVERY = 20_000;
/** Without an answer: until the next attempt, longer and longer. */
const RETRY = [30_000, 60_000, 120_000, 300_000];

/** Entries of this browser about the cloud; `CLOUD` in career/backup.ts keeps them out of files. */
const KEY = { base: 'cloud.base', spare: 'cloud.spare', touched: 'cloud.touched' } as const;

/** What the cloud and this browser had in common the last time. */
interface Common extends Base {
  /** Whose save it is. */
  account: string;
  revision: number;
  /** When the cloud got it. */
  saved: string | null;
  /** `sum` of the whole progress. */
  all: string;
}

/** A career that was not chosen, put aside in this browser. */
export interface Spare {
  career: unknown;
  saved: string | null;
}

/** Two careers and the player's choice between them. */
export interface Question {
  own: CareerState;
  ownSaved: string | null;
  cloud: CareerState;
  cloudSaved: string;
}

export type CloudState =
  /** Nobody is signed in, or the first answer is not here yet. */
  | 'off'
  | 'saved' | 'waiting' | 'offline'
  /** The player has to choose. */
  | 'ask'
  /** The cloud has something newer, and it is taken after the drive. */
  | 'later'
  /** The save in the cloud is from a newer version of the game. */
  | 'newer'
  | 'full' | 'blocked';

/** What the game does for the cloud. */
export interface Host {
  /** Somebody is driving: the progress must not change now, and no question may come up. */
  busy(): boolean;
  /** The progress in the browser is another one now; `career`: not only its lap records. */
  taken(career: boolean): void;
  ask(): void;
  /** The server does not know this browser any more. */
  signedOut(): void;
}

/** One at a time over all tabs: they share the storage and the account. */
async function alone<T>(fn: () => Promise<T>): Promise<T> {
  const { locks } = navigator;
  if (!locks) return fn();
  let begun = false;
  const run = (): Promise<T> => {
    begun = true;
    return fn();
  };
  // A tab that the phone has put to sleep in the middle must not stop the others for good. The server sees to it that no
  // save is lost even then: it takes only what was made from its last one.
  return (locks.request('sunset-gt.cloud', { signal: AbortSignal.timeout(30_000) }, run) as Promise<T>).catch((e) => {
    if (begun) throw e;
    return fn();
  });
}

/** Keeps the progress of this browser and of the cloud the same. What is right when they differ is decided in merge.ts. */
export class Cloud {
  state: CloudState = 'off';
  question: Question | null = null;
  private account: string | null = null;
  /** The last revision the server has spoken of. */
  private heard = 0;
  /** The save the question is about, and the career here at that moment. */
  private asked: { save: CloudSave; own: string } | null = null;
  /** The player wants to choose later: this page does not ask again. */
  private putOff = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = -Infinity;
  private failures = 0;
  /** `sum` of what is on its way, so that a closing tab does not send it twice. */
  private underway = '';
  private readonly watchers = new Set<() => void>();
  host: Host = { busy: () => false, taken() {}, ask() {}, signedOut() {} };

  constructor(private readonly storage: () => Store, private readonly ask: Ask) {}

  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }

  // ------------------------------------------------------------------ what this browser knows

  private read<T>(key: string): T | null {
    try {
      return JSON.parse(this.storage().getItem(PREFIX + key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): boolean {
    try {
      if (value === null) this.storage().removeItem(PREFIX + key);
      else this.storage().setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  private get base(): Common | null {
    const b = this.read<Common>(KEY.base);
    return b && b.account === this.account && Number.isInteger(b.revision) && Array.isArray(b.sent) ? b : null;
  }

  private get own(): Progress {
    try {
      return progress(this.storage());
    } catch {
      return {};
    }
  }

  /** When the cloud got its save, ISO. */
  get saved(): string | null {
    return this.base?.saved ?? null;
  }

  get spare(): { career: CareerState; saved: string | null } | null {
    const s = this.read<Spare>(KEY.spare), career = restore(s?.career);
    return s && career && { career, saved: s.saved };
  }

  private be(state: CloudState): void {
    if (state !== 'ask') this.question = this.asked = null;
    this.state = state;
    for (const fn of this.watchers) fn();
  }

  // ------------------------------------------------------------------ what happens around it

  /** What GET /api/me has said. Null: nobody is signed in. */
  async hear(account: string | null, revision: number): Promise<void> {
    if (account !== this.account) this.putOff = false;
    this.account = account;
    this.heard = revision;
    if (account) return this.sync();
    this.rest();
    this.be('off');
  }

  private rest(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** The game has written or erased an entry. */
  changed(key: string, gone: boolean): void {
    if (key !== 'career' && !key.startsWith('best.')) return;
    if (key === 'career') {
      this.write(KEY.touched, new Date().toISOString());
      if (gone) this.chosen();
    }
    if (!this.account || ['ask', 'later', 'newer', 'full'].includes(this.state)) return;
    if (this.state === 'saved') this.be('waiting');
    this.soon(Math.max(PAUSE, this.last + EVERY - Date.now()));
  }

  /** The player brings progress in a file, and the page is about to start anew with it. */
  brought(): void {
    this.write(KEY.touched, new Date().toISOString());
    this.chosen();
  }

  /** The career here may take the place of the one in the cloud: the player wants it so. */
  private chosen(): void {
    const b = this.read<Common>(KEY.base);
    if (b) this.write(KEY.base, { ...b, chosen: true });
  }

  /** Not put off by further changes: whoever turns a screw for ten minutes has the first ones saved by then. */
  private soon(ms: number): void {
    this.timer ??= setTimeout(() => void this.sync(), ms);
  }

  /** The drive is over: what had to wait for it can happen now. */
  settle(): void {
    if (this.state === 'later' || (this.state === 'ask' && !this.putOff)) void this.sync();
  }

  /** The page closes or goes to the background, and may never come back: what is not sent yet goes now. */
  leave(): void {
    const { base, own } = this;
    if (!this.account || !base || !['saved', 'waiting', 'offline'].includes(this.state) || this.lost(own, base)) return;
    const all = sum(own);
    if (all === base.all || all === this.underway || base.revision < this.heard) return;
    void this.put(own, base).then((answer) => {
      // Still here after all. Without an answer, or with another save in the cloud, the next `sync` sorts it out.
      if (answer?.save && answer.status === 200 && this.base?.revision === base.revision) {
        this.meet(answer.save, this.own);
        if (this.state !== 'ask') this.be(sum(this.own) === all ? 'saved' : 'waiting');
      }
    });
  }

  /** The career was there and is gone, and the player has not erased it: the browser has lost it. */
  private lost(own: Progress, base: Common): boolean {
    return own.career === undefined && base.career !== '' && !base.chosen;
  }

  // ------------------------------------------------------------------ the two sides

  /** Brings both sides together. Safe to call at any time. */
  async sync(): Promise<void> {
    this.rest();
    if (this.account) await alone(() => this.round());
  }

  private fail(state: CloudState = 'offline'): void {
    this.be(state);
    this.soon(RETRY[Math.min(this.failures++, RETRY.length - 1)]);
  }

  /** Writes down that the cloud has `save`, while `own` is here. */
  private meet(save: CloudSave, own: Progress, chosen = !!this.base?.chosen): Common {
    const career = sum(save.data.career);
    // A choice stands until the cloud has it: the career may have been erased while the one before was on its way.
    const base: Common = { account: this.account!, revision: save.revision, saved: save.saved, career, all: sum(save.data), sent: [], chosen: chosen && sum(own.career) !== career };
    this.heard = save.revision;
    this.write(KEY.base, base);
    return base;
  }

  private async put(own: Progress, base: Common): Promise<{ status: number; save: CloudSave | null } | null> {
    const body = JSON.stringify({ base: base.revision, data: own });
    if (new TextEncoder().encode(body).length > SAVE_LIMIT) return { status: 413, save: null };
    // Written down before it goes: the answer may get lost, the page may close.
    this.write(KEY.base, { ...base, sent: [...base.sent.filter((s) => s !== sum(own.career)), sum(own.career)].slice(-8) });
    this.last = Date.now();
    this.underway = sum(own);
    const answer = await this.ask('PUT', 'save', body);
    this.underway = '';
    return answer && { status: answer.status, save: answer.status === 200 || answer.status === 409 ? await told<CloudSave>(answer) : null };
  }

  private async round(): Promise<void> {
    /** The save in the cloud, null when there is none, undefined while nobody has asked. */
    let cloud: CloudSave | null | undefined;
    // Another device may save in between, so more than once; but not for ever.
    for (let i = 0; i < 5; i++) {
      const { account } = this;
      if (!account) return;
      let { own, base } = this;
      if (base) this.heard = Math.max(this.heard, base.revision);
      if (cloud === undefined && (!base || base.revision !== this.heard || this.lost(own, base))) {
        const answer = await this.ask('GET', 'save');
        // Signed out, or somebody else, while the question was on its way.
        if (this.account !== account) return;
        if (answer?.status === 401) return this.host.signedOut();
        cloud = answer?.status === 204 ? null : answer?.ok ? await told<CloudSave>(answer) : undefined;
        if (!answer || cloud === undefined || (cloud === null && answer.status !== 204)) return this.fail();
        ({ own, base } = this);
      }
      if (cloud) {
        const both = merge(own, cloud.data, base);
        if (both === 'newer') return this.be('newer');
        if (both === 'ask') return this.wonder(own, cloud);
        if (sum(both) !== sum(own)) {
          if (this.host.busy()) return this.be('later');
          if (!this.replace(both, sum(both.career) === sum(cloud.data.career) ? cloud.saved : undefined)) return this.be('blocked');
          const other = sum(both.career) !== sum(own.career);
          own = both;
          this.host.taken(other);
        }
        base = this.meet(cloud, own);
      } else if (cloud === null) {
        base = { account, revision: 0, saved: null, career: '', all: sum({}), sent: [], chosen: false };
        this.write(KEY.base, base);
      }
      // The browser keeps nothing, so it cannot know what it has sent: better not to send at all.
      if (!this.base) return this.be('blocked');
      if (sum(own) === base!.all) {
        this.failures = 0;
        return this.be('saved');
      }
      const answer = await this.put(own, base!);
      if (this.account !== account) return;
      if (answer?.status === 401) return this.host.signedOut();
      if (answer?.status === 413) return this.be('full');
      if (!answer?.save) return this.fail(answer?.status === 429 ? 'waiting' : 'offline');
      if (answer.status === 200) {
        this.failures = 0;
        this.meet(answer.save, this.own);
        if (sum(this.own) === sum(own)) return this.be('saved');
        this.be('waiting');
        return this.soon(EVERY);
      }
      cloud = answer.save;
      this.heard = cloud.revision;
    }
    this.fail('waiting');
  }

  /** New progress in the browser. `touched`: when its career was last played, if that is another time than now. */
  private replace(data: Progress, touched?: string | null): boolean {
    if (!putProgress(this.storage(), data)) return false;
    if (touched !== undefined) this.write(KEY.touched, touched);
    return true;
  }

  // ------------------------------------------------------------------ two careers

  private wonder(own: Progress, save: CloudSave): void {
    this.question = { own: restore(own.career)!, ownSaved: this.read<string>(KEY.touched), cloud: restore(save.data.career)!, cloudSaved: save.saved };
    this.asked = { save, own: sum(own.career) };
    this.be('ask');
    if (!this.putOff && !this.host.busy()) this.host.ask();
  }

  /** The player will choose some other time. Until then nothing is sent. */
  later(): void {
    this.putOff = true;
  }

  /** The chosen career goes on, the other one is put aside. False when the browser has no room to keep it: then nothing has changed. */
  async choose(which: 'own' | 'cloud'): Promise<boolean> {
    return alone(async () => {
      const { asked, own, base } = this;
      let done = true;
      // Another tab may have answered already, or driven on. Then it is a new situation.
      if (asked && sum(own.career) === asked.own && !(base && base.revision >= asked.save.revision)) {
        const { save } = asked, theirs = save.data.career;
        const [keep, aside]: [unknown, Spare] = which === 'own' ? [own.career, { career: theirs, saved: save.saved }] : [theirs, { career: own.career, saved: this.read<string>(KEY.touched) }];
        const old = this.read<Spare>(KEY.spare), data = joined(keep, own, save.data);
        done = this.write(KEY.spare, aside) && this.replace(data, which === 'cloud' ? save.saved : undefined);
        if (done) {
          this.meet(save, data, which === 'own');
          this.host.taken(which === 'cloud');
        } else this.write(KEY.spare, old);
      }
      this.putOff = !done;
      if (done) await this.round();
      return done;
    });
  }

  /** The career that was put aside and the one in play change places. */
  async swap(): Promise<boolean> {
    return alone(async () => {
      const { own } = this, old = this.read<Spare>(KEY.spare);
      if (!old) return false;
      const mine = restore(own.career);
      if (!this.write(KEY.spare, blank(mine) ? null : { career: own.career, saved: this.read<string>(KEY.touched) }) || !this.replace({ ...own, career: old.career }, old.saved)) {
        this.write(KEY.spare, old);
        return false;
      }
      this.chosen();
      this.host.taken(true);
      if (this.account) await this.round();
      return true;
    });
  }

  /** The account is gone, and with it everything this browser knew of its save. */
  forget(): void {
    this.write(KEY.base, null);
  }
}
