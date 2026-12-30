import {
  BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshDepthMaterial, NoToneMapping, OrthographicCamera,
  Quaternion, RGBADepthPacking, Scene, Vector2, Vector3, WebGLRenderTarget, type Material, type Texture, type WebGLRenderer,
} from 'three';
import { lerp, makeRng, saturate } from '../../../core/math';
import { LEVELS, NEAR, birch, boughs, crossed, pictures, pole, portraitMaterial, round, spruce, type Morning, type Plant } from './flora';
import { leafAtlas } from './textures';
import type { Kind, Tree } from './woods';

/** Side of a square of wood whose near trees are drawn together, and of one whose pictures are. */
const CELL = 42, REGION = 190;
/** Behind this many metres single trees merge into groves. */
const GROVE = 185;
const BUSH_REACH = 58, GRASS_REACH = 46;

type Look = 'birchA' | 'birchB' | 'birchC' | 'birchD' | 'spruceA' | 'spruceB' | 'maple' | 'willow' | 'bush' | 'oak' | 'grove';

/** Cells of the picture of far plants: column and width in 128 px, row in 256 px, and metres across per metre of height. */
const PORTRAITS: Record<Look, { col: number; cols: number; row: number }> = {
  birchA: { col: 0, cols: 1, row: 0 }, birchB: { col: 1, cols: 1, row: 0 }, birchC: { col: 2, cols: 1, row: 0 }, birchD: { col: 3, cols: 1, row: 0 },
  spruceA: { col: 4, cols: 1, row: 0 }, spruceB: { col: 5, cols: 1, row: 0 }, maple: { col: 6, cols: 2, row: 0 },
  willow: { col: 0, cols: 2, row: 1 }, bush: { col: 2, cols: 2, row: 1 }, oak: { col: 4, cols: 2, row: 1 }, grove: { col: 6, cols: 2, row: 1 },
};
/** Radius of a trunk per metre of height. */
const GIRTH: Partial<Record<Look, number>> = { birchA: 0.0105, birchB: 0.0105, birchC: 0.0105, birchD: 0.0105, spruceA: 0.013, spruceB: 0.013, maple: 0.014, willow: 0.024, oak: 0.034 };
const LOOKS = Object.keys(PORTRAITS) as Look[];
const COLS = 8, ROWS = 2, CELL_PX = 128;

export interface Forest {
  group: Group;
  /** Shows the squares of wood around the camera. */
  update(eye: Vector3): void;
}

/** One tuft of grass or reed. */
export interface Tuft {
  x: number;
  y: number;
  z: number;
  h: number;
  reed: boolean;
  tint: readonly [number, number, number];
  sun: number;
}

