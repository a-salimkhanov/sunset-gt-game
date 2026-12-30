import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hoodEye } from '../src/camera/eyes';
import { CARS } from '../src/data/cars';
import { PAINTS, isMetallic } from '../src/render/cars/paints';
import { BLUR, PARTS } from '../src/render/cars/parts';

interface Gltf {
  nodes: { name: string; mesh?: number; translation?: [number, number, number] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; count: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

/** Just enough of a GLB reader for float positions. */
function read(file: string): { gltf: Gltf; points: (node: string) => [number, number, number][] } {
  const buf = readFileSync(new URL(`../public/models/${file}`, import.meta.url));
  const jsonLength = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLength).toString()) as Gltf;
  const bin = 20 + jsonLength + 8;
  return {
    gltf,
    points(name) {
      const node = gltf.nodes.find((n) => n.name === name)!;
      const [tx, ty, tz] = node.translation ?? [0, 0, 0];
      const out: [number, number, number][] = [];
      for (const p of gltf.meshes[node.mesh!].primitives) {
        const a = gltf.accessors[p.attributes.POSITION], v = gltf.bufferViews[a.bufferView];
        for (let i = 0; i < a.count; i++) {
          const o = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * (v.byteStride ?? 12);
          out.push([buf.readFloatLE(o) + tx, buf.readFloatLE(o + 4) + ty, buf.readFloatLE(o + 8) + tz]);
        }
      }
      return out;
    },
  };
}

const span = (pts: [number, number, number][], k: number): [number, number] => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))];

describe.each(CARS.map((c) => [c.id, c] as const))('model of %s', (_, spec) => {
  const { gltf, points } = read(spec.model);

  it('has its own file and only known parts', () => {
    expect(spec.model).toBe(`${spec.id}.glb`);
    for (const m of gltf.materials) expect(PARTS, m.name).toHaveProperty(m.name);
  });

  it('matches the box in the JSON', () => {
    const b = spec.body, pts = points('body');
    const z = span(pts, 2), y = span(pts, 1);
    expect(Math.abs(z[1] - (b.centerZ + b.length / 2))).toBeLessThan(0.02);
    expect(Math.abs(z[0] - (b.centerZ - b.length / 2))).toBeLessThan(0.02);
    expect(Math.abs(y[1] - b.height)).toBeLessThan(0.02);
    expect(y[0]).toBeGreaterThan(b.clearance - 0.03);
    // Mirrors stand above this height and do not count as width.
    const x = span(pts.filter((p) => p[1] < 0.735), 0);
    expect(Math.abs(x[1] - x[0] - b.width)).toBeLessThan(0.02);
    expect(Math.abs(x[0] + x[1])).toBeLessThan(0.002);
  });

  it('has its wheels where the physics has them, inside the arches', () => {
    const { front, rear } = spec.suspension;
    for (const [name, x, z] of [['FL', front.track / 2, 1], ['FR', -front.track / 2, 1], ['RL', rear.track / 2, -1], ['RR', -rear.track / 2, -1]] as const) {
      const pts = points(`wheel_${name}`);
      const [y0, y1] = span(pts, 1), [z0, z1] = span(pts, 2), [x0, x1] = span(pts, 0);
      expect((z0 + z1) / 2).toBeCloseTo((spec.wheelbase / 2) * z, 2);
      expect((x0 + x1) / 2).toBeCloseTo(x, 2);
      expect(y1 / 2).toBeCloseTo(spec.wheel.radius, 2);
      expect(Math.abs(y0)).toBeLessThan(0.012);
      expect(Math.abs(x1 - x0 - spec.wheel.width)).toBeLessThan(0.012);
      expect(Math.max(-x0, x1)).toBeLessThan(spec.body.width / 2);
      expect(gltf.nodes.some((n) => n.name === `caliper_${name}`)).toBe(true);
    }
  });

  it('stays within the triangle budget', () => {
    let n = 0;
    for (const node of gltf.nodes)
      for (const p of gltf.meshes[node.mesh!].primitives) if (gltf.materials[p.material].name !== BLUR) n += gltf.accessors[p.indices].count / 3;
    expect(n).toBeGreaterThan(1500);
    expect(n).toBeLessThanOrEqual(3000);
  });

  it('has factory colours that start with the one in the JSON', () => {
    const paints = PAINTS[spec.id];
    expect(paints.length).toBeGreaterThanOrEqual(4);
    expect(paints[0].color).toBe(spec.paint);
    expect(new Set(paints.map((p) => p.color)).size).toBe(paints.length);
    for (const p of paints) expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(isMetallic(spec.id, paints[0].color.toUpperCase())).toBe(paints[0].metallic);
  });

  it('puts the bonnet camera above the car body', () => {
    const [up, ahead] = hoodEye(spec);
    const y = up + spec.cgHeight, z = ahead + spec.wheelbase * (spec.frontWeight - 0.5);
    // Everything below a 30 degree cone in front of the eye: nothing of the body may stand in it.
    const blocking = points('body').filter((p) => p[2] > z + 0.1 && Math.abs(p[0]) < 0.5 && p[1] > y - (p[2] - z) * Math.tan((14 * Math.PI) / 180));
    expect(blocking).toEqual([]);
  });
});
