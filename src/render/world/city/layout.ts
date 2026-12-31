import type { Track } from '../../../track/track';
import type { RGB } from '../materials';
import { type Range, type Roadside, type Stretch } from '../roadside';

/**
 * What stands where in Neon Bay. Distances are metres of lap distance; `side` is +1 left, -1 right.
 *
 *   3500..170   avenue: grandstand, shop windows, neon gantry, golden lamps in pairs
 *   172..470    night market: lanterns over a narrow street that falls towards the bay
 *   470..1400   embankment: hotels and palms on the left, water on the right, big wheel, liner
 *   1406..1520  harbour hairpin, the place for late braking
 *   1520..1760  between containers under gantry cranes and white floodlights
 *   1760..2500  cable-stayed bridge with a line of cyan light
 *   2545..2695  tunnel under the grand hotel, then a hard right
 *   2800..3400  old town on its hill: warm lanterns on low houses
 */
export const AVENUE: Range = { from: 3500, to: 172 };
export const MARKET: Range = { from: 196, to: 474 };
export const BAY: Range = { from: 474, to: 1396 };
export const PORT: Range = { from: 1396, to: 1756 };
/** The road stands on a structure of its own here, with streets or water far below. */
export const BRIDGE: Range = { from: 1756, to: 2500 };
export const TUNNEL: Range = { from: 2545, to: 2695 };
export const OLD_TOWN: Range = { from: 2790, to: 3500 };

/** Level of the sea, and of the land wherever the road is not what decides. */
export const SEA_Y = 0;
export const LOW_GROUND = 3.6;

export const inside = (track: Track, s: number, z: Range, margin = 0): boolean => track.wrap(s - z.from + margin) <= track.wrap(z.to - z.from) + 2 * margin;

/** Width of the pavement behind the barrier strip, m. */
export function pavementAt(track: Track, s: number, side: 1 | -1): number {
  if (inside(track, s, BRIDGE) || inside(track, s, TUNNEL, 8)) return 0;
  if (side < 0 && inside(track, s, { from: 560, to: 1392 })) return QUAY;
  return 11;
}
/** Promenade between the embankment and the water. */
export const QUAY = 5;

type P2 = readonly [number, number];
/** The harbour side of the land, east of the hairpin and north of it, and the basin under the bridge. World coordinates x, z. */
const HARBOUR: P2[] = [
  [1012, 150], [1012, -150], [880, -178], [790, -232], [745, -292], [690, -330], [618, -292], [606, -222], [238, -222], [232, -330], [214, -440], [176, -560], [120, -760], [90, -2600], [4200, -2600], [4200, 150],
];

/** Points of the southern shore, west to east. The middle part follows the embankment. */
export function southShore(track: Track): P2[] {
  const p = { x: 0, y: 0, z: 0 };
  const out: P2[] = [[-4200, 330], [-900, 300], [-300, 262], [0, 226], [84, 196]];
  for (let s = 590; s <= 1392; s += 24) {
    const f = track.frameAt(s, frame);
    track.point(s, f.barrierRight - 2.2 - QUAY, p);
    out.push([p.x, p.z]);
  }
  out.push([950, 78], [1012, 40], [1012, 150]);
  return out;
}
const frame = { s: 0, x: 0, y: 0, z: 0, tx: 0, tz: 1, lx: 1, lz: 0, curvature: 0, grade: 0, bank: 0, half: 5, barrierLeft: 8, barrierRight: -8, kerbLeft: 0, kerbRight: 0, pavedLeft: 0, pavedRight: 0, tunnel: 0, gravel: 0, planks: 0 };

