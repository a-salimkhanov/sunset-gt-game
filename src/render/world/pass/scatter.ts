import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DodecahedronGeometry, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, Color, Euler } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, saturate, smoothstep } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { AVENUE, FOOTBRIDGE, openAt } from './layout';
import { withBakedSun } from '../materials';
import { WATER_Y, noise2, type Terrain } from './terrain';

type SunAt = (x: number, y: number, z: number) => number;

const tint = (g: BufferGeometry, bottom: string, top: string): BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const p = flat.getAttribute('position');
  flat.computeBoundingBox();
  const { min, max } = flat.boundingBox!;
  const a = new Color(bottom), b = new Color(top), c = new Color();
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    c.copy(a).lerp(b, (p.getY(i) - min.y) / (max.y - min.y || 1));
    col.set([c.r, c.g, c.b], i * 3);
  }
  flat.setAttribute('color', new BufferAttribute(col, 3));
  flat.computeVertexNormals();
  return flat;
};

/** Unit-height tree shapes. */
function pine(): BufferGeometry {
  const parts = [tint(new CylinderGeometry(0.018, 0.03, 0.2, 5, 1, true).translate(0, 0.08, 0), '#3a2a22', '#4b3528')];
  for (const [y, r, h] of [[0.32, 0.2, 0.36], [0.54, 0.155, 0.32], [0.78, 0.1, 0.42]] as const)
    parts.push(tint(new ConeGeometry(r, h, 6, 1, true).rotateY(y * 9).translate(0, y, 0), '#17251c', '#3a4f2c'));
  return mergeGeometries(parts);
}

/** A crown of a few lumps instead of one ball; tinted per tree, so the vertex colours are pale. */
function broadleaf(): BufferGeometry {
  const parts = [tint(new CylinderGeometry(0.016, 0.034, 0.46, 5, 1, true).translate(0, 0.2, 0), '#4d3a30', '#6b5344')];
  for (const [x, y, z, r] of [[0, 0.72, 0, 0.27], [0.19, 0.58, 0.06, 0.19], [-0.15, 0.6, 0.13, 0.2], [-0.03, 0.55, -0.19, 0.2]] as const) {
    const lump = new IcosahedronGeometry(r, 0).rotateY(x * 17 + z * 9).rotateX(y * 5);
    const p = lump.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = 0.86 + 0.28 * noise2(p.getX(i) * 9 + 5 + x * 40, p.getZ(i) * 9 + p.getY(i) * 7, 3);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 1.08, p.getZ(i) * k);
    }
    parts.push(tint(lump.translate(x, y, z), '#8a7a68', '#ffffff'));
  }
  return mergeGeometries(parts);
}

/** Lombardy poplar: tall, narrow, a little crooked. */
function poplar(): BufferGeometry {
  const parts = [tint(new CylinderGeometry(0.012, 0.02, 0.16, 5, 1, true).translate(0, 0.07, 0), '#4d3a30', '#6b5344')];
  const crown = new CylinderGeometry(0.012, 0.062, 0.88, 7, 4, true).translate(0, 0.56, 0);
  const p = crown.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - 0.12) / 0.88;
    // Widest a third of the way up.
    const w = 0.55 + 1.25 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.82) * (0.9 + 0.2 * noise2(i * 1.7, 4, 9));
    p.setXYZ(i, p.getX(i) * w * 1.25, p.getY(i), p.getZ(i) * w * 1.25);
  }
  parts.push(tint(crown, '#7d7060', '#ffffff'));
  return mergeGeometries(parts);
}

function rock(): BufferGeometry {
  const g = new DodecahedronGeometry(1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.7 + 0.6 * noise2(x * 2.2 + 9, z * 2.2 + y * 3.1, 6);
    p.setXYZ(i, x * k, y * k * 0.72, z * k);
  }
  return tint(g, '#5b4a3f', '#94806f');
}

interface Item {
  x: number;
  y: number;
  z: number;
  size: number;
  yaw: number;
  tone: number;
  sun: number;
  /** Leaf colour; white keeps the colours of the model. */
  leaf?: readonly [number, number, number];
}

/** Autumn, linear RGB: gold, orange, rust, wine, and a few that are still green. */
const LEAVES = [[0.72, 0.36, 0.05], [0.68, 0.23, 0.035], [0.45, 0.115, 0.03], [0.3, 0.045, 0.035], [0.62, 0.42, 0.08], [0.2, 0.2, 0.045]] as const;

export interface Scatter {
  readonly group: Group;
  /** Thins out far cells, where single trees are lost in the haze anyway. */
  update(eye: Vector3): void;
}

const CELL = 140;
/** Distance to a cell where thinning starts and ends, and the share left at the end. */
const THIN_FROM = 260, THIN_TO = 1100, THIN_LEFT = 0.35;

