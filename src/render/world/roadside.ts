import type { Track } from '../../track/track';

/** A part of the lap, metres of lap distance; `to` below `from` wraps over the line. */
export interface Range {
  from: number;
  to: number;
}

/** A part of the lap on one side of the road: +1 left, -1 right. */
export interface Stretch extends Range {
  side: 1 | -1;
}

/** What closes the road at a place. `none`: the world of the track builds something of its own there. */
export type Fence = 'rail' | 'wall' | 'none';

/**
 * What stands along a lap and what is painted on it. Every track has a plan of its own; road,
 * barriers, signs and paint are built from it by the same code for all of them.
 */
export interface Roadside {
  fence(track: Track, s: number, side: 1 | -1): Fence;
  /** Stacks of tyres in front of the fence, on the outside of the corners people run wide in. */
  tyres: readonly Stretch[];
  /** Warning signs. `sign` is a cell of the sign atlas. */
  signs: readonly { s: number; side: 1 | -1; sign: string }[];
  /** Advert boards behind the fence: centre and length in boards. */
  adverts: readonly { s: number; side: 1 | -1; count: number }[];
  marshals: readonly { s: number; side: 1 | -1 }[];
  /** Damp or polished road: how much of it mirrors what stands above, 0..1. Looks only; the grip is the same. */
  damp: readonly (Range & { amount: number })[];
  dampBase: number;
  /** Broken centre line of a public road. */
  centreLine: readonly Range[];
  /** Painted triangles at both edges that grow and close in before a corner that comes late into view. */
  teeth: readonly Range[];
  /** The world builds its tunnels itself. */
  ownTunnels?: boolean;
}

/** 0..1 share of a stretch at lap distance s, with soft ends. */
export function within(track: Track, s: number, z: Range, soft = 25): number {
  const len = track.wrap(z.to - z.from);
  const d = track.wrap(s - z.from);
  if (d <= len) return 1;
  const out = Math.min(d - len, track.length - d);
  return Math.max(0, 1 - out / soft);
}
