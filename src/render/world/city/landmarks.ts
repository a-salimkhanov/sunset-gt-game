import type { RGB } from '../materials';
import { VERGE_OVERLAP } from '../road';
import { StripBuilder } from '../ribbon';
import { SPAN, Skin } from './atlas';
import type { Look, P3 } from './fabric';
import { BRIDGE, LOW_GROUND, OLD_TOWN, QUAY, ROADSIDE, SEA_Y, TUNNEL } from './layout';
import { STROLLERS } from './people';
import type { Site } from './site';

/** Things that are planned with their light before the houses go up, and built after them. */
type Plan = (site: Site, crowd: Crowd) => () => void;

const IRON: Look = { tint: [0.09, 0.09, 0.12] }, PALE: Look = { skin: Skin.Steel, tint: [0.7, 0.7, 0.74] };
const RED: RGB = [1, 0.05, 0.03], CYAN: RGB = [0.05, 0.80, 1.0], PINK: RGB = [1.0, 0.05, 0.36], GOLD: RGB = [1.0, 0.60, 0.22], WHITE: RGB = [1.0, 0.95, 0.86];

/** Dark even where headlights reach: the light of cars does not know the tint, only the skin. */
const GRILLE: Look = { skin: Skin.Tiles, tint: [0.3, 0.3, 0.34], uv: [0.3, 0.935, 0.31, 0.945] };
/** Rings of light in the tunnel, in the order they are driven through. */
const RINGS: readonly RGB[] = [[0.03, 0.72, 1.0], [0.26, 0.14, 1.0], [1.0, 0.04, 0.52], [1.0, 0.16, 0.05], [1.0, 0.46, 0.08]];

/** Row of the skin with long names. */
const title = (row: number, emit = 1.9): Look => ({ skin: Skin.Titles, emit, flat: 0.12, uv: [0, 1 - (row + 1) / 8 + 0.004, 1, 1 - row / 8 - 0.004] });

/** Spectators: flat figures that face the road and cheer now and then. */
export class Crowd {
  readonly strip = new StripBuilder();
  private who = 0;
  constructor(private readonly site: Site) {}

  person(x: number, y: number, z: number, rx: number, rz: number, size = 1): void {
    const { rng, lamps } = this.site, w = 0.45 * size, h = 1.82 * size, l = lamps.on(x, y + 1.2, z, rz, 0.3, -rx);
    // Everybody is somebody else than the last few, and every other one is seen the other way round.
    this.who = (this.who + 1 + Math.floor(rng() * 9)) % STROLLERS;
    const u = this.who / STROLLERS, uv = [u + 0.0005, 0.5, u + 1 / STROLLERS - 0.0005, 1], turned = rng() < 0.5;
    // Under a pink sign a coat is a little pink.
    const sum = l[0] + l[1] + l[2], bright = Math.min(0.85, 0.08 + 0.26 * sum), [r, g, b] = [0, 1, 2].map((c) => bright * (0.6 + (1.2 * l[c]) / Math.max(0.05, sum)));
    const { strip } = this, v = (side: 1 | -1, up: 0 | 1): number => strip.vertex(x + side * rx * w, y + up * h, z + side * rz * w, uv[(side === 1) === turned ? 0 : 2], uv[up ? 3 : 1], r, g, b, 0);
    strip.quad(v(-1, 0), v(1, 0), v(1, 1), v(-1, 1));
    const phase = rng();
    for (let k = 0; k < 4; k++) strip.shine(phase, 0);
  }

  /** People along a fence, `back` metres behind it. */
  line(from: number, to: number, side: 1 | -1, back: number, gap: number, rows = 1): void {
    const { site } = this, { track, rng } = site;
    for (let r = 0; r < rows; r++)
      for (let d = 0; d < track.wrap(to - from); d += gap * (0.5 + rng())) {
        const b = site.beside(track.wrap(from + d), side, back + r * 0.8 + rng() * 0.4);
        // The viewer's right, seen from the road.
        this.person(b.x, b.y, b.z, -b.inZ, b.inX, 0.9 + 0.14 * rng());
      }
  }
}

/** Grandstand, crowd and the gantry with the name of the bay over the line. */
const start: Plan = (site, crowd) => {
  const { track, lamps, glows, rng, f } = site, from = 3696, len = 128, mid = track.wrap(from + len / 2), rows = 9;
  const c = site.beside(mid, -1, 2.6);
  // Local +X is left of the road: the stand looks that way.
  const back = 2 + rows * 0.95 + 1.4;
  site.claim(c.x - c.inX * back * 0.5, c.z - c.inZ * back * 0.5, c.yaw, back, len, c.y, c.y + 12, 1.5);
  for (let d = -len / 2 + 6; d < len / 2; d += 13) {
    lamps.add(c.x - c.inX * 3 + Math.sin(c.yaw) * d, c.y + 9.2, c.z - c.inZ * 3 + Math.cos(c.yaw) * d, WHITE, 62, 30);
    glows.add(c.x + c.inX * 0.6 + Math.sin(c.yaw) * d, c.y + 10.1, c.z + c.inZ * 0.6 + Math.cos(c.yaw) * d, 1.7, WHITE, 0.8, c.y);
  }
  track.frameAt(0, f);
  const g = { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.tx, f.tz), l: f.barrierLeft + 1.1, r: f.barrierRight - 1.1 };
  lamps.add(g.x - f.tx * 2, g.y + 6.6, g.z - f.tz * 2, PINK, 46, 26);
  lamps.add(g.x + f.tx * 2, g.y + 6.6, g.z + f.tz * 2, PINK, 46, 26);
  return () => {
    const seats: RGB[] = [[0.62, 0.10, 0.16], [0.62, 0.10, 0.16], [0.10, 0.20, 0.45], [0.10, 0.20, 0.45], [0.5, 0.3, 0.07]];
    for (let k = 0; k < 4; k++) {
      // In four pieces, so the light is worked out more often along it.
      const d0 = -len / 2 + (k * len) / 4 + len / 8, part = len / 4;
      const fab = site.at(track.wrap(mid + d0));
      fab.at(c.x, c.y, c.z, c.yaw, c.y);
      fab.box(0, -0.4, d0, 0.24, 1.7, part, { ...PALE, cuts: [3, 1] });
      for (let r = 0; r < rows; r++) {
        const x = -0.8 - r * 0.95, y = 0.8 + r * 0.5;
        fab.box(x, -0.4, d0, 0.95, y + 0.4, part, { tint: [0.34, 0.33, 0.37], cuts: [3, 1] });
        fab.box(x - 0.2, y, d0, 0.4, 0.3, part, { tint: seats[(r >> 1) % seats.length], cuts: [3, 1] });
      }
      const bx = -0.8 - rows * 0.95, top = 10.4;
      fab.box(bx, -0.4, d0, 0.4, top + 0.4, part, { ...PALE, tint: [0.13, 0.12, 0.19], cuts: [3, 2] });
      fab.quad([bx, top, d0 - part / 2], [bx, top, d0 + part / 2], [0.8, top - 0.6, d0 + part / 2], [0.8, top - 0.6, d0 - part / 2], { tint: [0.2, 0.2, 0.24] });
      fab.quad([0.8, top - 0.75, d0 - part / 2], [0.8, top - 0.75, d0 + part / 2], [bx, top - 0.15, d0 + part / 2], [bx, top - 0.15, d0 - part / 2], { skin: Skin.Steel, tint: [0.34, 0.32, 0.42], uv: [0, 0, 4, 1], cuts: [3, 1] });
      // A line of light along the edge of the roof, adverts on the front wall.
      fab.box(0.85, top - 0.95, d0, 0.12, 0.35, part, { tint: PINK, flat: 1.35 });
      for (let i = 0; i < 4; i++) {
        const p = (k * 4 + i) % 8, u = (p % 2) / 2, v = 1 - (Math.floor(p / 2) + 1) / 4, z0 = d0 - part / 2 + i * 8 + 1, z1 = z0 + 6;
        fab.quad([0.14, -0.05, z1], [0.14, -0.05, z0], [0.14, 1.15, z0], [0.14, 1.15, z1], { skin: Skin.Posters, emit: 1.1, flat: 0.1, uv: [u + 0.01, v + 0.05, u + 0.49, v + 0.24] });
      }
      for (let z = d0 - part / 2 + 2; z < d0 + part / 2; z += 9.2) fab.box(-0.5, 0.8, z, 0.16, top - 1.3, 0.16, IRON);
    }
    for (let r = 0; r < rows; r++)
      for (let d = -len / 2 + 1; d < len / 2 - 1; d += 0.62 + rng() * 0.45) {
        if (rng() < 0.12) continue;
        const x = -0.68 - r * 0.95 + rng() * 0.1;
        crowd.person(c.x + Math.cos(c.yaw) * x + Math.sin(c.yaw) * d, c.y + 0.8 + r * 0.5, c.z - Math.sin(c.yaw) * x + Math.cos(c.yaw) * d, -c.inZ, c.inX, 0.9 + rng() * 0.12);
      }

    const fab = site.at(0), w = g.l - g.r, mx = (g.l + g.r) / 2;
    fab.at(g.x, g.y, g.z, g.yaw, g.y);
    for (const x of [g.l, g.r]) {
      for (const [a, b] of [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]] as const) fab.box(x + a, -0.4, b, 0.12, 9.4, 0.12, PALE);
      for (let y = 0; y < 8.6; y += 1.1) for (const b of [-0.4, 0.4]) fab.beam([x - 0.4, y, b], [x + 0.4, y + 1.1, b], 0.07, PALE);
    }
    fab.box(mx, 6.1, 0, w, 2.5, 0.7, { tint: [0.05, 0.05, 0.07] });
    fab.box(mx, 8.75, 0, w + 0.9, 0.16, 0.95, { tint: PINK, flat: 1.35 }).box(mx, 5.9, 0, w + 0.9, 0.16, 0.95, { tint: CYAN, flat: 1.35 });
    const wide = w - 0.5, high = wide / 8;
    fab.quad([mx + wide / 2, 6.25, -0.38], [mx - wide / 2, 6.25, -0.38], [mx - wide / 2, 6.25 + high, -0.38], [mx + wide / 2, 6.25 + high, -0.38], title(0));
    fab.quad([mx - wide / 2, 6.25, 0.38], [mx + wide / 2, 6.25, 0.38], [mx + wide / 2, 6.25 + high, 0.38], [mx - wide / 2, 6.25 + high, 0.38], title(4));
  };
};