export function buildForest(trees: readonly Tree[], tufts: readonly Tuft[], morning: Morning, renderer: WebGLRenderer): Forest {
  const group = new Group();
  group.name = 'forest';
  const atlas = leafAtlas(renderer);
  const plants: Record<Exclude<Look, 'grove'>, Plant> = {
    birchA: birch(301), birchB: birch(302), birchC: birch(303), birchD: birch(304), spruceA: spruce(311), spruceB: spruce(312),
    maple: round(321, { low: 0.24, half: 0.3, trunk: 0.014, lumps: 17, size: 0.15, cell: 'round' }),
    willow: round(322, { low: 0.16, half: 0.44, trunk: 0.024, lumps: 18, size: 0.2, cell: 'sprayA', hang: true }),
    oak: round(323, { low: 0.2, half: 0.48, trunk: 0.034, lumps: 46, size: 0.17, cell: 'round' }),
    bush: crossed('bush', 0.62, 3),
  };
  const { picture, edges } = paint(plants, atlas, renderer);
  const near = boughs(atlas, morning), low = boughs(atlas, morning, BUSH_REACH, 0.03), blades = boughs(atlas, morning, GRASS_REACH, 0.10);
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking }), trunk = pole();

  const lookOf = (t: Tree, k: number): Look => {
    if (t.kind === 'birch') return t.d > GROVE ? 'grove' : (['birchA', 'birchB', 'birchC', 'birchD'] as const)[k % 4];
    if (t.kind === 'spruce') return t.d > GROVE ? 'grove' : k % 2 ? 'spruceA' : 'spruceB';
    return t.kind;
  };
  const squares = new Map<number, { x: number; z: number; group: Group; reach: number }>();
  const squareAt = (cx: number, cz: number, reach: number): Group => {
    const k = (cx * 4096 + cz) * 2 + (reach > BUSH_REACH ? 1 : 0);
    let q = squares.get(k);
    if (!q) {
      squares.set(k, (q = { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, group: new Group(), reach: reach + CELL * 0.75 }));
      q.group.matrixAutoUpdate = false;
      group.add(q.group);
    }
    return q.group;
  };

  // Near: the trees of a square with the same look in one draw call.
  const lots = new Map<string, { look: Exclude<Look, 'grove'>; cx: number; cz: number; list: Tree[] }>();
  const regions = new Map<number, { look: Look; tree: Tree }[]>();
  // From the road into the wood: what stands in front is drawn first and hides the rest.
  for (const t of [...trees].sort((a, b) => a.d - b.d)) {
    const cx = Math.floor(t.x / CELL), cz = Math.floor(t.z / CELL), look = lookOf(t, Math.abs(cx * 7 + cz * 13));
    if (look !== 'grove' && t.d < NEAR + 40) {
      const key = `${look} ${cx} ${cz}`, lot = lots.get(key);
      if (lot) lot.list.push(t);
      else lots.set(key, { look, cx, cz, list: [t] });
    }
    const r = Math.floor(t.x / REGION) * 4096 + Math.floor(t.z / REGION), region = regions.get(r);
    if (region) region.push({ look, tree: t });
    else regions.set(r, [{ look, tree: t }]);
  }
  const m = new Matrix4(), q = new Quaternion(), Y = new Vector3(0, 1, 0), at = new Vector3(), size = new Vector3();
  const instanced = (plant: Plant, material: Material, list: readonly { x: number; y: number; z: number; h: number; yaw: number; wide: number; tint: readonly number[]; sun: number; foot: number }[]): InstancedMesh => {
    const g = new BufferGeometry();
    for (const [k, v] of Object.entries(plant.geometry.attributes)) g.setAttribute(k, v);
    g.setIndex(plant.geometry.index);
    g.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(list.flatMap((t) => [...t.tint])), 3));
    g.setAttribute('lit', new InstancedBufferAttribute(new Float32Array(list.flatMap((t) => [t.sun, t.foot, t.h])), 3));
    g.boundingSphere = plant.geometry.boundingSphere;
    const mesh = new InstancedMesh(g, material, list.length);
    list.forEach((t, i) => mesh.setMatrixAt(i, m.compose(at.set(t.x, t.y, t.z), q.setFromAxisAngle(Y, t.yaw), size.set(t.h * t.wide, t.h, t.h * t.wide))));
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    return mesh;
  };
  for (const { look, cx, cz, list } of lots.values()) {
    const plant = plants[look], bush = look === 'bush';
    const mesh = instanced(plant, bush ? low : near, list.map((t) => ({ ...t, tint: t.leaf, wide: 0.92 + 0.2 * ((t.yaw * 7) % 1) })));
    squareAt(cx, cz, bush ? BUSH_REACH : NEAR * 1.12).add(mesh);
  }
  // The low sun lays the shadows of the trunks across the road. Crowns shade it through a map of their
  // own, see shade.ts, so all the shadow map needs is a plain pole for every tree.
  const stands = new Map<string, { cx: number; cz: number; list: { tree: Tree; r: number }[] }>();
  for (const { look, cx, cz, list } of lots.values()) {
    const r = GIRTH[look];
    if (!r) continue;
    const key = `${cx} ${cz}`, stand = stands.get(key) ?? { cx, cz, list: [] };
    stands.set(key, stand);
    stand.list.push(...list.map((tree) => ({ tree, r })));
  }
  for (const { cx, cz, list } of stands.values()) {
    const mesh = new InstancedMesh(trunk.clone(), depth, list.length);
    list.forEach(({ tree: t, r }, i) => mesh.setMatrixAt(i, m.compose(at.set(t.x, t.y, t.z), q.identity(), size.set(t.h * r, t.h, t.h * r))));
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = true;
    mesh.customDepthMaterial = depth;
    // Nothing of it in the picture itself.
    mesh.geometry.setDrawRange(0, 0);
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(0, Infinity);
    mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, 0);
    squareAt(cx, cz, NEAR * 1.12).add(mesh);
  }
  // Grass along the road and reeds at the water.
  const tuft = crossed('tuft', 0.62, 2), reed = crossed('reed', 0.5, 2), beds = new Map<string, { reed: boolean; cx: number; cz: number; list: Tuft[] }>();
  for (const t of tufts) {
    const cx = Math.floor(t.x / CELL), cz = Math.floor(t.z / CELL), key = `${t.reed} ${cx} ${cz}`, bed = beds.get(key);
    if (bed) bed.list.push(t);
    else beds.set(key, { reed: t.reed, cx, cz, list: [t] });
  }
  for (const b of beds.values()) squareAt(b.cx, b.cz, BUSH_REACH).add(instanced(b.reed ? reed : tuft, blades, b.list.map((t, i) => ({ ...t, yaw: i * 2.4, wide: 1, foot: t.sun }))));

  // Far: every tree as a picture. The shader leaves out those that stand near.
  const card = new BufferGeometry();
  // Left or right, height, number of the level.
  card.setAttribute('position', new BufferAttribute(new Float32Array(LEVELS.flatMap((y, i) => [0, y, i, 1, y, i])), 3));
  card.setAttribute('uv', new BufferAttribute(new Float32Array(LEVELS.flatMap((y) => [0, y, 1, y])), 2));
  card.setIndex(LEVELS.slice(1).flatMap((_, i) => [0, 1, 3, 0, 3, 2].map((k) => k + i * 2)));
  const far = pictures(picture, morning, edges);
  for (const list of regions.values()) {
    const g = new InstancedBufferGeometry(), n = list.length, place = new Float32Array(n * 4), cell = new Float32Array(n * 4), tint = new Float32Array(n * 3), lit = new Float32Array(n * 4);
    g.setAttribute('position', card.getAttribute('position'));
    g.setAttribute('uv', card.getAttribute('uv'));
    g.setIndex(card.index);
    list.forEach(({ look, tree: t }, i) => {
      const p = PORTRAITS[look], flip = t.yaw > 3.14, u0 = p.col / COLS, u1 = (p.col + p.cols) / COLS, grove = look === 'grove';
      place.set([t.x, t.y - t.h * 0.03, t.z, t.h * (grove ? 1.08 : 1)], i * 4);
      cell.set([u0, p.row / ROWS, u1, (p.row + 1) / ROWS], i * 4);
      tint.set(t.leaf, i * 3);
      // A grove is wider than high and always a picture.
      lit.set([t.sun, t.foot, (grove ? 1.9 : p.cols * 0.5) * (flip ? -1 : 1), LOOKS.indexOf(look)], i * 4);
    });
    g.setAttribute('place', new InstancedBufferAttribute(place, 4));
    g.setAttribute('cell', new InstancedBufferAttribute(cell, 4));
    g.setAttribute('tint', new InstancedBufferAttribute(tint, 3));
    g.setAttribute('lit', new InstancedBufferAttribute(lit, 4));
    g.instanceCount = n;
    bound(g, list.map((l) => l.tree));
    const mesh = new Mesh(g, far);
    mesh.name = 'pictures';
    // Only the shader knows where they stand; the plants themselves answer a ray.
    mesh.raycast = () => {};
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }

  const all = [...squares.values()];
  return {
    group,
    update(eye) {
      for (const s of all) s.group.visible = Math.abs(eye.x - s.x) < s.reach && Math.abs(eye.z - s.z) < s.reach && Math.hypot(eye.x - s.x, eye.z - s.z) < s.reach;
    },
  };
}

