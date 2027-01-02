import { SAVE_LIMIT } from '../src/net/types';
import type { Online } from './env';
import { bag, empty, raw, read, refuse } from './http';

interface Row {
  revision: number;
  saved: string;
  data: string;
}

/** The save goes out as it was put in: it need not be read for that. */
const answer = ({ revision, saved, data }: Row, status = 200): Response => raw(`{"revision":${revision},"saved":"${saved}","data":${data}}`, status);

const find = ({ DB }: Online, player: string): Promise<Row | null> => DB.prepare('SELECT revision, saved, data FROM saves WHERE player = ?').bind(player).first<Row>();

export async function getSave(env: Online, player: string): Promise<Response> {
  const row = await find(env, player);
  return row ? answer(row) : empty(204);
}

/** A career and lap records. Whether the career can be played is for the game to say: it checks every save it takes. */
const progress = (data: Record<string, unknown>): boolean =>
  Object.entries(data).every(([key, v]) =>
    key === 'career' ? typeof v === 'object' && v !== null && !Array.isArray(v) : key.startsWith('best.') && key.length <= 120 && typeof v === 'number' && v > 0);

export async function putSave(request: Request, env: Online, player: string): Promise<Response> {
  const bytes = await read(request, SAVE_LIMIT);
  if (!bytes) return refuse('too-big');
  const { base, data } = bag(bytes) ?? {};
  if (!Number.isSafeInteger(base) || (base as number) < 0 || typeof data !== 'object' || !data || Array.isArray(data) || !progress(data as Record<string, unknown>)) return refuse('bad');
  const text = JSON.stringify(data), saved = new Date().toISOString();
  // One statement, so two devices that save at the same moment cannot both win.
  const row = await env.DB.prepare(
    `INSERT INTO saves (player, revision, saved, data) VALUES (?1, ?2 + 1, ?3, ?4)
     ON CONFLICT (player) DO UPDATE SET revision = revision + 1, saved = excluded.saved, data = excluded.data WHERE revision = ?2
     RETURNING revision`,
  )
    .bind(player, base, saved, text)
    .first<{ revision: number }>();
  if (row) return answer({ revision: row.revision, saved, data: text });
  const other = await find(env, player);
  return other ? answer(other, 409) : refuse('bad');
}
