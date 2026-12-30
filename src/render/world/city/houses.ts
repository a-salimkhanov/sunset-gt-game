import type { RGB } from '../materials';
import type { Range } from '../roadside';
import { SPAN, Skin, TALL, WIDE } from './atlas';
import { tiles, type Fabric, type Look } from './fabric';
import type { Site } from './site';

type WallSkin = Skin.Office | Skin.Flats | Skin.Hotel | Skin.Old | Skin.Tower;

const lin = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16), f = (v: number): number => ((v / 255 + 0.055) / 1.055) ** 2.4;
  return [f(n >> 16), f((n >> 8) & 255), f(n & 255)];
};
const NEON: Record<string, RGB> = { pink: lin('#ff2f8e'), cyan: lin('#22e6ff'), amber: lin('#ffa12e'), lime: lin('#7dff4a'), red: lin('#ff3b30'), violet: lin('#a35bff'), white: lin('#fff0d8'), blue: lin('#3f7bff') };

/** A building before it is built: the light of its windows and signs has to be known first. */
interface House {
  s: number;
  x: number;
  z: number;
  yaw: number;
  /** Height of the pavement in front of it. */
  y: number;
  w: number;
  d: number;
  h: number;
  skin: WallSkin;
  tint: RGB;
  /** Row of the shop skin, -1 for none. */
  shop: number;
  /** Shop windows on the front and on the walls at local +X and -X, see `chooseFronts`. */
  fronts: readonly number[][];
  /** Sign over the shop and one that hangs from the wall: rows of the sign skins, -1 for none. */
  wide: number;
  tall: number;
  /** Which end of the front the hanging sign is at. */
  end: 1 | -1;
  poster: number;
  roof: 'flat' | 'tiles';
  glow: number;
}

interface Street {
  zone: Range;
  side: 1 | -1;
  /** Metres from the barrier to the front. */
  setback: number;
  width: readonly [number, number];
  height: readonly [number, number];
  depth: readonly [number, number];
  gap: readonly [number, number];
  skins: readonly WallSkin[];
  tints: readonly string[];
  shops: readonly number[];
  wide: number;
  tall: number;
  poster: number;
  roof?: 'tiles';
}

const PASTEL = ['#f4cdbc', '#f0dcb4', '#c9dfd6', '#d9cbe6', '#f1e6d8', '#e8b9b0'];
const TOWN = ['#e9b98a', '#e2946c', '#f0d6a4', '#d9a7a0', '#efe0c4', '#c98a6a'];
const CITY = ['#c9c4cc', '#aeb6c8', '#d8cbbd', '#b9a8b4', '#a7b4b8'];

