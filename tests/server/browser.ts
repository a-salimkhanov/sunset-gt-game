import { PRETENDED, PretendedGoogle } from '../../tools/online/pretend';
import worker from '../../worker';
import type { Env } from '../../worker/env';
import { TestDatabase } from './d1';

export const HOME = 'https://game.example';

/** The Worker with a database of its own and the pretended Google behind the addresses of the real one. */
export class World {
  readonly db = new TestDatabase();
  readonly google = new PretendedGoogle();
  /** Where the Worker went on the internet. */
  readonly asked: string[] = [];
  /** Requests on their way. */
  underway = 0;
  env: Env = { ASSETS: { fetch: async (r) => new Response(`file ${new URL(r.url).pathname}`) }, BASIC_AUTH: 'name:password', DB: this.db, GOOGLE_CLIENT_ID: PRETENDED.id, GOOGLE_CLIENT_SECRET: PRETENDED.secret };

  /** Stands in for `fetch` inside the Worker. */
  readonly internet = async (to: string | URL | Request, init?: RequestInit): Promise<Response> => {
    this.asked.push(String(to));
    return String(to).endsWith('/token') ? this.google.token(init!.body as URLSearchParams) : new Response(null, { status: 404 });
  };

  browser(home = HOME): Browser {
    return new Browser(this, home);
  }
}

/** One browser: its cookies, and what a page of the game would send. */
export class Browser {
  readonly cookies = new Map<string, string>();
  offline = false;
  /** Loses the next answer on its way: the server has done what it was asked, and the page never hears of it. */
  deaf = false;

  constructor(readonly world: World, readonly home: string) {}

  async send(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    if (this.offline) throw new TypeError('Failed to fetch');
    const request = new Request(new URL(path, this.home), {
      method,
      body,
      headers: {
        Authorization: `Basic ${btoa('name:password')}`,
        ...(this.cookies.size && { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }),
        ...(method !== 'GET' && { Origin: this.home }),
        ...headers,
      },
    });
    this.world.underway++;
    const answer = await worker.fetch(request, this.world.env).finally(() => this.world.underway--);
    for (const line of answer.headers.getSetCookie()) {
      const [, name, value, rest] = /^([^=]+)=([^;]*)(.*)$/.exec(line)!;
      if (/Max-Age=0\b/.test(rest)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    if (this.deaf) {
      this.deaf = false;
      throw new TypeError('Failed to fetch');
    }
    return answer;
  }

  json(method: string, path: string, data: unknown): Promise<Response> {
    return this.send(method, path, JSON.stringify(data));
  }

  /** To Google and back. Where the game starts anew. */
  async signIn(sub: string | null): Promise<string | null> {
    const away = new URL((await this.send('GET', '/api/auth/google')).headers.get('Location')!);
    const wrong = this.world.google.wrong(away);
    if (wrong) throw new Error(wrong);
    return (await this.send('GET', this.world.google.choose(away, sub))).headers.get('Location');
  }
}
