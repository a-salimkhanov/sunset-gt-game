import { clamp } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import type { Land } from './land';

/** Cells of the map of trunks across, and of the map of crowns: their shadows are soft. */
const N = 2048, NC = 1024;
/** Metres of the lap whose light is counted together. */
export const BIN = 3;

/**
 * What the wood lets through of the low sun, seen from above: one map of crowns, soft and always
 * on, and one of trunks and walls, which takes over far away where the shadow map ends. The sun
 * stands still, so all of it is painted once. The map also keeps count of the light on the road:
 * a road through a wood at sunrise would be dark from end to end if every tree were welcome.
 */
export class Shade {
  readonly size = N;
  readonly soft = NC;
  readonly x0: number;
  readonly z0: number;
  readonly cell: number;
  /** 0..1 light that gets past crowns, and past trunks and walls. */
  readonly crowns = new Float32Array(NC * NC).fill(1);
  readonly trunks = new Float32Array(N * N).fill(1);
  /** Way of a shadow on the ground, and its length per metre of height. */
  readonly dx: number;
  readonly dz: number;
  readonly reach: number;
  /** Lap bin of every cell on the road, plus one. */
  private readonly road = new Uint16Array(N * N);
  /** Share of the sun on every bin of the road, and the cells it has. */
  readonly light: Float32Array;
  private readonly cells: Float32Array;
  private readonly touched = new Map<number, number>();

  constructor(track: Track, land: Land, sun: { x: number; y: number; z: number }) {
    const { minX, maxX, minZ, maxZ } = land.bounds, M = 70;
    this.cell = Math.max(maxX - minX + 2 * M, maxZ - minZ + 2 * M) / N;
    this.x0 = (minX + maxX) / 2 - (N * this.cell) / 2;
    this.z0 = (minZ + maxZ) / 2 - (N * this.cell) / 2;
    const h = Math.hypot(sun.x, sun.z);
    this.dx = -sun.x / h;
    this.dz = -sun.z / h;
    this.reach = h / sun.y;
    const bins = Math.ceil(track.length / BIN);
    this.light = new Float32Array(bins).fill(1);
    this.cells = new Float32Array(bins);
    const f = makeFrame();
    for (let s = 0; s < track.length; s += this.cell * 0.7) {
      track.frameAt(s, f);
      const b = Math.min(bins - 1, Math.floor(s / BIN));
      for (let lat = -f.half; lat <= f.half; lat += this.cell * 0.7) {
        const k = this.at(f.x + f.lx * lat, f.z + f.lz * lat);
        if (k < 0 || this.road[k]) continue;
        this.road[k] = b + 1;
        this.cells[b]++;
      }
    }
  }

  private at(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i;
  }

  /** Parts of the road the crown of a tree would shade: bin and share of it. */
  private onRoad(x: number, z: number, from: number, to: number, half: number): Map<number, number> {
    const { touched, cell, dx, dz } = this;
    touched.clear();
    for (let r = from; r < to; r += cell)
      for (let w = -half; w <= half; w += cell) {
        const k = this.at(x + dx * r - dz * w, z + dz * r + dx * w), b = k < 0 ? 0 : this.road[k];
        if (b) touched.set(b - 1, (touched.get(b - 1) ?? 0) + 1);
      }
    return touched;
  }

  /** False when a crown between two heights would leave less light on the road than `want(bin)` asks for. */
  welcome(x: number, z: number, low: number, high: number, half: number, density: number, want: (bin: number) => number): boolean {
    const t = this.onRoad(x, z, low * this.reach, high * this.reach, half);
    for (const [b, n] of t) if (this.light[b] * (1 - density * Math.min(1, n / this.cells[b])) < want(b)) return false;
    for (const [b, n] of t) this.light[b] *= 1 - density * Math.min(1, n / this.cells[b]);
    return true;
  }