const STREETS: readonly Street[] = [
  // Avenue.
  { zone: { from: 3490, to: 186 }, side: 1, setback: 10.5, width: [19, 31], height: [24, 46], depth: [16, 20], gap: [0, 1.5], skins: [Skin.Office, Skin.Hotel, Skin.Flats, Skin.Office], tints: CITY, shops: [0, 1, 0, 3, 2], wide: 0.85, tall: 0.75, poster: 0.4 },
  { zone: { from: 3500, to: 3682 }, side: -1, setback: 10.5, width: [18, 28], height: [22, 40], depth: [16, 20], gap: [0, 1.5], skins: [Skin.Hotel, Skin.Office, Skin.Flats], tints: CITY, shops: [1, 0, 3], wide: 0.85, tall: 0.75, poster: 0.4 },
  { zone: { from: 3682, to: 30 }, side: -1, setback: 26, width: [22, 32], height: [30, 52], depth: [16, 20], gap: [0, 1.5], skins: [Skin.Office, Skin.Hotel], tints: CITY, shops: [], wide: 0, tall: 0.8, poster: 0.8 },
  { zone: { from: 34, to: 176 }, side: -1, setback: 10.5, width: [18, 28], height: [22, 40], depth: [16, 20], gap: [0, 1.5], skins: [Skin.Hotel, Skin.Office, Skin.Flats], tints: CITY, shops: [1, 0, 2], wide: 0.9, tall: 0.8, poster: 0.4 },
  // Night market.
  { zone: { from: 190, to: 300 }, side: 1, setback: 9, width: [14, 22], height: [18, 34], depth: [14, 17], gap: [0, 1], skins: [Skin.Flats, Skin.Office], tints: CITY, shops: [1, 2], wide: 0.9, tall: 0.9, poster: 0.3 },
  { zone: { from: 300, to: 466 }, side: 1, setback: 5.2, width: [9, 15], height: [11, 24], depth: [12, 15], gap: [0, 0.5], skins: [Skin.Flats, Skin.Old, Skin.Flats], tints: ['#d8b4a0', '#c9a79a', '#b8a8a8', '#d9c4a8'], shops: [1, 2, 1], wide: 0.8, tall: 1, poster: 0.1 },
  { zone: { from: 186, to: 466 }, side: -1, setback: 5.2, width: [9, 15], height: [11, 24], depth: [12, 15], gap: [0, 0.5], skins: [Skin.Old, Skin.Flats, Skin.Flats], tints: ['#d8b4a0', '#c9a79a', '#b8a8a8', '#d9c4a8'], shops: [2, 1, 1], wide: 0.8, tall: 1, poster: 0.1 },
  // Hotels along the bay.
  { zone: { from: 500, to: 1384 }, side: 1, setback: 13, width: [26, 42], height: [17, 36], depth: [15, 20], gap: [5, 15], skins: [Skin.Hotel, Skin.Hotel, Skin.Flats], tints: PASTEL, shops: [3, 1, 3], wide: 0.7, tall: 0.6, poster: 0.12 },
  // Before the tunnel and after it.
  { zone: { from: 2700, to: 2806 }, side: 1, setback: 8, width: [15, 22], height: [16, 28], depth: [13, 16], gap: [0, 1], skins: [Skin.Hotel, Skin.Flats], tints: CITY, shops: [3, 1], wide: 0.6, tall: 0.6, poster: 0.2 },
  { zone: { from: 2700, to: 2830 }, side: -1, setback: 8, width: [15, 22], height: [14, 24], depth: [13, 16], gap: [0, 1], skins: [Skin.Hotel, Skin.Flats], tints: CITY, shops: [3, 1], wide: 0.6, tall: 0.6, poster: 0.2 },
  // Old town.
  { zone: { from: 2816, to: 3496 }, side: 1, setback: 3.6, width: [8, 14], height: [6.5, 13], depth: [9, 12], gap: [0, 0.6], skins: [Skin.Old], tints: TOWN, shops: [2, 1, -1, -1], wide: 0.12, tall: 0.10, poster: 0, roof: 'tiles' },
  { zone: { from: 2836, to: 3496 }, side: -1, setback: 3.6, width: [8, 14], height: [6.5, 13], depth: [9, 12], gap: [0, 0.6], skins: [Skin.Old], tints: TOWN, shops: [1, -1, 2, -1], wide: 0.12, tall: 0.10, poster: 0, roof: 'tiles' },
];

const SHOP_LIGHT: readonly RGB[] = [lin('#ffdfe6'), lin('#ff9a58'), lin('#ffe0b0'), lin('#ffcf90')];
const SHOP_H = 4.4;
/** What moves in between shops of a kind. */
const NEXT_DOOR = [1, 2, 1, 1];
/** Windows painted per kind of shop. */
const WINDOWS = 4;
/** Along a street the same window does not come back within this many shops. */
export const APART = 4;

/**
 * Windows for the walls of one house, as kind * WINDOWS + window, left to right as seen from the road. `street` holds
 * the fronts already chosen along this side of the street and grows by those of this house. `along`: whether the
 * houses are planned from left to right.
 */
