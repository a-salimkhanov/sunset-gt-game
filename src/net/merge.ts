import { restore, type CareerState } from '../career/state';
import type { Progress } from './types';

/** JSON with its keys in order: the same progress gives the same text, whoever wrote it. */
const canonical = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canonical).join()}]`
  : typeof v === 'object' && v !== null ? `{${Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join()}}`
  : (JSON.stringify(v) ?? 'null');

/** A short stand-in for a piece of progress, to see later whether it is still the same. Nothing at all gives ''. */
export function sum(v: unknown): string {
  if (v === undefined) return '';
  // cyrb53: 53 bits are plenty for the saves of one player.
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of canonical(v)) {
    const code = c.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** What a device remembers of the last time it and the cloud had the same. Careers as their `sum`. */
export interface Base {
  career: string;
  /** Sent since then, with no answer: the connection may have gone after the save had arrived. */
  sent: readonly string[];
  /** The career here was put in the place of that one on purpose: erased, from a file, or chosen when the player was asked. */
  chosen: boolean;
}

/** A career nobody has done anything in yet. */
export const blank = (c: CareerState | null): boolean => !c || (!c.cars.length && !c.stats.races && !c.stats.spent && !Object.keys(c.tests).length);

/** The faster lap of every record, from wherever it is. */
export function records(...from: Progress[]): Progress {
  const out: Record<string, number> = {};
  for (const [key, v] of from.flatMap((p) => Object.entries(p))) if (key.startsWith('best.') && typeof v === 'number' && v > 0) out[key] = Math.min(out[key] ?? Infinity, v);
  return out;
}

/** A career with the lap records of both sides. */
export const joined = (career: unknown, ...from: Progress[]): Progress => ({ ...(career !== undefined && { career }), ...records(...from) });

/**
 * What both sides should have. 'ask': two careers went different ways, and only the player knows which one to go on with.
 * 'newer': the one in the cloud is from a version of the game that this one cannot read, and must not be touched.
 */
export function merge(own: Progress, cloud: Progress, base: Base | null): Progress | 'ask' | 'newer' {
  const mine = restore(own.career), theirs = restore(cloud.career);
  if (cloud.career !== undefined && !theirs) return 'newer';
  const keep = joined(own.career, own, cloud), take = joined(cloud.career, own, cloud);
  const [here, there] = [sum(own.career), sum(cloud.career)];
  if (here === there) return keep;
  if (base) {
    // Nobody has played here since.
    if (here === base.career && !base.chosen) return take;
    // Nobody has played anywhere else since. A career that only got lost here, with the storage of the browser, or was begun
    // anew after that, does not go over the one in the cloud.
    if ((there === base.career || base.sent.includes(there)) && (base.chosen || (mine && mine.seed === theirs?.seed))) return keep;
  }
  if (blank(mine) && theirs) return take;
  return blank(theirs) ? keep : 'ask';
}
