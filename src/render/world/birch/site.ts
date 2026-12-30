import { DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Color, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3, type Material } from 'three';
import { makeRng } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { noise2 } from '../pass/terrain';
import { withBakedSun } from '../materials';
import { StripBuilder } from '../ribbon';
import { board } from '../signs';
import { PEOPLE, peopleTexture } from '../textures';
import type { Hulls } from './hulls';
import { tint, type Kit, type P3, type Tint } from './kit';
import { VERGE, type Land } from './land';
import { CROWDS, FIELDS, ROADSIDE, TOWER } from './layout';
import type { Shade } from './shade';
import type { Ware } from './wares';

/** A spot beside the road. `yaw`: +Z of a thing standing there looks at the road. */
interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const LOG = tint('#b89a78'), LOG_OLD = tint('#8d857c'), LOG_NEW = tint('#e0b27a'), WHITE = tint('#f2eee6'), DARK = tint('#4a4038');
const PAINT = [tint('#6f9fbe'), tint('#c9a04a'), tint('#7fa673'), tint('#a8543c'), tint('#d8d0c0')], ROOF = [tint('#8a5a48'), tint('#6b7a80'), tint('#7a7068'), tint('#4f6a58')];

/**
 * What people have built: village, sawmill, service park, start arch, watchtower, ricks, crowds.
 * The plan is made first, so that no tree is planted in a house; `build` comes after the trees,
 * when it is known how much sun reaches every place.
 */
export class Site {
  /** Tops of chimneys and fires that smoke. */
  readonly smoke: { x: number; y: number; z: number; size: number }[] = [];
  private readonly jobs: ((kit: Kit) => void)[] = [];
  private readonly flags: { x: number; y: number; z: number; colour: string; size: number }[] = [];
  private readonly people: { x: number; y: number; z: number; rx: number; rz: number; size: number }[] = [];
  private readonly rng = makeRng(2607);
  private readonly f = makeFrame();

  constructor(private readonly track: Track, private readonly land: Land, private readonly hulls: Hulls, private readonly shade: Shade) {
    this.start();
    this.service();
    this.village();
    this.wires();
    this.sawmill();
    this.fields();
    this.tower();
    this.camp();
    this.crowds();
    this.marshals();
  }

