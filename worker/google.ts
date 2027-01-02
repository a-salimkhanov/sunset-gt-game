import { RETURNS } from '../src/net/types';
import { local, type Online, seconds } from './env';
import { fingerprint, secret } from './http';
import { BURST } from './limit';
import { close, cookie, cookieOf, open } from './session';

/**
 * Sign-in with Google: the authorization code flow with PKCE, state and nonce. No script of Google on the page, and no
 * token of Google is kept: all that stays is the number of the account.
 */
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
/** Google wants `profile` or `email` beside `openid`. What it sends with it is not read. */
const SCOPE = 'openid profile';

/** What the browser keeps while the player is at Google, and for how long, s. */
const TRIP = 'sunset-gt-trip';
const TRIP_AGE = 600;

/** A pretended Google for tests on this machine. Anywhere else the variable means nothing. */
const standIn = (env: Online, url: URL): string | null => (local(url) && env.GOOGLE_STAND_IN) || null;

/** Registered with Google letter for letter. */
const callback = (url: URL): string => `${url.origin}/api/auth/callback`;

const go = (to: string, ...cookies: string[]): Response => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers });
};

/** GET /api/auth/google */
export async function leave(env: Online, url: URL): Promise<Response> {
  const [state, nonce, verifier] = [secret(), secret(), secret()];
  const away = standIn(env, url);
  const to = new URL(away ? `${away}/auth` : AUTH);
  to.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: callback(url),
    response_type: 'code',
    scope: SCOPE,
    state,
    nonce,
    code_challenge: await fingerprint(verifier),
    code_challenge_method: 'S256',
    // Whoever signed out to change the account must not be sent back into the old one.
    prompt: 'select_account',
  }).toString();
  return go(to.href, cookie(url, TRIP, `${state}.${nonce}.${verifier}`, TRIP_AGE));
}

/** GET /api/auth/callback. Always ends at the game itself: nobody can ask for another address. */
export async function arrive(request: Request, env: Online, url: URL): Promise<Response> {
  const end = (how: keyof typeof RETURNS, ...cookies: string[]): Response => go(`/${RETURNS[how]}`, cookie(url, TRIP, '', 0), ...cookies);
  const [state, nonce, verifier] = cookieOf(request, url, TRIP)?.split('.') ?? [];
  const given = url.searchParams;
  // The answer to a question this very browser has asked, or nothing.
  if (!state || !nonce || !verifier || given.get('state') !== state) return end('failed');
  if (given.get('error') === 'access_denied') return end('off');
  const code = given.get('code');
  const sub = code && (await account(env, url, code, nonce, verifier));
  if (!sub) return end('failed');
  const { DB } = env;
  const [, found] = await DB.batch<{ id: string }>([
    DB.prepare('INSERT INTO players (id, google, changes, stamp) VALUES (?, ?, ?, ?) ON CONFLICT (google) DO NOTHING').bind(crypto.randomUUID(), sub, BURST, seconds()),
    DB.prepare('SELECT id FROM players WHERE google = ?').bind(sub),
  ]);
  await close(request, env, url);
  return end('in', await open(env, url, found.results[0].id));
}

/** Trades the code for the number of the account. Null for everything that is not right. */
async function account(env: Online, url: URL, code: string, nonce: string, verifier: string): Promise<string | null> {
  const away = standIn(env, url);
  const answer = await fetch(away ? `${away}/token` : TOKEN, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callback(url),
      code_verifier: verifier,
    }),
  }).catch(() => null);
  if (!answer?.ok) {
    console.warn(`sign-in: Google answered ${answer?.status ?? 'nothing'}`);
    return null;
  }
  const { id_token } = (await answer.json().catch(() => ({}))) as { id_token?: unknown };
  const claims = typeof id_token === 'string' ? claimsOf(id_token) : null;
  // The signature is not checked: the token comes from Google itself, over TLS, and goes nowhere else.
  const right = !!claims && ISSUERS.includes(claims.iss as string) && claims.aud === env.GOOGLE_CLIENT_ID && Number(claims.exp) > seconds() && claims.nonce === nonce;
  if (!right) {
    console.warn('sign-in: the ID token is not for this sign-in');
    return null;
  }
  const { sub } = claims;
  return typeof sub === 'string' && sub && sub.length <= 255 ? sub : null;
}

function claimsOf(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0)))) as Record<string, unknown>;
  } catch {
    return null;
  }
}
