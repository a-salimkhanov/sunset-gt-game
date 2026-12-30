import { Color, type BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { makeRng } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { halo, haloGeometry, type Halo } from '../halo';
import { MAST, PADS, ROADSIDE, TURBINES } from './layout';
import { TIME, withBakedSun } from '../materials';
import { Solid, type SunAt } from '../props';
import { StripBuilder } from '../ribbon';
import { board } from '../signs';
import type { Terrain } from './terrain';
import { PEOPLE, peopleTexture } from '../textures';

export interface Scenery {
  readonly group: Group;
  update(): void;
}

const Y = new Vector3(0, 1, 0);

/** Buildings, spectators, tents, marshals, flags, the mast and the turbines. */
export function buildScenery(track: Track, terrain: Terrain, sunAt: SunAt): Scenery {
  const group = new Group();
  group.name = 'scenery';
  const rng = makeRng(2024);
  const f = makeFrame();
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)];
  const crowd = new StripBuilder();
  const flags: { x: number; y: number; z: number; yaw: number; colour: string; size: number }[] = [];
  const parts: BufferGeometry[] = [];
  const lamps: Halo[] = [];

  /** World position of a point `back` metres behind the verge at s; y is the ground there. */
  const spot = (s: number, side: number, back: number): { x: number; y: number; z: number; yaw: number } => {
    const e = terrain.edgeAt(s, side);
    track.frameAt(s, f);
    const lat = side * (e + back);
    const x = f.x + f.lx * lat, z = f.z + f.lz * lat;
    return { x, y: terrain.height(x, z), z, yaw: Math.atan2(f.tx, f.tz) };
  };
  /** One person facing the road. */
  const person = (x: number, y: number, z: number, rx: number, rz: number, size = 1): void => {
    const u = Math.floor(rng() * PEOPLE) / PEOPLE, w = 0.45 * size, h = 1.82 * size;
    board(crowd, x, y, z, rx * w, rz * w, h, [u, 0.5, u + 1 / PEOPLE, 1], 1, sunAt(x, y + 1.4, z));
    // Phase of the waving, see the `crowd` option of withBakedSun.
    const phase = rng();
    for (let k = 0; k < 4; k++) crowd.shine(phase, 0);
  };
  const lampGlow = (x: number, y: number, z: number, size: number, r: number, g: number, b: number): void => {
    // Two crossed discs, so it shows from every side.
    lamps.push({ x, y, z, size, colour: [r, g, b] }, { x, y, z, size, colour: [r, g, b], turn: Math.PI / 2 });
  };

  // ------------------------------------------------------------ start straight
  {
    const solid = new Solid(sunAt);
    const { stand } = PADS;
    const len = track.wrap(stand.to - stand.from) - 26, s0 = track.wrap(stand.from + 13);
    const mid = track.wrap(s0 + len / 2);
    const c = spot(mid, -1, 3);
    track.frameAt(mid, f);
    const rx = -f.tx, rz = -f.tz; // spectators look left, across the road
    solid.at(c.x, f.y, c.z, c.yaw);
    const rows = 8, deep = 0.95, rise = 0.52, base = 1.5;
    solid.box(-0.35, -2, 0, 0.3, 2 + base + 0.9, len, '#8e8378');
    for (let r = 0; r < rows; r++) {
      const x = -1.2 - r * deep, y = base + r * rise;
      solid.box(x, -2, 0, deep, y + 2, len, r % 2 ? '#8d857d' : '#9b9289');
      // A seat row in the colours of the circuit.
      solid.box(x - 0.18, y, 0, 0.4, 0.32, len, r < 3 ? '#d9542b' : r < 6 ? '#e8a63a' : '#5b3b72');
      for (let d = -len / 2 + 1; d < len / 2 - 1; d += 0.72 + rng() * 0.5) {
        if (rng() < 0.2) continue;
        const wx = x + 0.12 + rng() * 0.1;
        const px = c.x + f.lx * wx + f.tx * d, pz = c.z + f.lz * wx + f.tz * d;
        person(px, f.y + y, pz, rx, rz, 0.9 + rng() * 0.12);
      }
    }
    const back = -1.2 - rows * deep, top = base + rows * rise;
    solid.box(back, -2, 0, 0.4, top + 7, len + 0.6, '#6c5a6e');
    // Roof on slim posts, open towards the evening sun.
    solid.quad([back - 0.6, top + 5.2, -len / 2 - 0.8], [back - 0.6, top + 5.2, len / 2 + 0.8], [0.8, top + 4.1, len / 2 + 0.8], [0.8, top + 4.1, -len / 2 - 0.8], '#b9b0a6');
    solid.quad([0.8, top + 3.95, -len / 2 - 0.8], [0.8, top + 3.95, len / 2 + 0.8], [back - 0.6, top + 5.05, len / 2 + 0.8], [back - 0.6, top + 5.05, -len / 2 - 0.8], '#6f6470');
    solid.box(0.85, top + 3.55, 0, 0.12, 0.75, len + 1.6, '#e2542c');
    for (let d = -len / 2; d <= len / 2 + 0.1; d += len / 7) solid.box(-0.7, base, d, 0.18, top - base + 4.2, 0.18, '#5d5560');
    for (let d = -len / 2 + 6; d < len / 2; d += 12) flags.push({ x: c.x + f.lx * back + f.tx * d, y: f.y + top + 5, z: c.z + f.lz * back + f.tz * d, yaw: 0, colour: pick(['#ff6a35', '#ffc04a', '#f4e6cf', '#6a3f8c']), size: 1.25 });
    parts.push(solid.build());

    // Paddock on the other side: a long low garage, lorries, awnings.
    const yard = new Solid(sunAt);
    const g = spot(6, 1, 13);
    track.frameAt(6, f);
    yard.at(g.x, f.y, g.z, g.yaw);
    yard.box(4, -1, 0, 8, 5.2, 52, '#a79c92', '#6f6670').box(-0.4, 3.0, 0, 1.6, 0.25, 53, '#d9542b');
    for (let i = 0; i < 8; i++) {
      const z = -22.5 + i * 6.4;
      yard.quad([-0.02, 0, z - 2.4], [-0.02, 0, z + 2.4], [-0.02, 2.8, z + 2.4], [-0.02, 2.8, z - 2.4], i % 3 === 1 ? '#2b2530' : pick(['#7d8894', '#8a7f74', '#96603f']));
      if (i % 3 === 1) lampGlow(g.x + f.tx * z - f.lx * 0.6, f.y + 2.3, g.z + f.tz * z - f.lz * 0.6, 2.1, 0.5, 0.27, 0.1);
      person(g.x + f.tx * (z + 3.4) - f.lx * 2.2, f.y - 0.05, g.z + f.tz * (z + 3.4) - f.lz * 2.2, f.tx, f.tz);
    }
    for (const [z, colour] of [[-40, '#c9352a'], [-47, '#2f5a96'], [35, '#e6dccb'], [42, '#3e7a4f']] as const) {
      yard.box(3, 0.7, z, 2.6, 2.9, 9.4, colour).box(3, 0.4, z + 6.1, 2.5, 2.5, 2.2, '#e9e2d4').box(3, 1.7, z + 7.22, 2.2, 0.9, 0.06, '#1c1a22');
      for (const w of [-3.6, -2.4, 6]) for (const x of [1.9, 4.1]) yard.box(x, 0, z + w, 0.35, 0.95, 0.95, '#17151a');
      yard.gable(-1.2, 2.3, z, 4.2, 0.9, 5, '#efe3cc').box(-3, 0, z - 2.3, 0.08, 2.3, 0.08, '#888').box(-3, 0, z + 2.3, 0.08, 2.3, 0.08, '#888');
    }
    for (let i = 0; i < 9; i++) flags.push({ x: g.x + f.tx * (-26 + i * 6.5) - f.lx * 0.3, y: f.y + 4.2, z: g.z + f.tz * (-26 + i * 6.5) - f.lz * 0.3, yaw: 0, colour: pick(['#ff6a35', '#ffc04a', '#f4e6cf', '#6a3f8c']), size: 1.1 });
    parts.push(yard.build());
  }

  // --------------------------------------------------------------------- farm
  {
    const solid = new Solid(sunAt);
    const a = spot(836, -1, 20);
    solid.at(a.x, a.y - 0.4, a.z, a.yaw + 0.5);
    solid.box(0, 0, 0, 9, 4.6, 15, '#8c2f22').gable(0, 4.6, 0, 10, 4, 16, '#5d5560', '#a13a2a');
    solid.box(0, 0, 7.55, 3.6, 3.6, 0.1, '#e8dcc4').box(0, 0, 7.6, 3.1, 3.2, 0.1, '#6a2519').box(0, 6.0, 7.6, 1.2, 1.2, 0.1, '#e8dcc4');
    solid.post(-8.5, 0, -4, 1.9, 1.9, 9.5, 9, '#a59c92').post(-8.5, 9.5, -4, 2.0, 0.1, 1.8, 9, '#6d6670');
    const b = spot(812, -1, 13);
    solid.at(b.x, b.y - 0.3, b.z, b.yaw - 0.4).box(0, 0, 0, 7, 3, 6, '#d8c9ae').gable(0, 3, 0, 7.8, 2.6, 6.6, '#7c4334', '#cbbb9f').box(2, 3.4, 1, 0.8, 2.6, 0.8, '#8a5d4c');
    for (const [z, w] of [[-1.5, 0.9], [1.5, 0.9]] as const) solid.quad([3.52, 0.9, z + w / 2], [3.52, 0.9, z - w / 2], [3.52, 2.1, z - w / 2], [3.52, 2.1, z + w / 2], '#ffce7a', 2.2);
    for (let i = 0; i < 13; i++) {
      const h = spot(803 + rng() * 58, -1, 5 + rng() * 5);
      solid.at(h.x, h.y - 0.1, h.z, rng() * 3);
      for (let k = 0; k < 6; k++) {
        const t0 = (k / 6) * Math.PI * 2, t1 = ((k + 1) / 6) * Math.PI * 2, r = 0.75;
        solid.quad([-0.7, r + Math.cos(t0) * r, Math.sin(t0) * r], [0.7, r + Math.cos(t0) * r, Math.sin(t0) * r], [0.7, r + Math.cos(t1) * r, Math.sin(t1) * r], [-0.7, r + Math.cos(t1) * r, Math.sin(t1) * r], '#c99a45');
        for (const x of [0.7, -0.7]) {
          const p = [x, r + Math.cos(t0) * r, Math.sin(t0) * r] as const, q = [x, r + Math.cos(t1) * r, Math.sin(t1) * r] as const;
          if (x > 0) solid.tri([x, r, 0], q, p, '#a87c34');
          else solid.tri([x, r, 0], p, q, '#a87c34');
        }
      }
    }
    parts.push(solid.build());
  }

  // ----------------------------------------------------------- tents and crowd
  const tentColours = ['#d9542b', '#e8b23c', '#3d6f9a', '#efe3cc', '#58743c', '#7a3f78'];
  const camp = (zone: { from: number; to: number; side: 1 | -1 }, near: number, far: number, tents: number, people: number, fires: number): void => {
    const solid = new Solid(sunAt);
    const len = track.wrap(zone.to - zone.from);
    for (let i = 0; i < tents; i++) {
      const a = spot(zone.from + (len * (i + 0.5 + (rng() - 0.5) * 0.6)) / tents, zone.side, near + 5 + rng() * (far - near - 5));
      const colour = pick(tentColours);
      solid.at(a.x, a.y - 0.05, a.z, a.yaw + rng() * 3);
      if (rng() < 0.3) {
        solid.pyramid(0, 1.9, 0, 3.4, 1.1, colour, '#efe3cc');
        for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) solid.box(x, 0, z, 0.07, 1.95, 0.07, '#8a8580');
      } else {
        solid.gable(0, 0, 0, 2.3, 1.55, 3, colour);
        // A lamp is already on in some of them.
        if (rng() < 0.45) {
          solid.tri([-0.5, 0.02, 1.52], [0.5, 0.02, 1.52], [0, 1.1, 1.52], '#ffc266', 2.4);
          lampGlow(a.x, a.y + 0.8, a.z, 2.4, 0.34, 0.17, 0.055);
        }
      }
    }
    for (let i = 0; i < people; i++) {
      // Groups lean on the fence; a few wander about behind.
      const at = zone.from + 3 + rng() * (len - 6);
      const a = spot(Math.round(at / 7) * 7 + (rng() - 0.5) * 4.4, zone.side, rng() < 0.7 ? 0.2 + rng() * 1.6 : near + rng() * (far - near) * 0.8);
      person(a.x, a.y - 0.04, a.z, f.tx * zone.side, f.tz * zone.side, 0.92 + rng() * 0.14);
    }
    for (let i = 0; i < fires; i++) {
      const a = spot(zone.from + (len * (i + 0.6)) / fires, zone.side, near + 9);
      solid.at(a.x, a.y, a.z, 0.4);
      for (const t of [0, 1.2, 2.4]) solid.beam([Math.cos(t) * 0.6, 0.05, Math.sin(t) * 0.6], [-Math.cos(t) * 0.2, 0.5, -Math.sin(t) * 0.2], 0.12, '#3a2a22');
      solid.pyramid(0, 0.1, 0, 0.55, 1.0, '#ffb04a', '#ff7a2a');
      lampGlow(a.x, a.y + 0.6, a.z, 2.6, 0.62, 0.25, 0.055);
    }
    for (let i = 0; i < 4; i++) {
      const a = spot(zone.from + (len * (i + 0.5)) / 4, zone.side, near + 1.5);
      solid.at(a.x, a.y, a.z).box(0, 0, 0, 0.08, 5, 0.08, '#c9c2ba');
      flags.push({ x: a.x, y: a.y + 3.6, z: a.z, yaw: 0, colour: pick(tentColours), size: 1.15 });
    }
    parts.push(solid.build());
  };
  camp(PADS.bank, 3, 20, 13, 120, 0);
  camp(PADS.camp, 4, 26, 12, 34, 2);
  camp({ from: 640, to: 725, side: -1 }, 3, 12, 3, 46, 0);
  camp({ from: 3775, to: 3835, side: -1 }, 3, 10, 2, 34, 0);

  // ----------------------------------------------------------------- marshals
  {
    const solid = new Solid(sunAt);
    ROADSIDE.marshals.forEach(({ s, side }, i) => {
      const a = spot(s, side, 0.6);
      solid.at(a.x, Math.max(a.y, f.y) - 0.1, a.z, a.yaw);
      const y = Math.max(a.y, f.y) - 0.1;
      const o = side;
      solid.box(o * 0.6, -1.5, 0, 2.2, 2.3, 2.6, '#6f655e', '#8c8178');
      solid.box(-o * 0.45, 0.8, 0, 0.08, 1.0, 2.6, '#e8641c').box(o * 1.65, 0.8, 0, 0.08, 1.9, 2.6, '#f1e6d2');
      solid.box(o * 0.6, 2.75, 0, 2.6, 0.12, 3, '#e8641c');
      for (const z of [-1.2, 1.2]) solid.box(-o * 0.4, 0.8, z, 0.08, 2, 0.08, '#6f655e');
      track.frameAt(s, f);
      person(a.x + f.lx * o * 0.4, y + 0.8, a.z + f.lz * o * 0.4, -f.lx, -f.lz);
      flags.push({ x: a.x - f.lx * o * 0.2 - f.tx, y: y + 1.75, z: a.z - f.lz * o * 0.2 - f.tz, yaw: 0, colour: i % 3 === 0 ? '#ffd21f' : '#3aa35a', size: 0.62 });
    });
    parts.push(solid.build());
  }

  // --------------------------------------------------------------------- mast
  const blink: Mesh[] = [];
  {
    const solid = new Solid(sunAt);
    const a = spot(MAST.s, MAST.side, MAST.back);
    solid.at(a.x, a.y - 0.5, a.z, 0.4);
    const h = 44;
    for (let k = 0; k < 9; k++) {
      const y0 = (k * h) / 9, y1 = ((k + 1) * h) / 9, w0 = 1.7 - k * 0.155, w1 = 1.7 - (k + 1) * 0.155;
      const colour = k % 2 ? '#e9dfd0' : '#c9402c';
      for (let i = 0; i < 3; i++) {
        const t = (i / 3) * Math.PI * 2, u = ((i + 1) / 3) * Math.PI * 2;
        solid.beam([Math.cos(t) * w0, y0, Math.sin(t) * w0], [Math.cos(t) * w1, y1, Math.sin(t) * w1], 0.2, colour);
        solid.beam([Math.cos(t) * w0, y0, Math.sin(t) * w0], [Math.cos(u) * w1, y1, Math.sin(u) * w1], 0.1, colour);
      }
    }
    solid.box(3.6, 0, 0, 3.2, 2.7, 4, '#a59a8e', '#5f5862');
    parts.push(solid.build());
    const red = new Mesh(haloGeometry([{ x: 0, y: 0, z: 0, size: 1.5, colour: [2.2, 0.16, 0.08] }]), halo());
    red.position.set(a.x, a.y + h + 0.2, a.z);
    red.onBeforeRender = (_r, _s, camera) => red.quaternion.copy(camera.quaternion);
    group.add(red);
    blink.push(red);
  }

  // ----------------------------------------------------------------- turbines
  const rotors: Mesh[] = [];
  {
    const towers = new Solid(sunAt);
    const blade = new Solid(() => 1).at(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      const t = (k / 3) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const at = (r: number, w: number, z: number): [number, number, number] => [c * r - s * w, s * r + c * w, z];
      blade.quad(at(0.02, -0.018, 0.02), at(0.02, 0.018, 0.02), at(0.5, 0.006, 0.02), at(0.5, -0.004, 0.02), '#f3ece2');
      blade.quad(at(0.02, 0.018, -0.0), at(0.02, -0.018, -0.0), at(0.5, -0.004, 0.0), at(0.5, 0.006, 0.0), '#cfc6bf');
    }
    blade.post(0, -0.02, 0, 0.025, 0.02, 0.04, 6, '#d8cfc6');
    const geo = blade.build();
    const mat = withBakedSun(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    for (const { x, z, size } of TURBINES) {
      const y = terrain.height(x, z) - 1;
      // They face the wind, which blows from the sunset.
      const yaw = -1.9;
      towers.at(x, y, z, yaw).post(0, 0, 0, size * 0.035, size * 0.02, size, 8, '#efe6da').box(0, size, -0.4, size * 0.04, size * 0.04, size * 0.09, '#e2d8cc');
      const rotor = new Mesh(geo, mat);
      rotor.scale.setScalar(size);
      rotor.position.set(x + Math.sin(yaw) * size * 0.05, y + size * 1.02, z + Math.cos(yaw) * size * 0.05);
      rotor.rotation.set(0, yaw, x);
      rotors.push(rotor);
      group.add(rotor);
    }
    parts.push(towers.build());
  }

  // ------------------------------------------------------------------- meshes
  const plain = withBakedSun(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  for (const geo of parts) {
    const mesh = new Mesh(geo, plain);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }

  // Everybody waves now and then: the picture switches to the lower row of the atlas.
  const people = withBakedSun(new MeshLambertMaterial({ map: peopleTexture(), vertexColors: true, alphaTest: 0.5, side: DoubleSide }), { crowd: true });
  const crowdMesh = new Mesh(crowd.build(), people);
  crowdMesh.name = 'crowd';
  group.add(crowdMesh);

  const cloth = new PlaneGeometry(1.5, 0.9, 6, 1).translate(0.75, 0.45, 0);
  const sun = new Float32Array(flags.length);
  const flagMesh = new InstancedMesh(cloth, withBakedSun(new MeshLambertMaterial({ side: DoubleSide }), { flag: true }), flags.length);
  const m = new Matrix4(), q = new Quaternion();
  flags.forEach((g, i) => {
    sun[i] = sunAt(g.x, g.y, g.z);
    flagMesh.setMatrixAt(i, m.compose(new Vector3(g.x, g.y, g.z), q.setFromAxisAngle(Y, 0.35 + rng() * 0.3), new Vector3(g.size, g.size, g.size)));
    flagMesh.setColorAt(i, new Color(g.colour));
  });
  cloth.setAttribute('sunVis', new InstancedBufferAttribute(sun, 1));
  flagMesh.computeBoundingSphere();
  group.add(flagMesh);

  const lights = new Mesh(haloGeometry(lamps), halo());
  lights.name = 'lights';
  group.add(lights);

  return {
    group,
    update() {
      const t = TIME.value;
      rotors.forEach((r, i) => (r.rotation.z = -t * (0.85 + i * 0.07) + i * 2));
      for (const b of blink) b.visible = t % 1.8 < 0.9;
    },
  };
}
