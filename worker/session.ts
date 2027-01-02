import { local, seconds, type Online } from './env';
import { fingerprint, secret } from './http';

/** Days a browser stays signed in after its last visit. */
const LIFE = 90 * 86_400;
/** A visit makes the session longer, but not more than once a day: that would be a write for every request. */
const RENEW = LIFE - 86_400;

export interface Player {
  id: string;
  nickname: string | null;
}

/**
 * `__Host-`: the browser takes the cookie only over https, for this very host and all of it. On this machine there is no
 * https, and not every browser makes an exception for it.
 */
export const cookie = (url: URL, name: string, value: string, age: number): string =>
  local(url) ? `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}` : `__Host-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;

export function cookieOf(request: Request, url: URL, name: string): string | null {
  const full = local(url) ? name : `__Host-${name}`;
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === full) return part.slice(at + 1).trim() || null;
  }
  return null;
}

const NAME = 'sunset-gt';
/** Takes the session out of the browser. */
export const forgotten = (url: URL): string => cookie(url, NAME, '', 0);

/** A new session, as the cookie that carries it. */
export async function open({ DB }: Online, url: URL, player: string): Promise<string> {
  const token = secret(), now = seconds();
  await DB.batch([
    DB.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now),
    DB.prepare('INSERT INTO sessions (hash, player, expires) VALUES (?, ?, ?)').bind(await fingerprint(token), player, now + LIFE),
  ]);
  return cookie(url, NAME, token, LIFE);
}

/** Who asks. `renewed` is the cookie that has to go back with the answer. */
export async function who(request: Request, { DB }: Online, url: URL): Promise<{ player: Player; renewed?: string } | null> {
  const token = cookieOf(request, url, NAME);
  if (!token) return null;
  const hash = await fingerprint(token), now = seconds();
  const row = await DB.prepare('SELECT p.id, p.nickname, s.expires FROM sessions s JOIN players p ON p.id = s.player WHERE s.hash = ? AND s.expires > ?')
    .bind(hash, now)
    .first<Player & { expires: number }>();
  if (!row) return null;
  const { expires, ...player } = row;
  if (expires - now > RENEW) return { player };
  await DB.prepare('UPDATE sessions SET expires = ? WHERE hash = ?').bind(now + LIFE, hash).run();
  return { player, renewed: cookie(url, NAME, token, LIFE) };
}

export async function close(request: Request, { DB }: Online, url: URL): Promise<void> {
  const token = cookieOf(request, url, NAME);
  if (token) await DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await fingerprint(token)).run();
}
