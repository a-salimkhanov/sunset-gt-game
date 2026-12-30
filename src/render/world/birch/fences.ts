import { makeRng } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { noise2 } from '../pass/terrain';
import { tint, type Kit, type P3 } from './kit';
import type { Land } from './land';
import { BRIDGE, WATER_Y, barrierAt, type Barrier } from './layout';
import type { Shade } from './shade';

/** Metres of road per piece. */
const PITCH: Partial<Record<Barrier, number>> = { rails: 2.5, bales: 1.14, logs: 4.7, picket: 2, bridge: 2.5 };
const POLE = tint('#b9a88f'), GREY = tint('#a89e92'), OLD = [0.85, 0.8, 0.74] as const, PAINTS = [tint('#8fb0c4'), tint('#b9b09c'), tint('#7f9f74'), tint('#c9c2b4'), tint('#a8825c')];

/** Everything that closes the road, with its face where the physics has the barrier. */
export function buildFences(track: Track, land: Land, kit: Kit, shade: Shade): void {
  const rng = makeRng(601), f = makeFrame(), g = makeFrame();
  for (const side of [1, -1] as const) {
    for (let s = 0; s < track.length; ) {
      const kind = barrierAt(track, s, side), step = PITCH[kind];
      if (!step) {
        s += 1;
        continue;
      }
      track.frameAt(s, f);
      const face = side > 0 ? f.barrierLeft : -f.barrierRight;
      // The outside of a bend is longer than its middle line, and the pieces have a fixed length.
      const long = step / Math.max(0.35, 1 - f.curvature * side * face);
      const next = track.wrap(s + long);
      s += long;
      if (barrierAt(track, next, side) !== kind || s > track.length + 1) continue;
      track.frameAt(next, g);
      const over = side > 0 ? g.barrierLeft : -g.barrierRight;
      const deep = { rails: 0.1, bales: 0.29, logs: 0.24, picket: 0.05, bridge: 0.14, bank: 0 }[kind];
      const a = { x: f.x + f.lx * side * (face + deep), z: f.z + f.lz * side * (face + deep), y: land.verge(f, side * (face - 0.02)) };
      const b = { x: g.x + g.lx * side * (over + deep), z: g.z + g.lz * side * (over + deep), y: land.verge(g, side * (over - 0.02)) };
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz), rise = b.y - a.y;
      // Local: +Z to the next piece, the road on the side `-side` of X.
      kit.at(a.x, a.y, a.z, yaw, 0.8);
      const old = 0.72 + 0.4 * noise2(s / 9, side + 4, 63), wood = [POLE[0] * old, POLE[1] * old, POLE[2] * old] as const;
      if (kind === 'rails') {
        const wob = (): number => (rng() - 0.5) * 0.07;
        kit.log([wob(), -0.3, 0], [wob(), 1.14 + wob(), 0], 0.075, 0.066, 5, 'bark', wood, 'cut');
        for (const h of [0.36, 0.7, 1.02]) kit.log([-side * 0.07 + wob() * 0.4, h + wob(), -0.18], [-side * 0.07 + wob() * 0.4, h + rise + wob(), len + 0.18], 0.056, 0.046, 4, 'bark', wood);
      } else if (kind === 'bales') {
        const t = 0.8 + 0.35 * rng(), wrap = Math.floor(s / 9.2) % 3 === 0;
        for (const row of [0, 1]) {
          const j = (rng() - 0.5) * 0.06, z = len / 2 + row * len * 0.5, c = [t, t * 0.98, t * 0.94] as const;
          if (row && barrierAt(track, track.wrap(next + long), side) !== kind) continue;
          kit.box(j, row * 0.46 + (rise * z) / len - 0.02, z, 0.56, 0.47, len * 0.985, 'bale', 'baleEnd', 'bale', c, row ? 0.95 : 0.7);
          // Some carry a band of cloth, so that the corner is seen from far away.
          if (wrap && row) kit.quad(...faceOf(side, 0.29 + Math.abs(j), 0.5, 0.86, 0, len * 1.5), 'tape', [0.95, 0.95, 0.95], [0, 0, 0.5, 1]);
        }
      } else if (kind === 'logs') {
        const r = 0.215, pine = 0.7 + 0.4 * noise2(s / 14, 3, 64);
        [3, 2, 1].forEach((n, row) => {
          for (let k = 0; k < n; k++) {
            const x = side * (k * 2 * r + row * r), y = r + row * r * 1.72, d = (rng() - 0.5) * 0.3, q = r * (0.9 + 0.14 * rng());
            kit.log([x, y, 0.12 + d], [x, y + rise, len - 0.12 + d], q, q * 0.94, 7, 'bark', [1.15 * pine, 0.86 * pine, 0.62 * pine], 'cut', [1.05, 0.98, 0.9]);
          }
        });
        for (const z of [0.5, len - 0.5]) kit.log([side * 1.36, -0.2, z], [side * 1.36, 1.15, z], 0.05, 0.045, 4, 'bark', wood);
      } else if (kind === 'picket') {
        const paint = PAINTS[Math.floor(noise2(Math.floor(s / 21), side * 3 + 5, 65) * 4.99)];
        kit.quad([0, -0.05, 0], [0, -0.05 + rise, len], [0, 1.08 + rise, len], [0, 1.08, 0], 'picket', paint, [0, 0, 1, 1], 0.7);
        if (Math.floor(s / 2) % 2 === 0) kit.box(side * 0.06, -0.2, 0, 0.1, 1.24, 0.1, 'plain', 'plain', 'plain', wood);
      } else {
        kit.box(0, -0.25, 0, 0.17, 1.35, 0.17, 'planks', 'planks', 'plain', GREY);
        for (const [h, t] of [[1.0, 0.14], [0.62, 0.1], [0.16, 0.2]] as const) beam(kit, [-side * 0.05, h, 0], [-side * 0.05, h + rise, len], 0.1, t, GREY);
      }
    }
  }
  bridge(track, land, kit, shade);
}