function bound(g: BufferGeometry, trees: readonly Tree[]): void {
  const p = trees.map((t) => new Vector3(t.x, t.y + t.h / 2, t.z));
  g.computeBoundingSphere();
  g.boundingSphere!.setFromPoints(p);
  g.boundingSphere!.radius += 22;
}

/** Left and right end at every level of what a scene shows from the front, in widths of the picture, a little more than needed. */
function outline(scene: Scene, half: number): Vector2[] {
  const N = 48, lo = new Float32Array(N).fill(1e3), hi = new Float32Array(N).fill(-1e3), a = new Vector3(), b = new Vector3();
  scene.updateMatrixWorld();
  for (const mesh of scene.children as Mesh[]) {
    const p = mesh.geometry.getAttribute('position'), index = mesh.geometry.index!;
    for (let i = 0; i < index.count; i++) {
      a.fromBufferAttribute(p, index.getX(i)).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(p, index.getX(i % 3 === 2 ? i - 2 : i + 1)).applyMatrix4(mesh.matrixWorld);
      const n = 1 + Math.ceil(Math.abs(b.y - a.y) * N * 1.5);
      for (let k = 0; k <= n; k++) {
        const x = lerp(a.x, b.x, k / n) / (2 * half), y = Math.min(N - 1, Math.max(0, Math.floor(lerp(a.y, b.y, k / n) * N)));
        lo[y] = Math.min(lo[y], x);
        hi[y] = Math.max(hi[y], x);
      }
    }
  }
  const rows = LEVELS.map(() => new Vector2(0, 0));
  // Widen both ends of a stretch until nothing sticks out between them.
  for (let j = 0; j + 1 < LEVELS.length; j++)
    for (let y = Math.floor(LEVELS[j] * N); y < Math.min(N, Math.ceil(LEVELS[j + 1] * N)); y++) {
      if (hi[y] < lo[y]) continue;
      const t = saturate(((y + 0.5) / N - LEVELS[j]) / (LEVELS[j + 1] - LEVELS[j])), p = rows[j], q = rows[j + 1];
      const left = Math.min(0, lo[y] - lerp(p.x, q.x, t)), right = Math.max(0, hi[y] - lerp(p.y, q.y, t)), k = 1 / (t * t + (1 - t) * (1 - t));
      p.x += left * (1 - t) * k;
      q.x += left * t * k;
      p.y += right * (1 - t) * k;
      q.y += right * t * k;
    }
  return rows.map((r) => new Vector2(Math.max(-0.5, r.x - 0.02), Math.min(0.5, r.y + 0.02)));
}

