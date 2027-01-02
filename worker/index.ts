import { api } from './api';
import type { Env } from './env';
import { sha256 } from './http';

/**
 * The beta on Cloudflare: static files and, if it is set up, the server of the game (api.ts), all behind one shared login.
 *
 * The login is the Worker secret BASIC_AUTH, "name:password". Without it nobody gets in.
 */
async function allowed(request: Request, login: string | undefined): Promise<boolean> {
  const [scheme, code] = (request.headers.get('Authorization') ?? '').split(' ');
  if (!login || scheme.toLowerCase() !== 'basic' || !code) return false;
  let given: string;
  try {
    given = new TextDecoder().decode(Uint8Array.from(atob(code), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  const [a, b] = [await sha256(given), await sha256(login)];
  // The whole length every time: how long it takes says nothing about how much was right.
  return a.reduce((differ, v, i) => differ | (v ^ b[i]), 0) === 0;
}

/** What a visitor without the login reads. English for everybody whose browser asks for none of the others first. */
const REFUSAL: Record<string, string> = {
  en: 'you need a login and a password.',
  ru: 'нужен логин и пароль.',
  az: 'giriş adı və parol lazımdır.',
  tr: 'kullanıcı adı ve parola gerekli.',
};
const refusal = (request: Request): string => REFUSAL[(request.headers.get('Accept-Language') ?? '').slice(0, 2).toLowerCase()] ?? REFUSAL.en;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!(await allowed(request, env.BASIC_AUTH))) {
      return new Response(`Sunset GT beta: ${refusal(request)}\n`, {
        status: 401,
        headers: {
          'WWW-Authenticate': 'Basic realm="Sunset GT beta", charset="UTF-8"',
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return api(request, env, url);
    const found = await env.ASSETS.fetch(request);
    const response = new Response(found.body, found);
    response.headers.set('X-Robots-Tag', 'noindex');
    // Vite puts a hash of the content into these names. `private`: no shared cache may hand them out without the login.
    if (found.ok && url.pathname.startsWith('/assets/')) response.headers.set('Cache-Control', 'private, max-age=31536000, immutable');
    return response;
  },
};
