import type { Track } from '../../../track/track';
import type { Range } from '../roadside';

/** Whether a lap distance lies in a range, or within `pad` metres of it. */
export function inRange(track: Track, s: number, r: Range, pad = 0): boolean {
  return track.wrap(s - r.from + pad) <= track.wrap(r.to - r.from) + 2 * pad;
}