function chooseFronts(street: number[], shop: number, w: number, d: number, seed: number, along: boolean): number[][] {
  const count = (len: number): number => Math.max(1, Math.round(len / 6));
  const next = (used: readonly number[], q: number): number => {
    const all = Array.from({ length: WINDOWS * 2 }, (_, i) => ((i + q * 3) % WINDOWS) + WINDOWS * ((q % 3 === 2) !== (i >= WINDOWS) ? NEXT_DOOR[shop] : shop));
    // The first choice that nobody near has; with too few windows for that, the one seen longest ago.
    return all.find((c) => !used.slice(-APART).includes(c)) ?? all.reduce((a, b) => (used.lastIndexOf(b) < used.lastIndexOf(a) ? b : a));
  };
  const start = Math.floor(seed * 97), front = count(w), row: number[] = [];
  for (let k = 0; k < front; k++) {
    const c = next(street, start + k);
    street.push(c);
    if (along) row.push(c);
    else row.unshift(c);
  }
  const side = (used: number[], from: number): number[] => Array.from({ length: count(d) }, (_, k) => (used.push(next(used, from + k)), used[used.length - 1]));
  // The wall at +X goes on where the front ends, the other one comes up to where it starts.
  const right = side([...row], start + 1);
  return [row, right, side([...row].reverse(), start + 2).reverse()];
}
const WIDE_COLOUR: readonly RGB[] = [NEON.pink, NEON.cyan, NEON.white, NEON.violet, NEON.amber, NEON.lime, NEON.pink, NEON.red];
const TALL_COLOUR: readonly RGB[] = [NEON.pink, NEON.red, NEON.amber, NEON.cyan, NEON.red, NEON.lime, lin('#38ff8e'), NEON.violet];

/** Chooses houses for every street and lets their shops and signs shine. */
export function planHouses(site: Site): House[] {
  const { track, rng, pick, range, lamps, glows } = site, out: House[] = [];
  /** Shop windows so far on each side: one street goes over into the next. */
  const windows = { 1: [] as number[], [-1]: [] as number[] };
  let n = 0;
  for (const st of STREETS) {
    const len = track.wrap(st.zone.to - st.zone.from);
    for (let d = 0; d < len; ) {
      const w = range(...st.width), depth = range(...st.depth);
      const s0 = track.wrap(st.zone.from + d);
      const f = track.frameAt(s0, site.f), front = (st.side > 0 ? f.barrierLeft : -f.barrierRight) + st.setback;
      // Houses on the outside of a bend cover more road than those on the inside.
      const stretch = Math.max(0.35, 1 - f.curvature * st.side * front);
      const s = track.wrap(s0 + w / 2 / stretch);
      d += (w + range(...st.gap)) / stretch;
      const b = site.beside(s, st.side, st.setback + depth / 2);
      // Local +Z looks at the road.
      const yaw = Math.atan2(b.inX, b.inZ), h = range(...st.height);
      const y = site.beside(s, st.side, st.setback - 1).y;
      if (!site.claim(b.x, b.z, yaw, w, depth, y - 8, y + h, 3.4)) continue;
      const has = (p: number): boolean => rng() < p;
      const house: House = {
        s, x: b.x, z: b.z, yaw, y, w, d: depth, h, skin: pick(st.skins), tint: lin(pick(st.tints)), shop: st.shops.length ? pick(st.shops) : -1, fronts: [],
        wide: has(st.wide) && w > 8 ? n % WIDE.length : -1, tall: has(st.tall) && h > 9 ? (n * 3 + 1) % TALL.length : -1, end: st.side > 0 ? -1 : 1, poster: has(st.poster) ? n % 8 : -1, roof: st.roof ?? 'flat', glow: rng(),
      };
      n++;
      // From the road, local +X is ahead along the lap on the left side of it and behind on the right.
      if (house.shop >= 0) house.fronts = chooseFronts(windows[st.side], house.shop, w, depth, house.glow, st.side > 0);
      out.push(house);
      const ahead = (across: number, away: number, up: number): [number, number, number] => [b.x + Math.cos(yaw) * across + Math.sin(yaw) * (depth / 2 + away), y + up, b.z - Math.sin(yaw) * across + Math.cos(yaw) * (depth / 2 + away)];
      if (house.shop >= 0) for (let k = -w / 2 + 4; k < w / 2; k += 8) lamps.add(...ahead(k, 1.4, 2.6), SHOP_LIGHT[house.shop], 9, 15);
      if (house.wide >= 0) {
        lamps.add(...ahead(0, 1.8, 5.4), WIDE_COLOUR[house.wide], 26, 26);
        glows.add(...ahead(0, 0.9, 5.4), 4.6, WIDE_COLOUR[house.wide], 0.30, y);
      }
      if (house.tall >= 0) {
        const up = Math.min(h - 5, 11);
        lamps.add(...ahead((house.end * w) / 2 - house.end * 0.6, 1.6, up), TALL_COLOUR[house.tall], 34, 30);
        glows.add(...ahead((house.end * w) / 2 - house.end * 0.6, 1.2, up), 4.8, TALL_COLOUR[house.tall], 0.32, y);
      }
    }
  }
  return out;
}

