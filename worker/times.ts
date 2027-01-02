import { openGhost } from '../src/ghost/file';
import { BOARD_TOP, GHOST_LIMIT, TIMES_VERSION, type Board, type TimeAnswer, type TimeRow } from '../src/net/types';
import type { Online, Statement } from './env';
import { empty, json, read, refuse } from './http';
import PACE from './pace.json';
import type { Player } from './session';

/**
 * What the autopilot's plan for a lap says, s, for every track and car (`npm run pace`). Nobody drives the car to its very
 * limit for a whole lap, so a time well below the plan was not driven.
 */
const PLANS = new Map(Object.entries(PACE).map(([track, cars]) => [track, new Map(Object.entries(cars))]));
const POSSIBLE = 0.85;

interface Lap {
  player: string;
  nickname: string;
  car: string;
  ms: number;
  driven: string;
  ghost: string;
}

/** The laps of one board: of one car, or the best one of every player. Both have an index of their own. */
const on = (car: string | null): string => (car === null ? 'best = 1 AND version = ?1 AND track = ?2' : 'version = ?1 AND track = ?2 AND car = ?3');

/** GET /api/times?track=…&car=… */
export async function getBoard({ DB }: Online, query: URLSearchParams, me: Player | null): Promise<Response> {
  const track = query.get('track') ?? '', car = query.get('car');
  if (!PLANS.has(track) || (car !== null && !PLANS.get(track)!.has(car))) return refuse('bad');
  const place = car === null ? [TIMES_VERSION, track] : [TIMES_VERSION, track, car];
  const n = place.length;
  const ask = (sql: string, ...more: unknown[]): Statement => DB.prepare(sql).bind(...place, ...more);
  const laps = 'SELECT l.player, p.nickname, l.car, l.ms, l.driven, l.ghost FROM laps l JOIN players p ON p.id = l.player';
  const [top, count, own, ahead] = await DB.batch<Lap & { n: number }>([
    ask(`${laps} WHERE ${on(car)} ORDER BY l.ms, l.driven LIMIT ${BOARD_TOP}`),
    ask(`SELECT COUNT(*) AS n FROM laps WHERE ${on(car)}`),
    ...(me
      ? [
          ask(`${laps} WHERE ${on(car)} AND l.player = ?${n + 1}`, me.id),
          ask(`SELECT COUNT(*) AS n FROM laps WHERE ${on(car)} AND ms < (SELECT ms FROM laps WHERE ${on(car)} AND player = ?${n + 1})`, me.id),
        ]
      : []),
  ]);
  const row = ({ nickname, car: model, ms, driven, ghost, player }: Lap, at: number): TimeRow => ({ place: at, nickname, car: model, ms, when: driven, ghost, mine: player === me?.id });
  const first = top.results;
  const mine = own?.results[0];
  const board: Board = {
    track,
    car,
    // Equal times share the place of the first of them.
    top: first.map((lap) => row(lap, 1 + first.findIndex((l) => l.ms === lap.ms))),
    mine: mine && !first.some((l) => l.player === mine.player) ? row(mine, ahead.results[0].n + 1) : null,
    players: count.results[0].n,
  };
  return json(board);
}

/** GET /api/ghosts/:id */
export async function getGhost({ DB }: Online, id: string): Promise<Response> {
  // D1 hands a file out as a list of numbers.
  const row = await DB.prepare('SELECT file FROM ghosts WHERE id = ?').bind(id).first<{ file: ArrayLike<number> }>();
  if (!row) return empty(404);
  return new Response(Uint8Array.from(row.file), { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' } });
}

/** PUT /api/times/:track/:car. The game is open and the lap was counted at the player's: only what is plainly impossible is caught. */
export async function putTime(request: Request, { DB }: Online, track: string, car: string, me: Player): Promise<Response> {
  const plan = PLANS.get(track)?.get(car);
  if (plan === undefined) return refuse('bad');
  if (!me.nickname) return refuse('nickname-bad');
  const file = await read(request, GHOST_LIMIT);
  if (!file) return refuse('too-big');
  const ghost = await openGhost(file);
  if (!ghost || ghost.times !== TIMES_VERSION || ghost.head.track !== track || ghost.head.car !== car || !ghost.body.length) return refuse('bad');
  const { ms, hz, frames } = ghost.head;
  // The ghost is as long as the lap, give or take a second at its ends.
  if (ms < plan * 1000 * POSSIBLE || Math.abs(frames / hz - ms / 1000) > 1) return refuse('bad');

  const id = crypto.randomUUID(), lap = [me.id, TIMES_VERSION, track, car];
  // All in one transaction: a lap without its ghost, or two best ones, cannot be left behind.
  const answers = await DB.batch<{ ms: number; ghost: string; ahead: number }>([
    DB.prepare(
      `INSERT INTO laps (player, version, track, car, ms, driven, ghost) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (player, version, track, car) DO UPDATE SET ms = excluded.ms, driven = excluded.driven, ghost = excluded.ghost WHERE excluded.ms < ms`,
    ).bind(...lap, ms, new Date().toISOString(), id),
    DB.prepare('INSERT INTO ghosts (id, player, file) SELECT ?5, ?1, ?6 FROM laps WHERE player = ?1 AND version = ?2 AND track = ?3 AND car = ?4 AND ghost = ?5').bind(...lap, id, file),
    DB.prepare('DELETE FROM laps WHERE player = ? AND version < ?').bind(me.id, TIMES_VERSION),
    DB.prepare('DELETE FROM ghosts WHERE player = ?1 AND id NOT IN (SELECT ghost FROM laps WHERE player = ?1)').bind(me.id),
    DB.prepare(
      `UPDATE laps SET best = (car = (SELECT car FROM laps WHERE player = ?1 AND version = ?2 AND track = ?3 ORDER BY ms, driven LIMIT 1))
       WHERE player = ?1 AND version = ?2 AND track = ?3`,
    ).bind(me.id, TIMES_VERSION, track),
    DB.prepare(
      `SELECT ms, ghost, (SELECT COUNT(*) FROM laps o WHERE o.version = ?2 AND o.track = ?3 AND o.car = ?4 AND o.ms < l.ms) AS ahead
       FROM laps l WHERE player = ?1 AND version = ?2 AND track = ?3 AND car = ?4`,
    ).bind(...lap),
  ]);
  const now = answers[5].results[0];
  return json({ better: now.ghost === id, place: now.ahead + 1, ms: now.ms } satisfies TimeAnswer);
}