  /** Lays the shadow of a crown on the ground: an egg stretched away from the sun, thin at the rim. */
  crown(x: number, z: number, low: number, high: number, half: number, density: number, seed: number): void {
    const { dx, dz, crowns } = this, cell = (this.cell * N) / NC, from = low * this.reach, to = high * this.reach, mid = (from + to) / 2, len = (to - from) / 2;
    const cx = x + dx * mid, cz = z + dz * mid, il = 1 / len, ih = 1 / half;
    // Rows of cells through the egg: where each one enters and leaves it follows from a quadratic.
    const A = (dx * il) ** 2 + (dz * ih) ** 2, B = dx * dz * (il * il - ih * ih), C = (dz * il) ** 2 + (dx * ih) ** 2, tall = Math.sqrt(A / (A * C - B * B));
    const j0 = Math.max(0, Math.ceil((cz - tall - this.z0) / cell - 0.5)), j1 = Math.min(NC - 1, Math.floor((cz + tall - this.z0) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const pz = this.z0 + (j + 0.5) * cell - cz, root = Math.sqrt(Math.max(0, (B * B - A * C) * pz * pz + A)) / A, m = (-B * pz) / A;
      const i0 = Math.max(0, Math.ceil((cx + m - root - this.x0) / cell - 0.5)), i1 = Math.min(NC - 1, Math.floor((cx + m + root - this.x0) / cell - 0.5));
      for (let i = i0; i <= i1; i++) {
        const px = this.x0 + (i + 0.5) * cell - cx, u = (px * dx + pz * dz) * il, v = (pz * dx - px * dz) * ih;
        // Widest a third of the way up, pointed at the top.
        const r = u * u + (v * v) / Math.max(0.05, 1 - 0.55 * Math.max(0, u));
        if (r >= 1) continue;
        // Gaps between the boughs, different in every tree.
        const gap = 0.62 + 0.38 * Math.sin(u * 23 + seed) * Math.sin(v * 5 + seed * 1.7);
        crowns[j * NC + i] *= 1 - density * Math.min(1, (1 - r) * 2.2) * gap;
      }
    }
  }

  /** Shadow of something upright and thin: a trunk or a pole of a radius. */
  pole(x: number, z: number, height: number, radius: number): void {
    const { cell, dx, dz, trunks } = this, end = height * this.reach, dark = Math.min(1, (2 * radius) / cell);
    for (let r = 0; r < end; r += cell) {
      const px = (x + dx * r - this.x0) / cell - 0.5, pz = (z + dz * r - this.z0) / cell - 0.5, i = Math.floor(px), j = Math.floor(pz);
      if (i < 0 || j < 0 || i + 1 >= N || j + 1 >= N) return;
      const u = px - i, v = pz - j, k = j * N + i, a = dark * (1 - 0.5 * (r / end));
      trunks[k] *= 1 - a * (1 - u) * (1 - v);
      trunks[k + 1] *= 1 - a * u * (1 - v);
      trunks[k + N] *= 1 - a * (1 - u) * v;
      trunks[k + N + 1] *= 1 - a * u * v;
    }
  }

  /** Shadow of a box standing on the ground. */
  box(x: number, z: number, yaw: number, w: number, d: number, height: number): void {
    const { cell, dx, dz, trunks } = this, c = Math.cos(yaw), s = Math.sin(yaw), end = height * this.reach;
    const r = Math.hypot(w, d) / 2, tipX = x + dx * end, tipZ = z + dz * end;
    const i0 = Math.max(0, Math.floor((Math.min(x, tipX) - r - this.x0) / cell)), i1 = Math.min(N - 1, Math.ceil((Math.max(x, tipX) + r - this.x0) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(z, tipZ) - r - this.z0) / cell)), j1 = Math.min(N - 1, Math.ceil((Math.max(z, tipZ) + r - this.z0) / cell));
    // A ray from the cell back to the sun, in the frame of the box.
    const ex = -(dx * c - dz * s), ez = -(dx * s + dz * c);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = this.x0 + (i + 0.5) * cell - x, pz = this.z0 + (j + 0.5) * cell - z, u = px * c - pz * s, v = px * s + pz * c;
        let a = 0, b = end;
        for (const [p, e, h] of [[u, ex, w / 2], [v, ez, d / 2]] as const) {
          if (Math.abs(e) < 1e-6) {
            if (Math.abs(p) > h) b = -1;
            continue;
          }
          const t0 = (-h - p) / e, t1 = (h - p) / e;
          a = Math.max(a, Math.min(t0, t1));
          b = Math.min(b, Math.max(t0, t1));
        }
        if (b > a) trunks[j * N + i] = Math.min(trunks[j * N + i], 0.06);
      }
  }

  private sample(map: Float32Array, n: number, x: number, z: number): number {
    const cell = (this.cell * N) / n, u = clamp((x - this.x0) / cell - 0.5, 0, n - 1.001), v = clamp((z - this.z0) / cell - 0.5, 0, n - 1.001);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * n + i;
    return (map[k] * (1 - a) + map[k + 1] * a) * (1 - b) + (map[k + n] * (1 - a) + map[k + n + 1] * a) * b;
  }

  /** Sun on a point `up` metres above the ground, 0..1. `all`: behind trunks and walls as well. */
  sunAt(x: number, z: number, up = 0, all = false): number {
    const r = up * this.reach, px = x + this.dx * r, pz = z + this.dz * r;
    return this.sample(this.crowns, NC, px, pz) * (all ? this.sample(this.trunks, N, px, pz) : 1);
  }
}