/** Side walls and front with windows, a flat roof with what stands on roofs, or a tiled one. */
export function buildHouses(site: Site, houses: readonly House[]): void {
  for (const o of houses) {
    const f = site.at(o.s);
    f.at(o.x, o.y, o.z, o.yaw, o.y);
    const { w, d, h, skin, tint } = o, shop = o.shop >= 0, base = shop ? SHOP_H + 0.5 : 0, x = w / 2, z = d / 2;
    const shiftU = Math.floor(o.glow * 8) / 8, shiftV = Math.floor(o.glow * 64) / 8;
    // Whole windows only: the skin is stretched a little to fit the wall.
    const [tw, th] = SPAN[skin], cols = skin === Skin.Old ? 4 : skin === Skin.Tower ? 16 : 8, rows = cols;
    const fit = (len: number, span: number, count: number): number => Math.max(1, Math.round((len / span) * count)) / count;
    const face = (len: number, k: number): Look => ({ skin, tint, emit: skin === Skin.Old ? 1.5 : 1.35, uv: [shiftU + k, shiftV, shiftU + k + fit(len, tw, cols), shiftV + fit(h - base, th, rows)], cuts: [Math.max(1, Math.round(len / 9)), Math.max(2, Math.min(4, Math.round(h / 6)))] });
    f.quad([-x, base, z], [x, base, z], [x, h, z], [-x, h, z], face(w, 0));
    f.quad([x, base, z], [x, base, -z], [x, h, -z], [x, h, z], face(d, 0.25));
    f.quad([-x, base, -z], [-x, base, z], [-x, h, z], [-x, h, -z], face(d, 0.5));
    f.quad([x, base, -z], [-x, base, -z], [-x, h, -z], [x, h, -z], { ...face(w, 0.125), cuts: [1, 1] });
    if (shop) {
      // Shop next to shop, every one of them somebody else's.
      o.fronts.forEach((row, side) => {
        const at = (u: number): [number, number] => (side === 0 ? [-x + u * w, z] : side === 1 ? [x, z - u * d] : [-x, -z + u * d]);
        row.forEach((c, k) => {
          const cell = c % WINDOWS, u = (cell % 2) / 2, v = cell < 2 ? 0.5 : 0, [x0, z0] = at(k / row.length), [x1, z1] = at((k + 1) / row.length);
          f.quad([x0, 0, z0], [x1, 0, z1], [x1, SHOP_H, z1], [x0, SHOP_H, z0], { skin: Skin.Shops + Math.floor(c / WINDOWS), emit: 1.45, uv: [u + 0.001, v + 0.001, u + 0.499, v + 0.499] });
        });
      });
      f.box(0, SHOP_H, 0, w + 0.9, 0.5, d + 0.9, { tint: [tint[0] * 0.5, tint[1] * 0.5, tint[2] * 0.5] });
    }
    // Down to the land behind, which may be lower than the street.
    for (const [ax, az, bx, bz] of [[x, z, x, -z], [x, -z, -x, -z], [-x, -z, -x, z], [-x, z, x, z]] as const) f.quad([ax, -8, az], [bx, -8, bz], [bx, 0, bz], [ax, 0, az], { tint: [0.12, 0.11, 0.13] });
    if (o.roof === 'tiles') gable(f, w, h, d, o.glow, tint);
    else roof(f, o);

    // One sign in eight has seen better days.
    const worn = Math.floor(o.glow * 1000) % 8 === 3 ? 0.1 + o.glow : 0;
    if (o.wide >= 0) {
      const v1 = 1 - o.wide / 8, sw = Math.min(w * 0.8, 15), sh = sw / 8;
      f.box(0, 5.0, z + 0.32, sw + 0.2, sh + 0.2, 0.3, { tint: [0.05, 0.05, 0.06] });
      f.quad([-sw / 2, 5.1, z + 0.5], [sw / 2, 5.1, z + 0.5], [sw / 2, 5.1 + sh, z + 0.5], [-sw / 2, 5.1 + sh, z + 0.5], { skin: Skin.SignsWide, emit: 1.9, uv: [0, v1 - 0.125, 1, v1], flat: 0.15, worn });
    }
    if (o.tall >= 0) {
      // Sticks out over the pavement, so it is read by those who drive along the street.
      const room = h - 6.5, sh = Math.min(room, 11.5), sw = sh / 8, sx = o.end * (x - 0.7), u = o.tall / 8, y0 = 6 + (room - sh) * 0.35;
      const uv = [u, 0, u + 0.125, 1] as const, look: Look = { skin: Skin.SignsTall, emit: 1.9, uv, flat: 0.15, worn };
      const near = z + 0.35, far = near + Math.max(1.25, sw);
      f.quad([sx + 0.13, y0, far], [sx + 0.13, y0, near], [sx + 0.13, y0 + sh, near], [sx + 0.13, y0 + sh, far], look);
      f.quad([sx - 0.13, y0, near], [sx - 0.13, y0, far], [sx - 0.13, y0 + sh, far], [sx - 0.13, y0 + sh, near], look);
      f.quad([sx - 0.13, y0, far], [sx + 0.13, y0, far], [sx + 0.13, y0 + sh, far], [sx - 0.13, y0 + sh, far], { tint: TALL_COLOUR[o.tall], flat: 1.6 });
    }
    if (o.poster >= 0) {
      // On the roof, turned to the street.
      const pw = Math.min(w * 0.72, 15), ph = pw / 2, c = o.poster % 2, r = Math.floor(o.poster / 2);
      const uv = [c / 2 + 0.004, 1 - (r + 1) / 4 + 0.004, (c + 1) / 2 - 0.004, 1 - r / 4 - 0.004] as const;
      f.quad([-pw / 2, h + 1.8, z - 1], [pw / 2, h + 1.8, z - 1], [pw / 2, h + 1.8 + ph, z - 1], [-pw / 2, h + 1.8 + ph, z - 1], { skin: Skin.Posters, emit: 1.7, uv, flat: 0.1 });
      f.quad([pw / 2, h + 1.8, z - 1.2], [-pw / 2, h + 1.8, z - 1.2], [-pw / 2, h + 1.8 + ph, z - 1.2], [pw / 2, h + 1.8 + ph, z - 1.2], { tint: [0.05, 0.05, 0.06], flat: 0.4 });
      for (const k of [-0.36, 0, 0.36]) f.beam([k * pw, h, z - 1.6], [k * pw, h + 2 + ph * 0.7, z - 1.3], 0.18, { tint: [0.08, 0.08, 0.1] });
    }
  }
}