/** Arches of light across the avenue. */
const arches: Plan = (site) => {
  const { track, lamps, f } = site, list = [3556, 3634, 74, 138].map((s, i) => {
    track.frameAt(s, f);
    const o = { s, x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.tx, f.tz), l: f.barrierLeft + 1.3, r: f.barrierRight - 1.3, colour: i % 2 ? GOLD : ([1, 0.36, 0.16] as const) };
    lamps.add(o.x, o.y + 7.6, o.z, o.colour, 34, 24);
    return o;
  });
  return () => {
    for (const { s, x, y, z, yaw, l, r, colour } of list) {
      const fab = site.at(s), mid = (l + r) / 2, half = (l - r) / 2;
      fab.at(x, y, z, yaw, y);
      for (const [grow, up, t, look] of [[0, 0, 0.16, { tint: colour, flat: 1.35 }], [-0.7, -0.7, 0.09, { tint: [1, 0.85, 0.6], flat: 1.8 }]] as const) {
        let last: P3 | null = null;
        for (let k = 0; k <= 12; k++) {
          const a = (k / 12) * Math.PI, p: P3 = [mid + Math.cos(a) * (half + grow), 2.6 + Math.sin(a) ** 0.8 * (6.1 + up), 0];
          if (last) fab.beam(last, p, t, look);
          // A star between the two bows.
          if (last && grow && k % 2 === 0) fab.beam([p[0] * 0.98, p[1] + 0.1, 0.05], [mid + Math.cos(a) * half, 2.6 + Math.sin(a) ** 0.8 * 6.0, 0.05], 0.06, { tint: [1, 0.85, 0.6], flat: 1.8 });
          last = p;
        }
      }
      for (const e of [l, r]) fab.box(e, -0.4, 0, 0.3, 3.1, 0.3, PALE);
    }
  };
};

/** Palms along the bay, lit from their feet. */
const palms: Plan = (site) => {
  const { lamps, range, rng } = site, spots: { x: number; y: number; z: number; s: number; lean: number; h: number }[] = [];
  for (let s = 616; s < 1372; s += 17) {
    const b = site.beside(s, 1, 6.2 + rng() * 1.2);
    spots.push({ ...b, s, lean: rng() * 6.28, h: range(6.6, 9.4) });
    if (spots.length % 2) lamps.add(b.x + 1, b.y + 0.4, b.z, [1.0, 0.72, 0.36], 16, 14);
  }
  return () => {
    for (const { x, y, z, s, lean, h } of spots) {
      const f = site.at(s), bark: Look = { tint: [0.42, 0.31, 0.22] };
      f.at(x, y, z, lean, y);
      const bend = (t: number): P3 => [0, t * h, 0.9 * t * t];
      for (let k = 0; k < 4; k++) f.beam(bend(k / 4), bend((k + 1) / 4), 0.36 - k * 0.04, bark);
      const top = bend(1);
      // Fronds rise, bend over and hang; each is folded along its middle.
      for (let k = 0; k < 11; k++) {
        const a = k * 2.4, c = Math.cos(a), n = Math.sin(a), young = k / 11, r = 3.1 - 0.7 * young;
        const at = (u: number, wide: number, fold: number): P3 => {
          const out = r * (u - 0.12 * u * u), up = 0.3 + (0.9 + 1.5 * young) * u - (2.7 - 0.6 * young) * u * u;
          return [top[0] + c * out - n * wide, top[1] + up - fold, top[2] + n * out + c * wide];
        };
        const leaf: Look = { tint: k % 2 ? [0.24, 0.50, 0.17] : [0.17, 0.40, 0.15] };
        const ribs = [[0, 0.05], [0.3, 0.34], [0.65, 0.30], [1, 0.02]] as const;
        for (let i = 0; i + 1 < ribs.length; i++) {
          const [u0, w0] = ribs[i], [u1, w1] = ribs[i + 1];
          for (const m of [1, -1]) {
            const p = [at(u0, 0, 0), at(u0, m * w0, w0 * 0.55), at(u1, m * w1, w1 * 0.55), at(u1, 0, 0)] as const;
            f.quad(p[0], p[1], p[2], p[3], leaf).quad(p[1], p[0], p[3], p[2], leaf);
          }
        }
      }
    }
  };
};