  private pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.rng() * a.length)];
  }

  /** `back` metres behind the road mesh; negative numbers are on the shoulder. */
  private spot(s: number, side: 1 | -1, back: number): Spot {
    const { track, land, f } = this, lat = side * (land.edgeAt(track.wrap(s), side) + back);
    track.frameAt(track.wrap(s), f);
    const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
    return { x, y: back < 0 ? land.verge(f, lat) : land.height(x, z), z, yaw: Math.atan2(-side * f.lx, -side * f.lz) };
  }

  /** Keeps the ground free and lays the long shadow of the thing. */
  private stand(p: Spot, w: number, d: number, h: number, turn = 0, shadow = true): void {
    this.hulls.add({ x: p.x, z: p.z, yaw: p.yaw + turn, w, d, y0: p.y - 1, y1: p.y + h });
    if (shadow) this.shade.box(p.x, p.z, p.yaw + turn, w, d, h * 0.86);
  }

  private flag(x: number, y: number, z: number, colour: string, size = 1): void {
    this.flags.push({ x, y, z, colour, size });
  }

  // ------------------------------------------------------------------- places

  /** Arch of peeled logs over the line. */
  private start(): void {
    const { track, f } = this;
    track.frameAt(0, f);
    const at = { x: f.x, y: f.y, z: f.z, yaw: Math.atan2(f.tx, f.tz) }, W = f.barrierLeft + 0.95, H = 6.1;
    for (const s of [1, -1]) this.hulls.add({ x: at.x + f.lx * W * s, z: at.z + f.lz * W * s, yaw: at.yaw, w: 1.2, d: 3.4, y0: at.y - 1, y1: at.y + H + 3 });
    this.hulls.add({ x: at.x, z: at.z, yaw: at.yaw, w: 2 * W + 1, d: 1.4, y0: at.y + H - 1.2, y1: at.y + H + 3 });
    this.jobs.push((kit) => {
      kit.at(at.x, at.y, at.z, at.yaw, 5);
      for (const s of [1, -1]) {
        const x = s * W;
        kit.log([x, -0.6, 0], [x, H + 0.9, 0], 0.2, 0.17, 8, 'bark', LOG_NEW, 'cut');
        for (const z of [1.55, -1.55]) kit.log([x + s * 0.1, -0.6, z], [x, H - 1.1, z * 0.12], 0.13, 0.1, 6, 'bark', LOG_NEW);
        kit.log([x + s * 0.06, 1.5, -1.15], [x + s * 0.06, 1.5, 1.15], 0.09, 0.09, 5, 'bark', LOG_NEW, 'cut');
        // Sheaves of birch at the foot of the posts, painted boards on them.
        kit.box(x - s * 0.28, 0.5, 0, 0.06, 2.1, 0.9, s > 0 ? 'adA' : 'adD', 'plain', 'plain', [0.9, 0.9, 0.9]);
      }
      for (const y of [H + 0.62, H - 1.16]) kit.log([-W - 0.8, y, 0], [W + 0.8, y, 0], 0.15, 0.13, 7, 'bark', LOG_NEW, 'cut');
      const b = W - 0.35, w = (y0: number, y1: number, half: number, ware: Ware, back: Ware): void => {
        kit.quad([half, y0, -0.2], [-half, y0, -0.2], [-half, y1, -0.2], [half, y1, -0.2], ware, [0.95, 0.95, 0.95]);
        kit.quad([-half, y0, 0.2], [half, y0, 0.2], [half, y1, 0.2], [-half, y1, 0.2], back, [0.95, 0.95, 0.95]);
      };
      w(H - 1.0, H + 0.46, b, 'hollow', 'hollow');
      w(H + 0.82, H + 1.72, 1.5, 'start', 'finish');
      kit.log([-1.4, H + 0.6, 0], [-1.4, H + 1.85, 0], 0.06, 0.06, 4, 'bark', LOG_NEW).log([1.4, H + 0.6, 0], [1.4, H + 1.85, 0], 0.06, 0.06, 4, 'bark', LOG_NEW);
    });
    for (const s of [1, -1]) {
      const x = at.x + f.lx * (W + 0.1) * s, z = at.z + f.lz * (W + 0.1) * s;
      this.jobs.push((kit) => void kit.at(x, at.y + H + 0.8, z).box(0, 0, 0, 0.05, 2.4, 0.05, 'plain'));
      this.flag(x, at.y + H + 2.2, z, s > 0 ? '#e39a1c' : '#c8371e', 1.1);
    }
  }

  /** Tents, trucks and flags on the right of the start straight. */
  private service(): void {
    const cloth = ['#c8371e', '#1d4f86', '#e39a1c', '#2c6b3f', '#e8e2d4', '#6a3a7a'].map((c) => tint(c));
    for (let i = 0, s = 3632; s < 3831 + 84; s += 14.5, i++) {
      if (s > 3818 && s < 3831 + 14) continue;
      const p = this.spot(s, -1, 11), colour = cloth[i % cloth.length], second = this.pick(cloth), deep = 5.6, wide = 8.4;
      this.stand(p, wide, deep, 3.4);
      this.jobs.push((kit) => {
        kit.at(p.x, p.y, p.z, p.yaw, 3);
        for (const x of [-wide / 2, 0, wide / 2]) for (const z of [-deep / 2, deep / 2]) kit.box(x, -0.3, z, 0.07, 2.9, 0.07, 'plain', 'plain', 'plain', [0.6, 0.6, 0.62]);
        for (const x of [-wide / 4, wide / 4]) {
          // A pointed roof over each half and a valance around it.
          const a = x - wide / 4, b = x + wide / 4, z0 = -deep / 2, z1 = deep / 2, top = [x, 4.1, 0] as const, t = x < 0 ? colour : second;
          kit.tri([a, 2.6, z1], [b, 2.6, z1], top, 'cloth', t).tri([b, 2.6, z1], [b, 2.6, z0], top, 'cloth', t).tri([b, 2.6, z0], [a, 2.6, z0], top, 'cloth', t).tri([a, 2.6, z0], [a, 2.6, z1], top, 'cloth', t);
          kit.quad([a, 2.28, z1], [b, 2.28, z1], [b, 2.6, z1], [a, 2.6, z1], 'stripes', t).quad([b, 2.28, z0], [a, 2.28, z0], [a, 2.6, z0], [b, 2.6, z0], 'stripes', t);
        }
        kit.quad([-wide / 2, 0.1, -deep / 2], [wide / 2, 0.1, -deep / 2], [wide / 2, 2.4, -deep / 2], [-wide / 2, 2.4, -deep / 2], (['adA', 'adB', 'adC', 'adD', 'adE', 'adF'] as const)[i % 6], [0.85, 0.85, 0.85]);
        // Benches, tool chests, wheels in stacks.
        kit.box(-2.4, 0, -1.6, 1.6, 0.85, 0.6, 'plain', 'plain', 'plain', cloth[(i + 2) % 6]).box(1.9, 0, -1.7, 1.9, 0.8, 0.7, 'planks', 'planks', 'planks', LOG);
        for (const [x, z] of [[3.3, 1.2], [3.5, 0.3], [-3.5, 1.4]] as const) kit.log([x, 0, z], [x, 0.84, z], 0.32, 0.32, 8, 'plain', [0.035, 0.034, 0.04], 'plain', [0.05, 0.05, 0.055]);
      });
      if (i % 2 === 0) this.truck(this.spot(s + 6, -1, 23), i);
      if (i % 3 === 1) {
        const q = this.spot(s + 7, -1, 6);
        this.jobs.push((kit) => void kit.at(q.x, q.y, q.z).box(0, -0.3, 0, 0.07, 5.8, 0.07, 'plain'));
        this.flag(q.x, q.y + 4.5, q.z, this.pick(['#c8371e', '#e39a1c', '#1d4f86', '#f2eee6']), 1.2);
      }
    }
    const p = this.spot(3690, -1, 4.6);
    this.stand(p, 6.6, 0.6, 4.6, 0, false);
    this.jobs.push((kit) => {
      kit.at(p.x, p.y, p.z, p.yaw - 0.35, 3);
      for (const x of [-3, 3]) kit.log([x, -0.5, 0], [x, 4.5, 0], 0.1, 0.09, 6, 'bark', LOG_NEW, 'cut');
      kit.box(0, 3.2, 0.12, 6.2, 1.0, 0.08, 'plain', 'service', 'plain', [0.95, 0.95, 0.95], 1);
    });
  }

  private truck(p: Spot, i: number): void {
    const turn = Math.PI / 2 + (i % 4 ? 0.06 : -0.09), cab = [tint('#c8371e'), tint('#1d4f86'), tint('#e8e2d4'), tint('#2c6b3f')][i % 4];
    this.stand(p, 2.6, 8.6, 3.6, turn);
    this.jobs.push((kit) => {
      kit.at(p.x, p.y, p.z, p.yaw + turn, 2);
      kit.box(0, 0.95, -0.9, 2.45, 2.65, 6.2, 'truck', 'plain', 'plain', [0.88, 0.88, 0.88]).box(0, 0.6, 3.3, 2.3, 2.3, 1.9, 'plain', 'plain', 'plain', cab);
      kit.quad([-1.0, 1.75, 4.27], [1.0, 1.75, 4.27], [0.98, 2.7, 4.27], [-0.98, 2.7, 4.27], 'plain', [0.05, 0.06, 0.08]);
      for (const x of [1.17, -1.17]) kit.quad([x, 1.75, x > 0 ? 3.9 : 2.7], [x, 1.75, x > 0 ? 2.7 : 3.9], [x, 2.65, x > 0 ? 2.7 : 3.9], [x, 2.65, x > 0 ? 3.9 : 2.7], 'plain', [0.05, 0.06, 0.08]);
      for (const z of [3.2, -2.2, -3.3]) for (const x of [-1.0, 1.0]) kit.log([x - 0.16, 0.48, z], [x + 0.16, 0.48, z], 0.48, 0.48, 9, 'plain', [0.03, 0.03, 0.035], 'plain', [0.09, 0.09, 0.1]);
    });
  }

  /** Log house with its gable to the street, three windows, a porch and a chimney. */
  private house(p: Spot, o: { w: number; d: number; h: number; wall: Ware; paint: Tint; roof: Tint; tin: boolean; window: Ware; turn?: number; attic?: boolean; smoke?: boolean }): void {
    const turn = o.turn ?? 0, { w, d, h } = o, rise = w * 0.42;
    this.stand(p, w + 0.6, d + 0.6, h + rise + 0.4, turn);
    if (o.smoke !== false) {
      const yaw = p.yaw + turn, cx = w * 0.2, cz = -d * 0.12;
      this.smoke.push({ x: p.x + Math.cos(yaw) * cx + Math.sin(yaw) * cz, y: p.y + h + rise + 1.35, z: p.z - Math.sin(yaw) * cx + Math.cos(yaw) * cz, size: 1 });
    }
    this.jobs.push((kit) => {
      kit.at(p.x, p.y, p.z, p.yaw + turn, 3);
      const x = w / 2, z = d / 2, B = 0.45, log = o.wall === 'logs';
      kit.box(0, -0.8, 0, w + 0.16, 0.8 + B, d + 0.16, 'stone', 'stone', 'stone', [0.8, 0.8, 0.8]);
      const wall = (px: number, pz: number, qx: number, qz: number): void => void kit.wall(px, pz, qx, qz, B, B + h, o.wall, 2.9, log ? 2.6 : 2.9, o.paint);
      wall(-x, z, x, z);
      wall(x, z, x, -z);
      wall(x, -z, -x, -z);
      wall(-x, -z, -x, z);
      // Ends of the logs stick out at the corners; painted houses have boards there.
      for (const sx of [1, -1]) for (const sz of [1, -1]) kit.box(sx * (x + 0.03), B, sz * (z + 0.03), log ? 0.34 : 0.2, h, log ? 0.34 : 0.2, log ? 'logs' : 'plain', log ? 'logs' : 'plain', 'plain', log ? o.paint : WHITE);
      for (const s of [1, -1]) kit.tri([-x * s, B + h, z * s], [x * s, B + h, z * s], [0, B + h + rise, z * s], 'boards', log ? [o.paint[0] * 0.92, o.paint[1] * 0.9, o.paint[2] * 0.86] : o.paint);
      kit.roof(0, B + h, 0, w, rise, d, 0.5, o.tin ? 'tin' : 'shingle', o.roof, WHITE);
      const win = (a: number, b: number, side: 'z' | 'x' | '-x', up = 1.0, k = 1): void => {
        const hw = 0.56 * k, y0 = B + up, y1 = y0 + 1.42 * k, e = 0.05;
        if (side === 'z') kit.quad([a - hw, y0, b + e], [a + hw, y0, b + e], [a + hw, y1, b + e], [a - hw, y1, b + e], o.window);
        else if (side === 'x') kit.quad([a + e, y0, b + hw], [a + e, y0, b - hw], [a + e, y1, b - hw], [a + e, y1, b + hw], o.window);
        else kit.quad([a - e, y0, b - hw], [a - e, y0, b + hw], [a - e, y1, b + hw], [a - e, y1, b - hw], o.window);
      };
      const n = w > 6 ? 3 : 2;
      for (let i = 0; i < n; i++) win(((i + 0.5) / n - 0.5) * w * 0.92, z, 'z');
      for (const b of [d * 0.24, -d * 0.2]) win(x, b, 'x');
      win(-x, d * 0.26, '-x');
      if (o.attic !== false) win(0, z, 'z', h + 0.35, 0.66);
      // Porch on the side, under a small roof of its own.
      kit.box(-x - 0.8, -0.4, -d * 0.22, 1.6, 0.4 + B, 2.2, 'planks', 'planks', 'planks', LOG_OLD);
      kit.quad([-x - 0.06, B, -d * 0.22 - 0.5], [-x - 0.06, B, -d * 0.22 + 0.5], [-x - 0.06, B + 2.05, -d * 0.22 + 0.5], [-x - 0.06, B + 2.05, -d * 0.22 - 0.5], 'door');
      for (const b of [-1, 1]) kit.box(-x - 1.5, B, -d * 0.22 + b, 0.1, 2.1, 0.1, 'plain', 'plain', 'plain', WHITE);
      kit.quad([-x - 1.75, B + 2.05, -d * 0.22 - 1.25], [-x - 1.75, B + 2.05, -d * 0.22 + 1.25], [-x, B + 2.75, -d * 0.22 + 1.25], [-x, B + 2.75, -d * 0.22 - 1.25], o.tin ? 'tin' : 'shingle', o.roof);
      kit.box(w * 0.2, B + h + rise * 0.3, -d * 0.12, 0.62, rise * 0.7 + 0.95, 0.62, 'brick', 'brick', 'plain', [0.95, 0.9, 0.9]);
      // Firewood along the wall.
      kit.box(x + 0.36, 0, -d * 0.24, 0.5, 1.25, 2.6, 'stack', 'stack', 'bark', [0.95, 0.9, 0.85]);
    });
  }

  private village(): void {
    const { rng } = this;
    const izba = (s: number, side: 1 | -1, back: number, turn = 0): void => {
      const log = rng() < 0.55, w = 5.6 + rng() * 1.5, k = 0.8 + 0.35 * rng(), base = log ? this.pick([LOG, LOG_OLD, LOG_NEW]) : this.pick(PAINT);
      this.house(this.spot(s, side, back + 4.5), { w, d: 7.6 + rng() * 2, h: 2.75 + rng() * 0.4, wall: log ? 'logs' : 'boards', paint: [base[0] * k, base[1] * k, base[2] * k], roof: this.pick(ROOF), tin: rng() < 0.6, window: rng() < 0.55 ? 'windowA' : 'windowB', turn: turn + (rng() - 0.5) * 0.12, smoke: rng() < 0.75 });
    };
    for (const [s, back] of [[2214, 3], [2237, 2.4], [2261, 3.6], [2286, 3], [2318, 4], [2352, 3.4], [2384, 3.8], [2409, 5.4], [2434, 5], [2459, 5.6], [2484, 5], [2510, 4.4], [2536, 3.4]] as const) izba(s, -1, back);
    for (const [s, back] of [[2208, 2.6], [2231, 3.4], [2255, 2.4], [2279, 3.6], [2303, 6.4], [2556, 6]] as const) izba(s, 1, back);
    // A second row behind the green, further away.
    for (const [s, back] of [[2392, 23], [2432, 31], [2498, 30], [2524, 25]] as const) izba(s, 1, back, 0.2);

    // The bakery faces the bend with a sign that everybody reads.
    const shop = this.spot(2331, 1, 9);
    this.house(shop, { w: 9.5, d: 7, h: 3.1, wall: 'boards', paint: PAINT[1], roof: ROOF[0], tin: true, window: 'windowB', attic: false });
    this.jobs.push((kit) => void kit.at(shop.x, shop.y, shop.z, shop.yaw, 4).box(0, 3.4, 3.62, 4.6, 1.05, 0.12, 'plain', 'bakery', 'plain', [0.95, 0.95, 0.95], 1));

    // Wooden chapel on the green: two blocks of logs, a steep tent roof and a small dome.
    const c = this.spot(2458, 1, 17), gold: Tint = [0.95, 0.62, 0.16];
    this.stand(c, 7.4, 10, 15);
    this.jobs.push((kit) => {
      kit.at(c.x, c.y, c.z, c.yaw + 0.25, 7);
      const block = (w: number, d: number, z: number, y0: number, y1: number): void => {
        const x = w / 2, a = z - d / 2, b = z + d / 2;
        kit.wall(-x, b, x, b, y0, y1, 'logs', 2.9, 2.6, LOG_OLD).wall(x, b, x, a, y0, y1, 'logs', 2.9, 2.6, LOG_OLD).wall(x, a, -x, a, y0, y1, 'logs', 2.9, 2.6, LOG_OLD).wall(-x, a, -x, b, y0, y1, 'logs', 2.9, 2.6, LOG_OLD);
      };
      kit.box(0, -0.8, -0.4, 6.6, 1.2, 9.4, 'stone');
      block(6, 6, -1.8, 0.4, 5.2);
      block(4.2, 3.4, 2.6, 0.4, 3.4);
      kit.roof(0, 3.4, 2.6, 4.2, 2.2, 3.4, 0.45, 'shingle', LOG_OLD, WHITE);
      block(4.4, 4.4, -1.8, 5.2, 7.2);
      const tent = (r0: number, y0: number, r1: number, y1: number, z: number, n: number, ware: Ware, t: Tint): void => {
        for (let i = 0; i < n; i++) {
          const a = ((i + 0.5) / n) * 6.2832, b = ((i + 1.5) / n) * 6.2832, P = (r: number, q: number, y: number): [number, number, number] => [Math.sin(q) * r, y, z + Math.cos(q) * r];
          kit.quad(P(r0, a, y0), P(r0, b, y0), P(r1, b, y1), P(r1, a, y1), ware, t);
        }
      };
      tent(4.75, 5.0, 3.1, 6.1, -1.8, 4, 'shingle', LOG_OLD);
      tent(3.5, 7.1, 0.5, 13, -1.8, 8, 'shingle', LOG_OLD);
      tent(0.42, 12.9, 0.42, 13.9, -1.8, 8, 'plain', LOG_OLD);
      [[0.45, 13.8], [0.86, 14.25], [0.9, 14.65], [0.5, 15.2], [0.14, 15.7], [0.05, 16.1]].forEach(([r, y], i, a) => i && tent(a[i - 1][0], a[i - 1][1], r, y, -1.8, 9, 'plain', gold));
      kit.box(0, 16, -1.8, 0.09, 1.3, 0.09, 'plain', 'plain', 'plain', gold).box(0, 16.75, -1.8, 0.7, 0.09, 0.09, 'plain', 'plain', 'plain', gold);
      kit.quad([-0.6, 0.4, 4.36], [0.6, 0.4, 4.36], [0.6, 2.7, 4.36], [-0.6, 2.7, 4.36], 'door');
      for (const x of [2.13, -2.13]) kit.quad([x * 1.42, 1.9, -1.8 + Math.sign(x) * 0.5], [x * 1.42, 1.9, -1.8 - Math.sign(x) * 0.5], [x * 1.42, 3.4, -1.8 - Math.sign(x) * 0.5], [x * 1.42, 3.4, -1.8 + Math.sign(x) * 0.5], 'windowA');
    });

    // Well with a sweep, a bench, the name of the village.
    const well = this.spot(2418, 1, 7);
    this.stand(well, 2, 2, 1.2, 0, false);
    this.jobs.push((kit) => {
      kit.at(well.x, well.y, well.z, well.yaw + 0.5).box(0, -0.2, 0, 1.4, 1.1, 1.4, 'logs', 'logs', 'plain', LOG_OLD);
      kit.log([3.2, -0.3, 0], [3.2, 4.3, 0], 0.13, 0.1, 6, 'bark', LOG_OLD).log([5.6, 2.2, 0], [-0.1, 6.1, 0], 0.08, 0.05, 5, 'bark', LOG_OLD).log([-0.1, 6.1, 0], [-0.1, 1.4, 0], 0.02, 0.02, 3, 'plain', DARK);
      kit.box(5.4, 1.85, 0, 0.5, 0.5, 0.4, 'stone');
    });
    for (const [s, side] of [[2196, -1], [2556, 1]] as const) {
      const n = this.spot(s, side, -1.2);
      this.jobs.push((kit) => {
        kit.at(n.x, n.y, n.z, n.yaw + (side < 0 ? -1.25 : -1.9));
        for (const x of [-0.9, 0.9]) kit.box(x, -0.3, 0, 0.07, 2.4, 0.07, 'plain', 'plain', 'plain', [0.5, 0.5, 0.52]);
        kit.box(0, 1.5, 0.05, 2.1, 0.55, 0.05, 'plain', 'hamlet', 'plain', [0.95, 0.95, 0.95], 1);
      });
    }
    // Stacks of hay and barns behind the houses.
    for (const [s, side, back] of [[2226, -1, 27], [2300, -1, 30], [2400, -1, 29], [2470, -1, 30], [2246, 1, 25]] as const) {
      const p = this.spot(s, side, back);
      this.stand(p, 8.4, 6.4, 5.4, 1.57);
      this.jobs.push((kit) => {
        kit.at(p.x, p.y, p.z, p.yaw + 1.57, 3);
        kit.wall(-4, 3, 4, 3, 0, 3, 'boards', 2.7, 3, DARK).wall(4, 3, 4, -3, 0, 3, 'boards', 3, 3, DARK).wall(4, -3, -4, -3, 0, 3, 'boards', 2.7, 3, DARK).wall(-4, -3, -4, 3, 0, 3, 'boards', 3, 3, DARK);
        for (const e of [1, -1]) kit.tri([-4 * e, 3, 3 * e], [4 * e, 3, 3 * e], [0, 5.6, 3 * e], 'boards', DARK);
        kit.roof(0, 3, 0, 8, 2.6, 6, 0.4, 'shingle', LOG_OLD, LOG_OLD);
      });
    }
  }

  /** Telegraph poles from the field through the village, two wires sagging between them. */
  private wires(): void {
    const poles: Spot[] = [];
    for (let s = 1868; s < 2600; s += 36) {
      // A step aside where a house or a sign stands.
      const p = [0, 4, -4, 8, -8].map((d) => this.spot(s + d, 1, 1.5)).find((q) => !this.hulls.blocked(q.x, q.z, 1));
      if (p) poles.push(p);
    }
    const H = 7.4, ARM = 0.62, along = (i: number): number => {
      const a = poles[Math.max(0, i - 1)], b = poles[Math.min(poles.length - 1, i + 1)];
      return Math.atan2(b.x - a.x, b.z - a.z);
    };
    for (const p of poles) this.stand(p, 0.4, 0.4, H, 0, false);
    this.jobs.push((kit) => poles.forEach((p, i) => {
      const yaw = along(i), grey: Tint = [0.62, 0.56, 0.5];
      kit.at(p.x, p.y, p.z, yaw, 5).log([0, -0.4, 0], [0.05, H, 0], 0.14, 0.1, 6, 'bark', grey, 'cut').box(0.03, H - 0.62, 0.1, 1.5, 0.12, 0.1, 'plain', 'plain', 'plain', grey);
      for (const x of [ARM, -ARM]) kit.box(x + 0.03, H - 0.5, 0.1, 0.09, 0.17, 0.09, 'plain', 'plain', 'plain', [1, 1, 1]);
      const q = poles[i + 1];
      if (!q || Math.hypot(q.x - p.x, q.z - p.z) > 60) return;
      const turn = along(i + 1);
      kit.at(p.x, p.y, p.z, 0, 5);
      for (const x of [ARM, -ARM]) {
        const N = 6, P = (k: number, up: number): P3 => {
          const t = k / N, X = Math.cos(yaw) * x * (1 - t) + (q.x - p.x + Math.cos(turn) * x) * t, Z = -Math.sin(yaw) * x * (1 - t) + (q.z - p.z - Math.sin(turn) * x) * t;
          return [X, H - 0.33 + (q.y - p.y) * t - 2.6 * t * (1 - t) + up, Z];
        };
        for (let k = 0; k < N; k++) kit.quad(P(k, 0), P(k + 1, 0), P(k + 1, 0.035), P(k, 0.035), 'plain', DARK);
      }
    }));
  }

  /** Open shed with a saw bench, logs waiting on one side and boards drying on the other. */
  private sawmill(): void {
    const { rng } = this, p = this.spot(1652, -1, 15), W = 25, D = 9;
    this.stand(p, W, D, 6.4);
    this.jobs.push((kit) => {
      kit.at(p.x, p.y, p.z, p.yaw, 4);
      for (let i = 0; i <= 6; i++) for (const z of [-D / 2, D / 2]) kit.box((i / 6 - 0.5) * W, -0.6, z, 0.24, 4.6, 0.24, 'planks', 'planks', 'planks', LOG);
      // The ridge runs along the road, so the long side shows the roof.
      kit.at(p.x, p.y, p.z, p.yaw + Math.PI / 2, 4).roof(0, 4, 0, D, 2.1, W, 0.8, 'tin', tint('#a06048'), LOG_NEW);
      for (const e of [1, -1]) kit.tri([(-D / 2) * e, 4, (W / 2) * e], [(D / 2) * e, 4, (W / 2) * e], [0, 6.1, (W / 2) * e], 'boards', LOG_NEW);
      kit.at(p.x, p.y, p.z, p.yaw, 4);
      kit.wall(W / 2, -D / 2 + 0.1, -W / 2, -D / 2 + 0.1, 0, 3.4, 'boards', 3, 3.4, LOG).wall(-W / 2, -D / 2 + 0.16, W / 2, -D / 2 + 0.16, 0, 3.4, 'boards', 3, 3.4, [LOG[0] * 0.6, LOG[1] * 0.6, LOG[2] * 0.6]);
      kit.box(0, 0.6, 0.4, 13, 0.25, 1.3, 'planks', 'planks', 'planks', LOG).log([-5.4, 1.12, 0.4], [1.2, 1.12, 0.4], 0.3, 0.27, 8, 'bark', LOG, 'cut');
      for (const x of [-6, -2, 2, 6]) kit.box(x, 0, 0.4, 0.2, 0.62, 1.1, 'planks', 'planks', 'planks', LOG);
      kit.log([1.7, 1.15, 0.36], [1.7, 1.15, 0.44], 0.62, 0.62, 14, 'plain', [0.6, 0.62, 0.66], 'plain', [0.6, 0.62, 0.66]).box(2.9, 0, -0.9, 1.4, 1.5, 1.1, 'plain', 'plain', 'plain', tint('#2c6b3f'));
      kit.box(0, 4.25, D / 2 + 1.05, 6.4, 1.6, 0.1, 'plain', 'sawmill', 'plain', [0.95, 0.95, 0.95], 1);
    });
    const pile = (s: number, back: number, rows: number, long: number, turn: number): void => {
      const q = this.spot(s, -1, back), r = 0.24, w = rows * 2 * r;
      this.stand(q, w, long, rows * 0.36, turn);
      const jitter = Array.from({ length: (rows * (rows + 1)) / 2 }, () => [rng(), rng()]);
      this.jobs.push((kit) => {
        kit.at(q.x, q.y, q.z, q.yaw + turn, 1);
        let k = 0;
        for (let row = 0; row < rows; row++) for (let i = 0; i < rows - row; i++) {
          const x = (i - (rows - row - 1) / 2) * 2 * r, y = r + row * r * 1.74, [a, b] = jitter[k++], q2 = r * (0.86 + 0.2 * b);
          kit.log([x, y - 0.06, -long / 2 + a * 0.5], [x, y - 0.06, long / 2 + a * 0.5], q2, q2 * 0.93, 7, 'bark', [0.95 + 0.4 * b, 0.75 + 0.25 * b, 0.6 + 0.1 * b], 'cut');
        }
      });
    };
    pile(1612, 9, 6, 6, 1.3);
    pile(1622, 17, 7, 6.4, 1.45);
    pile(1606, 20, 5, 6, 1.2);
    pile(1690, 8, 5, 6, 1.75);
    for (const [s, back] of [[1672, 7], [1679, 10], [1684, 17], [1692, 21], [1635, 27], [1668, 27]] as const) {
      const q = this.spot(s, -1, back), h = 1.2 + rng() * 1.1, turn = (rng() - 0.5) * 0.5;
      this.stand(q, 4, 1.5, h, turn);
      this.jobs.push((kit) => void kit.at(q.x, q.y, q.z, q.yaw + turn).box(0, 0, 0, 4, h, 1.5, 'stack', 'stack', 'planks', [1.05, 0.95, 0.85]));
    }
    // Heap of sawdust.
    const q = this.spot(1638, -1, 8);
    this.stand(q, 4.4, 4.4, 2, 0, false);
    this.jobs.push((kit) => {
      kit.at(q.x, q.y, q.z);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * 6.2832, b = ((i + 1) / 9) * 6.2832, P = (r: number, t: number, y: number): [number, number, number] => [Math.sin(t) * r, y, Math.cos(t) * r];
        kit.quad(P(2.6, a, -0.2), P(2.6, b, -0.2), P(1.1, b, 1.2), P(1.1, a, 1.2), 'baleEnd', [1.25, 1.15, 0.95]).tri(P(1.1, a, 1.2), P(1.1, b, 1.2), [0, 1.85, 0], 'baleEnd', [1.3, 1.2, 1]);
      }
    });
    this.house(this.spot(1706, -1, 10), { w: 5.4, d: 5.6, h: 2.6, wall: 'logs', paint: LOG_NEW, roof: ROOF[2], tin: true, window: 'windowB', turn: 0.4 });
  }

  /** Ricks of straw in two sizes, scattered over the stubble. */
  private fields(): void {
    const { rng } = this;
    for (const field of FIELDS)
      for (let i = 0; i < 17; i++) {
        const s = field.from + 14 + rng() * (field.to - field.from - 24), back = 5 + (rng() ** 1.4) * (field.far - 12), p = this.spot(s, field.side, back), size = 0.85 + rng() * 0.45;
        if (this.hulls.blocked(p.x, p.z, 7) || (field.side > 0 && Math.abs(s - 1962) < 13)) continue;
        this.stand(p, 3.2 * size, 3.2 * size, 3.5 * size);
        const round = rng() < 0.35;
        this.jobs.push((kit) => {
          kit.at(p.x, p.y, p.z, p.yaw + rng() * 3, 1.5);
          if (round) {
            // Rolled up by a machine: lying on its side.
            kit.log([-0.8, 0.92, 0], [0.8, 0.92, 0], 0.95, 0.95, 12, 'rick', [1.05, 1, 0.9], 'baleEnd', [1.1, 1, 0.9]);
            return;
          }
          const ring = [[1.55, -0.1], [1.85, 0.8], [1.8, 1.6], [1.35, 2.5], [0.62, 3.3], [0.08, 3.75]];
          for (let r = 0; r + 1 < ring.length; r++) for (let k = 0; k < 9; k++) {
            const a = (k / 9) * 6.2832, b = ((k + 1) / 9) * 6.2832, P = (n: number, t: number): [number, number, number] => [Math.sin(t) * ring[n][0] * size, ring[n][1] * size, Math.cos(t) * ring[n][0] * size];
            kit.quad(P(r, a), P(r, b), P(r + 1, b), P(r + 1, a), 'rick', [1, 0.96, 0.86], [k / 9, r / 5, (k + 1) / 9, (r + 1) / 5], r ? 1 : 0.7);
          }
          kit.log([0, 3 * size, 0], [0.05, 4.3 * size, 0], 0.05, 0.03, 4, 'bark', LOG);
        });
      }
  }

  /** Lookout of the foresters above the misty meadow. */
  private tower(): void {
    const p = this.spot(TOWER.s, TOWER.side, TOWER.back), H = 12;
    this.stand(p, 4.4, 4.4, H + 4, 0.3);
    this.jobs.push((kit) => {
      kit.at(p.x, p.y, p.z, p.yaw + 0.3, 8);
      const r = (y: number): number => 2.2 - 0.95 * (y / H), C = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;
      C.forEach(([x, z], i) => {
        const [x2, z2] = C[(i + 1) % 4];
        kit.log([x * r(-0.5), -0.5, z * r(-0.5)], [x * r(H), H, z * r(H)], 0.14, 0.11, 6, 'bark', LOG);
        for (let y = 0; y < H - 1; y += 4) {
          kit.log([x * r(y), y + 0.1, z * r(y)], [x2 * r(y + 4), y + 4, z2 * r(y + 4)], 0.06, 0.06, 4, 'bark', LOG).log([x2 * r(y), y + 0.1, z2 * r(y)], [x * r(y + 4), y + 4, z * r(y + 4)], 0.06, 0.06, 4, 'bark', LOG);
          kit.log([x * r(y + 4), y + 4, z * r(y + 4)], [x2 * r(y + 4), y + 4, z2 * r(y + 4)], 0.07, 0.07, 4, 'bark', LOG);
        }
      });
      kit.box(0, H, 0, 3.4, 0.16, 3.4, 'planks', 'planks', 'planks', LOG);
      kit.wall(-1.7, 1.7, 1.7, 1.7, H + 0.1, H + 1.15, 'boards', 3, 3, LOG_OLD).wall(1.7, 1.7, 1.7, -1.7, H + 0.1, H + 1.15, 'boards', 3, 3, LOG_OLD).wall(1.7, -1.7, -1.7, -1.7, H + 0.1, H + 1.15, 'boards', 3, 3, LOG_OLD).wall(-1.7, -1.7, -1.7, 1.7, H + 0.1, H + 1.15, 'boards', 3, 3, LOG_OLD);
      for (const [x, z] of C) kit.box(x * 1.6, H, z * 1.6, 0.14, 2.7, 0.14, 'planks', 'planks', 'planks', LOG);
      kit.roof(0, H + 2.7, 0, 3.4, 1.4, 3.4, 0.5, 'shingle', LOG_OLD, LOG);
      for (let y = 0.4; y < H; y += 0.55) kit.box(0, y, r(y) + 0.1, 0.6, 0.05, 0.05, 'plain', 'plain', 'plain', LOG);
    });
    this.flag(p.x, p.y + H + 4.6, p.z, '#c8371e', 1);
    this.jobs.push((kit) => void kit.at(p.x, p.y + H + 4, p.z).box(0, 0, 0, 0.05, 1.7, 0.05, 'plain'));
  }

  /** Small tents, a fire that still smokes, two vans at the last corner. */
  private camp(): void {
    const { rng } = this, cloth = ['#c8371e', '#1d4f86', '#e39a1c', '#2c6b3f'].map((c) => tint(c));
    for (let i = 0; i < 6; i++) {
      const p = this.spot(3446 + i * 19 + rng() * 6, -1, 8 + rng() * 5), t = cloth[i % 4], turn = rng() * 3;
      this.stand(p, 2.6, 3, 1.5, turn);
      this.jobs.push((kit) => {
        kit.at(p.x, p.y, p.z, p.yaw + turn, 0.8);
        kit.quad([1.15, 0, 1.5], [1.15, 0, -1.5], [0, 1.5, -1.5], [0, 1.5, 1.5], 'cloth', t).quad([-1.15, 0, -1.5], [-1.15, 0, 1.5], [0, 1.5, 1.5], [0, 1.5, -1.5], 'cloth', t);
        for (const e of [1, -1]) kit.tri([-1.15 * e, 0, 1.5 * e], [1.15 * e, 0, 1.5 * e], [0, 1.5, 1.5 * e], 'cloth', t);
      });
    }
    for (const [s, i] of [[3476, 1], [3520, 2]] as const) this.truck(this.spot(s, -1, 13.5), i);
    const p = this.spot(3500, -1, 7.5);
    this.smoke.push({ x: p.x, y: p.y + 0.5, z: p.z, size: 0.7 });
    this.jobs.push((kit) => {
      kit.at(p.x, p.y, p.z, 0.4);
      for (const a of [0, 1.26, 2.51, 3.77, 5.03]) kit.log([Math.cos(a) * 0.7, 0.06, Math.sin(a) * 0.7], [Math.cos(a) * -0.1, 0.5, Math.sin(a) * -0.1], 0.07, 0.05, 4, 'bark', DARK);
    });
  }

  // ------------------------------------------------------------------- people

  private person(s: number, side: 1 | -1, back: number, size = 1): void {
    const p = this.spot(s, side, back), { f } = this;
    this.people.push({ x: p.x, y: p.y - 0.05, z: p.z, rx: f.tx * side, rz: f.tz * side, size });
  }

  /** Rows of people behind striped tape, thicker where the view is good. */
  private crowds(): void {
    const { rng, track } = this;
    for (const c of CROWDS) {
      const len = track.wrap(c.to - c.from), back = c.back - VERGE + 0.4;
      for (let d = 0; d < len; d += 0.62)
        for (let row = 0; row < c.rows; row++) {
          const crowdHere = noise2((c.from + d) / 8, row * 0.6 + c.side * 3, 66);
          if (rng() > c.share * (1 - row * 0.16) * (0.35 + 1.25 * crowdHere)) continue;
          const s = track.wrap(c.from + d + rng() * 0.4);
          if (this.hulls.blocked(this.spot(s, c.side, back + 0.5 + row * 0.95).x, this.spot(s, c.side, back + 0.5 + row * 0.95).z, 0.4)) continue;
          this.person(s, c.side, back + 0.5 + row * 0.95 + rng() * 0.35, 0.9 + rng() * 0.16);
        }
      this.jobs.push((kit) => {
        for (let d = 0; d < len; d += 3) {
          const a = this.spot(track.wrap(c.from + d), c.side, back), b = this.spot(track.wrap(c.from + d + 3), c.side, back), l = Math.hypot(b.x - a.x, b.z - a.z), rise = b.y - a.y;
          kit.at(a.x, a.y, a.z, Math.atan2(b.x - a.x, b.z - a.z), 0.8).box(0, -0.2, 0, 0.05, 1.25, 0.05, 'planks', 'planks', 'planks', LOG);
          const u = l / 4;
          kit.quad([0, 0.9, 0], [0, 0.9 + rise, l], [0, 0.98 + rise, l], [0, 0.98, 0], 'tape', [0.95, 0.95, 0.95], [0, 0, Math.min(1, u), 1]);
        }
      });
    }
    // Between the tents of the service park and in the village.
    for (let i = 0; i < 46; i++) this.person(3636 + rng() * 270, -1, 4 + rng() * 5);
    for (let i = 0; i < 26; i++) this.person(2210 + rng() * 330, rng() < 0.6 ? -1 : 1, 0.3 + rng() * 1.4);
    for (let i = 0; i < 7; i++) this.person(1630 + rng() * 60, -1, 7 + rng() * 6);
  }

  /** A marshal with an orange flag, a box and an extinguisher every few hundred metres. */
  private marshals(): void {
    for (const { s, side } of ROADSIDE.marshals) {
      const p = this.spot(s, side, -1.5), { f } = this;
      this.people.push({ x: p.x, y: p.y - 0.04, z: p.z, rx: f.tx * side, rz: f.tz * side, size: 1 });
      const o = tint('#e8641c');
      this.jobs.push((kit) => {
        // A tabard over the coat, in front and behind.
        kit.at(p.x, p.y, p.z, p.yaw, 1.2).box(0, 0.86, 0, 0.5, 0.56, 0.1, 'plain', 'plain', 'plain', o);
        kit.box(0.95, 0, 0, 0.5, 0.42, 0.36, 'plain', 'plain', 'plain', o).log([1.4, 0, 0.1], [1.4, 0.56, 0.1], 0.09, 0.09, 6, 'plain', tint('#c81e16'), 'plain', tint('#c81e16'));
        kit.log([-0.42, 0.9, 0.1], [-0.62, 2.1, 0.12], 0.02, 0.02, 3, 'plain', WHITE);
      });
      const c = Math.cos(p.yaw), n = Math.sin(p.yaw);
      this.flag(p.x - 0.6 * c, p.y + 1.62, p.z + 0.6 * n, '#ff7a1c', 0.42);
    }
  }

  // -------------------------------------------------------------------- build

  build(kit: Kit): Group {
    for (const job of this.jobs) job(kit);
    const group = new Group(), { rng, shade } = this;
    group.name = 'people';
    // The crowd in one mesh for each part of the lap.
    const parts = new Map<number, StripBuilder>();
    for (const { x, y, z, rx, rz, size } of this.people) {
      const key = Math.floor(x / 200) * 1000 + Math.floor(z / 200), b = parts.get(key) ?? parts.set(key, new StripBuilder()).get(key)!;
      const u = Math.floor(rng() * PEOPLE) / PEOPLE, w = 0.45 * size, phase = rng(), sun = shade.sunAt(x, z, 1.2);
      board(b, x, y, z, rx * w, rz * w, 1.82 * size, [u, 0.5, u + 1 / PEOPLE, 1], 0.94, sun);
      for (let k = 0; k < 4; k++) b.shine(phase, 0);
    }
    const crowd: Material = withBakedSun(new MeshLambertMaterial({ map: peopleTexture(), vertexColors: true, alphaTest: 0.5, side: DoubleSide }), { crowd: true });
    for (const b of parts.values()) {
      const mesh = new Mesh(b.build(), crowd);
      mesh.name = 'crowd';
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    const cloth = new PlaneGeometry(1.5, 0.9, 6, 1).translate(0.75, 0.45, 0), sun = new Float32Array(this.flags.length).fill(1);
    const flags = new InstancedMesh(cloth, withBakedSun(new MeshLambertMaterial({ side: DoubleSide }), { flag: true }), this.flags.length), m = new Matrix4(), q = new Quaternion();
    this.flags.forEach((g, i) => {
      flags.setMatrixAt(i, m.compose(new Vector3(g.x, g.y, g.z), q.setFromAxisAngle(new Vector3(0, 1, 0), 0.35 + rng() * 0.3), new Vector3(g.size, g.size, g.size)));
      flags.setColorAt(i, new Color(g.colour));
    });
    cloth.setAttribute('sunVis', new InstancedBufferAttribute(sun, 1));
    flags.computeBoundingSphere();
    group.add(flags);
    return group;
  }
}