function roof(f: Fabric, { w, d, h, tint, glow, z: seed }: House): void {
  const dark: Look = { tint: [0.10, 0.10, 0.13] }, x = w / 2, z = d / 2, pale: Look = { tint: [tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8] };
  f.quad([-x, h, z], [x, h, z], [x, h, -z], [-x, h, -z], dark);
  for (const [bx, bz, bw, bd] of [[0, z, w + 0.5, 0.5], [0, -z, w + 0.5, 0.5], [x, 0, 0.5, d], [-x, 0, 0.5, d]] as const) f.box(bx, h, bz, bw, 0.8, bd, pale);
  const r = (k: number): number => Math.abs(Math.sin(seed * 3.1 + k * 12.7 + glow * 40)) % 1;
  f.box((r(1) - 0.5) * w * 0.5, h, (r(2) - 0.5) * d * 0.3 - 1, 4 + 3 * r(3), 2.6 + r(4), 4, pale);
  if (r(5) > 0.45) f.post((r(6) - 0.5) * w * 0.6, h + 1.2, -z * 0.4, 1.3, 1.3, 2.4, 7, { tint: [0.24, 0.20, 0.18] }).post((r(6) - 0.5) * w * 0.6, h + 3.6, -z * 0.4, 1.45, 0.1, 0.9, 7, { tint: [0.2, 0.17, 0.16] });
  if (r(7) > 0.5) f.beam([x * 0.6, h, -z * 0.5], [x * 0.6, h + 7 + 5 * r(8), -z * 0.5], 0.14, dark);
}

