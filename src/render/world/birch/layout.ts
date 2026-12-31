import type { Track } from '../../../track/track';
import { within, type Range, type Roadside, type Stretch } from '../roadside';

/**
 * What stands where in Birch Hollow. Every part of the lap has a face of its own. Distances are
 * metres of lap distance; `side` is +1 left, -1 right.
 *
 *   3560..110   meadow: timber arch, service park on the right, spectators on the left, the sun ahead
 *   110..262    first corner: straw bales, people on the bank
 *   262..735    birch avenue: white trunks at the road and their shadows across it, the first jump at 600
 *   735..905    right-hander on the rim of the hollow, the pond shows below on the left
 *   905..1235   esses in the mist, rail fence, willows, reeds
 *   1255..1278  timber bridge over the brook
 *   1300..1580  dark spruces on the climb, stacks of logs
 *   1586..1704  hairpin at the sawmill
 *   1840..2200  stubble field with ricks and a lone oak, the second jump at 2095
 *   2200..2550  village on tarmac: log houses, smoke, a chapel on the green
 *   2560..3090  birch and maple on the way down, leaves on the road
 *   3090..3420  forest edge on the right, wide misty meadow on the left, watchtower
 *   3421..3557  last corner: bales, tents, people
 */
export const WATER_Y = 2.2;

/** The part of the road that is a deck of planks, `planks` of the track. The middle of the brook is under it. */
export const BRIDGE: Range = { from: 1254, to: 1279 };

export const POND = { x: 566, z: -778, rx: 62, rz: 34, yaw: 0.35 };

/** The brook leaves the pond, passes under the bridge and goes away to the east. World coordinates and half width. */
export const BROOK: readonly { x: number; z: number; w: number }[] = [
  { x: 596, z: -752, w: 13 }, { x: 628, z: -716, w: 9 }, { x: 652, z: -678, w: 7 }, { x: 661, z: -645, w: 6.6 }, { x: 672, z: -606, w: 7.5 }, { x: 700, z: -560, w: 8 },
  { x: 752, z: -520, w: 8 }, { x: 812, z: -500, w: 8.5 }, { x: 880, z: -512, w: 9 }, { x: 960, z: -500, w: 10 }, { x: 1060, z: -460, w: 11 }, { x: 1240, z: -430, w: 13 },
];

/** What closes the road. The physics has its barrier at the face of it. */
export type Barrier = 'bank' | 'rails' | 'bales' | 'logs' | 'bridge' | 'picket';

/** Later entries win. Everything else is an earth bank. */
export const BARRIERS: readonly (Stretch & { kind: Barrier })[] = [
  { from: 3560, to: 118, side: 1, kind: 'rails' },
  { from: 3560, to: 106, side: -1, kind: 'rails' },
  { from: 106, to: 232, side: -1, kind: 'bales' },
  { from: 760, to: 850, side: 1, kind: 'bales' },
  { from: 905, to: 1249, side: 1, kind: 'rails' },
  { from: 948, to: 1249, side: -1, kind: 'rails' },
  { from: 978, to: 1036, side: -1, kind: 'bales' },
  { from: 1104, to: 1172, side: 1, kind: 'bales' },
  { from: 1249, to: 1284, side: 1, kind: 'bridge' },
  { from: 1249, to: 1284, side: -1, kind: 'bridge' },
  { from: 1284, to: 1330, side: 1, kind: 'rails' },
  { from: 1284, to: 1330, side: -1, kind: 'rails' },
  { from: 1480, to: 1592, side: -1, kind: 'logs' },
  { from: 1592, to: 1712, side: -1, kind: 'bales' },
  { from: 1640, to: 1700, side: 1, kind: 'logs' },
  { from: 1740, to: 2196, side: 1, kind: 'rails' },
  { from: 1790, to: 2196, side: -1, kind: 'rails' },
  { from: 1740, to: 1816, side: 1, kind: 'bales' },
  { from: 2196, to: 2552, side: 1, kind: 'picket' },
  { from: 2196, to: 2552, side: -1, kind: 'picket' },
  { from: 2300, to: 2362, side: 1, kind: 'bales' },
  { from: 2396, to: 2520, side: -1, kind: 'bales' },
  { from: 2700, to: 2790, side: -1, kind: 'bales' },
  { from: 3000, to: 3074, side: -1, kind: 'logs' },
  { from: 3090, to: 3428, side: 1, kind: 'rails' },
  { from: 3440, to: 3556, side: -1, kind: 'bales' },
  { from: 3428, to: 3560, side: 1, kind: 'rails' },
];

/** For every metre of the lap: which entry above holds on the left and on the right. */
const closed = new WeakMap<Track, Barrier[][]>();
export function barrierAt(track: Track, s: number, side: number): Barrier {
  let t = closed.get(track);
  if (!t) closed.set(track, (t = [1, -1].map((e) => Array.from({ length: Math.ceil(track.length) + 1 }, (_, i) => findBarrier(track, i + 0.5, e)))));
  return t[side > 0 ? 0 : 1][Math.floor(track.wrap(s))];
}