/** Upright rectangle on the road side of a fence, as arguments of Kit.quad. */
const faceOf = (side: number, out: number, y0: number, y1: number, z0: number, z1: number): [P3, P3, P3, P3] =>
  side > 0 ? [[-out, y0, z0], [-out, y0, z1], [-out, y1, z1], [-out, y1, z0]] : [[out, y0, z1], [out, y0, z0], [out, y1, z0], [out, y1, z1]];

/** Sawn beam between two points along the road. */
function beam(kit: Kit, a: P3, b: P3, w: number, h: number, t: readonly [number, number, number]): void {
  const x0 = a[0] - w / 2, x1 = a[0] + w / 2;
  kit.quad([x1, a[1], b[2]], [x1, a[1], a[2]], [x1, a[1] + h, a[2]], [x1, a[1] + h, b[2]], 'plain', t);
  kit.quad([x0, a[1], a[2]], [x0, a[1], b[2]], [x0, b[1] + h, b[2]], [x0, a[1] + h, a[2]], 'plain', t);
  kit.quad([x0, a[1] + h, a[2]], [x0, b[1] + h, b[2]], [x1, b[1] + h, b[2]], [x1, a[1] + h, a[2]], 'plain', t);
}

/** Deck of planks on piles, with walls of logs where it meets the banks. */
function bridge(track: Track, land: Land, kit: Kit, shade: Shade): void {
  const f = makeFrame(), g = makeFrame(), prof = { h: 0, slope: 0, surface: 0 }, D = 1.6;
  for (let s = BRIDGE.from - 1.2; s < BRIDGE.to + 1.2; s += D) {
    track.frameAt(s, f);
    track.frameAt(s + D, g);
    const L = f.barrierLeft + 0.35, y = (h: typeof f, lat: number): number => {
      track.profile(h, lat, prof);
      return h.y + prof.h + 0.012;
    };
    // World points in a frame without turn, because the deck follows the bend.
    kit.at(0, 0, 0, 0);
    const P = (h: typeof f, lat: number, d = 0): P3 => [h.x + h.lx * lat, y(h, lat) - d, h.z + h.lz * lat], sun = shade.sunAt(f.x, f.z);
    const n = 4, k = 1.05 + 0.1 * sun;
    for (let i = 0; i < n; i++) {
      const a = L - (2 * L * i) / n, b = L - (2 * L * (i + 1)) / n;
      kit.quad(P(f, a), P(f, b), P(g, b), P(g, a), 'planks', [k, k * 0.98, k * 0.95], [0, 0, 1, 0.8]);
    }
    for (const e of [1, -1]) {
      const a = P(f, e * L), b = P(g, e * L), c = P(g, e * L, 0.6), d = P(f, e * L, 0.6);
      if (e > 0) kit.quad(d, c, b, a, 'planks', [0.8, 0.76, 0.72], [0, 0, 1, 0.4]);
      else kit.quad(c, d, a, b, 'planks', [0.8, 0.76, 0.72], [0, 0, 1, 0.4]);
    }
    // Two rows of piles in the water.
    if (Math.round((s - BRIDGE.from) / D) % 5 === 4) for (const lat of [-6, -3, 0, 3, 6]) {
      const [px, py, pz] = P(f, lat, 0.3);
      kit.at(px, 0, pz, 0).log([0, WATER_Y - 1.5, 0], [0, py, 0], 0.2, 0.18, 6, 'bark', [0.8, 0.72, 0.62]);
    }
  }
  for (const [s, dir] of [[BRIDGE.from - 0.4, 1], [BRIDGE.to + 0.4, -1]] as const) {
    track.frameAt(s, f);
    const yaw = Math.atan2(f.tx, f.tz), W = f.barrierLeft + 2.7, top = f.y - 0.28;
    kit.at(f.x, 0, f.z, yaw);
    if (dir > 0) kit.wall(-W, 0, W, 0, WATER_Y - 1.6, top, 'logs', 4, 3, OLD);
    else kit.wall(W, 0, -W, 0, WATER_Y - 1.6, top, 'logs', 4, 3, OLD);
    // Wings that run back into the bank, or one could look under the road.
    for (const e of [-W, W]) kit.wall(e, 0, e, -5 * dir, WATER_Y - 1.6, top, 'logs', 4, 3, OLD);
  }
  void land;
}
