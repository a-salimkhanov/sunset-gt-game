import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DodecahedronGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, Color, Euler } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, saturate, smoothstep } from '../../core/math';
import { makeFrame, type Track } from '../../track/track';
import { withBakedSun } from './materials';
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

function broadleaf(): BufferGeometry {
  const crown = new DodecahedronGeometry(0.31);
  const p = crown.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.82 + 0.36 * noise2(x * 9 + 5, z * 9 + y * 7, 3);
    p.setXYZ(i, x * k, y * k * 1.12, z * k);
  }
  return mergeGeometries([
    tint(new CylinderGeometry(0.02, 0.035, 0.42, 5, 1, true).translate(0, 0.19, 0), '#3b2b22', '#54402f'),
    tint(crown.translate(0, 0.66, 0), '#5a3a16', '#b9772a'),
  ]);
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
}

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
    const y = terrain.height(x, z);
    if (y < WATER_Y + 1.5) continue;
    const grove = noise2(x / 70, z / 70, 21);
    // Keep the view open along the start straight and towards the lake.
    const start = 1 - smoothstep(150, 420, Math.abs(track.delta(0, near.s)));
    if (rng() > smoothstep(0.3, 0.62, grove) * (1 - 0.75 * start) + 0.08) continue;
    const steep = slope(x, z, y);
    if (steep > 0.95) continue;
    const leafy = noise2(x / 120 + 40, z / 120, 22) + (30 - y) / 160 > 0.56;
    const size = leafy ? 5.5 + rng() * 4 : 7 + rng() * 7;
    kinds[leafy ? 1 : 0].items.push({ x, y: y - 0.25, z, size, yaw: rng() * 6.283, tone: 0.75 + rng() * 0.5, sun: sunAt(x, y + size * 0.55, z) });
  }
  for (let n = 0; n < 700; n++) {
    const s = rng() * track.length;
    const side = rng() < 0.5 ? 1 : -1;
    if (terrain.wallAt(s, side) < rng() * 0.8 || track.tunnelAt(s) > 0) continue;
    track.frameAt(s, f);
    const lat = side * (terrain.edgeAt(s, side) + 0.25 + rng() ** 2 * 1.1);
    const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
    if (terrain.nearest(x, z).dist < Math.abs(lat) - 0.5) continue;
    const y = terrain.height(x, z);
    kinds[2].items.push({ x, y, z, size: 0.25 + rng() ** 2 * 0.75, yaw: rng() * 6.283, tone: 0.8 + rng() * 0.35, sun: sunAt(x, y + 0.8, z) });
  }

  const mat = withBakedSun(new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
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
      const mesh = new InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        q.setFromEuler(e.set(0, it.yaw, 0));
        const w = it.size * (0.9 + 0.35 * saturate(it.tone - 0.6));
        mesh.setMatrixAt(i, m.compose(pos.set(it.x, it.y, it.z), q, scale.set(w, it.size, w)));
        mesh.setColorAt(i, color.setRGB(it.tone, it.tone, it.tone * 0.96));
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