function gable(f: Fabric, w: number, h: number, d: number, glow: number, tint: RGB): void {
  const x = w / 2 + 0.4, z = d / 2 + 0.5, up = 1.5 + (d / 2) * 0.42, tile: Look = { tint: glow < 0.5 ? [0.36, 0.13, 0.075] : [0.29, 0.12, 0.09], cuts: [2, 1] };
  f.quad([-x, h - 0.15, z], [x, h - 0.15, z], [x, h + up, 0], [-x, h + up, 0], tile).quad([x, h - 0.15, -z], [-x, h - 0.15, -z], [-x, h + up, 0], [x, h + up, 0], tile);
  const wall: Look = { tint: [tint[0] * 0.75, tint[1] * 0.7, tint[2] * 0.66] };
  f.quad([w / 2, h, d / 2], [w / 2, h, -d / 2], [w / 2, h + up - 0.2, 0], [w / 2, h + up - 0.2, 0], wall).quad([-w / 2, h, -d / 2], [-w / 2, h, d / 2], [-w / 2, h + up - 0.2, 0], [-w / 2, h + up - 0.2, 0], wall);
  if (glow > 0.35) f.box(w * 0.25, h + up * 0.3, -d * 0.12, 0.8, up + 0.6, 0.8, { tint: [0.4, 0.2, 0.14] });
}

/** Middle of downtown, inside of the lap: the towers seen from everywhere. */
const CENTRE = { x: 372, z: -36 };

