import { makeRng, saturate } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { noise2 } from '../pass/terrain';
import { within } from '../roadside';
import type { Hulls } from './hulls';
import type { Land, Place } from './land';
import { FIELDS, MEADOWS, OAK, PADS, padAt, woodAt } from './layout';
import { BIN, type Shade } from './shade';

export type Kind = 'birch' | 'spruce' | 'maple' | 'willow' | 'bush' | 'oak';

export interface Tree {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  /** Height, m. */
  h: number;
  yaw: number;
  /** Colour of the leaves, linear. */
  leaf: readonly [number, number, number];
  /** 0..1 sun on the crown and on the foot. */
  sun: number;
  foot: number;
  /** Lap distance and metres behind the road mesh. */
  s: number;
  side: 1 | -1;
  d: number;
}

/** The shape of each kind as shares of its height: where the crown begins, how wide it is, how much light it stops, and the trunk. */
export const SHAPE: Record<Kind, { low: number; half: number; dense: number; trunk: number }> = {
  birch: { low: 0.3, half: 0.145, dense: 0.62, trunk: 0.0095 },
  spruce: { low: 0.06, half: 0.17, dense: 0.88, trunk: 0.011 },
  maple: { low: 0.24, half: 0.27, dense: 0.74, trunk: 0.013 },
  willow: { low: 0.12, half: 0.42, dense: 0.6, trunk: 0.02 },
  bush: { low: 0, half: 0.42, dense: 0.5, trunk: 0 },
  oak: { low: 0.2, half: 0.46, dense: 0.8, trunk: 0.036 },
};

/** Early autumn, linear RGB: pale gold, deep gold, lemon, still green, copper. */
const GOLD = [[0.95, 0.60, 0.075], [0.90, 0.48, 0.04], [0.98, 0.72, 0.13], [0.52, 0.52, 0.10], [0.80, 0.33, 0.03]] as const;
const RED = [[0.74, 0.13, 0.03], [0.86, 0.26, 0.03], [0.62, 0.07, 0.035], [0.90, 0.42, 0.04]] as const;
const SPRUCE = [[0.060, 0.105, 0.058], [0.075, 0.115, 0.05], [0.05, 0.095, 0.066]] as const;
const BUSH = [[0.55, 0.36, 0.06], [0.34, 0.30, 0.07], [0.60, 0.15, 0.03], [0.24, 0.26, 0.07], [0.70, 0.46, 0.07]] as const;

/**
 * Plants the wood from a fixed seed. Trees keep off the road, out of buildings and out of the
 * water, and the sun side of the wood is thinned until enough light reaches the road.
 */