/** Trees and boulders, placed by a fixed seed and culled in square cells. */
export function buildScatter(track: Track, terrain: Terrain, sunAt: SunAt): Scatter {
  const group = new Group();
  group.name = 'scatter';
  const rng = makeRng(77);
  const kinds: { geo: BufferGeometry; items: Item[]; shadows: boolean }[] = [
    { geo: pine(), items: [], shadows: true },
    { geo: broadleaf(), items: [], shadows: true },
    { geo: rock(), items: [], shadows: true },
    { geo: poplar(), items: [], shadows: true },
  ];
  const f = makeFrame();

  const slope = (x: number, z: number, y: number): number => Math.max(Math.abs(terrain.height(x + 2, z) - y), Math.abs(terrain.height(x, z + 2) - y)) / 2;

  for (let n = 0; n < 9000; n++) {
    // Along the lap, denser close to the road where trees are actually seen.
    const s = rng() * track.length;
    const side = rng() < 0.5 ? 1 : -1;
    const d = 2.8 + 190 * rng() ** 2.3;
    track.frameAt(s, f);
    const lat = side * (terrain.edgeAt(s, side) + d);
    const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
    const near = terrain.nearest(x, z);
    const clear = near.dist - terrain.edgeAt(near.s, near.lateral >= 0 ? 1 : -1);
    if (track.tunnelAt(near.s) === 0 && clear < 2.4) continue;
    const nearSide = near.lateral >= 0 ? 1 : -1;
    if (terrain.padAt(near.s, nearSide, clear - 5) > 0.02 || Math.abs(track.delta(FOOTBRIDGE, near.s)) < 11) continue;
    // Views stay open: hardly anything tall close to the road there.
    if (rng() < openAt(track, near.s, nearSide) * (0.96 - 0.5 * smoothstep(35, 110, clear))) continue;
    const y = terrain.height(x, z);
    if (y < WATER_Y + 1.5) continue;
    const grove = noise2(x / 70, z / 70, 21);
    if (rng() > smoothstep(0.3, 0.62, grove) + 0.08) continue;
    const steep = slope(x, z, y);
    if (steep > 0.95) continue;
    const leafy = noise2(x / 120 + 40, z / 120, 22) + (30 - y) / 160 > 0.56;
    const size = leafy ? 5.5 + rng() * 4 : 7 + rng() * 7;
    // Neighbours turn colour together, with some disorder.
    const leaf = LEAVES[Math.min(LEAVES.length - 1, Math.floor((0.75 * noise2(x / 45 + 7, z / 45, 23) + 0.35 * rng()) * LEAVES.length))];
    kinds[leafy ? 1 : 0].items.push({ x, y: y - 0.25, z, size, yaw: rng() * 6.283, tone: 0.75 + rng() * 0.5, sun: sunAt(x, y + size * 0.55, z), leaf: leafy ? leaf : undefined });
  }
  for (let d = 0; d < track.wrap(AVENUE.to - AVENUE.from); d += AVENUE.step)
    for (const side of [1, -1]) {
      const s = track.wrap(AVENUE.from + d + (side > 0 ? 0 : AVENUE.step / 2));
      track.frameAt(s, f);
      const lat = side * (terrain.edgeAt(s, side) + 2.2 + rng() * 0.6);
      const x = f.x + f.lx * lat, z = f.z + f.lz * lat, y = terrain.height(x, z);
      kinds[3].items.push({ x, y: y - 0.2, z, size: 13 + rng() * 3.5, yaw: rng() * 6.283, tone: 0.9 + rng() * 0.25, sun: sunAt(x, y + 7, z), leaf: rng() < 0.75 ? LEAVES[4] : LEAVES[0] });
    }
  for (let n = 0; n < 700; n++) {
    const s = rng() * track.length;
    const side = rng() < 0.5 ? 1 : -1;
    if (terrain.wallAt(s, side) < rng() * 0.8 || track.tunnelAt(s) > 0) continue;
    track.frameAt(s, f);
    const lat = side * (terrain.edgeAt(s, side) + 0.25 + rng() ** 2 * 1.1);
    const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
    if (terrain.nearest(x, z).dist < Math.abs(lat) - 0.5 || terrain.padAt(s, side, 0) > 0) continue;
    const y = terrain.height(x, z);
    // Fallen stones lie at the foot of the face, they do not hang on it.
    if (slope(x, z, y) > 0.75) continue;
    kinds[2].items.push({ x, y, z, size: 0.25 + rng() ** 2 * 0.75, yaw: rng() * 6.283, tone: 0.8 + rng() * 0.35, sun: sunAt(x, y + 0.8, z) });
  }

  const still = withBakedSun(new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const swaying = withBakedSun(new MeshLambertMaterial({ vertexColors: true, flatShading: true }), { sway: 0.022 });
  const cellMeshes: { mesh: InstancedMesh; total: number; centre: Vector3 }[] = [];
  const m = new Matrix4(), q = new Quaternion(), e = new Euler(), pos = new Vector3(), scale = new Vector3(), color = new Color();
  for (const kind of kinds) {
    const cells = new Map<string, Item[]>();
    for (const it of kind.items) {
      const key = `${Math.floor(it.x / CELL)},${Math.floor(it.z / CELL)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push(it);
    }
    for (const list of cells.values()) {
      const geo = kind.geo.clone();
      geo.setAttribute('sunVis', new InstancedBufferAttribute(new Float32Array(list.map((i) => i.sun)), 1));
      const mesh = new InstancedMesh(geo, kind === kinds[2] ? still : swaying, list.length);
      list.forEach((it, i) => {
        q.setFromEuler(e.set(0, it.yaw, 0));
        const w = it.size * (0.9 + 0.35 * saturate(it.tone - 0.6));
        mesh.setMatrixAt(i, m.compose(pos.set(it.x, it.y, it.z), q, scale.set(w, it.size, w)));
        const [r, g, b] = it.leaf ?? [1, 1, 0.96];
        mesh.setColorAt(i, color.setRGB(it.tone * r, it.tone * g, it.tone * b));
      });
      mesh.castShadow = kind.shadows;
      mesh.computeBoundingSphere();
      group.add(mesh);
      cellMeshes.push({ mesh, total: list.length, centre: mesh.boundingSphere!.center });
    }
  }
  return {
    group,
    update(eye) {
      for (const { mesh, total, centre } of cellMeshes)
        mesh.count = Math.ceil(total * (1 - (1 - THIN_LEFT) * smoothstep(THIN_FROM, THIN_TO, centre.distanceTo(eye))));
    },
  };
}
