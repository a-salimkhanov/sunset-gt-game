import { makeFrame, type Track } from '../../../track/track';
import type { SunAt } from '../props';
import { adCell, board, type SignKit } from '../signs';
import { FOOTBRIDGE } from './layout';
import type { Terrain } from './terrain';

/** Two landmarks that carry adverts: the big board after the crest and the footbridge over the climb. */
export function buildLandmarks(track: Track, terrain: Terrain, sunAt: SunAt, { solid, adverts }: SignKit): void {
  const f = makeFrame();
  const yawOf = (): number => Math.atan2(f.tx, f.tz);

  // The big board outside the corner after the crest: visible from the top of the hill.
  {
    track.frameAt(2012, f);
    const lat = f.barrierLeft + 7;
    const x = f.x + f.lx * lat, z = f.z + f.lz * lat, y = Math.max(terrain.height(x, z), f.y) + 2.6;
    // Square to the straight that comes over the crest.
    const from = track.frameAt(1880, makeFrame());
    const rx = -from.lx * 7, rz = -from.lz * 7;
    board(adverts, x, y, z, rx, rz, 3.6, adCell(0), 1, sunAt(x, y + 2, z));
    solid.at(x, y, z, Math.atan2(from.tx, from.tz));
    for (const k of [-5.2, 0, 5.2]) solid.box(k, -6, 0.3, 0.3, 9.4, 0.3, '#5a524e');
  }

  // Footbridge with an advert across the road.
  {
    track.frameAt(FOOTBRIDGE, f);
    solid.at(f.x, f.y, f.z, yawOf());
    const l = f.barrierLeft + 1.7, r = f.barrierRight - 1.7, w = l - r, mid = (l + r) / 2, deck = 5.6;
    for (const x of [l, r]) {
      for (const z of [-0.9, 0.9]) solid.box(x, -1.5, z, 0.34, deck + 1.5, 0.34, '#7a4038');
      solid.beam([x, 0.4, -0.9], [x, deck - 0.6, 0.9], 0.12, '#7a4038').beam([x, 0.4, 0.9], [x, deck - 0.6, -0.9], 0.12, '#7a4038');
      // Stairs down to the bank.
      const o = Math.sign(x);
      solid.beam([x + o * 0.6, deck, 0], [x + o * 6.4, 0.3, 0], 1.3, '#8a5a4c');
    }
    solid.box(mid, deck, 0, w + 1.4, 0.32, 2.3, '#8d4a3e', '#6f6258');
    for (const z of [-1.1, 1.1]) {
      solid.box(mid, deck + 1.35, z, w + 1.4, 0.09, 0.07, '#8d4a3e');
      for (let x = r; x <= l + 0.01; x += w / 9) solid.box(x, deck + 0.3, z, 0.07, 1.1, 0.07, '#8d4a3e');
    }
    for (const dir of [1, -1]) {
      const sun = sunAt(f.x, f.y + 6, f.z);
      const bx = f.x + f.lx * mid - f.tx * dir * 1.2, bz = f.z + f.lz * mid - f.tz * dir * 1.2;
      for (const k of [-1, 0, 1]) board(adverts, bx - f.lx * k * dir * 4.6, f.y + deck + 0.25, bz - f.lz * k * dir * 4.6, -f.lx * dir * 2.28, -f.lz * dir * 2.28, 1.14, adCell(k === 0 ? 10 : 4 + k), 1, sun);
    }
  }
}
