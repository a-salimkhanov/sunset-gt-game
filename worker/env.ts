/** The part of D1 the Worker uses, and nothing else of Cloudflare: its types would be one more package. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
export interface Database {
  prepare(sql: string): Statement;
  /** All of them in one transaction, one result for each. */
  batch<T>(statements: Statement[]): Promise<{ results: T[] }[]>;
}

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** "name:password". Without it nobody gets in. */
  BASIC_AUTH?: string;
  /** Without these three there are no accounts. */
  DB?: Database;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Address of a pretended Google (tools/online). Counts on this machine only, see `local`. */
  GOOGLE_STAND_IN?: string;
}

/** The Env of a Worker with accounts. */
export type Online = Env & Required<Pick<Env, 'DB' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>>;
export const online = (env: Env): env is Online => !!(env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** `wrangler dev` on this machine. A Worker on Cloudflare never hears these names. */
export const local = (url: URL): boolean => url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

export const seconds = (): number => Math.floor(Date.now() / 1000);
