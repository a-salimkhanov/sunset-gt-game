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

/** Everything a tree, a person or a camera must not stand in. */
export class Hulls {
  readonly list: Hull[] = [];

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
}
