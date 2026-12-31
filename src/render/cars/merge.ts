import { BufferAttribute, BufferGeometry, Color, Mesh, Vector3, type Material, type Object3D } from 'three';
import { smoothstep } from '../../core/math';
import type { CarSpec } from '../../sim/spec';
import { WHEEL_NAMES } from '../../sim/vehicle';
import { toAtlas } from './atlas';
import { Place } from './dirt';
import { BLUR, Kind, PARTS, SPOKES } from './parts';
import { archRoom, band, bare, flaps, pods, tread, wells, type Piece } from './rally';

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
  /** Half the width of the windscreen, m; only measured for a car with the gravel kit. */
  screen: number;
  /**
   * How far the wheels of the front and rear axle may go up into the arches, m.
   * Asked per car: tyres from the workshop stand further out than the ones the shapes were made for.
   */
  room(car: CarSpec): readonly [number, number];
}

const v = new Vector3();
const color = new Color();
const uv: [number, number] = [0, 0];
const cache = new WeakMap<Object3D, CarGeometry>();
const kits = new WeakMap<Object3D, CarGeometry>();

/** Where the windscreen begins: its lower edge and half its width. */
interface Screen {
  y: number;
  z: number;
  half: number;
}
/** `Place` of a set of parts that can get dirty; `null` for a car that never does. */
type Soil = { place: number; screen?: Screen } | null;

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

/** A pane that looks ahead and up. */
const looksAhead = (nx: number, ny: number, nz: number): boolean => nz > 0.3 && ny > 0.15 && Math.abs(nx) < 0.6;

function windscreen(list: Piece[]): Screen {
  const out = { y: Infinity, z: 0, half: 0.1 };
  for (const { name, geometry, matrix } of list) {
    if (name !== 'glass') continue;
    const P = geometry.getAttribute('position'), N = geometry.getAttribute('normal');
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(N, i).transformDirection(matrix);
      if (!looksAhead(v.x, v.y, v.z)) continue;
      v.fromBufferAttribute(P, i).applyMatrix4(matrix);
      out.half = Math.max(out.half, Math.abs(v.x));
      if (v.y < out.y) [out.y, out.z] = [v.y, v.z];
    }
  }
  return out;
}

function merge(list: Piece[], car: string, shade: (y: number, ny: number) => number, soil: Soil = null): BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of list) {
    nv += p.geometry.getAttribute('position').count;
    ni += p.geometry.index?.count ?? p.geometry.getAttribute('position').count;
  }
  const pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), tex = new Float32Array(nv * 2);
  const col = new Uint8Array(nv * 4), surf = new Uint8Array(nv * 4), kind = new Float32Array(nv);
  const dirt = soil && new Float32Array(nv * 3);
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let at = 0, ia = 0;
  for (const { name, part, geometry, matrix } of list) {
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
      if (!dirt) continue;
      const screen = name === 'glass' && looksAhead(v.x, v.y, v.z) ? soil.screen : undefined;
      dirt[k * 3] = part.dirt ?? 1;
      dirt[k * 3 + 1] = screen ? Place.Screen : soil.place;
      dirt[k * 3 + 2] = screen ? Math.hypot(pos[k * 3 + 1] - screen.y, pos[k * 3 + 2] - screen.z) : 0;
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
  if (dirt) g.setAttribute('soil', new BufferAttribute(dirt, 3));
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

/** `archRoom` of one body, worked out once per track width. */
function roomOf(body: readonly Piece[], road: boolean): CarGeometry['room'] {
  const known = new Map<string, readonly [number, number]>();
  return (car) => {
    const key = `${car.suspension.front.track} ${car.suspension.rear.track}`, room = known.get(key) ?? archRoom(body, car, road);
    known.set(key, room);
    return room;
  };
}

/**
 * Folds a loaded model into a few geometries whose vertices carry colour, gloss and lamp circuit.
 * With `kit`, the spec of a car made ready for gravel, it gets what rally.ts adds and can get dirty.
 */
export function carGeometry(source: Object3D, car: string, kit?: CarSpec): CarGeometry {
  const store = kit ? kits : cache;
  const known = store.get(source);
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
  const screen = kit ? windscreen(body) : null;
  const extra = kit ? pods(car, body) : null;
  if (kit) body.push(wells(body, kit), flaps(kit), ...extra!.pieces);
  const onBody: Soil = kit ? { place: Place.Body, screen: screen! } : null, onWheel: Soil = kit ? { place: Place.Wheel } : null;
  const wheels = wheelNodes.map((w, i) => {
    let list = pieces(w, true), lugs: Piece[] = [], smooth: Piece[] = [];
    if (kit) {
      const { radius, width } = kit.wheel;
      list = list.map((p) => (p.name === 'tire' ? { ...p, geometry: bare(p.geometry, radius) } : p));
      lugs = [tread(radius, width, i % 2 ? -1 : 1)];
      smooth = [band(radius, width)];
    }
    // Order in the index: spokes, common parts, smeared disc. Each version draws two of the three.
    // The blocks of a gravel tyre go with the spokes, the band they blur into goes with the disc.
    const spokes = [...lugs, ...list.filter((p) => p.name === SPOKES)], blur = [...list.filter((p) => p.name === BLUR), ...smooth];
    const rest = list.filter((p) => p.name !== SPOKES && p.name !== BLUR);
    const count = (l: Piece[]): number => l.reduce((n, p) => n + (p.geometry.index?.count ?? p.geometry.getAttribute('position').count), 0);
    const still = merge([...spokes, ...rest, ...blur], car, () => 0.75, onWheel);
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
    body: merge(body.filter((p) => p.part.alpha === undefined), car, bodyShade, onBody),
    glass: merge(body.filter((p) => p.part.alpha !== undefined), car, () => 1, onBody),
    wheels,
    calipers: calNodes.map((c) => c && merge(pieces(c, true), car, () => 0.7, onWheel)),
    head: [...lamps(body, ['lamp', 'lamp_round'], true), ...(extra?.lamps ?? []).map(([x, y, z]) => ({ x, y, z, nz: 1 }))],
    tail: lamps(body, ['tail', 'tail_round'], false),
    screen: screen?.half ?? 0,
    room: roomOf(body, !kit),
  };
  store.set(source, out);
  return out;
}
