import { BoxGeometry, Color, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeFrame, type Track } from '../../track/track';
import { withBakedSun } from './materials';
import { StripBuilder } from './ribbon';
import { CHUNK, type Bake, type Baked } from './road';
import { within, type Roadside } from './roadside';
import { buildTunnels } from './tunnel';
import { bannerTexture, chequerTexture, chevronTexture, concreteTexture, railTexture, tyreTexture } from './textures';

const m = new Matrix4();
const q = new Quaternion();
const pos = new Vector3();
const scale = new Vector3(1, 1, 1);
const Y = new Vector3(0, 1, 0);

/** Baked light as the colour of instances. Plain daylight needs none. */
function light(mesh: InstancedMesh, places: readonly { light: Baked }[]): void {
  if (places.every(({ light: { r, g, b } }) => r === 1 && g === 1 && b === 1)) return;
  const c = new Color();
  places.forEach(({ light: { r, g, b } }, i) => {
    if (mesh.instanceColor) mesh.getColorAt(i, c);
    else c.setRGB(1, 1, 1);
    c.r *= r;
    c.g *= g;
    c.b *= b;
    mesh.setColorAt(i, c);
  });
}

const TYRE_RADIUS = 0.34;
/** The physics barrier is the face of the tyres, so the rail behind them moves back by their depth. */
export const setBack = (track: Track, plan: Roadside, s: number, side: number): number => plan.tyres.reduce((v, t) => (t.side === side ? Math.max(v, 0.78 * within(track, s, t, 7)) : v), 0);

