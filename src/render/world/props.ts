import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from 'three';

export type SunAt = (x: number, y: number, z: number) => number;
/** Baked light on a surface at a point with a unit normal, linear RGB. */
export type LightAt = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => readonly [number, number, number];
type P3 = readonly [number, number, number];

const v = new Vector3();
const c = new Color();

/**
 * Collects simple coloured solids into one flat-shaded geometry with baked sun, so a
 * whole landmark is one draw call. Every shape is placed in a local frame set by `at`:
 * +Z along the road, +X to its left, Y up.
 */
export class Solid {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly sun: number[] = [];
  private readonly frame = new Matrix4();
  private light = 1;

  /** `lightAt` shades every corner by itself, for worlds lit by many lamps. */
  constructor(private readonly sunAt: SunAt, private readonly lightAt?: LightAt) {}

  at(x: number, y: number, z: number, yaw = 0): this {
    this.frame.makeRotationY(yaw).setPosition(x, y, z);
    this.light = this.sunAt(x, y + 1.5, z);
    return this;
  }

  tri(p: P3, q: P3, r: P3, colour: string, shade = 1): this {
    c.set(colour).multiplyScalar(shade);
    for (const k of [p, q, r]) {
      v.set(...k).applyMatrix4(this.frame);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(c.r, c.g, c.b);
      this.sun.push(this.light);
    }
    if (this.lightAt) this.shade(this.lightAt);
    return this;
  }

  /** Multiplies the colours of the last triangle by the light on its corners. */
  private shade(lightAt: LightAt): void {
    const { pos, col } = this, n = pos.length - 9;
    const ax = pos[n + 3] - pos[n], ay = pos[n + 4] - pos[n + 1], az = pos[n + 5] - pos[n + 2];
    const bx = pos[n + 6] - pos[n], by = pos[n + 7] - pos[n + 1], bz = pos[n + 8] - pos[n + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (let i = n; i < n + 9; i += 3) {
      const [r, g, b] = lightAt(pos[i], pos[i + 1], pos[i + 2], nx, ny, nz);
      col[i] *= r;
      col[i + 1] *= g;
      col[i + 2] *= b;
    }
  }

  /** Corners counter-clockwise seen from outside. */
  quad(a: P3, b: P3, d: P3, e: P3, colour: string, shade = 1): this {
    return this.tri(a, b, d, colour, shade).tri(a, d, e, colour, shade);
  }

  /** Axis-aligned box: centre x, z, bottom y, and its size. No bottom face. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: string, roof = colour): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], colour);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], colour);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], colour);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], colour);
    return this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], roof);
  }

  /** Gable roof or ridge tent, ridge along local Z. */
  gable(x: number, y: number, z: number, w: number, h: number, d: number, roof: string, ends = roof): this {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    this.quad([x1, y, z1], [x1, y, z0], [x, y1, z0], [x, y1, z1], roof);
    this.quad([x0, y, z0], [x0, y, z1], [x, y1, z1], [x, y1, z0], roof);
    this.tri([x0, y, z1], [x1, y, z1], [x, y1, z1], ends);
    return this.tri([x1, y, z0], [x0, y, z0], [x, y1, z0], ends);
  }

  /** Four-sided pyramid: spire or square tent. */
  pyramid(x: number, y: number, z: number, w: number, h: number, colour: string, second = colour): this {
    const r = w / 2;
    const k: P3[] = [[x - r, y, z - r], [x - r, y, z + r], [x + r, y, z + r], [x + r, y, z - r]];
    for (let i = 0; i < 4; i++) this.tri(k[i], k[(i + 1) % 4], [x, y + h, z], i % 2 ? colour : second);
    return this;
  }

  /** Upright cylinder or cone, open at the bottom. */
  post(x: number, y: number, z: number, r0: number, r1: number, h: number, sides: number, colour: string, cap = colour): this {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const p = (r: number, t: number, up: number): P3 => [x + Math.sin(t) * r, up, z + Math.cos(t) * r];
      this.quad(p(r0, a, y), p(r0, b, y), p(r1, b, y + h), p(r1, a, y + h), colour);
      if (r1 > 0.02) this.tri(p(r1, a, y + h), p(r1, b, y + h), [x, y + h, z], cap);
    }
    return this;
  }

  /** Straight square beam between two local points. */
  beam(a: P3, b: P3, t: number, colour: string): this {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = new Vector3(0, 1, 0).cross(d);
    if (u.lengthSq() < 0.01) u.set(1, 0, 0);
    u.normalize().multiplyScalar(t / 2);
    const w = d.clone().cross(u).normalize().multiplyScalar(t / 2);
    const k = (p: P3, i: number, j: number): P3 => [p[0] + u.x * i + w.x * j, p[1] + u.y * i + w.y * j, p[2] + u.z * i + w.z * j];
    for (const [i, j, m, n] of [[1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1], [1, -1, 1, 1]] as const) this.quad(k(a, i, j), k(a, m, n), k(b, m, n), k(b, i, j), colour);
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('sunVis', new BufferAttribute(new Float32Array(this.sun), 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