/** Is a point inside? The corners lie in a row of numbers: the whole map asks this for every house and every cell of land. */
const area = (poly: readonly P2[]): ((x: number, z: number) => boolean) => {
  const n = poly.length, p = Float64Array.from(poly.flat()), zs = poly.map((q) => q[1]), xs = poly.map((q) => q[0]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return (x, z) => {
    if (x < x0 || x > x1 || z < z0 || z > z1) return false;
    let odd = false, bx = p[2 * n - 2], bz = p[2 * n - 1];
    for (let i = 0; i < n; i++) {
      const ax = p[2 * i], az = p[2 * i + 1];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
      bx = ax;
      bz = az;
    }
    return odd;
  };
};

export interface Coast {
  sea(x: number, z: number): boolean;
  /** Lines of quay walls, land on the left when walking along. */
  quays: P2[][];
}

export function coastOf(track: Track): Coast {
  const south = southShore(track), bay = area([...south, [4200, 150], [4200, 4200], [-4200, 4200]]), harbour = area(HARBOUR);
  return {
    sea: (x, z) => bay(x, z) || harbour(x, z),
    quays: [south, HARBOUR.slice(1, 14)],
  };
}

const TYRES: Stretch[] = [
  { from: 205, to: 290, side: 1 },
  { from: 508, to: 600, side: -1 },
  { from: 1428, to: 1522, side: -1 },
  { from: 1578, to: 1626, side: 1 },
  { from: 2822, to: 2890, side: 1 },
  { from: 2935, to: 3010, side: -1 },
  { from: 3052, to: 3116, side: -1 },
  { from: 3418, to: 3520, side: -1 },
];

const SIGNS: Roadside['signs'] = [
  { s: 60, side: 1, sign: '150' }, { s: 110, side: 1, sign: '100' }, { s: 160, side: 1, sign: '50' },
  { s: 128, side: -1, sign: 'right' },
  { s: 420, side: 1, sign: 'left' },
  { s: 1262, side: 1, sign: '150' }, { s: 1312, side: 1, sign: '100' }, { s: 1362, side: 1, sign: '50' },
  { s: 1284, side: -1, sign: 'hairpin' },
  { s: 1545, side: -1, sign: 'bends' },
  { s: 1990, side: -1, sign: 'crest' },
  { s: 2470, side: -1, sign: 'tunnel' },
  { s: 2706, side: 1, sign: '100' }, { s: 2756, side: 1, sign: '50' },
  { s: 2712, side: -1, sign: 'right' },
  { s: 2886, side: -1, sign: 'left' },
  { s: 3128, side: -1, sign: 'bends' },
  { s: 3372, side: -1, sign: 'left' },
];

const ADVERTS: Roadside['adverts'] = [
  { s: 3560, side: -1, count: 3 },
  { s: 244, side: 1, count: 6 },
  { s: 552, side: -1, count: 5 },
  { s: 700, side: 1, count: 3 },
  { s: 1130, side: 1, count: 3 },
  { s: 1474, side: -1, count: 7 },
  { s: 2856, side: 1, count: 5 },
  { s: 3470, side: -1, count: 6 },
];

const MARSHALS: Roadside['marshals'] = [
  { s: 178, side: 1 }, { s: 486, side: 1 }, { s: 940, side: 1 }, { s: 1398, side: 1 }, { s: 1640, side: -1 }, { s: 2505, side: 1 }, { s: 2792, side: -1 }, { s: 3130, side: 1 }, { s: 3404, side: 1 },
];

/** What is painted on a low wall: runs of adverts, a stripe, waves cast into it, or nothing. */
export type WallStyle = 'adverts' | 'stripe' | 'waves' | 'bare';
/** Low walls stand wherever houses or water are close; there is steel where there is room behind. Built by `parapet.ts`. */
export const WALLS: readonly (Stretch & { style: WallStyle })[] = [
  { from: 3490, to: 182, side: 1, style: 'adverts' },
  { from: 3490, to: 182, side: -1, style: 'adverts' },
  { from: 474, to: 1396, side: -1, style: 'waves' },
  { from: 1396, to: 1736, side: -1, style: 'bare' },
  { from: 1736, to: 2520, side: 1, style: 'stripe' },
  { from: 1736, to: 2520, side: -1, style: 'stripe' },
  { from: 2520, to: TUNNEL.from, side: 1, style: 'bare' },
  { from: 2520, to: TUNNEL.from, side: -1, style: 'bare' },
  { from: TUNNEL.to, to: 2830, side: 1, style: 'bare' },
  { from: TUNNEL.to, to: 2830, side: -1, style: 'bare' },
];

export const ROADSIDE: Roadside = {
  fence: (track, s, side) => (WALLS.some((w) => w.side === side && inside(track, s, w)) ? 'none' : 'rail'),
  tyres: TYRES,
  signs: SIGNS,
  adverts: ADVERTS,
  marshals: MARSHALS,
  // It rained an hour ago: the whole lap shines, most of all by the water.
  damp: [{ from: 474, to: 1396, amount: 0.62 }, { from: 3640, to: 60, amount: 0.6 }, { from: 2400, to: 2800, amount: 0.42 }],
  dampBase: 0.5,
  centreLine: [{ from: 300, to: 470 }, { from: 1830, to: 2480 }, { from: 3120, to: 3390 }],
  teeth: [{ from: 1322, to: 1404 }],
  ownTunnels: true,
};

/** A line of light along the top of a barrier. */
export const LINES: (Stretch & { colour: RGB })[] = [
  { from: 1762, to: 2530, side: 1, colour: [0.05, 0.85, 1.0] },
  { from: 1762, to: 2530, side: -1, colour: [0.05, 0.85, 1.0] },
  { from: 604, to: 1386, side: -1, colour: [1.0, 0.24, 0.5] },
  { from: 3540, to: 150, side: 1, colour: [1.0, 0.62, 0.22] },
  { from: 3540, to: 150, side: -1, colour: [1.0, 0.62, 0.22] },
  { from: 2712, to: 2812, side: 1, colour: [1.0, 0.16, 0.1] },
];