/** Guardrails, concrete walls, stacks of tyres, tunnel shells and corner boards. */
export function buildBarriers(track: Track, plan: Roadside, bake: Bake): Group {
  const group = new Group();
  group.name = 'barriers';
  const rail = withBakedSun(new MeshLambertMaterial({ map: railTexture(), vertexColors: true }));
  const wall = withBakedSun(new MeshLambertMaterial({ map: concreteTexture(), vertexColors: true }));
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };

  const posts: { x: number; y: number; z: number; yaw: number; light: Baked }[] = [];
  for (let start = 0; start < track.count; start += CHUNK) {
    const end = Math.min(start + CHUNK, track.count);
    const rails = new StripBuilder(), walls = new StripBuilder();
    for (const side of [1, -1] as const) {
      let prev: { kind: number; row: number[]; top: number[] } | null = null;
      for (let i = start; i <= end; i++) {
        const s = i * track.ds;
        track.frameAt(s, f);
        const kind = track.tunnelAt(s) > 0 ? 0 : ({ none: 0, rail: 1, wall: 2 } as const)[plan.fence(track, s, side)];
        if (kind === 0) {
          prev = null;
          continue;
        }
        const lat = (side > 0 ? f.barrierLeft : f.barrierRight) + side * setBack(track, plan, s, side);
        track.point(s, lat, p);
        const b = bake(p.x, p.y + 0.8, p.z, s);
        const at = (h: number, out: number, u: number, v: number, builder: StripBuilder, tone = 1): number =>
          builder.vertex(p.x + f.lx * side * out, p.y + h, p.z + f.lz * side * out, u, v, b.r * tone, b.g * tone, b.b * tone, b.sun);
        const u = s / 4;
        let row: number[], top: number[];
        if (kind === 1) {
          // Two folds of a W-beam, plus a thin back so it is solid from behind.
          row = [at(0.4, 0.05, u, 0, rails), at(0.5, 0, u, 0.3, rails), at(0.58, 0.06, u, 0.5, rails), at(0.66, 0, u, 0.7, rails), at(0.76, 0.05, u, 1, rails)];
          top = [at(0.76, 0.07, u, 1, rails, 0.8), at(0.4, 0.07, u, 0, rails, 0.6)];
          if (i % 2 === 0 && i < end) posts.push({ x: p.x + f.lx * side * 0.14, y: p.y + 0.36, z: p.z + f.lz * side * 0.14, yaw: Math.atan2(f.tx, f.tz), light: b });
        } else {
          row = [at(-0.05, 0, u / 2, 0, walls), at(0.95, 0.1, u / 2, 0.9, walls)];
          top = [at(0.95, 0.1, u / 2, 0.9, walls), at(0.95, 0.38, u / 2, 1, walls), at(-0.3, 0.42, u / 2, 0, walls)];
        }
        if (prev && prev.kind === kind) {
          const builder = kind === 1 ? rails : walls;
          for (const [a, c] of [[prev.row, row], [prev.top, top]])
            for (let k = 0; k + 1 < a.length; k++)
              if (side > 0) builder.quad(a[k + 1], a[k], c[k], c[k + 1]);
              else builder.quad(a[k], a[k + 1], c[k + 1], c[k]);
        }
        prev = { kind, row, top };
      }
    }
    for (const [b, mat] of [[rails, rail], [walls, wall]] as const) {
      if (b.empty) continue;
      const mesh = new Mesh(b.build(), mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }

  // Posts in batches so they can be culled.
  const postGeo = new BoxGeometry(0.1, 0.84, 0.14);
  const postMat = withBakedSun(new MeshLambertMaterial({ color: '#8b8078' }));
  for (let i = 0; i < posts.length; i += 90) {
    const batch = posts.slice(i, i + 90);
    const geo = postGeo.clone();
    geo.setAttribute('sunVis', new InstancedBufferAttribute(new Float32Array(batch.map((b) => b.light.sun)), 1));
    const mesh = new InstancedMesh(geo, postMat, batch.length);
    batch.forEach((b, k) => mesh.setMatrixAt(k, m.compose(pos.set(b.x, b.y, b.z), q.setFromAxisAngle(Y, b.yaw), scale)));
    light(mesh, batch);
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  group.add(tyreWalls(track, plan, bake));
  if (!plan.ownTunnels) group.add(buildTunnels(track, bake, wall));
  group.add(boards(track, plan, bake));
  return group;
}

/** Stacks of three tyres, one instanced mesh per corner. */
function tyreWalls(track: Track, plan: Roadside, bake: Bake): Group {
  const group = new Group();
  group.name = 'tyres';
  const h = 1.02;
  const side = new CylinderGeometry(TYRE_RADIUS, TYRE_RADIUS, h, 9, 1, true).translate(0, h / 2, 0);
  const top = new CylinderGeometry(TYRE_RADIUS, TYRE_RADIUS, 0.001, 9, 1, false).translate(0, h, 0);
  // The lid takes one dark texel of the texture.
  const uv = top.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.06);
  const geo = mergeGeometries([side, top]);
  const mat = withBakedSun(new MeshLambertMaterial({ map: tyreTexture() }));
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };
  for (const zone of plan.tyres) {
    const len = track.wrap(zone.to - zone.from);
    const spots: { x: number; y: number; z: number; light: Baked; yaw: number }[] = [];
    // The outside of a corner is longer than its centre line, so step by real distance.
    for (let d = 0; d < len; ) {
      const s = track.wrap(zone.from + d);
      track.frameAt(s, f);
      const lat = (zone.side > 0 ? f.barrierLeft : f.barrierRight) + zone.side * (TYRE_RADIUS + 0.02);
      track.point(s, lat, p);
      spots.push({ x: p.x, y: p.y, z: p.z, light: bake(p.x, p.y + 0.8, p.z, s), yaw: spots.length * 1.7 });
      d += (TYRE_RADIUS * 2 + 0.015) / Math.max(0.4, 1 - f.curvature * lat);
    }
    const g = geo.clone();
    g.setAttribute('sunVis', new InstancedBufferAttribute(new Float32Array(spots.map((b) => b.light.sun)), 1));
    const mesh = new InstancedMesh(g, mat, spots.length);
    // Every group of six is painted, the way circuits do it: here through the instance colour.
    const plain = new Color(0.62, 0.6, 0.62), red = new Color(1.25, 0.32, 0.25), white = new Color(1.15, 1.1, 1.05);
    spots.forEach((b, i) => {
      mesh.setMatrixAt(i, m.compose(pos.set(b.x, b.y - 0.03, b.z), q.setFromAxisAngle(Y, b.yaw), scale));
      const k = Math.floor(i / 5) % 4;
      mesh.setColorAt(i, k === 0 ? red : k === 2 ? white : plain);
    });
    light(mesh, spots);
    mesh.computeBoundingSphere();
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Side of an arrow board, m. */
export const BOARD = 1.7;

/** Arrow boards on the outside of tight corners. */
function boards(track: Track, plan: Roadside, bake: Bake): Group {
  const group = new Group();
  const f = makeFrame();
  const mats = [1, -1].map((turn) => {
    const map = chevronTexture();
    if (turn < 0) {
      map.repeat.x = -1;
      map.offset.x = 1;
    }
    return withBakedSun(new MeshLambertMaterial({ map }));
  });
  const spots: { turn: number; s: number }[] = [];
  let last = -100;
  for (let i = 0; i < track.count; i++) {
    const c = track.curvature[i];
    const s = i * track.ds;
    if (Math.abs(c) > 0.0125 && s - last > 8) {
      spots.push({ turn: Math.sign(c), s });
      last = s;
    }
  }
  const geo = new PlaneGeometry(BOARD, BOARD);
  for (const turn of [1, -1]) {
    const list = spots.filter((b) => b.turn === turn);
    if (!list.length) continue;
    const g = geo.clone();
    const sun = new Float32Array(list.length);
    const mesh = new InstancedMesh(g, mats[turn > 0 ? 1 : 0], list.length);
    const lights = list.map((b, i) => {
      track.frameAt(b.s, f);
      // Outside of the corner, facing the cars that arrive.
      const back = 0.5 + setBack(track, plan, b.s, -turn);
      const lat = turn > 0 ? f.barrierRight - back : f.barrierLeft + back;
      const y = f.y + lat * f.bank * 0.3 + 1.75;
      const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
      const inward = Math.atan2(-f.tx + f.lx * turn * 1.2, -f.tz + f.lz * turn * 1.2);
      const here = bake(x, y, z, b.s);
      sun[i] = here.sun;
      mesh.setMatrixAt(i, m.compose(pos.set(x, y, z), q.setFromAxisAngle(Y, inward), scale));
      return { light: here };
    });
    light(mesh, lights);
    g.setAttribute('sunVis', new InstancedBufferAttribute(sun, 1));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.name = 'boards';
    group.add(mesh);
  }
  return group;
}

/** Truss with a banner over the line, and the painted line itself. */
export function buildGantry(track: Track, bake: Bake): Group {
  const group = new Group();
  const f = track.frameAt(0, makeFrame());
  const yaw = Math.atan2(f.tx, f.tz);
  const b = bake(f.x, f.y + 5, f.z, 0);
  const dark = new MeshLambertMaterial({ color: '#3a3440' });
  const left = f.barrierLeft + 0.9, right = f.barrierRight - 0.9;
  const root = new Group();
  root.position.set(f.x, f.y, f.z);
  root.rotation.y = yaw;
  const box = (w: number, h: number, d: number, x: number, y: number, z = 0): void => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), dark);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
  };
  for (const x of [left, right]) box(0.36, 7, 0.36, x, 3.2);
  box(left - right, 0.22, 0.3, (left + right) / 2, 6.6);
  box(left - right, 0.22, 0.3, (left + right) / 2, 5.0);
  const banner = new MeshBasicMaterial({ map: bannerTexture('SUNSET GT'), color: new Color(0.75, 0.68, 0.62).multiplyScalar(0.6 + 0.4 * b.sun) });
  for (const dir of [1, -1]) {
    const mesh = new Mesh(new PlaneGeometry(left - right - 0.4, 1.4), banner);
    mesh.position.set((left + right) / 2, 5.8, dir * 0.18);
    if (dir < 0) mesh.rotation.y = Math.PI;
    root.add(mesh);
  }
  root.add(startLine(f.half));
  group.add(root);
  return group;
}

/** Chequered line across the road, lying at the origin. */
export function startLine(half: number): Mesh<PlaneGeometry, MeshLambertMaterial> {
  const line = new Mesh(new PlaneGeometry(half * 2, 1.6), new MeshLambertMaterial({ map: chequerTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  line.material.map!.repeat.set(1, 1);
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.012;
  line.receiveShadow = true;
  return line;
}
