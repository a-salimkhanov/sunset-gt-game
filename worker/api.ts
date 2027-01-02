import { readNickname } from '../src/net/nickname';
import type { MeAnswer } from '../src/net/types';
import { online, type Env, type Online } from './env';
import { arrive, leave } from './google';
import { bag, empty, json, read, refuse } from './http';
import { spend } from './limit';
import { nicknameKey } from './nickname';
import { getSave, putSave } from './save';
import { close, forgotten, who, type Player } from './session';
import { getBoard, getGhost, putTime } from './times';

/** The server of the game, see src/net/types.ts for what it is asked and what it says. */
export async function api(request: Request, env: Env, url: URL): Promise<Response> {
  if (!online(env)) return empty(404);
  try {
    return await route(request, env, url);
  } catch (e) {
    // The player learns only that it did not work. The reason goes to the log; values never get into these messages.
    console.error(`${request.method} ${url.pathname}:`, e instanceof Error ? e.message : 'failed');
    return empty(500);
  }
}

async function route(request: Request, env: Online, url: URL): Promise<Response> {
  const { method } = request, path = url.pathname.slice('/api/'.length);
  if (method === 'GET') {
    if (path === 'auth/google') return leave(env, url);
    if (path === 'auth/callback') return arrive(request, env, url);
    const ghost = /^ghosts\/([\w-]{1,40})$/.exec(path)?.[1];
    if (ghost) return getGhost(env, ghost);
  } else if (request.headers.get('Origin') !== url.origin) {
    // The cookie comes along with what other sites send, too. Only the game itself may change something.
    return new Response(null, { status: 403 });
  }

  const visitor = await who(request, env, url);
  const answer = await reply(request, env, url, `${method} ${path}`, visitor?.player ?? null);
  // Somebody who has just signed out has a cookie in the answer already.
  if (visitor?.renewed && !answer.headers.has('Set-Cookie')) answer.headers.append('Set-Cookie', visitor.renewed);
  return answer;
}

async function reply(request: Request, env: Online, url: URL, what: string, me: Player | null): Promise<Response> {
  if (what === 'GET me') return json(await about(env, me));
  if (what === 'GET times') return getBoard(env, url.searchParams, me);
  const lap = /^PUT times\/([\w-]{1,40})\/([\w-]{1,40})$/.exec(what);
  if (!lap && !['PUT me', 'DELETE me', 'POST auth/out', 'GET save', 'PUT save'].includes(what)) return empty(404);

  if (!me) return refuse('signed-out');
  if (what === 'GET save') return getSave(env, me.id);
  if (what === 'POST auth/out') {
    await close(request, env, url);
    return goodbye(url);
  }
  if (what === 'DELETE me') {
    // Everything else of the player goes with this row: sessions, save, laps, ghosts.
    await env.DB.prepare('DELETE FROM players WHERE id = ?').bind(me.id).run();
    return goodbye(url);
  }
  if (!(await spend(env, me.id))) return refuse('too-often');
  if (lap) return putTime(request, env, lap[1], lap[2], me);
  return what === 'PUT save' ? putSave(request, env, me.id) : rename(request, env, me);
}

async function about({ DB }: Online, me: Player | null): Promise<MeAnswer> {
  const save = me && (await DB.prepare('SELECT revision FROM saves WHERE player = ?').bind(me.id).first<{ revision: number }>());
  return { accounts: true, me: me && { nickname: me.nickname }, account: me?.id ?? null, revision: save?.revision ?? 0 };
}

function goodbye(url: URL): Response {
  const answer = empty(204);
  answer.headers.append('Set-Cookie', forgotten(url));
  return answer;
}

async function rename(request: Request, env: Online, me: Player): Promise<Response> {
  const body = await read(request, 1024);
  const nickname = readNickname(body && bag(body)?.nickname);
  if (!nickname) return refuse('nickname-bad');
  // A name that is taken breaks the rule of the table, and the row stays as it is.
  const row = await env.DB.prepare('UPDATE OR IGNORE players SET nickname = ?, nickname_key = ? WHERE id = ? RETURNING id').bind(nickname, nicknameKey(nickname), me.id).first();
  return row ? json(await about(env, { ...me, nickname })) : refuse('nickname-taken');
}