export function plantWoods(track: Track, land: Land, shade: Shade, hulls: Hulls): Tree[] {
  const rng = makeRng(1107), trees: Tree[] = [], f = makeFrame();
  const at: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 }, wood = { near: 0, dense: 0, dark: 0, light: 0 };
  const pads = Object.values(PADS), open = [...FIELDS, ...MEADOWS];
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)];
  /** Bright and dark parts of the road take turns: that is what makes the light of a wood. */
  const want = (b: number): number => {
    const s = (b + 0.5) * BIN, light = Math.min(woodAt(track, s, 1, road).light, woodAt(track, s, -1, road).light);
    return saturate(light + (noise2(s / 10, 3.5, 51) - 0.5) * 1.5) * 0.97;
  };
  const road = { near: 0, dense: 0, dark: 0, light: 0 };
  const wants = Float32Array.from(shade.light, (_, b) => want(b));

  const plant = (kind: Kind, x: number, z: number, h: number, leaf: Tree['leaf'], free = false): boolean => {
    const { low, half, dense, trunk } = SHAPE[kind];
    if (land.shore(x, z) < (kind === 'willow' || kind === 'bush' ? 1.2 : 2.5)) return false;
    if (hulls.blocked(x, z, kind === 'bush' ? 0.8 : 1.6 + h * half * 0.45)) return false;
    if (kind !== 'bush' && !shade.welcome(x, z, h * low, h, h * half * 0.8, dense * 0.8, free ? () => 0 : (b) => wants[b])) return false;
    const y = land.height(x, z);
    shade.crown(x, z, h * low, h, h * half * (kind === 'bush' ? 0.8 : 1), dense, trees.length * 2.4);
    if (trunk) shade.pole(x, z, h * (low + 0.25), h * trunk);
    trees.push({ kind, x, y, z, h, yaw: rng() * 6.283, leaf, sun: 1, foot: 1, s: at.s, side: at.side, d: at.d });
    return true;
  };

  // The avenue: old birches in a row on both sides, out of step with each other.
  for (const side of [1, -1] as const)
    for (let s = 268; s < 742; s += 5.2 + rng() * 5.4) {
      if (rng() < 0.1) continue;
      track.frameAt(s, f);
      const lat = side * ((side > 0 ? f.barrierLeft : -f.barrierRight) + 1.5 + rng() * 1.3), x = f.x + f.lx * lat, z = f.z + f.lz * lat;
      land.nearest(x, z, at);
      plant('birch', x, z, 16 + rng() * 5, pick(GOLD.slice(0, 3)));
    }
  {
    const e = land.edgeAt(OAK.s, OAK.side) + OAK.back;
    track.frameAt(OAK.s, f);
    const x = f.x + f.lx * e * OAK.side, z = f.z + f.lz * e * OAK.side;
    land.nearest(x, z, at);
    plant('oak', x, z, 15, [0.62, 0.27, 0.05], true);
  }

  const { minX, maxX, minZ, maxZ } = land.bounds;
  // Close to the road every tree is seen, behind the first rows only their sum.
  for (const [step, from, to, keep] of [[5.4, -1.6, 15, 0.92], [8.2, 15, 56, 0.9], [13.5, 56, 190, 0.86], [27, 190, 400, 0.8]] as const)
    for (let gx = minX - 340; gx < maxX + 340; gx += step)
      for (let gz = minZ - 340; gz < maxZ + 340; gz += step) {
        const x = gx + rng() * step, z = gz + rng() * step, dice = rng(), species = rng();
        const rough = land.roughly(x, z);
        if (rough < from - 12 || rough > to + 28) continue;
        land.nearest(x, z, at);
        const { s, side, d } = at;
        if (d < from || d >= to) continue;
        // On the bank itself only low things grow, and big crowns stay off the road.
        if (d < -1) continue;
        woodAt(track, s, side, wood);
        const glade = noise2(x / 34, z / 34, 52), edge = saturate((d - wood.near + (glade - 0.5) * Math.min(14, wood.near * 0.5)) / 3);
        const p = keep * wood.dense * edge * (glade < 0.27 ? 0.25 : 1);
        if (padAt(track, pads, s, side, d, 5) > 0.05 || padAt(track, open, s, side, d, 5) > 0.05) continue;
        const wet = land.shore(x, z);
        if (wet < 16 && wet > 1 && step < 10) {
          if (dice < 0.16) plant(species < 0.6 ? 'willow' : 'bush', x, z, species < 0.6 ? 5 + rng() * 3 : 1.6 + rng() * 1.6, species < 0.5 ? [0.42, 0.44, 0.11] : pick(BUSH));
          continue;
        }
        if (dice > p) continue;
        // Kinds stand in groups, and so do the colours.
        const group = noise2(x / 60 + 9, z / 60, 53), tone = noise2(x / 38, z / 38 + 5, 54);
        if (species < wood.dark * (0.35 + 1.5 * group)) plant('spruce', x, z, (d < 15 ? 9 : 12) + rng() * 9, pick(SPRUCE));
        else if (species > 0.94 - 0.12 * within(track, s, { from: 2560, to: 3000 }, 60)) plant('maple', x, z, 8 + rng() * 5, pick(RED));
        else plant('birch', x, z, 13 + rng() * 7.5, tone + rng() * 0.3 > 1.02 ? GOLD[3] : tone > 0.6 ? pick([GOLD[1], GOLD[0], GOLD[4]]) : pick([GOLD[0], GOLD[2], GOLD[0], GOLD[1]]));
      }
  // Gardens of the village: apple trees, a few old birches, rowan and currant bushes between the houses.
  for (const [pad, share] of [[PADS.northRow, 0.34], [PADS.southRow, 0.34], [PADS.green, 0.16]] as const)
    for (let s = pad.from; s < pad.to; s += 5.5)
      for (let d = 1.4; d < pad.far; d += 5.5) {
        if (rng() > share) continue;
        const u = track.wrap(s + rng() * 5), e = land.edgeAt(u, pad.side) + d + rng() * 4;
        track.frameAt(u, f);
        const x = f.x + f.lx * e * pad.side, z = f.z + f.lz * e * pad.side, dice = rng();
        land.nearest(x, z, at);
        if (at.d < 1) continue;
        if (dice < 0.4) plant('maple', x, z, 3.4 + rng() * 1.8, pick([[0.46, 0.42, 0.10], [0.70, 0.36, 0.05], [0.36, 0.38, 0.10]]));
        else if (dice < 0.54 && d > 7) plant('birch', x, z, 12 + rng() * 5, pick(GOLD));
        else plant('bush', x, z, 1 + rng() * 1.5, pick(BUSH));
      }
  // Undergrowth along the fence and between the trunks.
  for (let gx = minX - 40; gx < maxX + 40; gx += 4.1)
    for (let gz = minZ - 40; gz < maxZ + 40; gz += 4.1) {
      const x = gx + rng() * 4.1, z = gz + rng() * 4.1, dice = rng();
      if (land.roughly(x, z) > 56) continue;
      land.nearest(x, z, at);
      if (at.d < -0.9 || at.d > 30) continue;
      if (padAt(track, pads, at.s, at.side, at.d, 5) > 0.05 || padAt(track, open, at.s, at.side, at.d, 5) > 0.05) continue;
      woodAt(track, at.s, at.side, wood);
      if (dice > 0.34 * (0.4 + wood.dense) * (noise2(x / 13, z / 13, 55) > 0.45 ? 1 : 0.3) * (at.d > wood.near - 5 ? 1 : 0.25)) continue;
      plant('bush', x, z, 0.9 + rng() ** 2 * 2.4, pick(BUSH));
    }
  light(trees, shade);
  return trees;
}

