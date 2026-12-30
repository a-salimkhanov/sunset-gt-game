import type { Track } from '../track/track';

/** Outline of the lap for the HUD map, the town map and the licence cards. World metres, north up. */
export interface TrackShape {
  /** SVG path of the whole lap. */
  d: string;
  x: number;
  z: number;
  w: number;
  h: number;
}

export function trackShape(track: Track, pad = 40): TrackShape {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, d = '';
  for (let i = 0; i < track.count; i += 4) {
    const x = track.px[i], z = track.pz[i];
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    d += `${i ? 'L' : 'M'}${x.toFixed(0)} ${z.toFixed(0)}`;
  }
  return { d: `${d}Z`, x: minX - pad, z: minZ - pad, w: maxX - minX + pad * 2, h: maxZ - minZ + pad * 2 };
}

/** Path of a stretch of the lap; it may wrap over the line. */
export function stretchPath(track: Track, from: number, length: number): string {
  let d = '';
  for (let s = 0; s <= length; s += 8) {
    const i = Math.round(track.wrap(from + s) / track.ds) % track.count;
    d += `${s ? 'L' : 'M'}${track.px[i].toFixed(0)} ${track.pz[i].toFixed(0)}`;
  }
  return d;
}

/** Point beside the road: `side` metres to the left of the centre line. */
export function beside(track: Track, s: number, side: number): [number, number] {
  const i = Math.round(track.wrap(s) / track.ds) % track.count;
  return [track.px[i] + track.tz[i] * side, track.pz[i] - track.tx[i] * side];
}