/** Draws every plant from the side into one picture for the far wood. */
function paint(plants: Record<Exclude<Look, 'grove'>, Plant>, atlas: Texture, renderer: WebGLRenderer): { picture: Texture; edges: Vector2[] } {
  const W = COLS * CELL_PX, H = ROWS * CELL_PX * 2;
  const target = new WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 4 });
  target.texture.userData.retroTexels = 512;
  const material = portraitMaterial(atlas), camera = new OrthographicCamera(), rng = makeRng(9);
  const was = { target: renderer.getRenderTarget(), auto: renderer.autoClear, tone: renderer.toneMapping, colour: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha() };
  renderer.setRenderTarget(target);
  renderer.toneMapping = NoToneMapping;
  renderer.setClearColor(0, 0);
  renderer.clear();
  renderer.autoClear = false;
  const edges: Vector2[] = [];
  for (const look of LOOKS) {
    const { col, cols, row } = PORTRAITS[look], scene = new Scene(), grove = look === 'grove', half = grove ? 0.95 : cols * 0.25;
    const put = (p: Plant, x: number, z: number, h: number): void => {
      const mesh = new Mesh(p.geometry, material);
      mesh.position.set(x, 0.03, z);
      mesh.scale.setScalar(h * 0.96);
      mesh.rotation.y = rng() * 6;
      scene.add(mesh);
    };
    if (grove) for (let i = 0; i < 17; i++) put([plants.birchA, plants.spruceA, plants.birchB, plants.birchC, plants.birchD][i % 5], -0.8 + 1.6 * ((i * 0.618) % 1), (i % 3) * 0.3 - 0.3, 0.72 + 0.28 * rng());
    else put(plants[look], 0, 0, 1);
    edges.push(...outline(scene, half));
    camera.left = -half;
    camera.right = half;
    camera.bottom = 0;
    camera.top = 1;
    camera.near = 0.1;
    camera.far = 10;
    camera.position.set(0, 0, 5);
    camera.updateProjectionMatrix();
    target.viewport.set(col * CELL_PX, row * CELL_PX * 2, cols * CELL_PX, CELL_PX * 2);
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  }
  target.scissorTest = false;
  renderer.setRenderTarget(was.target);
  renderer.autoClear = was.auto;
  renderer.toneMapping = was.tone;
  renderer.setClearColor(was.colour, was.alpha);
  material.dispose();
  return { picture: target.texture, edges };
}

export type { Kind };