/** How much sun each crown gets: whatever stands between it and the sun takes some away. */
function light(trees: Tree[], shade: Shade): void {
  const C = 12, cells = new Map<number, Tree[]>(), key = (x: number, z: number): number => Math.floor(x / C) * 4096 + Math.floor(z / C);
  for (const t of trees) {
    const k = key(t.x, t.z), list = cells.get(k);
    if (list) list.push(t);
    else cells.set(k, [t]);
  }
  const sx = -shade.dx, sz = -shade.dz;
  for (const t of trees) {
    let clear = 1;
    const own = SHAPE[t.kind].half * t.h, aim = t.h * 0.68, seen = new Set<number>();
    for (let r = C / 2; r < 58; r += C)
      for (const w of [-C / 2, C / 2]) {
        const k = key(t.x + sx * r - sz * w, t.z + sz * r + sx * w);
        if (seen.has(k)) continue;
        seen.add(k);
        for (const o of cells.get(k) ?? []) {
          if (o === t || o.kind === 'bush') continue;
          const dx = o.x - t.x, dz = o.z - t.z, along = dx * sx + dz * sz, off = Math.abs(dx * sz - dz * sx), shape = SHAPE[o.kind];
          if (along < 1) continue;
          const up = t.y + aim + along / shade.reach - o.y;
          if (up > o.h || up < o.h * shape.low) continue;
          const hide = saturate(1 - off / (o.h * shape.half + own * 0.6)) * saturate((o.h - up) / (0.3 * o.h));
          clear *= 1 - shape.dense * 0.85 * hide;
        }
      }
    t.sun = clear;
    t.foot = shade.sunAt(t.x, t.z, 0.6);
  }
}
