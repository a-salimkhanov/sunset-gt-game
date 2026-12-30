import type { RGB } from '../materials';
import type { Range } from '../roadside';
import type { Look } from './fabric';
import { LINES, inside } from './layout';
import type { Site } from './site';

/** Every part of the lap has light of its own colour: that is how a driver knows where he is. */
export const GOLD: RGB = [1.0, 0.63, 0.30], PEARL: RGB = [0.80, 0.88, 1.0], CREAM: RGB = [1.0, 0.80, 0.56], PAPER: RGB = [1.0, 0.30, 0.17], SODIUM: RGB = [1.0, 0.47, 0.13], FLOOD: RGB = [0.82, 1.0, 0.93], ICE: RGB = [0.50, 0.84, 1.0], AMBER: RGB = [1.0, 0.55, 0.22];

export type PoleKind = 'arm' | 'globe' | 'mast' | 'lantern' | 'string';
export interface Pole {
  kind: PoleKind;
  s: number;
  side: 1 | -1;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Direction towards the road. */
  inX: number;
  inZ: number;
  height: number;
  arm: number;
  colour: RGB;
}

/** Lamps of a kind along a part of the lap. */
interface Row {
  zone: Range;
  kind: PoleKind;
  sides: readonly (1 | -1)[];
  step: number;
  height: number;
  arm: number;
  /** Behind the barrier, m. */
  back: number;
  colour: RGB;
  power: number;
  /** Left and right take turns instead of standing opposite each other. */
  weave?: boolean;
}

const ROWS: readonly Row[] = [
  { zone: { from: 3512, to: 186 }, kind: 'arm', sides: [1, -1], step: 31, height: 9.2, arm: 3.2, back: 1.0, colour: GOLD, power: 105 },
  { zone: { from: 214, to: 462 }, kind: 'string', sides: [1], step: 15.5, height: 6.3, arm: 0, back: 0.9, colour: PAPER, power: 15 },
  { zone: { from: 484, to: 1396 }, kind: 'arm', sides: [1], step: 34, height: 9.6, arm: 3.4, back: 0.9, colour: CREAM, power: 118 },
  { zone: { from: 610, to: 1380 }, kind: 'globe', sides: [-1], step: 17, height: 3.9, arm: 0, back: 1.2, colour: PEARL, power: 19 },
  { zone: { from: 1410, to: 1756 }, kind: 'mast', sides: [-1, 1], step: 58, height: 19, arm: 1.5, back: 4.5, colour: FLOOD, power: 400, weave: true },
  { zone: { from: 1778, to: 2536 }, kind: 'arm', sides: [1, -1], step: 36, height: 9, arm: 2.2, back: 0.8, colour: ICE, power: 96, weave: true },
  { zone: { from: 2712, to: 2800 }, kind: 'arm', sides: [1, -1], step: 24, height: 8.5, arm: 2.6, back: 0.9, colour: SODIUM, power: 92 },
  { zone: { from: 2812, to: 3500 }, kind: 'lantern', sides: [1, -1], step: 17, height: 4.7, arm: 1.1, back: 1.0, colour: AMBER, power: 34, weave: true },
];

