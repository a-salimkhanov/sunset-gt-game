import { BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, Vector3, type Material } from 'three';
import { wareUv, type Ware } from './wares';

export type P3 = readonly [number, number, number];
/** Colour that multiplies the picture, linear. */
export type Tint = readonly [number, number, number];

const colour = new Color();
export const tint = (hex: string, k = 1): Tint => {
  colour.set(hex);
  return [colour.r * k, colour.g * k, colour.b * k];
};
const WHITE: Tint = [1, 1, 1];
const REGION = 150;

interface Part {
  pos: number[];
  uv: number[];
  col: number[];
  sun: number[];
}

/**
 * Builds things of wood, cloth and straw from one picture, into one mesh per square of land.
 * Every shape is placed in a local frame set by `at`: +Z ahead, +X to its left, Y up.
 */
export class Kit {
  private readonly parts = new Map<number, Part>();
  private readonly frame = new Matrix4();
  private readonly v = new Vector3();
  private part!: Part;
  /** Baked sun of the whole thing. */
  private light = 1;

  constructor(private readonly sunAt: (x: number, z: number, up: number) => number) {}

  at(x: number, y: number, z: number, yaw = 0, up = 1.5): this {
    this.frame.makeRotationY(yaw).setPosition(x, y, z);
    const key = Math.floor(x / REGION) * 1000 + Math.floor(z / REGION);
    let p = this.parts.get(key);
    if (!p) this.parts.set(key, (p = { pos: [], uv: [], col: [], sun: [] }));
    this.part = p;
    this.light = this.sunAt(x, z, up);
    return this;
  }

