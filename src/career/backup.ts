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

/** What this browser knows of the cloud (src/net/cloud.ts). It is about this browser: no file carries it away or brings it. */
const CLOUD = 'cloud.';

/** The storage of the page, or a stand-in for the tests. */
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const ownKeys = (store: Store): string[] =>
  Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX));

export function pack(store: Store, now = new Date()): string {
  const data: Record<string, unknown> = {};
  for (const key of ownKeys(store).sort()) {
    if (key.startsWith(PREFIX + CLOUD)) continue;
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
  return Object.fromEntries(Object.entries(data).filter(([key]) => !key.startsWith(CLOUD)));
}

/**
 * Puts the entries in place of those whose names `ours` knows. All or nothing: false leaves the old ones as they were. Other
 * tabs watch the storage, so nothing disappears in between that is there afterwards.
 */
function put(store: Store, data: Record<string, unknown>, ours: (key: string) => boolean): boolean {
  const there = (): string[] => ownKeys(store).filter((k) => ours(k.slice(PREFIX.length)));
  const old = there().map((k) => [k, store.getItem(k) ?? ''] as const);
  try {
    for (const [key, value] of Object.entries(data)) store.setItem(PREFIX + key, JSON.stringify(value));
    for (const [key] of old) if (!(key.slice(PREFIX.length) in data)) store.removeItem(key);
    return true;
  } catch {
    const before = new Map(old);
    for (const key of there()) if (!before.has(key)) store.removeItem(key);
    // An entry that was refused is still the old one. Writing it again could only fail again.
    for (const [key, value] of old) if (store.getItem(key) !== value) store.setItem(key, value);
    return false;
  }
}

/** The save of a file in place of the whole save here. */
export const replace = (store: Store, data: Record<string, unknown>): boolean => put(store, data, (key) => !key.startsWith(CLOUD));

// ------------------------------------------------------------------ progress

/**
 * What moves with the player through the cloud: the career and the lap records. Left behind on purpose: `quick`, the last
 * choice on one screen, and `raced`, which says that the keys of this device need no explaining any more.
 */
const BEST = 'best.';
export const isProgress = (key: string): boolean => key === CAREER || key.startsWith(BEST);

export function progress(store: Store): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ownKeys(store).map((k) => k.slice(PREFIX.length)).filter(isProgress)) {
    try {
      const v: unknown = JSON.parse(store.getItem(PREFIX + key) ?? '');
      if (key === CAREER ? typeof v === 'object' && v : typeof v === 'number' && v > 0) out[key] = v;
    } catch {
      // A damaged record is no record.
    }
  }
  return out;
}

export const putProgress = (store: Store, data: Record<string, unknown>): boolean => put(store, data, isProgress);