/** Places all street lamps, and their light. The poles are built later, when the light of all of them is known. */
export function placeLamps(site: Site): Pole[] {
  const { track, lamps, glows } = site, poles: Pole[] = [];
  for (const row of ROWS) {
    const len = track.wrap(row.zone.to - row.zone.from);
    for (const side of row.sides) {
      const n = Math.floor(len / row.step);
      for (let i = 0; i <= n; i++) {
        const s = track.wrap(row.zone.from + (i + (row.weave && side < 0 ? 0.5 : 0)) * row.step);
        const b = site.beside(s, side, row.back);
        const p: Pole = { ...b, kind: row.kind, s, side, height: row.height, arm: row.arm, colour: row.colour };
        poles.push(p);
        if (row.kind === 'string') {
          // Five paper lanterns on a wire across the street.
          for (const u of STRING) {
            const [x, y, z] = lanternAt(site, p, u);
            lamps.add(x, y, z, u === 0 || Math.abs(u) > 0.7 ? PAPER : [1, 0.5, 0.2], row.power, 24, row.step);
            glows.add(x, y, z, 1.5, u === 0 || Math.abs(u) > 0.7 ? PAPER : [1, 0.5, 0.2], 0.9, b.y);
          }
          continue;
        }
        const x = b.x + b.inX * row.arm, z = b.z + b.inZ * row.arm, y = b.y + row.height;
        lamps.add(x, y - 0.1, z, row.colour, row.power, row.kind === 'mast' ? 92 : undefined, row.step);
        glows.add(x, y - 0.12, z, row.kind === 'mast' ? 5 : row.kind === 'globe' ? 1.5 : row.kind === 'lantern' ? 1.6 : 2.3, row.colour, row.kind === 'mast' ? 1.2 : row.kind === 'globe' ? 0.7 : 0.8, b.y);
      }
    }
  }
  // Lines of light on the barriers spill a little colour on the road beside them.
  for (const line of LINES)
    for (let d = 5; d < track.wrap(line.to - line.from); d += 10) {
      const b = site.beside(track.wrap(line.from + d), line.side, -0.2);
      lamps.add(b.x, b.y + 1.0, b.z, line.colour, 2.6, 9);
    }
  return poles;
}

const STRING = [-0.86, -0.43, 0, 0.43, 0.86];
/** Lantern on the wire of a string: `u` runs from the right wall to the left one. It sags in the middle. */
function lanternAt(site: Site, p: Pole, u: number): [number, number, number] {
  site.track.frameAt(p.s, site.f);
  const { f } = site, lat = u > 0 ? u * f.barrierLeft : -u * f.barrierRight;
  return [f.x + f.lx * lat, f.y + p.height - 0.55 * (1 - u * u), f.z + f.lz * lat];
}

export function buildPoles(site: Site, poles: readonly Pole[]): void {
  const iron: Look = { tint: [0.10, 0.10, 0.13] };
  for (const p of poles) {
    const f = site.at(p.s), { height: h, arm } = p;
    // Local +X points to the road.
    f.at(p.x, p.y, p.z, Math.atan2(-p.inZ, p.inX), p.y);
    const shine: Look = { tint: p.colour, flat: 7, emit: 0 };
    switch (p.kind) {
      case 'arm':
        f.post(0, -0.4, 0, 0.16, 0.09, h - 0.6, 5, iron).post(0, -0.4, 0, 0.27, 0.2, 1.1, 5, iron);
        f.beam([0, h - 1.1, 0], [arm * 0.55, h + 0.05, 0], 0.11, iron).beam([arm * 0.5, h + 0.03, 0], [arm + 0.4, h + 0.08, 0], 0.1, iron);
        f.box(arm, h - 0.04, 0, 0.95, 0.13, 0.34, iron);
        f.quad([arm - 0.42, h - 0.05, -0.14], [arm + 0.42, h - 0.05, -0.14], [arm + 0.42, h - 0.05, 0.14], [arm - 0.42, h - 0.05, 0.14], shine);
        f.box(arm, h - 0.13, 0, 0.8, 0.09, 0.27, shine, null);
        break;
      case 'globe':
        f.post(0, -0.3, 0, 0.09, 0.06, h - 0.1, 5, iron).post(0, -0.3, 0, 0.2, 0.12, 0.8, 5, iron);
        f.post(0, h - 0.42, 0, 0.12, 0.26, 0.2, 6, shine).post(0, h - 0.22, 0, 0.26, 0.26, 0.16, 6, shine).post(0, h - 0.06, 0, 0.26, 0.09, 0.2, 6, shine);
        break;
      case 'lantern':
        f.post(0, -0.3, 0, 0.1, 0.06, h + 0.5, 5, iron).post(0, -0.3, 0, 0.2, 0.12, 0.8, 5, iron).beam([0, h + 0.15, 0], [arm + 0.05, h + 0.3, 0], 0.07, iron);
        f.box(arm, h - 0.45, 0, 0.32, 0.5, 0.32, { ...shine, flat: 5 }, null).post(arm, h + 0.05, 0, 0.3, 0.04, 0.26, 4, iron).box(arm, h - 0.52, 0, 0.36, 0.07, 0.36, iron);
        break;
      case 'mast':
        f.post(0, -0.5, 0, 0.42, 0.2, h + 0.4, 6, { tint: [0.13, 0.135, 0.15] }).box(0, h - 0.2, 0, 0.4, 0.25, 4.6, { tint: [0.3, 0.3, 0.33] });
        for (const z of [-1.8, -0.6, 0.6, 1.8]) f.box(0.35, h - 0.35, z, 0.5, 0.5, 0.8, { ...shine, flat: 9 });
        break;
      case 'string': {
        // Poles on both sides, the wire and its lanterns.
        const { track } = site;
        for (const side of [1, -1] as const) {
          const b = site.beside(p.s, side, p.kind === 'string' ? 0.9 : 0);
          f.at(b.x, b.y, b.z, b.yaw, b.y).post(0, -0.4, 0, 0.1, 0.07, h + 0.5, 5, { tint: [0.32, 0.05, 0.04] });
        }
        let last = lanternAt(site, p, -1.09);
        for (const u of [...STRING, 1.09]) {
          const next = lanternAt(site, p, u);
          f.at(0, 0, 0, 0, p.y).beam(last, next, 0.035, { tint: [0.05, 0.05, 0.06] });
          last = next;
          if (Math.abs(u) > 1) continue;
          const paper = u === 0 || Math.abs(u) > 0.7 ? PAPER : ([1, 0.5, 0.2] as const);
          f.at(next[0], next[1], next[2], track.yawAt(p.s), p.y);
          f.post(0, -0.62, 0, 0.17, 0.34, 0.2, 7, { tint: paper, flat: 1.5 }).post(0, -0.42, 0, 0.34, 0.34, 0.26, 7, { tint: paper, flat: 1.9 }).post(0, -0.16, 0, 0.34, 0.15, 0.2, 7, { tint: paper, flat: 1.5 });
        }
        break;
      }
    }
  }
}