/** White liner at the quay, all lights on. */
const liner: Plan = (site) => {
  const { track, glows, f } = site, s = 1206;
  track.frameAt(s, f);
  const away = -f.barrierRight + VERGE_OVERLAP + QUAY + 19, x = f.x - f.lx * away, z = f.z - f.lz * away, yaw = Math.atan2(f.tx, f.tz), len = 142;
  for (let d = -len / 2; d <= len / 2; d += 9) {
    const u = Math.abs(d) / (len / 2);
    glows.add(x + Math.sin(yaw) * d, 22 + 13 * (1 - u * u), z + Math.cos(yaw) * d, 1.3, [1, 0.8, 0.5], 0.8, SEA_Y);
  }
  site.hulls.push({ x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), w: 21, d: len, y0: -2, y1: 22 });
  return () => {
    const b = site.at(s);
    b.at(x, SEA_Y, z, yaw, SEA_Y);
    const hull: Look = { tint: [0.16, 0.20, 0.34], flat: 0.75, cuts: [1, 1] }, white = (e: number): Look => ({ tint: [1.0, 0.95, 0.88], flat: e });
    // Hull: a box with a pointed bow, a red line on the water.
    const w = 9.5, l = len / 2, bow = l + 15;
    for (const m of [1, -1]) {
      const p: P3[] = [[m * w, 0, -l], [m * w, 0, l - 14], [0, 0, bow - 5], [0, 8.4, bow], [m * (w + 0.6), 8.4, l - 16], [m * (w + 0.6), 8.4, -l]];
      const q = (i: number, j: number, k: number, n: number): void => void (m > 0 ? b.quad(p[j], p[i], p[n], p[k], hull) : b.quad(p[i], p[j], p[k], p[n], hull));
      q(0, 1, 4, 5);
      q(1, 2, 3, 4);
      // Portholes.
      const row: Look = { skin: Skin.Hotel, tint: [0.2, 0.25, 0.4], emit: 1.7, flat: 0.8, uv: [0, 0.02, 5, 0.27] };
      if (m > 0) b.quad([w + 0.5, 4.6, l - 18], [w + 0.5, 4.6, -l + 2], [w + 0.65, 7.2, -l + 2], [w + 0.65, 7.2, l - 18], row);
      else b.quad([-w - 0.5, 4.6, -l + 2], [-w - 0.5, 4.6, l - 18], [-w - 0.65, 7.2, l - 18], [-w - 0.65, 7.2, -l + 2], row);
      const line = m > 0 ? ([l - 14, -l] as const) : ([-l, l - 14] as const);
      b.quad([m * (w + 0.05), 0.0, line[0]], [m * (w + 0.05), 0, line[1]], [m * (w + 0.1), 0.8, line[1]], [m * (w + 0.1), 0.8, line[0]], { tint: [0.7, 0.05, 0.04], flat: 0.9 });
    }
    b.quad([w, 0, -l], [-w, 0, -l], [-w, 8.4, -l], [w, 8.4, -l], hull);
    // Decks get shorter as they go up; balconies are lit.
    for (let k = 0; k < 4; k++) {
      const h = 3.3, y = 8.4 + k * h, d = len - 26 - k * 13, dw = 17 - k * 1.1, z0 = -6 - k * 1.5;
      b.box(0, y, z0, dw, h - 0.5, d, { skin: Skin.Hotel, tint: [1, 0.96, 0.9], flat: 0.55, emit: 1.9, uv: [0, 0.015, Math.round(d / 4.2) / 8, 0.11] }, white(0.5));
      b.box(0, y + h - 0.5, z0, dw + 1.4, 0.5, d + 2, white(0.95));
    }
    b.box(0, 21.6, 30, 12, 3, 9, { skin: Skin.Office, tint: [1, 1, 1], flat: 0.7, emit: 1.4, uv: [0, 0.02, 0.5, 0.11] }, white(0.7));
    for (const [z0, h] of [[-6, 8.5], [-24, 7.5]] as const) b.post(0, 21.6, z0, 2.7, 2.3, h, 8, { tint: [0.85, 0.12, 0.07], flat: 0.9 }).post(0, 21.6 + h * 0.62, z0, 2.62, 2.55, 1.2, 8, white(1.1));
    b.beam([0, 21.6, 40], [0, 35, 38], 0.35, white(0.5));
  };
};

/** Containers, gantry cranes over the quay and a yellow crane that stands across the road. */
const port: Plan = (site) => {
  const { track, rng, range, glows, lamps, f } = site;
  const stacks: { x: number; y: number; z: number; yaw: number; high: number; s: number }[] = [];
  const stack = (s: number, side: 1 | -1, back: number, most: number): void => {
    const b = site.beside(s, side, back + 1.3), { yaw } = b, high = Math.min(most, 1 + Math.floor(rng() * 3.4));
    if (site.claim(b.x, b.z, yaw, 2.5, 12.3, b.y - 1, b.y + high * 2.6, 2.6, 0.12)) stacks.push({ x: b.x, y: site.beside(s, side, 3).y, z: b.z, yaw, high, s });
  };
  for (const side of [1, -1] as const)
    for (let s = 1412; s < 1762; s += 6.4) {
      // Room behind the tyres of the hairpin.
      const free = side < 0 && s > 1420 && s < 1530 ? 7 : side > 0 && s < 1530 ? 5 : 3.4;
      // Low on the inside of both bends: a driver has to see what waits behind them.
      const inner = side > 0 ? s < 1560 : s > 1550 && s < 1745;
      for (let r = 0; r < 4; r++) stack(s, side, free + r * 2.75 + (r > 1 ? 7 : 0), inner && r < 2 ? 1 : 4);
    }
  for (let n = 0; n < 200; n++) {
    const x = range(800, 996), z = range(-150, 60), yaw = 0.2, y = site.ground(x, z);
    if (site.nearest(x, z).d > 34 && y > 1 && site.claim(x, z, yaw, 2.5, 12.3, y - 1, y + 7.8, 14, 0.4)) stacks.push({ x, y, z, yaw, high: 1 + Math.floor(rng() * 3.6), s: site.nearest(x, z).s });
  }
  const cranes = [[988, 26, 0.15], [992, -46, 0.1], [986, -118, -0.05]] as const;
  for (const [x, z, yaw] of cranes) {
    site.hulls.push({ x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), w: 18, d: 16, y0: 3, y1: 44 });
    for (const [a, h] of [[-20, 38], [4, 38], [34, 38]] as const) {
      const lx = x + Math.cos(yaw) * a, lz = z - Math.sin(yaw) * a;
      glows.add(lx, 3.4 + h - 1.2, lz, 4.4, [0.85, 1, 0.92], 1.3, 3.4);
      if (a < 10) lamps.add(lx, h, lz, [0.85, 1, 0.92], 900, 90);
    }
    glows.add(x + Math.cos(yaw) * 3, 62, z - Math.sin(yaw) * 3, 3.4, RED, 1.2, 3.4);
    glows.add(x + Math.cos(yaw) * 52, 42, z - Math.sin(yaw) * 52, 3, RED, 1.2, 0);
  }
  track.frameAt(1666, f);
  const over = { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.tx, f.tz), l: f.barrierLeft + 2.4, r: f.barrierRight - 2.4 };
  for (const u of [-0.6, 0.6]) {
    lamps.add(over.x + f.lx * u * 9, over.y + 11.6, over.z + f.lz * u * 9, [1, 0.82, 0.5], 120, 40);
    glows.add(over.x + f.lx * u * 9, over.y + 11.4, over.z + f.lz * u * 9, 2.6, [1, 0.82, 0.5], 1.1, over.y);
  }
  track.frameAt(1552, f);
  const gate = { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.tx, f.tz), l: f.barrierLeft + 1.4, r: f.barrierRight - 1.4 };
  lamps.add(gate.x + f.tx * 2, gate.y + 7, gate.z + f.tz * 2, WHITE, 40, 24);
  return () => {
    for (const { x, y, z, yaw, high, s } of stacks) {
      const b = site.at(s);
      for (let k = 0; k < high; k++) {
        const c = Math.floor(rng() * 8), u = (c % 2) / 2, v = 1 - (Math.floor(c / 2) + 1) / 4;
        b.at(x + (rng() - 0.5) * 0.16, y - 0.1 + k * 2.6, z, yaw, y);
        const side: Look = { skin: Skin.Boxes, uv: [u + 0.003, v + 0.003, u + 0.497, v + 0.247], cuts: [2, 1] }, end: Look = { skin: Skin.Boxes, uv: [u + 0.02, v + 0.01, u + 0.1, v + 0.24] };
        const w = 1.22, d = 6.1, h = 2.56;
        b.quad([w, 0, d], [w, 0, -d], [w, h, -d], [w, h, d], side).quad([-w, 0, -d], [-w, 0, d], [-w, h, d], [-w, h, -d], side);
        b.quad([-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d], end).quad([w, 0, -d], [-w, 0, -d], [-w, h, -d], [w, h, -d], end);
        if (k === high - 1) b.quad([-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d], end);
      }
    }
    const paint: Look = { tint: [0.95, 0.30, 0.08], flat: 0.42 }, dim: Look = { tint: [0.8, 0.8, 0.85], flat: 0.3 };
    for (const [x, z, yaw] of cranes) {
      const b = site.at(site.nearest(x, z).s);
      // The boom reaches out over the ships, to local +X.
      b.at(x, 3.4, z, yaw, 3.4);
      for (const lx of [-8, 8]) for (const lz of [-7, 7]) b.box(lx, 0, lz, 1.3, 40, 1.3, paint, null);
      for (const lz of [-7, 7]) b.box(0, 11, lz, 17, 1.4, 1.1, paint).box(0, 38, lz * 0.5, 74, 1.7, 1.1, paint).beam([-8, 12, lz], [8, 37, lz], 0.8, paint);
      for (const lx of [-8, 8]) b.box(lx, 11, 0, 1.1, 1.4, 14, paint).box(lx, 38, 0, 1.1, 1.4, 14, paint);
      for (const lz of [-3.5, 3.5]) b.beam([3, 40, lz], [3, 58, 0], 0.9, paint).beam([3, 58, 0], [36, 39.4, lz], 0.34, dim).beam([3, 58, 0], [-34, 39.4, lz], 0.34, dim).beam([3, 58, 0], [20, 39.4, lz], 0.3, dim);
      b.box(-14, 39.7, 0, 9, 4.2, 6.5, dim).box(16, 35, 0, 3, 2.6, 2.6, { skin: Skin.Office, flat: 0.6, emit: 1.5, uv: [0, 0, 0.125, 0.125] });
      b.beam([16, 35, 1], [16, 20, 1], 0.12, dim).beam([16, 35, -1], [16, 20, -1], 0.12, dim).box(16, 17.4, 0, 2.5, 2.6, 12, { skin: Skin.Boxes, flat: 0.8, uv: [0.003, 0.753, 0.497, 0.997] });
    }
    // The straddle crane: the road runs between its legs.
    const o = site.at(1666), yellow: Look = { tint: [0.62, 0.35, 0.035] };
    o.at(over.x, over.y, over.z, over.yaw, over.y);
    const span = over.l - over.r, mx = (over.l + over.r) / 2;
    for (const x of [over.l, over.r]) {
      for (const z of [-4.2, 4.2]) o.box(x, -0.4, z, 0.8, 12.6, 0.8, yellow);
      o.box(x, 0.7, 0, 0.9, 0.9, 10.6, yellow).box(x, 10.6, 0, 0.8, 0.9, 8.4, yellow);
      for (const z of [-4.6, 4.6]) o.box(x, -0.3, z, 0.6, 1.1, 1.7, IRON);
    }
    for (const z of [-3.6, 3.6]) o.box(mx, 11.9, z, span + 3, 1.3, 0.8, { ...yellow, cuts: [3, 1] });
    o.box(mx + 2, 12.3, 0, 4, 2.3, 5.4, { tint: [0.5, 0.5, 0.54] }).box(over.l - 2.4, 9.6, -2.6, 1.9, 2.1, 1.9, { skin: Skin.Office, flat: 0.6, emit: 1.5, uv: [0, 0, 0.125, 0.125] });
    // Gate of the quay.
    const g = site.at(1552), w = gate.l - gate.r, m = (gate.l + gate.r) / 2;
    g.at(gate.x, gate.y, gate.z, gate.yaw, gate.y);
    for (const x of [gate.l, gate.r]) g.box(x, -0.4, 0, 0.5, 8, 0.5, PALE);
    g.box(m, 6.2, 0, w + 1, 2.4, 0.5, { tint: [0.06, 0.06, 0.08] });
    const wide = Math.min(w, 17), high = wide / 8;
    g.quad([m + wide / 2, 6.35, -0.28], [m - wide / 2, 6.35, -0.28], [m - wide / 2, 6.35 + high, -0.28], [m + wide / 2, 6.35 + high, -0.28], title(2));
    for (let k = 0; k < 14; k++) g.box(gate.r + (k + 0.5) * (w / 14), 5.85, 0, w / 14, 0.3, 0.56, k % 2 ? { tint: [1, 0.6, 0.05], flat: 1.3 } : IRON);
  };
};