/** Blocks behind the first row, the towers of downtown and the skyline on the far shores. */
export function buildSkyline(site: Site): void {
  const { rng, range, pick, downtown: f, distant, glows, coast } = site;
  const block = (x: number, z: number, yaw: number, w: number, d: number, h: number, skin: WallSkin, y: number, tint: RGB): void => {
    f.at(x, y, z, yaw, y);
    const [tw, th] = SPAN[skin], n = skin === Skin.Tower ? 16 : skin === Skin.Old ? 4 : 8, u = Math.floor(rng() * 16) / 16, v = Math.floor(rng() * 16) / 16;
    const fit = (len: number, span: number): number => Math.max(1, Math.round((len / span) * n)) / n;
    const look = (len: number, k: number): Look => ({ skin, tint, emit: 1.25, uv: [u + k, v, u + k + fit(len, tw), v + fit(h, th)], cuts: [1, 2] });
    f.box(0, -4, 0, w, 4, d, { tint: [0.1, 0.1, 0.12] }, null);
    const a = w / 2, b = d / 2;
    f.quad([-a, 0, b], [a, 0, b], [a, h, b], [-a, h, b], look(w, 0)).quad([a, 0, b], [a, 0, -b], [a, h, -b], [a, h, b], look(d, 0.25));
    f.quad([a, 0, -b], [-a, 0, -b], [-a, h, -b], [a, h, -b], look(w, 0.5)).quad([-a, 0, -b], [-a, 0, b], [-a, h, b], [-a, h, -b], look(d, 0.75));
    f.quad([-a, h, b], [a, h, b], [a, h, -b], [-a, h, -b], { tint: [0.08, 0.08, 0.11] });
  };

  // Towers first, then everything lower around them.
  for (let n = 0, tries = 0; n < 30 && tries < 700; tries++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng());
    const x = CENTRE.x + Math.cos(a) * r * 330, z = CENTRE.z + Math.sin(a) * r * 165;
    const w = range(20, 32), d = range(20, 30), h = (1 - 0.55 * r) * range(75, 165), y = site.ground(x, z), yaw = pick([0.12, 0.12 + Math.PI / 2]);
    if (site.nearest(x, z).d < 62 || !site.claim(x, z, yaw, w, d, y - 3, y + h, 30, 10)) continue;
    n++;
    const glass = rng() < 0.65;
    block(x, z, yaw, w, d, h, glass ? Skin.Tower : Skin.Office, y, glass ? [1.5, 1.6, 2.0] : lin(pick(CITY)));
    const line = pick([NEON.cyan, NEON.pink, NEON.blue, NEON.amber, NEON.violet, NEON.white]);
    // A crown of light, steps or a spire: every tower ends in its own way.
    const kind = n % 4;
    if (kind === 0) for (const k of [0, 1.8, 3.6]) f.box(0, h + k, 0, w + 0.6, 0.55, d + 0.6, { tint: line, flat: 2.2 }, null);
    else if (kind === 1) {
      f.box(0, h, 0, w * 0.68, h * 0.12, d * 0.68, { skin: Skin.Tower, tint: [1.5, 1.6, 2], emit: 1.2, uv: tiles(Skin.Tower, w * 0.68, h * 0.12) }).box(0, h * 1.12, 0, w * 0.7, 0.7, d * 0.7, { tint: line, flat: 2.4 }, null);
      f.beam([0, h * 1.12, 0], [0, h * 1.12 + 24, 0], 0.7, { tint: [0.4, 0.4, 0.5], flat: 0.4 });
    } else if (kind === 2) for (const [cx, cz] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) f.box((cx * w) / 2, 2, (cz * d) / 2, 0.7, h, 0.7, { tint: line, flat: 1.9 });
    else f.post(0, h, 0, w * 0.42, 0, 17, 4, { tint: [0.55, 0.5, 0.62], flat: 0.5 });
    if (h > 90) {
      f.beam([w * 0.3, h, 0], [w * 0.3, h + 12, 0], 0.4, { tint: [0.2, 0.2, 0.25] });
      glows.add(x + Math.cos(yaw) * w * 0.3, y + h + 12, z - Math.sin(yaw) * w * 0.3, 3, NEON.red, 1.1, y);
    }
  }
  for (let gx = -720; gx < 980; gx += 41)
    for (let gz = -620; gz < 290; gz += 38) {
      const x = gx + range(-9, 9), z = gz + range(-8, 8), near = site.nearest(x, z);
      if (coast.sea(x, z) || near.d < 34 || near.d > 230) continue;
      const town = x < -230 && z < -190, harbour = x > 700, w = town ? range(9, 16) : harbour ? range(26, 34) : range(17, 29), d = town ? range(9, 14) : range(15, 26);
      const middle = Math.max(0, 1 - Math.hypot((x - CENTRE.x) / 480, (z - CENTRE.z) / 260));
      const h = town ? range(7, 15) : harbour ? range(8, 13) : range(14, 30) + middle * 34 + (near.d > 90 ? range(0, 18) : 0);
      const y = site.ground(x, z), yaw = pick([0.1, 0.1 + Math.PI / 2, -0.06]);
      if (y < 1 || !site.claim(x, z, yaw, w, d, y - 3, y + h, 14, 3)) continue;
      const skin: WallSkin = town ? Skin.Old : harbour ? Skin.Flats : pick([Skin.Flats, Skin.Office, Skin.Hotel, Skin.Flats]), tint = lin(town ? pick(TOWN) : harbour ? '#6d7078' : pick(CITY));
      block(x, z, yaw, w, d, h, skin, y, tint);
      if (town) gable(f, w, h, d, rng(), tint);
    }

  // The far shores: rows of boxes with specks of light, mirrored in the bay.
  const far = (x: number, z: number, w: number, h: number, yaw: number): void => {
    distant.at(x, 1, z, yaw, 0);
    const u = Math.floor(rng() * 32) / 32, v = Math.floor(rng() * 32) / 32, d = w * range(0.6, 1), warm = rng();
    const look = (len: number): Look => ({ skin: Skin.Far, tint: [1, 1, 1], flat: 0.35, emit: 3.4 + 1.6 * warm, uv: [u, v, u + len / SPAN[Skin.Far][0], v + h / SPAN[Skin.Far][1]] });
    distant.box(0, 0, 0, w, h, d, look(w), { tint: [0.03, 0.03, 0.05], flat: 1 });
    if (rng() < 0.3) distant.box(0, h, 0, w * 1.02, 2.4, d * 1.02, { tint: pick([NEON.cyan, NEON.pink, NEON.amber, NEON.white, NEON.blue]), flat: 5 }, null);
    if (h > 130) {
      distant.beam([0, h, 0], [0, h + 34, 0], 1.4, { tint: [0.05, 0.05, 0.07], flat: 1 });
      glows.add(x, 1 + h + 34, z, 6, NEON.red, 0.9, 0);
    }
  };
  // South, across the bay from the embankment, with a hill of towers in the middle.
  for (let x = -1500; x < 2400; x += range(26, 58)) {
    const hill = Math.exp(-(((x - 900) / 420) ** 2)) + 0.55 * Math.exp(-(((x + 350) / 260) ** 2));
    far(x, 1130 + 120 * Math.sin(x / 500) + range(0, 160), range(26, 52), range(22, 60) + hill * range(40, 190), range(-0.3, 0.3));
  }
  for (let z = -900; z < 800; z += range(34, 70)) far(1900 + range(0, 160), z, range(28, 50), range(24, 70) + 90 * Math.exp(-(((z + 200) / 240) ** 2)) * rng(), 1.5);
  for (let x = -900; x < 1700; x += range(34, 74)) far(x, -1360 - range(0, 200), range(28, 52), range(20, 60) + 110 * Math.exp(-(((x - 500) / 300) ** 2)) * rng(), 0.1);
  // Lamps along the water over there: the pearls every bay has.
  for (let x = -1300; x < 2300; x += 46) glows.add(x, 7, 1090 + 120 * Math.sin(x / 500), 5, [1, 0.68, 0.36], 0.8, 0);
  // Low land under them.
  distant.at(0, 0, 0, 0, 0);
  const land: Look = { tint: [0.018, 0.017, 0.03], flat: 1 };
  for (let x = -1600; x < 2500; x += 200) distant.quad([x, 5, 1080 + 120 * Math.sin(x / 500)], [x + 200, 5, 1080 + 120 * Math.sin((x + 200) / 500)], [x + 200, 0, 1080 + 120 * Math.sin((x + 200) / 500)], [x, 0, 1080 + 120 * Math.sin(x / 500)], land);
  // Hills inland, west and north of the old town, with villas on them.
  for (let a = 0; a < 26; a++) {
    const t0 = 2.35 + (a / 26) * 2.3, t1 = 2.35 + ((a + 1) / 26) * 2.3, r = 1250;
    const ridge = (t: number): number => 60 + 70 * Math.sin(t * 5.1 + 1) ** 2 + 46 * Math.sin(t * 11.3) ** 2;
    const p = (t: number, y: number): [number, number, number] => [Math.cos(t) * r - 150, y, -Math.sin(t) * r * 0.75 + 100];
    distant.ground = -99;
    distant.sheet(p(t1, -5), p(t0, -5), p(t0, ridge(t0)), p(t1, ridge(t1)), { tint: [0.022, 0.021, 0.042], flat: 1 });
    distant.sheet(p(t0, -5), p(t1, -5), p(t1, ridge(t1)), p(t0, ridge(t0)), { tint: [0.022, 0.021, 0.042], flat: 1 });
    for (let k = 0; k < 9; k++) {
      const t = t0 + (t1 - t0) * rng(), y = ridge(t) * (0.08 + 0.8 * rng() ** 1.5), [x, , z] = p(t, 0);
      glows.add(x * 0.99, y, z * 0.99, 2.2, pick([[1, 0.62, 0.3], [1, 0.72, 0.42], [0.8, 0.9, 1]] as const), 0.55, -99);
    }
  }
}