/** Lines of light along the barriers, and small reflectors where there are none. */
export function buildLines(site: Site): void {
  const { track } = site;
  for (const { from, to, side, colour } of LINES) {
    const len = track.wrap(to - from);
    for (let d = 0; d < len; d += 4) {
      const s = track.wrap(from + d), fabric = site.at(s);
      const at = (k: number, back: number, up: number): [number, number, number] => {
        const b = site.beside(track.wrap(from + k), side, back);
        return [b.x, b.y + up, b.z];
      };
      const e = Math.min(len, d + 4);
      fabric.ground = track.py[Math.floor(s / track.ds) % track.count];
      const look: Look = { tint: colour, flat: 1.25 };
      const face = side > 0 ? [d, e] : [e, d];
      // A tube on the edge of the wall, seen from the road and from above.
      fabric.sheet(at(face[0], 0.02, 0.96), at(face[1], 0.02, 0.96), at(face[1], 0.05, 1.07), at(face[0], 0.05, 1.07), look);
      fabric.sheet(at(face[0], 0.05, 1.07), at(face[1], 0.05, 1.07), at(face[1], 0.17, 1.07), at(face[0], 0.17, 1.07), look);
    }
  }
  for (let s = 0; s < track.length; s += 9)
    for (const side of [1, -1] as const) {
      if (track.tunnelAt(s) > 0 || LINES.some((l) => l.side === side && inside(track, s, l))) continue;
      const b = site.beside(s, side, -0.06), f = site.at(s);
      f.at(b.x, b.y, b.z, Math.atan2(-b.inZ, b.inX), b.y);
      // Facing the cars that come, white on the left and red on the right.
      const t = side < 0 ? 1 : -1;
      const look: Look = { tint: side > 0 ? [1, 0.93, 0.8] : [1, 0.09, 0.05], flat: 1.5 };
      f.quad([0.0, 0.5, 0.0], [0.09, 0.5, 0.05 * t], [0.09, 0.68, 0.05 * t], [0.0, 0.68, 0.0], look).quad([0.09, 0.5, 0.05 * t], [0, 0.5, 0], [0, 0.68, 0], [0.09, 0.68, 0.05 * t], look);
    }
}