/** Deck, piers and the two pylons with their cables. */
const bridge: Plan = (site) => {
  const { track, lamps, glows, f } = site, PYLONS = [1996, 2232];
  for (const s of PYLONS) {
    track.frameAt(s, f);
    for (const side of [1, -1]) {
      const lat = side * ((side > 0 ? f.barrierLeft : -f.barrierRight) + 3.6);
      glows.add(f.x + f.lx * lat * 0.45, f.y + 48, f.z + f.lz * lat * 0.45, 3.6, RED, 1.2, 0);
      lamps.add(f.x + f.lx * lat * 0.9, f.y + 7, f.z + f.lz * lat * 0.9, CYAN, 70, 34);
      const yaw = Math.atan2(f.tx, f.tz), hull = { x: f.x + f.lx * lat * 0.9, z: f.z + f.lz * lat * 0.9, cos: Math.cos(yaw), sin: Math.sin(yaw) };
      site.hulls.push({ ...hull, w: 4, d: 3, y0: 0, y1: f.y + 30, thin: true });
    }
    // The cables, in pieces: the deck bends under them.
    for (let d = -99; d <= 99; d += 18) {
      track.frameAt(s + d, f);
      const yaw = Math.atan2(f.tx, f.tz);
      for (const lat of [f.barrierLeft + 3.4, f.barrierRight - 3.4])
        site.hulls.push({ x: f.x + f.lx * lat, z: f.z + f.lz * lat, cos: Math.cos(yaw), sin: Math.sin(yaw), w: 6, d: 18.5, y0: f.y + 1, y1: f.y + 46, thin: true });
    }
  }
  return () => {
    // Fascia and underside, following the road.
    const len = track.wrap(BRIDGE.to - BRIDGE.from), p = { x: 0, y: 0, z: 0 };
    const at = (s: number, side: number, out: number, drop: number): P3 => {
      track.frameAt(track.wrap(s), f);
      track.point(track.wrap(s), side * ((side > 0 ? f.barrierLeft : -f.barrierRight) + VERGE_OVERLAP + out), p);
      return [p.x, p.y - drop, p.z];
    };
    for (let d = 0; d < len; d += 6) {
      const s0 = BRIDGE.from + d, s1 = Math.min(s0 + 6, BRIDGE.to), fab = site.at(s0);
      fab.ground = SEA_Y;
      const side: Look = { skin: Skin.Steel, tint: [0.42, 0.45, 0.52], uv: [s0 / 8, 0, s1 / 8, 0.3] }, under: Look = { tint: [0.13, 0.14, 0.18] };
      fab.sheet(at(s1, 1, 0, 1.9), at(s0, 1, 0, 1.9), at(s0, 1, 0, -0.02), at(s1, 1, 0, -0.02), side);
      fab.sheet(at(s0, -1, 0, 1.9), at(s1, -1, 0, 1.9), at(s1, -1, 0, -0.02), at(s0, -1, 0, -0.02), side);
      fab.sheet(at(s0, 1, 0, 1.9), at(s1, 1, 0, 1.9), at(s1, -1, 0, 1.9), at(s0, -1, 0, 1.9), under);
      // A band of light on the outside: the bridge is seen from half the lap.
      const band: Look = { tint: CYAN, flat: 1.35 };
      fab.sheet(at(s1, 1, 0.05, 0.75), at(s0, 1, 0.05, 0.75), at(s0, 1, 0.05, 0.5), at(s1, 1, 0.05, 0.5), band);
      fab.sheet(at(s0, -1, 0.05, 0.75), at(s1, -1, 0.05, 0.75), at(s1, -1, 0.05, 0.5), at(s0, -1, 0.05, 0.5), band);
      if (d % 42 === 0 && !PYLONS.some((q) => Math.abs(q - s0) < 26)) {
        track.frameAt(track.wrap(s0), f);
        const y = f.y;
        fab.at(f.x, 0, f.z, Math.atan2(f.tx, f.tz), LOW_GROUND);
        if (y > 6.5) fab.box(0, -6, 0, 5.4, y + 4.4, 1.9, { skin: Skin.Steel, tint: [0.36, 0.38, 0.44], cuts: [1, 3] }).box(0, y - 3.2, 0, 15, 1.4, 2.4, { tint: [0.3, 0.32, 0.37] });
      }
    }
    for (const s of PYLONS) {
      track.frameAt(s, f);
      const fab = site.at(s), y = f.y, yaw = Math.atan2(f.tx, f.tz), foot = f.barrierLeft + 3.7, top = 47;
      const base = { x: f.x, z: f.z };
      fab.at(base.x, y, base.z, yaw, y);
      for (const m of [1, -1]) {
        // Legs lean towards each other; light runs up from the deck and gets weaker.
        const lower: P3 = [m * foot, -y - 5, 0], deck: P3 = [m * foot, 6, 0], half: P3 = [m * foot * 0.72, 27, 0], high: P3 = [m * foot * 0.36, top, 0];
        fab.beam(lower, deck, 2.3, { tint: [0.30, 0.42, 0.55] }).beam(deck, half, 2.1, { tint: [0.36, 0.66, 0.86], flat: 0.75 }).beam(half, high, 1.8, { tint: [0.40, 0.46, 0.86], flat: 0.55 });
        fab.beam([m * (foot - 1.2), 2, -1.2], [m * (foot * 0.36 - 0.9), top, -1.0], 0.2, { tint: CYAN, flat: 1.35 }).beam([m * (foot - 1.2), 2, 1.2], [m * (foot * 0.36 - 0.9), top, 1.0], 0.2, { tint: CYAN, flat: 1.35 });
      }
      fab.box(0, 11.5, 0, foot * 1.86, 1.6, 1.7, { tint: [0.36, 0.60, 0.80], flat: 0.7 }).box(0, 36, 0, foot * 1.1, 1.4, 1.5, { tint: [0.4, 0.46, 0.86], flat: 0.55 }).box(0, top - 0.6, 0, foot * 0.9, 1.6, 2.2, { tint: [0.45, 0.5, 0.9], flat: 0.7 });
      for (const m of [1, -1])
        for (const way of [1, -1])
          for (let k = 1; k <= 9; k++) {
            const q = track.wrap(s + way * k * 11.6), a = at(q, m, 0.0, 0.05), h = top - 2 - (9 - k) * 1.9, u = 1 - (h - 6) / (top - 6);
            const lx = m * foot * (0.36 + 0.36 * Math.min(1, u * 2));
            const from: P3 = [base.x + Math.cos(yaw) * lx, y + h, base.z - Math.sin(yaw) * lx];
            fab.at(0, 0, 0, 0, SEA_Y).beam(from, a, 0.17, { tint: [0.45, 0.72, 0.95], flat: 0.95 - 0.05 * k });
          }
    }
  };
};

