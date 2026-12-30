import { SHAPE, type Tree } from './woods';

/** Something solid: a box on the ground, turned by `yaw`. */
export interface Hull {
  x: number;
  z: number;
  yaw: number;
  /** Size along its own x and z. */
  w: number;
  d: number;
  y0: number;
  y1: number;
}

/** Side of a square of the list of trees, m: wider than any crown. */
const CELL = 16;
const cell = (x: number, z: number): number => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

/** Everything a tree, a person or a camera must not stand in. */
export class Hulls {
  readonly list: Hull[] = [];
  private readonly trees = new Map<number, Tree[]>();

  add(h: Hull): Hull {
    this.list.push(h);
    return h;
  }

  /** Whether a point is inside of something or closer than `room` to it. Without `y` at any height. */
  blocked(x: number, z: number, room: number, y?: number): boolean {
    for (const h of this.list) {
      const dx = x - h.x, dz = z - h.z, far = (h.w + h.d) / 2 + room;
      if (dx > far || dx < -far || dz > far || dz < -far) continue;
      if (y !== undefined && (y < h.y0 - room || y > h.y1 + room)) continue;
      const c = Math.cos(h.yaw), s = Math.sin(h.yaw);
      if (Math.abs(dx * c - dz * s) < h.w / 2 + room && Math.abs(dx * s + dz * c) < h.d / 2 + room) return true;
    }
    return false;
  }

  /** Takes in the trees of the finished wood. */
  grow(trees: readonly Tree[]): void {
    for (const t of trees) {
      const k = cell(t.x, t.z), list = this.trees.get(k);
      if (list) list.push(t);
      else this.trees.set(k, [t]);
    }
  }

  /** The same with trunks and crowns: where a camera would look at bark or leaves. */
  solid(x: number, y: number, z: number, room: number): boolean {
    if (this.blocked(x, z, room, y)) return true;
    for (const dx of [-CELL, 0, CELL])
      for (const dz of [-CELL, 0, CELL])
        for (const t of this.trees.get(cell(x + dx, z + dz)) ?? []) {
          const { low, half, trunk } = SHAPE[t.kind], up = y - t.y, r = up > t.h * low - room ? half : trunk;
          if (up < t.h + room && Math.hypot(x - t.x, z - t.z) < t.h * r + room) return true;
        }
    return false;
  }
}
