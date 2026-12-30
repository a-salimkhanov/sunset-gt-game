import { makeRng } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { noise2 } from '../pass/terrain';
import type { Tuft } from './forest';
import type { Hulls } from './hulls';
import type { Land, Place } from './land';
import { FIELDS, PADS, padAt } from './layout';
import type { Shade } from './shade';

const GRASS = [[0.40, 0.31, 0.10], [0.27, 0.27, 0.075], [0.50, 0.38, 0.15], [0.20, 0.23, 0.065]] as const;

/** Long grass beside the road, thick where nobody walks, and reeds at the water. */
export function growTufts(track: Track, land: Land, shade: Shade, hulls: Hulls): Tuft[] {
  const rng = makeRng(77), out: Tuft[] = [], f = makeFrame(), at: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 }, pads = Object.values(PADS);
  const add = (x: number, z: number, y: number, h: number, reed: boolean, tint: Tuft['tint']): void => {
    out.push({ x, y: y - 0.03, z, h, reed, tint, sun: shade.sunAt(x, z, 0.3) });
  };
  for (const side of [1, -1] as const)
    for (let s = 0; s < track.length; s += 0.62) {
      track.frameAt(s, f);
      if (land.span(s) > 0) continue;
      const wall = side > 0 ? f.barrierLeft : -f.barrierRight, room = wall - f.half;
      // Most of it stands at the foot of the fence and on the bank, a little of it at the edge of the gravel.
      const u = rng(), a = f.half + room * 0.42 + (room * 0.58 + 5.2) * u, d = a - wall - 2.6, x = f.x + f.lx * a * side, z = f.z + f.lz * a * side;
      if (noise2(x / 6, z / 6, 61) < 0.36 + (a < wall ? 0.16 : 0)) continue;
      if (d > 0) {
        land.nearest(x, z, at);
        if (at.d < d - 1 || padAt(track, pads, at.s, at.side, at.d, 3) > 0.4 || padAt(track, FIELDS, at.s, at.side, at.d, 3) > 0.2) continue;
      } else if (padAt(track, pads, s, side, 0, 3) > 0.4 && a > wall - 0.5) continue;
      if (land.shore(x, z) < 1 || hulls.blocked(x, z, 0.3)) continue;
      const y = d > 0 ? land.height(x, z) : land.verge(f, a * side);
      add(x, z, y, (a < wall ? 0.22 : 0.36) + 0.34 * rng() * rng(), false, GRASS[Math.floor(rng() * GRASS.length)]);
    }
  // Reeds: a belt of them around the pond and along the brook.
  for (let x = 480; x < 860; x += 1.7)
    for (let z = -850; z < -470; z += 1.7) {
      const px = x + rng() * 1.7, pz = z + rng() * 1.7, w = land.shore(px, pz);
      if (w < -2.4 || w > 1.2 || noise2(px / 8, pz / 8, 62) < 0.46) continue;
      land.nearest(px, pz, at);
      if (at.d < 1.5) continue;
      add(px, pz, Math.max(1.7, land.height(px, pz)), 1.3 + 0.9 * rng(), true, [0.52, 0.38, 0.15]);
    }
  return out;
}