/** The road goes under the grand hotel. */
const tunnel: Plan = (site) => {
  const { track, lamps, glows, f } = site, len = track.wrap(TUNNEL.to - TUNNEL.from), DEEP = 25, TALL = 31, ROOF = 7.2, ROWS = 3.3;

  /** Cold light inside; over the last metres it turns to the gold of the old town, and there is more of it for eyes that come from the dark. */
  const warm = (d: number): number => Math.min(1, Math.max(0, (d - (len - 48)) / 36)), light = (d: number): RGB => [0.84 + 0.16 * warm(d), 0.95 - 0.17 * warm(d), 1 - 0.50 * warm(d)];
  for (let d = 5; d < len; d += 10) {
    track.frameAt(TUNNEL.from + d, f);
    // Two rows, and the paint of a car mirrors every lamp of the nearer one as it goes by.
    for (const lat of [ROWS, -ROWS]) lamps.add(f.x + f.lx * lat, f.y + 6.1, f.z + f.lz * lat, light(d), 17 + 20 * warm(d) + (d < 12 ? 8 : 0), 22, 5);
  }
  for (let d = 12.5; d < len; d += 25) {
    track.frameAt(TUNNEL.from + d, f);
    const yaw = Math.atan2(f.tx, f.tz);
    site.hulls.push({ x: f.x, z: f.z, cos: Math.cos(yaw), sin: Math.sin(yaw), w: DEEP * 2, d: 25.4, y0: f.y + ROOF - 0.4, y1: f.y + TALL });
    for (const side of [1, -1]) {
      const wall = (side > 0 ? f.barrierLeft : -f.barrierRight) + 1.4, w = DEEP - wall, lat = side * (wall + w / 2);
      site.hulls.push({ x: f.x + f.lx * lat, z: f.z + f.lz * lat, cos: Math.cos(yaw), sin: Math.sin(yaw), w, d: 25.4, y0: f.y - 4, y1: f.y + ROOF });
    }
  }
  const ends = [TUNNEL.from, TUNNEL.to].map((s, i) => {
    track.frameAt(s, f);
    const out = i ? 1 : -1;
    lamps.add(f.x + f.tx * out * 2.5, f.y + 8.6, f.z + f.tz * out * 2.5, PINK, 70, 34);
    for (const u of [-0.7, 0.7]) lamps.add(f.x + f.tx * out * 4 + f.lx * u * DEEP, f.y + 5, f.z + f.tz * out * 4 + f.lz * u * DEEP, GOLD, 60, 34);
    glows.add(f.x + f.tx * out * 1.2, f.y + 12.4, f.z + f.tz * out * 1.2, 9, GOLD, 0.34, f.y);
    return { s, out };
  });
  return () => {
    const place = (s: number, lat: number, up: number): P3 => {
      track.frameAt(s, f);
      return [f.x + f.lx * lat, f.y + up, f.z + f.lz * lat];
    };
    const wallL = (s: number): number => (track.frameAt(s, f), f.barrierLeft + 0.05), wallR = (s: number): number => (track.frameAt(s, f), f.barrierRight - 0.05);
    const step = len / 30;
    for (let k = 0; k < 30; k++) {
      const a = TUNNEL.from + k * step, b = a + step, fab = site.at(a);
      track.frameAt(a, f);
      fab.ground = f.y;
      const roof = (tone: number): Look => ({ skin: Skin.Steel, tint: [0.92 * tone, 0.94 * tone, tone], uv: [(k * step) / 8, 0, ((k + 1) * step) / 8, 0.5], cuts: [2, 2] });
      const la = wallL(a), lb = wallL(b), ra = wallR(a), rb = wallR(b), d = k * step;
      /** Strip along both walls: how far in front of them it starts and ends, and between which heights. */
      const both = (in0: number, y0: number, in1: number, y1: number, look: Look): void => {
        fab.sheet(place(a, la - in0, y0), place(b, lb - in0, y0), place(b, lb - in1, y1), place(a, la - in1, y1), look);
        fab.sheet(place(b, rb + in0, y0), place(a, ra + in0, y0), place(a, ra + in1, y1), place(b, rb + in1, y1), look);
      };
      both(0, -0.3, 0, 5.4, { skin: Skin.Tiles, tint: [0.80, 0.80, 0.82], uv: [0.001, 0.003, 0.999, 0.997], cuts: [2, 3] });
      both(0, 5.4, 1.6, 6.5, roof(0.62));
      fab.sheet(place(a, la - 1.6, 6.5), place(b, lb - 1.6, 6.5), place(b, rb + 1.6, 6.5), place(a, ra + 1.6, 6.5), roof(0.36));
      // A tray with cables along each wall, a line of light under it.
      both(0.34, 5.02, 0.34, 5.16, IRON);
      both(0.03, 5.02, 0.34, 5.02, IRON);
      both(0.05, 4.86, 0.05, 4.96, { tint: CYAN, flat: 1.3 });
      // A beam across, and lamps in two rows: twice as many where the tunnel ends.
      const left = la - 1.6, right = ra + 1.6;
      fab.sheet(place(a, left, 6.24), place(a, right, 6.24), place(a, right, 6.5), place(a, left, 6.5), roof(0.55));
      fab.sheet(place(a + 0.35, left, 6.24), place(a + 0.35, right, 6.24), place(a, right, 6.24), place(a, left, 6.24), roof(0.3));
      const c = light(d + 2.5);
      for (const lat of [ROWS, -ROWS])
        for (const o of warm(d) > 0 || k < 2 ? [0.7, 3.1] : [1.5]) {
          const x0 = lat - 0.24, x1 = lat + 0.24, s0 = a + o, s1 = s0 + 1.75;
          fab.sheet(place(s0, x1, 6.32), place(s1, x1, 6.32), place(s1, x0, 6.32), place(s0, x0, 6.32), { tint: c, flat: 5 });
          for (const [s, t, e] of [[s0, -1, 6.32], [s1, 1, 6.32]] as const) fab.sheet(place(s, t < 0 ? x1 : x0, e), place(s, t < 0 ? x0 : x1, e), place(s, t < 0 ? x0 : x1, 6.46), place(s, t < 0 ? x1 : x0, 6.46), { tint: c, flat: 2.2 });
        }
      // Lit posters go by faster than they can be read.
      if (k % 6 === 5) {
        const n = ((k + 1) / 6 * 3 + 1) % 8, m = (n + 5) % 8, uv = (i: number): readonly [number, number, number, number] => [(i % 2) / 2 + 0.004, 1 - ((i >> 1) + 1) / 4 + 0.004, (i % 2) / 2 + 0.496, 1 - (i >> 1) / 4 - 0.004];
        const poster = (i: number): Look => ({ skin: Skin.Posters, emit: 1.2, flat: 0.1, uv: uv(i) }), c = a - 0.2, d = b + 0.2;
        const lc = wallL(c), ld = wallL(d), rc = wallR(c), rd = wallR(d);
        fab.sheet(place(c, lc - 0.09, 1.85), place(d, ld - 0.09, 1.85), place(d, ld - 0.09, 4.4), place(c, lc - 0.09, 4.4), poster(n));
        fab.sheet(place(d, rd + 0.09, 1.85), place(c, rc + 0.09, 1.85), place(c, rc + 0.09, 4.4), place(d, rd + 0.09, 4.4), poster(m));
      }
      // Way out every 30 m on one side and a telephone with an extinguisher on the other: signs that stick out, so a driver sees them.
      if (k % 3 === 1) {
        const way = k % 6 === 1 ? 1 : -1, s = a + 2.5;
        for (const side of [1, -1] as const) {
          const wall = side > 0 ? wallL(s) : -wallR(s), exit = side === way, sign = (i: number): Look => ({ skin: Skin.Panels, emit: 1.5, flat: 0.12, uv: [i / 4 + 0.003, 0.253, (i + 1) / 4 - 0.003, 0.372] });
          const on = (s0: number, s1: number, y0: number, y1: number, out: number, look: Look): void => {
            const [p, q] = side > 0 ? [s0, s1] : [s1, s0];
            fab.sheet(place(p, side * (wall - out), y0), place(q, side * (wall - out), y0), place(q, side * (wall - out), y1), place(p, side * (wall - out), y1), look);
          };
          const flag = (at: number, y: number, i: number, back: number): void => {
            const near = side * (wall - 1.3), far = side * (wall - 0.05), [p, q] = side > 0 ? [far, near] : [near, far];
            fab.sheet(place(at, p, y), place(at, q, y), place(at, q, y + 0.62), place(at, p, y + 0.62), sign(i));
            fab.sheet(place(at + 0.08, q, y), place(at + 0.08, p, y), place(at + 0.08, p, y + 0.62), place(at + 0.08, q, y + 0.62), sign(back));
          };
          if (exit) {
            // A door in a frame of its own light.
            on(s - 0.85, s + 0.85, 0.1, 2.5, 0.04, { tint: [0.10, 1.0, 0.45], flat: 0.95 });
            on(s - 0.7, s + 0.7, 0.1, 2.38, 0.06, { skin: Skin.Panels, tint: [0.4, 0.4, 0.4], emit: 0.22, uv: [0.008, 0.360, 0.016, 0.368] });
            on(s - 0.62, s + 0.62, 1.55, 2.15, 0.08, sign(side > 0 ? 0 : 1));
            flag(s - 0.95, 2.75, side > 0 ? 1 : 0, side > 0 ? 0 : 1);
          } else {
            on(s - 0.95, s + 0.95, 0.1, 2.5, 0.05, { tint: [0.05, 0.055, 0.07] });
            on(s - 0.8, s - 0.05, 1.0, 1.4, 0.09, sign(2));
            on(s + 0.1, s + 0.8, 1.0, 1.4, 0.09, sign(3));
            on(s - 0.95, s + 0.95, 2.42, 2.52, 0.08, { tint: [1, 0.45, 0.08], flat: 1.3 });
            flag(s - 0.95, 2.75, 2, 2);
          }
        }
      }
      // Rings of light, from the blue of the bay to the gold of the old town.
      if (k % 6 === 2) {
        const ring: Look = { tint: RINGS[(k - 2) / 6], flat: 1.3 }, s0 = a + 2.4, s1 = s0 + 0.2;
        const pts: [number, number][] = [[wallR(s0) + 0.09, 0.15], [wallR(s0) + 0.09, 5.36], [wallR(s0) + 1.64, 6.42], [wallL(s0) - 1.64, 6.42], [wallL(s0) - 0.09, 5.36], [wallL(s0) - 0.09, 0.15]];
        for (let i = 0; i + 1 < pts.length; i++) {
          const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
          fab.sheet(place(s1, x0, y0), place(s0, x0, y0), place(s0, x1, y1), place(s1, x1, y1), ring);
        }
      }
      // Fans that keep the air moving, two and two under the ceiling.
      if (k % 8 === 3)
        for (const lat of [1.15, -1.15]) {
          track.frameAt(a + 1, f);
          fab.at(f.x + f.lx * lat, f.y, f.z + f.lz * lat, Math.atan2(f.tx, f.tz), f.y);
          fab.pipe([0, 5.78, 0], [0, 5.78, 2.9], 0.46, 10, { tint: [0.42, 0.45, 0.48] }, GRILLE);
          for (const z of [-0.02, 2.92]) fab.pipe([0, 5.78, z - 0.07], [0, 5.78, z + 0.07], 0.54, 10, { tint: [0.95, 0.55, 0.12] }, GRILLE);
          for (const z of [0.5, 2.4]) fab.box(0, 6.15, z, 0.7, 0.4, 0.12, IRON, null);
        }
      // What comes next, over both lanes.
      if (k === 22) {
        const wide = 7.2, y = 4.62, high = 0.9;
        fab.sheet(place(a, wide / 2, y - 0.06), place(a, -wide / 2, y - 0.06), place(a, -wide / 2, y + high * 1.06), place(a, wide / 2, y + high * 1.06), { tint: [0.05, 0.05, 0.06] });
        for (const x of [wide / 4, -wide / 4]) fab.sheet(place(a - 0.05, x + wide / 4 - 0.06, y), place(a - 0.05, x - wide / 4 + 0.06, y), place(a - 0.05, x - wide / 4 + 0.06, y + high), place(a - 0.05, x + wide / 4 - 0.06, y + high), { skin: Skin.Panels, emit: 1.2, flat: 0.12, uv: [0.501, 0.129, 0.999, 0.246] });
        fab.sheet(place(a + 0.05, -wide / 2, y - 0.06), place(a + 0.05, wide / 2, y - 0.06), place(a + 0.05, wide / 2, y + high * 1.06), place(a + 0.05, -wide / 2, y + high * 1.06), { tint: [0.05, 0.05, 0.06] });
      }
      track.frameAt(a, f);

      // The hotel above and beside it.
      const [tw, th] = SPAN[Skin.Hotel], front = (side: number): void => {
        const look: Look = { skin: Skin.Hotel, tint: [0.86, 0.72, 0.60], emit: 1.5, uv: [(k * step) / tw, 0, ((k + 1) * step) / tw, (TALL - 5) / th], cuts: [1, 3] }, base: Look = { skin: Skin.Lobbies, emit: 1.45, uv: [(k % 2) / 2 + 0.001, (k >> 1) % 2 ? 0.001 : 0.501, (k % 2) / 2 + 0.499, (k >> 1) % 2 ? 0.499 : 0.999] };
        const p = side > 0 ? ([b, a] as const) : ([a, b] as const), y0 = -4;
        const q = (y: number): [P3, P3] => [place(p[0], side * DEEP, y), place(p[1], side * DEEP, y)];
        const [l0, r0] = q(y0), [l1, r1] = q(0), [l2, r2] = q(5), [l3, r3] = q(TALL);
        fab.sheet(l0, r0, r1, l1, { tint: [0.1, 0.1, 0.12] });
        fab.sheet(l1, r1, r2, l2, base);
        fab.sheet(l2, r2, r3, l3, look);
      };
      front(1);
      front(-1);
      fab.sheet(place(a, DEEP, TALL), place(a, -DEEP, TALL), place(b, -DEEP, TALL), place(b, DEEP, TALL), { tint: [0.09, 0.09, 0.12] });
    }
    for (const { s, out } of ends) {
      const fab = site.at(s), la = wallL(s), ra = wallR(s);
      track.frameAt(s, f);
      fab.at(f.x, f.y, f.z, Math.atan2(f.tx, f.tz), f.y);
      const z = out * 0.05;
      const face = (x0: number, x1: number, y0: number, y1: number, look: Look, d = 0): void => {
        const e = z + out * d;
        // Seen by those who come towards it: from behind on the way in.
        if (out < 0) fab.quad([x1, y0, e], [x0, y0, e], [x0, y1, e], [x1, y1, e], look);
        else fab.quad([x0, y0, e], [x1, y0, e], [x1, y1, e], [x0, y1, e], look);
      };
      const stone: Look = { skin: Skin.Steel, tint: [0.80, 0.66, 0.54], uv: [0, 0, 2, 1], cuts: [3, 2] };
      face(la, DEEP, -4, 9.6, stone);
      face(-DEEP, ra, -4, 9.6, stone);
      face(ra, la, 6.5, 9.6, stone);
      const [tw, th] = SPAN[Skin.Hotel];
      face(-DEEP, DEEP, 9.6, TALL, { skin: Skin.Hotel, tint: [0.86, 0.72, 0.60], emit: 1.5, uv: [0, 0, Math.round(((DEEP * 2) / tw) * 8) / 8, (TALL - 9.6) / th], cuts: [5, 3] });
      // A frame of neon around the mouth, the name above it.
      for (const [grow, c] of [[0.35, PINK], [0.95, CYAN]] as const) {
        const t = 0.17, look: Look = { tint: c, flat: 1.35 };
        face(la + grow, la + grow + t, 0, 6.6 + grow, look, 0.1);
        face(ra - grow - t, ra - grow, 0, 6.6 + grow, look, 0.1);
        face(ra - grow - t, la + grow + t, 6.6 + grow, 6.6 + grow + t, look, 0.1);
      }
      face(-13, 13, 10.4, 14.4, { tint: [0.03, 0.03, 0.05], flat: 1 }, 0.3);
      face(-12.6, 12.6, 10.8, 13.95, title(1), 0.4);
      fab.box(0, 9.4, out * 0.8, DEEP * 2 + 1, 0.5, 1.8, { tint: [0.9, 0.76, 0.6] }).box(0, TALL, 0, DEEP * 2 + 1.2, 0.9, 1.4, { tint: GOLD, flat: 0.9 });
      for (const x of [-19, 19]) fab.post(x, TALL, out * -4, 4, 4, 5, 8, { skin: Skin.Hotel, tint: [0.86, 0.72, 0.6], emit: 1.6, uv: [0, 0, 0.125, 0.25] }).post(x, TALL + 5, out * -4, 4.6, 0.2, 5.5, 8, { tint: [0.12, 0.30, 0.26], flat: 0.7 });
    }
  };
};