function findBarrier(track: Track, s: number, side: number): Barrier {
  for (let i = BARRIERS.length - 1; i >= 0; i--) {
    const b = BARRIERS[i];
    if (b.side === side && track.wrap(s - b.from) < track.wrap(b.to - b.from)) return b.kind;
  }
  return 'bank';
}

/** How the wood beside the road looks. `near`: metres behind the fence where it begins. */
export interface Wood extends Stretch {
  near: number;
  /** Share of the usual number of trees. */
  dense: number;
  /** Share of spruces. */
  dark: number;
  /** Share of sun that must reach the road, on average. */
  light: number;
}

const wood = (side: 1 | -1, from: number, to: number, near: number, dense = 1, dark = 0.07, light = 0.62): Wood => ({ side, from, to, near, dense, dark, light });

/** All the way round on both sides, end to end. */
export const WOODS: readonly Wood[] = [
  // Right-hand side.
  wood(-1, 3560, 110, 52, 0.9, 0.12, 0.92), wood(-1, 110, 262, 15, 0.9, 0.1, 0.8), wood(-1, 262, 735, 0.9, 1, 0.02, 0.6), wood(-1, 735, 905, 1.6, 0.8, 0.12, 0.72),
  wood(-1, 905, 1235, 2.4, 0.42, 0.06, 0.8), wood(-1, 1235, 1300, 9, 0.5, 0.1, 0.9), wood(-1, 1300, 1560, 1.4, 1.15, 0.72, 0.5), wood(-1, 1560, 1720, 46, 0.8, 0.5, 0.85),
  wood(-1, 1720, 1840, 16, 0.6, 0.2, 0.85), wood(-1, 1840, 2200, 118, 0.7, 0.1, 1), wood(-1, 2200, 2560, 46, 0.6, 0.15, 0.95), wood(-1, 2560, 3090, 1, 1, 0.05, 0.6),
  wood(-1, 3090, 3420, 1.2, 1, 0.08, 0.95), wood(-1, 3420, 3560, 17, 0.7, 0.12, 0.92),
  // Left-hand side.
  wood(1, 3560, 110, 40, 0.75, 0.1, 0.92), wood(1, 110, 262, 4, 0.6, 0.05, 0.8), wood(1, 262, 735, 0.9, 1, 0.02, 0.6), wood(1, 735, 905, 5, 0.5, 0.08, 0.72),
  wood(1, 905, 1235, 3.4, 0.3, 0.02, 0.8), wood(1, 1235, 1300, 9, 0.4, 0.05, 0.9), wood(1, 1300, 1560, 1.4, 1, 0.6, 0.5), wood(1, 1560, 1720, 7, 0.35, 0.3, 0.85),
  wood(1, 1720, 1840, 8, 0.5, 0.15, 0.85), wood(1, 1840, 2200, 62, 0.6, 0.1, 1), wood(1, 2200, 2560, 34, 0.6, 0.1, 0.95), wood(1, 2560, 3090, 1, 1, 0.05, 0.6),
  wood(1, 3090, 3420, 58, 0.7, 0.08, 0.95), wood(1, 3420, 3560, 20, 0.5, 0.05, 0.92),
];

export interface WoodHere {
  near: number;
  dense: number;
  dark: number;
  light: number;
}

/** Metres between the entries of the table below. */
const STEP = 4;
const tables = new WeakMap<Track, Float32Array>();

/** The stretches above, softly blended from one to the next, for every few metres of the lap and both sides. */
function woodTable(track: Track): Float32Array {
  const n = Math.ceil(track.length / STEP) + 1, out = new Float32Array(n * 8);
  for (let i = 0; i < n; i++)
    for (const side of [1, -1]) {
      const o = i * 8 + (side > 0 ? 0 : 4);
      let w = 0;
      for (const z of WOODS) {
        if (z.side !== side) continue;
        const k = within(track, i * STEP, z, 24) ** 2;
        w += k;
        [z.near, z.dense, z.dark, z.light].forEach((v, c) => (out[o + c] += k * v));
      }
      for (let c = 0; c < 4; c++) out[o + c] /= w;
    }
  return out;
}

export function woodAt(track: Track, s: number, side: number, out: WoodHere = { near: 0, dense: 0, dark: 0, light: 0 }): WoodHere {
  let t = tables.get(track);
  if (!t) tables.set(track, (t = woodTable(track)));
  const o = Math.round(track.wrap(s) / STEP) * 8 + (side > 0 ? 0 : 4);
  out.near = t[o];
  out.dense = t[o + 1];
  out.dark = t[o + 2];
  out.light = t[o + 3];
  return out;
}

/** Levelled ground for buildings, tents and people: `near`..`far` metres behind the verge. Free of trees. */
export interface Pad extends Stretch {
  near: number;
  far: number;
}
export const PADS: Record<'service' | 'meadow' | 'yard' | 'northRow' | 'southRow' | 'green' | 'camp', Pad> = {
  service: { from: 3600, to: 96, side: -1, near: 0, far: 44 },
  meadow: { from: 3640, to: 90, side: 1, near: 0, far: 26 },
  yard: { from: 1590, to: 1706, side: -1, near: 0, far: 44 },
  northRow: { from: 2206, to: 2560, side: -1, near: 0, far: 38 },
  southRow: { from: 2200, to: 2380, side: 1, near: 0, far: 30 },
  green: { from: 2376, to: 2556, side: 1, near: 0, far: 40 },
  camp: { from: 3436, to: 3566, side: -1, near: 0, far: 16 },
};