  /** Corners counter-clockwise from the lower left, seen from outside. `uv` is a part of the cell, `lo` darkens the foot. */
  quad(a: P3, b: P3, c: P3, d: P3, ware: Ware, t: Tint = WHITE, uv: readonly [number, number, number, number] = [0, 0, 1, 1], lo = 1): this {
    const [u0, v0, u1, v1] = wareUv(ware), U = (u: number): number => u0 + (u1 - u0) * u, W = (w: number): number => v0 + (v1 - v0) * w;
    const { pos, uv: uvs, col, sun } = this.part, us = [U(uv[0]), U(uv[2]), U(uv[2]), U(uv[0])], vs = [W(uv[1]), W(uv[1]), W(uv[3]), W(uv[3])], pts = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.v.set(...pts[i]).applyMatrix4(this.frame);
      const k = i < 2 ? lo : 1;
      pos.push(this.v.x, this.v.y, this.v.z);
      uvs.push(us[i], vs[i]);
      col.push(t[0] * k, t[1] * k, t[2] * k);
      sun.push(this.light);
    }
    return this;
  }

  tri(a: P3, b: P3, c: P3, ware: Ware, t: Tint = WHITE): this {
    // The upper corner sits in the middle of the cell.
    const [u0, v0, u1, v1] = wareUv(ware), { pos, uv, col, sun } = this.part;
    [a, b, c].forEach((p, i) => {
      this.v.set(...p).applyMatrix4(this.frame);
      pos.push(this.v.x, this.v.y, this.v.z);
      uv.push(i === 2 ? (u0 + u1) / 2 : i ? u1 : u0, i === 2 ? v1 : v0);
      col.push(...t);
      sun.push(this.light);
    });
    return this;
  }

  /** Upright wall from one ground point to another, seen from the side where `p` is on the left. The cell repeats every `mu` by `mv` metres. */
  wall(px: number, pz: number, qx: number, qz: number, y0: number, y1: number, ware: Ware, mu: number, mv: number, t: Tint = WHITE, lo = 0.78): this {
    const len = Math.hypot(qx - px, qz - pz), nu = Math.max(1, Math.round(len / mu)), nv = Math.max(1, Math.ceil((y1 - y0) / mv - 0.01));
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = i / nu, b = (i + 1) / nu, l = y0 + j * mv, h = Math.min(y1, l + mv), P = (k: number, y: number): P3 => [px + (qx - px) * k, y, pz + (qz - pz) * k];
        this.quad(P(a, l), P(b, l), P(b, h), P(a, h), ware, t, [0, 0, 1, (h - l) / mv], j ? 1 : lo);
      }
    return this;
  }

  /** Box: centre x, z, bottom y, size. Side is left and right, end is front and back. No bottom. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, side: Ware, end: Ware = side, top: Ware = side, t: Tint = WHITE, lo = 0.8): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h, all = [0, 0, 1, 1] as const;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], end, t, all, lo);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], end, t, all, lo);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], side, t, all, lo);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], side, t, all, lo);
    return this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], top, t);
  }

  /** Round pole or log between two points, `ends` closes it with cut wood. */
  log(a: P3, b: P3, r0: number, r1: number, sides: number, ware: Ware = 'bark', t: Tint = WHITE, ends: Ware | null = null, endTint: Tint = WHITE): this {
    const w = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = Math.abs(w.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    u.addScaledVector(w, -u.dot(w)).normalize();
    const n = w.clone().cross(u), P = (o: P3, r: number, k: number): P3 => {
      const s = Math.sin((k / sides) * 6.2832), c = Math.cos((k / sides) * 6.2832);
      return [o[0] + (u.x * c + n.x * s) * r, o[1] + (u.y * c + n.y * s) * r, o[2] + (u.z * c + n.z * s) * r];
    };
    for (let k = 0; k < sides; k++) {
      this.quad(P(a, r0, k), P(a, r0, k + 1), P(b, r1, k + 1), P(b, r1, k), ware, t, [k / sides, 0, (k + 1) / sides, 1]);
      if (ends) {
        this.fan(b, P(b, r1, k), P(b, r1, k + 1), k, sides, ends, endTint);
        this.fan(a, P(a, r0, k + 1), P(a, r0, k), k, sides, ends, endTint);
      }
    }
    return this;
  }

  private fan(o: P3, p: P3, q: P3, k: number, sides: number, ware: Ware, t: Tint): void {
    const [u0, v0, u1, v1] = wareUv(ware), { pos, uv, col, sun } = this.part, at = (i: number): [number, number] => [(u0 + u1) / 2 + ((u1 - u0) / 2) * 0.94 * Math.sin((i / sides) * 6.2832), (v0 + v1) / 2 + ((v1 - v0) / 2) * 0.94 * Math.cos((i / sides) * 6.2832)];
    ([[o, (u0 + u1) / 2, (v0 + v1) / 2], [p, ...at(k)], [q, ...at(k + 1)]] as [P3, number, number][]).forEach(([a, u, w]) => {
      this.v.set(...a).applyMatrix4(this.frame);
      pos.push(this.v.x, this.v.y, this.v.z);
      uv.push(u, w);
      col.push(...t);
      sun.push(this.light);
    });
  }

  /** Two roof planes with an overhang and thickness, the ridge along local Z. */
  roof(x: number, y: number, z: number, w: number, h: number, d: number, over: number, ware: Ware, t: Tint = WHITE, edge: Tint = WHITE): this {
    const half = w / 2 + over, drop = (h / (w / 2)) * over, z0 = z - d / 2 - over, z1 = z + d / 2 + over, n = Math.max(1, Math.round((z1 - z0) / 3)), T = 0.14;
    for (const s of [1, -1])
      for (let i = 0; i < n; i++) {
        const a = z0 + ((z1 - z0) * i) / n, b = z0 + ((z1 - z0) * (i + 1)) / n, lo: P3 = [x + s * half, y - drop, a], lo2: P3 = [x + s * half, y - drop, b], hi: P3 = [x, y + h, a], hi2: P3 = [x, y + h, b];
        const up = (p: P3): P3 => [p[0], p[1] + T, p[2]];
        if (s > 0) this.quad(up(lo2), up(lo), up(hi), up(hi2), ware, t);
        else this.quad(up(lo), up(lo2), up(hi2), up(hi), ware, t);
        // Seen from below, and the eaves.
        this.quad(lo, lo2, hi2, hi, 'planks', [0.45, 0.42, 0.4]).quad(lo2, lo, up(lo), up(lo2), 'plain', edge);
      }
    // Boards along the gables.
    for (const e of [z0, z1]) for (const s of [1, -1]) {
      const a: P3 = [x + s * half, y - drop - 0.1, e], b: P3 = [x, y + h - 0.1, e];
      this.quad(a, b, [b[0], b[1] + 0.3, b[2]], [a[0], a[1] + 0.3, a[2]], 'plain', edge);
    }
    return this;
  }

  build(material: Material): Group {
    const group = new Group();
    for (const p of this.parts.values()) {
      if (!p.pos.length) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(p.pos), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(p.uv), 2));
      g.setAttribute('color', new BufferAttribute(new Float32Array(p.col), 3));
      g.setAttribute('sunVis', new BufferAttribute(new Float32Array(p.sun), 1));
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const mesh = new Mesh(g, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }
}
