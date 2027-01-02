import { shelf } from '../ghost';
import { ask, told, type Ask } from './ask';
import { Cloud } from './cloud';
import type { Board, GhostShelf, Me, MeAnswer, Online, Refusal, RefusalAnswer, TimeAnswer } from './types';

/** The server as the game sees it. On a host without one it stays as it is here: no accounts, nobody signed in. */
export class Client implements Online {
  accounts = false;
  me: Me | null = null;
  /** Which account this is, and the revision of its save: both for `cloud`. */
  account: string | null = null;
  revision = 0;
  private readonly watchers = new Set<() => void>();
  private sending = false;

  constructor(private readonly ask: Ask, private readonly ghosts: () => GhostShelf) {}

  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }

  private hear({ me, account, revision }: MeAnswer): void {
    const news = !this.accounts || this.account !== account || this.me?.nickname !== me?.nickname;
    Object.assign(this, { accounts: true, me, account, revision });
    if (news) for (const fn of this.watchers) fn();
  }

  /** Nobody is signed in any more. */
  signedOut(): void {
    if (this.accounts) this.hear({ accounts: true, me: null, account: null, revision: 0 });
  }

  /** Asks who is signed in. Null when there is no answer now: what was known stays. False: this host has no accounts. */
  async refresh(): Promise<boolean | null> {
    const answer = await this.ask('GET', 'me');
    if (!answer || answer.status >= 500) return null;
    const about = await told<MeAnswer>(answer);
    if (about?.accounts !== true) return false;
    this.hear(about);
    return true;
  }

  async board(track: string, car: string | null): Promise<Board | null> {
    const answer = await this.ask('GET', `times?${new URLSearchParams({ track, ...(car !== null && { car }) })}`);
    return answer?.ok ? told<Board>(answer) : null;
  }

  async ghost(id: string): Promise<Uint8Array | null> {
    const answer = await this.ask('GET', `ghosts/${encodeURIComponent(id)}`);
    return answer?.ok ? new Uint8Array(await answer.arrayBuffer().catch(() => new ArrayBuffer(0))) : null;
  }

  async send(track: string, car: string, file: Uint8Array): Promise<TimeAnswer | null> {
    const answer = await this.lap(track, car, file);
    return typeof answer === 'object' ? answer : null;
  }

  /** 'refused': it will never be taken, so there is no point in sending it again. */
  private async lap(track: string, car: string, file: Uint8Array): Promise<TimeAnswer | 'refused' | null> {
    // Without a name it would be on no board; it is sent when there is one.
    if (!this.me?.nickname) return null;
    const answer = await this.ask('PUT', `times/${encodeURIComponent(track)}/${encodeURIComponent(car)}`, file);
    if (answer?.status === 401) this.signedOut();
    if (answer?.ok) return told<TimeAnswer>(answer);
    return answer?.status === 400 || answer?.status === 413 ? 'refused' : null;
  }

  /** Laps driven before the sign-in, before there was a name, or without a connection. */
  async sendLaps(): Promise<void> {
    if (this.sending || !this.me?.nickname) return;
    this.sending = true;
    try {
      const ghosts = this.ghosts();
      for (const { track, car, file } of await ghosts.unsent()) {
        if (!(await this.lap(track, car, file))) break;
        await ghosts.sent(track, car, file);
      }
    } catch {
      // The ghosts are out of reach now. They are asked for again the next time.
    } finally {
      this.sending = false;
    }
  }

  // ------------------------------------------------------------------ the account

  /** Leaves for Google in this tab; the game starts anew when the player comes back (`RETURNS`). */
  signIn(): void {
    location.assign(`${location.origin}/api/auth/google`);
  }

  /** Why a name was not taken, or null when it is the player's now. 'offline' without an answer. */
  async rename(nickname: string): Promise<Refusal | 'offline' | null> {
    const answer = await this.ask('PUT', 'me', JSON.stringify({ nickname }));
    if (answer?.ok) {
      const about = await told<MeAnswer>(answer);
      if (!about) return 'offline';
      this.hear(about);
      void this.sendLaps();
      return null;
    }
    const why = (await told<RefusalAnswer>(answer))?.refusal ?? 'offline';
    if (why === 'signed-out') this.signedOut();
    return why;
  }

  /** False without an answer: then the player is still signed in. */
  async signOut(): Promise<boolean> {
    return this.end('POST', 'auth/out');
  }

  /** Erases the account with everything the server has of it. */
  async erase(): Promise<boolean> {
    return this.end('DELETE', 'me');
  }

  private async end(method: string, path: string): Promise<boolean> {
    const answer = await this.ask(method, path);
    // 401: somebody was faster, in another tab or on another device.
    if (!answer?.ok && answer?.status !== 401) return false;
    this.signedOut();
    return true;
  }
}

export const online = new Client(ask, () => shelf);
export const cloud = new Cloud(() => localStorage, ask);