/** Fields without trees or bushes, where the stubble shows. */
export const FIELDS: readonly Pad[] = [
  { from: 1850, to: 2196, side: -1, near: 0, far: 114 },
  { from: 1850, to: 2190, side: 1, near: 0, far: 60 },
];
/** Mown meadows with mist on them. */
export const MEADOWS: readonly Pad[] = [
  { from: 3560, to: 110, side: 1, near: 0, far: 40 },
  { from: 3560, to: 110, side: -1, near: 0, far: 50 },
  { from: 3090, to: 3440, side: 1, near: 0, far: 56 },
];

/** Low spots where the road holds water. */
export const DAMP: Roadside['damp'] = [
  { from: 975, to: 1230, amount: 0.62 },
  { from: 1290, to: 1330, amount: 0.5 },
  { from: 540, to: 566, amount: 0.5 },
  { from: 650, to: 740, amount: 0.34 },
  { from: 2840, to: 3010, amount: 0.46 },
  { from: 3180, to: 3240, amount: 0.4 },
  { from: 3480, to: 3560, amount: 0.34 },
];
/** 0..1 how wet the road is here: how dark the ground is painted, and whether wheels splash or raise dust. */
export const dampAt = (track: Track, s: number): number => DAMP.reduce((v, d) => Math.max(v, d.amount * within(track, s, d, 30)), 0);

const SIGNS: Roadside['signs'] = [
  { s: 70, side: 1, sign: 'left' },
  { s: 486, side: -1, sign: 'crest' },
  { s: 668, side: 1, sign: 'right' },
  { s: 900, side: -1, sign: 'bends' },
  { s: 1180, side: -1, sign: 'left' },
  { s: 1500, side: 1, sign: 'hairpin' },
  { s: 1700, side: 1, sign: 'right' },
  { s: 1985, side: -1, sign: 'crest' },
  { s: 2230, side: 1, sign: 'bends' },
  { s: 2552, side: 1, sign: 'right' },
  { s: 2640, side: -1, sign: 'left' },
  { s: 2826, side: 1, sign: 'right' },
  { s: 2950, side: -1, sign: 'left' },
  { s: 3368, side: 1, sign: 'left' },
];

export const ROADSIDE: Roadside = {
  // Everything that closes the road here is made of earth, wood and straw: see fences.ts.
  fence: () => 'none',
  tyres: [],
  signs: SIGNS,
  adverts: [],
  marshals: [
    { s: 128, side: 1 }, { s: 566, side: 1 }, { s: 742, side: -1 }, { s: 952, side: 1 }, { s: 1240, side: -1 }, { s: 1580, side: 1 }, { s: 1836, side: -1 },
    { s: 2076, side: 1 }, { s: 2288, side: -1 }, { s: 2590, side: 1 }, { s: 2850, side: -1 }, { s: 3420, side: 1 },
  ],
  damp: DAMP,
  dampBase: 0,
  centreLine: [],
  teeth: [],
};

/** People: along the tape behind the fence. `rows` deep, `back` metres behind the barrier. */
export const CROWDS: readonly (Stretch & { back: number; rows: number; share: number })[] = [
  { from: 3700, to: 60, side: 1, back: 2.4, rows: 3, share: 0.62 },
  { from: 3790, to: 70, side: -1, back: 2.6, rows: 2, share: 0.4 },
  { from: 128, to: 226, side: -1, back: 3.4, rows: 4, share: 0.6 },
  { from: 612, to: 690, side: -1, back: 3, rows: 2, share: 0.55 },
  { from: 760, to: 846, side: 1, back: 3.4, rows: 3, share: 0.5 },
  { from: 1606, to: 1700, side: -1, back: 3.2, rows: 3, share: 0.62 },
  { from: 2096, to: 2160, side: 1, back: 2.8, rows: 3, share: 0.6 },
  { from: 2098, to: 2150, side: -1, back: 2.8, rows: 2, share: 0.5 },
  { from: 2412, to: 2500, side: -1, back: 2.6, rows: 2, share: 0.5 },
  { from: 3450, to: 3550, side: -1, back: 3.2, rows: 4, share: 0.62 },
];

/** Rides in the air above the mist: world coordinates. */
export const OAK = { s: 1962, side: 1 as const, back: 11 };
export const TOWER = { s: 3292, side: 1 as const, back: 21 };

/** 0..1 how much a point `d` metres behind the verge belongs to one of these places. */
export function padAt(track: Track, pads: readonly Pad[], s: number, side: number, d: number, soft = 14): number {
  let v = 0;
  for (const p of pads) if (p.side === side && d < p.far + soft) v = Math.max(v, within(track, s, p, soft) * Math.min(1, Math.max(0, (p.far + soft - d) / soft)));
  return v;
}
