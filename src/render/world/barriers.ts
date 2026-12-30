import { BoxGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { makeFrame, type Track } from '../../track/track';
import { withBakedSun } from './materials';
import { StripBuilder } from './ribbon';
import { CHUNK, type Bake } from './road';
import { bannerTexture, chequerTexture, chevronTexture, concreteTexture, railTexture } from './textures';

const m = new Matrix4();
const q = new Quaternion();
const pos = new Vector3();
const scale = new Vector3(1, 1, 1);
const Y = new Vector3(0, 1, 0);

/** Concrete stands where the pit wall would be; steel rails everywhere else. */
const isWall = (track: Track, s: number): boolean => track.wrap(s + 190) < 420;

/** Guardrails, start-straight walls, tunnel shells, corner boards and the start gantry. */
export function buildBarriers(track: Track, bake: Bake): Group {
  const group = new Group();
  group.name = 'barriers';
  const rail = withBakedSun(new MeshLambertMaterial({ map: railTexture(), vertexColors: true }));
  const wall = withBakedSun(new MeshLambertMaterial({ map: concreteTexture(), vertexColors: true }));
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };

  const posts: { x: number; y: number; z: number; yaw: number; sun: number }[] = [];
  for (let start = 0; start < track.count; start += CHUNK) {
    const end = Math.min(start + CHUNK, track.count);
    const rails = new StripBuilder(), walls = new StripBuilder();
    for (const side of [1, -1]) {
      let prev: { kind: number; row: number[]; top: number[] } | null = null;
      for (let i = start; i <= end; i++) {
        const s = i * track.ds;
        track.frameAt(s, f);
        const kind = track.tunnelAt(s) > 0 ? 0 : isWall(track, s) ? 2 : 1;
        if (kind === 0) {
          prev = null;
          continue;
        }
        const lat = side > 0 ? f.barrierLeft : f.barrierRight;
        track.point(s, lat, p);
        const b = bake(p.x, p.y + 0.8, p.z, s);
        const at = (h: number, out: number, u: number, v: number, builder: StripBuilder, tone = 1): number =>
          builder.vertex(p.x + f.lx * side * out, p.y + h, p.z + f.lz * side * out, u, v, b.ambient * tone, b.ambient * tone, b.ambient * tone, b.sun);
        const u = s / 4;
        let row: number[], top: number[];
        if (kind === 1) {
          // Two folds of a W-beam, plus a thin back so it is solid from behind.
          row = [at(0.4, 0.05, u, 0, rails), at(0.5, 0, u, 0.3, rails), at(0.58, 0.06, u, 0.5, rails), at(0.66, 0, u, 0.7, rails), at(0.76, 0.05, u, 1, rails)];
          top = [at(0.76, 0.07, u, 1, rails, 0.8), at(0.4, 0.07, u, 0, rails, 0.6)];
          if (i % 2 === 0 && i < end) posts.push({ x: p.x + f.lx * side * 0.14, y: p.y + 0.36, z: p.z + f.lz * side * 0.14, yaw: Math.atan2(f.tx, f.tz), sun: b.sun });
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
    geo.setAttribute('sunVis', new InstancedBufferAttribute(new Float32Array(batch.map((b) => b.sun)), 1));
    const mesh = new InstancedMesh(geo, postMat, batch.length);
    batch.forEach((b, k) => mesh.setMatrixAt(k, m.compose(pos.set(b.x, b.y, b.z), q.setFromAxisAngle(Y, b.yaw), scale)));
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  group.add(tunnels(track, bake, wall), boards(track, bake), gantry(track, bake));
  return group;
}

/** Arched concrete shell with lamp strips, closed by a portal face at each end. */
function tunnels(track: Track, bake: Bake, concrete: MeshLambertMaterial): Group {
  const group = new Group();
  const f = makeFrame();
  const lamp = new MeshBasicMaterial({ color: new Color(3.2, 1.9, 0.85) });
  for (const t of track.data.tunnels) {
    const len = track.wrap(t.to - t.from);
    const n = Math.round(len / 4);
    const shell = new StripBuilder(), lights = new StripBuilder();
    // Cross-section from the left foot over the roof to the right foot: [lateral 0..1, height].
    const arch: [number, number][] = [[1, -0.3], [1, 1.1], [1, 3.2], [0.88, 4.7], [0.6, 5.7], [0.25, 6.15], [-0.25, 6.15], [-0.6, 5.7], [-0.88, 4.7], [-1, 3.2], [-1, 1.1], [-1, -0.3]];
    const place = (s: number, l: number, h: number): [number, number, number] => {
      track.frameAt(s, f);
      const lat = l > 0 ? l * (f.barrierLeft + 0.02) : l * (-f.barrierRight + 0.02);
      return [f.x + f.lx * lat, f.y + h, f.z + f.lz * lat];
    };
    let prev: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const s = track.wrap(t.from + (i / n) * len);
      const dim = bake(0, 0, 0, s).ambient;
      const row = arch.map(([l, h], k) => {
        const [x, y, z] = place(s, l, h);
        // A dark dado along the bottom, warm light pooling under the lamps.
        const pool = h > 4 ? 1.35 : h < 1.2 ? 0.7 : 1;
        const c = Math.min(1.4, (dim + 0.22) * pool);
        return shell.vertex(x, y, z, (i * 4) / 5, k / 3, c * 1.08, c * 0.92, c * 0.74, 0);
      });
      if (prev) for (let k = 0; k + 1 < row.length; k++) shell.quad(prev[k], row[k], row[k + 1], prev[k + 1]);
      prev = row;
      if (i > 0 && i < n && i % 3 === 0)
        for (const side of [0.72, -0.72]) {
          const a = track.wrap(s - 1.1), b = track.wrap(s + 1.1);
          const h = 5.2;
          const w = Math.sign(side) * 0.05;
          const v = [place(a, side + w, h - 0.12), place(a, side - w, h + 0.12), place(b, side - w, h + 0.12), place(b, side + w, h - 0.12)].map(([x, y, z]) => lights.vertex(x, y, z, 0, 0));
          if (side > 0) lights.quad(v[3], v[2], v[1], v[0]);
          else lights.quad(v[0], v[1], v[2], v[3]);
        }
    }
    const inner = new Mesh(shell.build(), concrete);
    inner.name = 'tunnel';
    group.add(inner, new Mesh(lights.build(), lamp));

    // Portal: a stone frame around the arch, up to the hill above.
    for (const [s, dir] of [[track.wrap(t.from), -1], [track.wrap(t.to), 1]] as const) {
      const face = new StripBuilder();
      track.frameAt(s, f);
      const b = bake(f.x - f.tx * dir * -3, f.y + 5, f.z - f.tz * dir * -3, track.wrap(s + dir * 14));
      const off = dir * 0.35;
      const vert = (x: number, y: number, z: number, d: number, u: number, v: number, tone = 1): number =>
        face.vertex(x + f.tx * d, y, z + f.tz * d, u, v, tone * b.ambient, tone * b.ambient, tone * b.ambient, b.sun);
      const outer: [number, number][] = [[2.5, -2], [2.5, 1.5], [2.5, 5], [2.4, 8.5], [1.6, 11.6], [0.5, 12.6], [-0.5, 12.6], [-1.6, 11.6], [-2.4, 8.5], [-2.5, 5], [-2.5, 1.5], [-2.5, -2]];
      const ring = (pts: [number, number][], d: number, tone: number): number[] =>
        pts.map(([l, h]) => {
          const [x, y, z] = place(s, l, h);
          track.frameAt(s, f);
          return vert(x, y, z, d, l * 2.4, h / 3, tone);
        });
      const inn = ring(arch, off, 1), out = ring(outer, off, 0.92), back = ring(outer, -dir * 3.5, 0.8), lip = ring(arch, -dir * 0.1, 0.6);
      for (let k = 0; k + 1 < arch.length; k++) {
        const quads: [number[], number[]][] = [[inn, out], [out, back], [lip, inn]];
        for (const [a, c] of quads)
          if (dir < 0) face.quad(a[k], a[k + 1], c[k + 1], c[k]);
          else face.quad(a[k + 1], a[k], c[k], c[k + 1]);
      }
      const mesh = new Mesh(face.build(), concrete);
      mesh.name = 'portal';
      group.add(mesh);
    }
  }
  return group;
}

/** Arrow boards on the outside of tight corners. */
function boards(track: Track, bake: Bake): Group {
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
    if (Math.abs(c) > 0.0125 && s - last > 7) {
      spots.push({ turn: Math.sign(c), s });
      last = s;
    }
  }
  const geo = new PlaneGeometry(1.25, 1.25);
  for (const turn of [1, -1]) {
    const list = spots.filter((b) => b.turn === turn);
    if (!list.length) continue;
    const g = geo.clone();
    const sun = new Float32Array(list.length);
    const mesh = new InstancedMesh(g, mats[turn > 0 ? 1 : 0], list.length);
    list.forEach((b, i) => {
      track.frameAt(b.s, f);
      // Outside of the corner, facing the cars that arrive.
      const lat = turn > 0 ? f.barrierRight - 0.5 : f.barrierLeft + 0.5;
      const y = f.y + lat * f.bank * 0.3 + 1.45;
      const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
      const inward = Math.atan2(-f.tx + f.lx * turn * 1.2, -f.tz + f.lz * turn * 1.2);
      sun[i] = bake(x, y, z, b.s).sun;
      mesh.setMatrixAt(i, m.compose(pos.set(x, y, z), q.setFromAxisAngle(Y, inward), scale));
    });
    g.setAttribute('sunVis', new InstancedBufferAttribute(sun, 1));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    group.add(mesh);
  }
  return group;
}

/** Truss with a banner over the line, and the painted line itself. */
function gantry(track: Track, bake: Bake): Group {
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
  const line = new Mesh(new PlaneGeometry(f.half * 2, 1.6), new MeshLambertMaterial({ map: chequerTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  line.material.map!.repeat.set(1, 1);
  line.rotation.x = -Math.PI / 2;
  line.position.y = 0.012;
  line.receiveShadow = true;
  root.add(line);
  group.add(root);
  return group;
}
