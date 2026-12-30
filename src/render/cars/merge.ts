import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Vector3, type Material, type Object3D } from 'three';
import { smoothstep } from '../../core/math';
import { WHEEL_NAMES } from '../../sim/vehicle';
import { toAtlas } from './atlas';
import { BLUR, Kind, PARTS, SPOKES, type Part } from './parts';

/** A lamp for the glow around it: position in the car frame and the way it faces. */
export interface Lamp {
  x: number;
  y: number;
  z: number;
  nz: number;
}

/** One car as a handful of draw calls. Shared by every CarView of the same model. */
export interface CarGeometry {
  body: BufferGeometry;
  glass: BufferGeometry;
  /** FL, FR, RL, RR: with spokes, and with the smeared disc for higher speeds. */
  wheels: { still: BufferGeometry; fast: BufferGeometry }[];
  calipers: (BufferGeometry | null)[];
  head: Lamp[];
  tail: Lamp[];
}

interface Piece {
  name: string;
  part: Part;
  geometry: BufferGeometry;
  matrix: Matrix4;
}

const v = new Vector3();
const color = new Color();
const uv: [number, number] = [0, 0];
const cache = new WeakMap<Object3D, CarGeometry>();

/** Everything a GLB object consists of; the loader makes one mesh per material. */
function pieces(root: Object3D, local: boolean): Piece[] {
  const out: Piece[] = [];
  root.updateMatrixWorld(true);
  const back = root.matrixWorld.clone().invert();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const name = (o.material as Material).name.replace(/\.\d+$/, '');
    const matrix = local ? back.clone().multiply(o.matrixWorld) : o.matrixWorld.clone();
    out.push({ name, part: PARTS[name] ?? PARTS.trim, geometry: o.geometry as BufferGeometry, matrix });
  });
  return out;
}

function merge(list: Piece[], car: string, shade: (y: number, ny: number) => number): BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of list) {
    nv += p.geometry.getAttribute('position').count;
    ni += p.geometry.index?.count ?? p.geometry.getAttribute('position').count;
  }
  const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), tex = new Float32Array(nv * 2);
  const col = new Uint8Array(nv * 4), surf = new Uint8Array(nv * 4), kind = new Float32Array(nv);
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let at = 0, ia = 0;
  for (const { part, geometry, matrix } of list) {
    const P = geometry.getAttribute('position'), N = geometry.getAttribute('normal'), T = geometry.getAttribute('uv');
    color.set(part.color);
    for (let i = 0; i < P.count; i++) {
      const k = at + i;
      v.fromBufferAttribute(P, i).applyMatrix4(matrix).toArray(pos, k * 3);
      const y = v.y;
      v.fromBufferAttribute(N, i).transformDirection(matrix);
      nrm[k * 4] = Math.round(v.x * 127);
      nrm[k * 4 + 1] = Math.round(v.y * 127);
      nrm[k * 4 + 2] = Math.round(v.z * 127);
      toAtlas(T ? (part.cell ?? 'plain') : 'plain', car, T ? T.getX(i) : 0, T ? T.getY(i) : 0, uv);
      tex.set(uv, k * 2);
      col[k * 4] = Math.round(color.r * 255);
      col[k * 4 + 1] = Math.round(color.g * 255);
      col[k * 4 + 2] = Math.round(color.b * 255);
      col[k * 4 + 3] = Math.round((part.alpha ?? 1) * 255);
      surf[k * 4] = Math.round(part.roughness * 255);
      surf[k * 4 + 1] = Math.round(part.metalness * 255);
      surf[k * 4 + 2] = Math.round(Math.min(2, part.env) * 127.5);
      surf[k * 4 + 3] = Math.round(255 * shade(y, v.y));
      kind[k] = part.kind ?? Kind.Plain;
    }
    const src = geometry.index;
    const n = src?.count ?? P.count;
    for (let i = 0; i < n; i++) index[ia + i] = at + (src ? src.getX(i) : i);
    at += P.count;
    ia += n;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nrm, 4, true));
  g.setAttribute('uv', new BufferAttribute(tex, 2));
  g.setAttribute('color', new BufferAttribute(col, 4, true));
  g.setAttribute('surf', new BufferAttribute(surf, 4, true));
  g.setAttribute('kind', new BufferAttribute(kind, 1));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Centre and direction of the lamps of one circuit, one entry per side. */