/** The church on the hill, an arch over the lane, and cypresses. */
const oldTown: Plan = (site) => {
  const { track, lamps, glows, rng, f } = site;
  const c = { x: -352, z: -506, yaw: 0.35 };
  const y = 13.2, solid = site.claim(c.x, c.z, c.yaw, 14, 34, y - 6, y + 34, 5);
  for (const [a, b] of [[-9, 19], [9, 19], [-9, 2], [9, 2]] as const) lamps.add(c.x + Math.cos(c.yaw) * a + Math.sin(c.yaw) * b, y + 0.6, c.z - Math.sin(c.yaw) * a + Math.cos(c.yaw) * b, [1, 0.74, 0.42], 90, 40);
  glows.add(c.x + Math.sin(c.yaw) * 13, y + 25.5, c.z + Math.cos(c.yaw) * 13, 4.5, [1, 0.72, 0.38], 0.5, y);
  const s = 3182;
  track.frameAt(s, f);
  const arch = { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.tx, f.tz), l: f.barrierLeft + 0.6, r: f.barrierRight - 0.6 };
  lamps.add(f.x, f.y + 5.7, f.z, [1, 0.55, 0.22], 36, 26);
  glows.add(f.x, f.y + 5.6, f.z, 1.7, [1, 0.55, 0.22], 0.9, f.y);
  for (const side of [1, -1]) site.hulls.push({ x: f.x + f.lx * side * 11.6, z: f.z + f.lz * side * 11.6, cos: Math.cos(arch.yaw), sin: Math.sin(arch.yaw), w: 5, d: 4, y0: f.y - 3, y1: f.y + 12 });
  const trees: { x: number; y: number; z: number; h: number; s: number }[] = [];
  for (let k = OLD_TOWN.from; k < OLD_TOWN.to; k += 13)
    for (const side of [1, -1] as const) {
      if (rng() < 0.35) continue;
      const b = site.beside(k, side, 14 + rng() * 9);
      if (site.claim(b.x, b.z, 0, 2, 2, b.y - 1, b.y + 6, 3)) trees.push({ x: b.x, y: b.y, z: b.z, h: 7 + rng() * 6, s: k });
    }
  return () => {
    const plaster: Look = { skin: Skin.Steel, tint: [1.0, 0.90, 0.74], cuts: [2, 3] }, tile: Look = { tint: [0.4, 0.15, 0.09] };
    if (solid) {
      const b = site.at(3040);
      b.at(c.x, y, c.z, c.yaw, y);
      b.box(0, -6, -4, 11.5, 16, 24, plaster);
      b.quad([-6.4, 9.8, 8.6], [0, 15, 8.6], [0, 15, -16.6], [-6.4, 9.8, -16.6], tile).quad([0, 15, 8.6], [6.4, 9.8, 8.6], [6.4, 9.8, -16.6], [0, 15, -16.6], tile);
      b.quad([-5.8, 10, 8.1], [5.8, 10, 8.1], [0, 14.8, 8.1], [0, 14.8, 8.1], plaster);
      b.box(0, -6, 12.6, 6.6, 31, 6.6, plaster).box(0, 25, 12.6, 7.6, 0.7, 7.6, plaster);
      b.post(0, 25.7, 12.6, 5, 0.1, 9.5, 4, tile);
      for (const [x, z, w, d] of [[0, 15.95, 2.1, 0.12], [3.35, 12.6, 0.12, 2.1], [-3.35, 12.6, 0.12, 2.1]] as const) b.box(x, 18.4, z, w, 4.6, d, { tint: [1, 0.72, 0.36], flat: 1.9 });
      // The clock.
      b.post(0, 14.6, 15.9, 0, 0, 0, 3, plaster);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * 6.283, a1 = ((k + 1) / 12) * 6.283, r = 1.5;
        b.quad([0, 15.2, 16], [Math.sin(a1) * r, 15.2 + Math.cos(a1) * r, 16], [Math.sin(a) * r, 15.2 + Math.cos(a) * r, 16], [Math.sin(a) * r, 15.2 + Math.cos(a) * r, 16], { tint: [1, 0.93, 0.74], flat: 1.7 });
      }
      b.beam([0, 15.2, 16.1], [0.5, 16.2, 16.1], 0.16, IRON).beam([0, 15.2, 16.1], [-0.85, 14.6, 16.1], 0.13, IRON);
      for (let k = -14; k < 8; k += 5) for (const x of [5.8, -5.8]) b.box(x, 2.6, k, 0.12, 4.4, 1.3, { tint: [1, 0.62, 0.3], flat: 1.2 });
    }
    const a = site.at(s), stone: Look = { skin: Skin.Steel, tint: [0.92, 0.76, 0.58], cuts: [2, 2] };
    a.at(arch.x, arch.y, arch.z, arch.yaw, arch.y);
    const w = arch.l - arch.r, m = (arch.l + arch.r) / 2;
    for (const x of [arch.l + 2, arch.r - 2]) a.box(x, -3, 0, 4, 13.6, 3.4, stone).box(x, 10.6, 0, 4.7, 0.6, 4.1, stone).post(x, 11.2, 0, 2.6, 0.1, 3, 4, tile);
    a.box(m, 8.4, 0, w, 2.2, 3.0, stone, { tint: [0.36, 0.14, 0.09] });
    // A round bow under the beam.
    let last: P3 | null = null;
    for (let k = 0; k <= 10; k++) {
      const t = (k / 10) * Math.PI, p: P3 = [m + (Math.cos(t) * w) / 2, 5.6 + Math.sin(t) * 2.9, 0];
      if (last)
        for (const z of [1.5, -1.5]) {
          const q: [P3, P3, P3, P3] = [[last[0], last[1], z], [p[0], p[1], z], [p[0], 8.6, z], [last[0], 8.6, z]];
          if (z > 0) a.quad(q[1], q[0], q[3], q[2], stone);
          else a.quad(...q, stone);
        }
      if (last) a.quad([last[0], last[1], -1.5], [last[0], last[1], 1.5], [p[0], p[1], 1.5], [p[0], p[1], -1.5], stone);
      last = p;
    }
    a.beam([0, 8.2, 0], [0, 6, 0], 0.05, IRON).box(0, 5.4, 0, 0.36, 0.55, 0.36, { tint: [1, 0.55, 0.22], flat: 5 });
    for (const t of trees) {
      const b = site.at(t.s);
      b.at(t.x, t.y, t.z, t.h, t.y).post(0, -0.6, 0, 0.16, 0.14, 1.6, 4, IRON).post(0, 0.7, 0, 0.55, 1.0, t.h * 0.3, 6, { tint: [0.09, 0.17, 0.08] }).post(0, 0.7 + t.h * 0.3, 0, 1.0, 0.03, t.h * 0.7, 6, { tint: [0.09, 0.17, 0.08] });
    }
  };
};

