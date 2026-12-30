import { PREFIX } from '../core/storage';
import { restore } from './state';

/**
 * Everything the game keeps in the browser as one file. Saves belong to an address, so this is the way to
 * carry them to another browser, computer or address of the game.
 */
const GAME = 'sunset-gt';
const VERSION = 1;
/** Career and its key, checked before a file may replace anything. */
const CAREER = 'career';

/** The storage of the page, or a stand-in for the tests. */
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const ownKeys = (store: Store): string[] =>
  Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX));

export function pack(store: Store, now = new Date()): string {
  const data: Record<string, unknown> = {};
  for (const key of ownKeys(store).sort()) {
    try {
      data[key.slice(PREFIX.length)] = JSON.parse(store.getItem(key) ?? '');
    } catch {
      // A damaged entry is of no use on another computer either.
    }
  }
  return JSON.stringify({ game: GAME, version: VERSION, saved: now.toISOString(), data }, null, 1);
}

/** The entries of a file, or null when it is not a save this version can play. */
export function unpack(text: string): Record<string, unknown> | null {
  let file: { game?: unknown; version?: unknown; data?: unknown } | null;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!file || file.game !== GAME || file.version !== VERSION) return null;
  const { data } = file;
  if (typeof data !== 'object' || !data || Array.isArray(data) || !Object.keys(data).length) return null;
  if (CAREER in data && !restore((data as Record<string, unknown>)[CAREER])) return null;
  return data as Record<string, unknown>;
}

/** Puts the entries in place of what is there. All or nothing: false leaves the old save as it was. */
export function replace(store: Store, data: Record<string, unknown>): boolean {
  const old = ownKeys(store).map((k) => [k, store.getItem(k) ?? ''] as const);
  const clear = (): void => ownKeys(store).forEach((k) => store.removeItem(k));
  try {
    clear();
    for (const [key, value] of Object.entries(data)) store.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    clear();
    for (const [key, value] of old) store.setItem(key, value);
    return false;
  }
}