function lamps(list: Piece[], names: string[], front: boolean): Lamp[] {
  const sum = [{ x: 0, y: 0, z: 0, n: 0 }, { x: 0, y: 0, z: 0, n: 0 }];
  for (const p of list) {
    if (!names.includes(p.name)) continue;
    const P = p.geometry.getAttribute('position');
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(p.matrix);
      if (v.z > 0 !== front || (front && v.y < 0.38 && p.name === 'lamp_round')) continue; // fog lamps stay dark
      const s = sum[v.x > 0 ? 0 : 1];
      s.x += v.x;
      s.y += v.y;
      s.z += v.z;
      s.n++;
    }
  }
  return sum.filter((s) => s.n > 0).map((s) => ({ x: s.x / s.n, y: s.y / s.n, z: s.z / s.n + (front ? 0.08 : -0.06), nz: front ? 1 : -1 }));
}

/** Folds a loaded model into a few geometries whose vertices carry colour, gloss and lamp circuit. */
export function carGeometry(source: Object3D, car: string): CarGeometry {
  const known = cache.get(source);
  if (known) return known;
  const wheelNodes = WHEEL_NAMES.map((n) => {
    const w = source.getObjectByName(`wheel_${n}`);
    if (!w) throw new Error(`Model of "${car}" has no wheel_${n}`);
    return w;
  });
  const calNodes = WHEEL_NAMES.map((n) => source.getObjectByName(`caliper_${n}`) ?? null);
  const apart = new Set<Object3D>([...wheelNodes, ...calNodes.filter((c) => c !== null)]);
  const body: Piece[] = [];
  source.updateMatrixWorld(true);
  for (const child of source.children) if (!apart.has(child)) body.push(...pieces(child, false));

  // Close to the road there is less sky to see; undersides see none.
  const bodyShade = (y: number, ny: number): number => (0.42 + 0.58 * smoothstep(0.08, 0.62, y)) * (ny < -0.4 ? 0.5 : 1);
  const wheels = wheelNodes.map((w) => {
    const list = pieces(w, true);
    // Order in the index: spokes, common parts, smeared disc. Each version draws two of the three.
    const spokes = list.filter((p) => p.name === SPOKES), blur = list.filter((p) => p.name === BLUR);
    const rest = list.filter((p) => p.name !== SPOKES && p.name !== BLUR);
    const count = (l: Piece[]): number => l.reduce((n, p) => n + (p.geometry.index?.count ?? p.geometry.getAttribute('position').count), 0);
    const still = merge([...spokes, ...rest, ...blur], car, () => 0.75);
    const fast = new BufferGeometry();
    for (const [name, a] of Object.entries(still.attributes)) fast.setAttribute(name, a);
    fast.setIndex(still.index);
    fast.boundingSphere = still.boundingSphere;
    const [a, b, c] = [count(spokes), count(rest), count(blur)];
    still.setDrawRange(0, a + b);
    fast.setDrawRange(c > 0 ? a : 0, c > 0 ? b + c : a + b);
    return { still, fast };
  });
  const out: CarGeometry = {
    body: merge(body.filter((p) => p.part.alpha === undefined), car, bodyShade),
    glass: merge(body.filter((p) => p.part.alpha !== undefined), car, () => 1),
    wheels,
    calipers: calNodes.map((c) => c && merge(pieces(c, true), car, () => 0.7)),
    head: lamps(body, ['lamp', 'lamp_round'], true),
    tail: lamps(body, ['tail', 'tail_round'], false),
  };
  cache.set(source, out);
  return out;
}