/** Marshals at their posts, spectators at the fences, a few yachts. */
const people: Plan = (site, crowd) => {
  const { lamps, glows, rng } = site;
  const posts = ROADSIDE.marshals.map(({ s, side }) => {
    const b = site.beside(s, side, 2.7);
    site.hulls.push({ x: b.x, z: b.z, cos: Math.cos(b.yaw), sin: Math.sin(b.yaw), w: 2.4, d: 3, y0: b.y, y1: b.y + 3 });
    lamps.add(b.x + b.inX * 0.4, b.y + 2.6, b.z + b.inZ * 0.4, WHITE, 9, 12);
    return { ...b, s, side };
  });
  const yachts = [[330, 262, 0.4], [366, 258, 0.5], [402, 268, 0.3], [560, 300, 1.2], [700, 320, 2.2], [905, 200, 0.9], [420, -250, 1.4], [380, -290, 0.2], [500, -270, 2.0], [330, -260, 1.1], [560, -250, 0.6], [60, 262, 1.6], [120, 250, 1.5], [180, 246, 1.4], [600, 470, 0.3], [250, 420, 1.9]] as const;
  for (const [x, z] of yachts) glows.add(x, 9.6, z, 1.5, WHITE, 0.9, 0);
  return () => {
    for (const { x, y, z, yaw, s, side, inX, inZ } of posts) {
      const f = site.at(s), orange: Look = { tint: [1, 0.26, 0.05] };
      f.at(x, y, z, yaw, y);
      f.box(side * 0.2, -0.4, 0, 2.2, 1.2, 2.6, { tint: [0.4, 0.38, 0.4] }).box(-side * 0.92, 0.8, 0, 0.08, 1.0, 2.6, orange).box(side * 1.25, 0.8, 0, 0.08, 1.9, 2.6, { tint: [0.8, 0.76, 0.7] }).box(side * 0.2, 2.75, 0, 2.6, 0.12, 3, orange);
      for (const k of [-1.2, 1.2]) f.box(-side * 0.85, 0.8, k, 0.08, 2, 0.08, IRON);
      // Light panel that shows green: the road is clear.
      f.box(-side * 1.0, 1.95, 0, 0.1, 0.7, 0.9, { tint: [0.1, 1, 0.35], flat: 2.2 });
      crowd.person(x, y + 0.8, z + 0.01, -inZ, inX);
    }
    crowd.line(3520, 3680, -1, 2.8, 1.5);
    crowd.line(3530, 150, 1, 2.8, 1.1);
    crowd.line(208, 286, 1, 3.2, 0.9, 2);
    crowd.line(300, 462, 1, 2.6, 2.4);
    crowd.line(300, 462, -1, 2.6, 2.4);
    crowd.line(520, 600, -1, 3.2, 1.2);
    crowd.line(640, 1380, 1, 3.4, 9);
    crowd.line(1430, 1520, -1, 3.4, 0.7, 2);
    crowd.line(2826, 2888, 1, 2.6, 1.0);
    crowd.line(2940, 3110, -1, 2.4, 1.7);
    crowd.line(3420, 3500, -1, 2.6, 1.4);
    for (const [x, z, yaw] of yachts) {
      const b = site.at(site.nearest(x, z).s), k = 0.8 + rng() * 0.6, hull: Look = { tint: [0.9, 0.9, 0.95], flat: 0.42 };
      b.at(x, SEA_Y, z, yaw, SEA_Y);
      for (const m of [1, -1]) {
        const p: P3[] = [[m * 1.5 * k, 0, -5 * k], [m * 1.6 * k, 1.3 * k, -5 * k], [m * 1.6 * k, 1.4 * k, 2 * k], [m * 1.4 * k, 0, 2 * k], [0, 1.7 * k, 7 * k], [0, 0.2, 6 * k]];
        if (m > 0) b.quad(p[3], p[0], p[1], p[2], hull).quad(p[5], p[3], p[2], p[4], hull);
        else b.quad(p[0], p[3], p[2], p[1], hull).quad(p[3], p[5], p[4], p[2], hull);
      }
      b.quad([1.5 * k, 0, -5 * k], [-1.5 * k, 0, -5 * k], [-1.6 * k, 1.3 * k, -5 * k], [1.6 * k, 1.3 * k, -5 * k], hull);
      b.box(0, 1.3 * k, -1 * k, 2.3 * k, 1.1 * k, 4.6 * k, { tint: [1, 0.78, 0.46], flat: 1.3 }, hull).beam([0, 1.3, 1 * k], [0, 9.6, 1 * k], 0.12, hull);
    }
  };
};

const PLANS: readonly Plan[] = [start, arches, tunnel, oldTown, port, liner, bridge, palms, people];

/** Claims the ground of all landmarks and lets them shine. What it returns builds them. */
export function planLandmarks(site: Site, crowd: Crowd): () => void {
  const builders = PLANS.map((plan) => plan(site, crowd));
  return () => builders.forEach((build) => build());
}
