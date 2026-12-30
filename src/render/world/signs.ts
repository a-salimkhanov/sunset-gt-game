import { DoubleSide, Group, Mesh, MeshLambertMaterial } from 'three';
import { makeFrame, type Track } from '../../track/track';
import { withBakedSun } from './materials';
import { Solid, type LightAt, type SunAt } from './props';
import { StripBuilder } from './ribbon';
import { within, type Roadside } from './roadside';
import { AD_ROWS, SIGN_CELLS, advertTexture, signTexture } from './textures';

const AD_W = 5.4, AD_H = 1.35;

/** Texture rectangle of an advert or a sign: u0, v0, u1, v1 with v up. */
export const adCell = (i: number): [number, number, number, number] => {
  const k = i % (AD_ROWS * 2), c = k % 2, r = Math.floor(k / 2);
  return [c / 2, 1 - (r + 1) / AD_ROWS, (c + 1) / 2, 1 - r / AD_ROWS];
};
const signCell = (name: string): [number, number, number, number] => {
  const i = SIGN_CELLS.indexOf(name as (typeof SIGN_CELLS)[number]);
  if (i < 0) throw new Error(`Unknown sign "${name}"`);
  return [(i % 4) / 4, 1 - (Math.floor(i / 4) + 1) / 4, ((i % 4) + 1) / 4, 1 - Math.floor(i / 4) / 4];
};

/** Upright textured rectangle: centre of its lower edge, half-width vector (to the viewer's right), height. */
export function board(b: StripBuilder, x: number, y: number, z: number, rx: number, rz: number, h: number, uv: readonly [number, number, number, number], light: number, sun: number, lean = 0): void {
  const [u0, v0, u1, v1] = uv;
  const l = Math.hypot(rx, rz) || 1, nx = (rz / l) * lean, nz = (-rx / l) * lean;
  b.quad(
    b.vertex(x - rx, y, z - rz, u0, v0, light, light, light, sun),
    b.vertex(x + rx, y, z + rz, u1, v0, light, light, light, sun),
    b.vertex(x + rx + nx, y + h, z + rz + nz, u1, v1, light, light, light, sun),
    b.vertex(x - rx + nx, y + h, z - rz + nz, u0, v1, light, light, light, sun),
  );
}

/** Meshes of the signs while they are being built: landmarks that carry adverts add theirs and cost no draw call. */
export interface SignKit {
  solid: Solid;
  adverts: StripBuilder;
}

/** Warning signs, distance boards and advert hoardings. `light` is the baked light on their posts where the sun is not enough. */
export function buildSigns(track: Track, plan: Roadside, sunAt: SunAt, extra?: (kit: SignKit) => void, light?: LightAt): Group {
  const group = new Group();
  group.name = 'signs';
  const f = makeFrame();
  const p = { x: 0, y: 0, z: 0 };
  const signs = new StripBuilder(), adverts = new StripBuilder();
  const solid = new Solid(sunAt, light);
  const yawOf = (): number => Math.atan2(f.tx, f.tz);
  const wall = (s: number, side: number): number => (side > 0 ? f.barrierLeft : -f.barrierRight) + (plan.tyres.some((t) => t.side === side && within(track, s, t, 7) > 0) ? 0.95 : 0);

  for (const { s, side, sign } of plan.signs) {
    track.frameAt(s, f);
    const lat = side * (wall(s, side) + 0.75);
    track.point(s, lat, p);
    const number = /^\d/.test(sign);
    const size = number ? 0.62 : 0.72, up = number ? 0.95 : 1.55;
    // Seen by oncoming cars: their right is -left. Turned a little towards the road.
    const rx = -f.lx * 0.97 + f.tx * side * 0.22, rz = -f.lz * 0.97 + f.tz * side * 0.22;
    const sun = sunAt(p.x, p.y + 2, p.z);
    board(signs, p.x, p.y + up, p.z, rx * size, rz * size, size * 2, signCell(sign), 1, sun);
    solid.at(p.x, p.y, p.z, yawOf());
    for (const x of number ? [0.4, -0.4] : [0]) solid.box(x, -0.4, 0.05, 0.07, up + 0.75, 0.07, '#6d6660');
  }

  plan.adverts.forEach(({ s, side, count }, n) => {
    for (let i = 0; i < count; i++) {
      const at = track.wrap(s + (i - (count - 1) / 2) * (AD_W + 0.35));
      track.frameAt(at, f);
      const lat = side * (wall(at, side) + 1.15);
      track.point(at, lat, p);
      const sun = sunAt(p.x, p.y + 1.4, p.z);
      // Facing the road: on the left side the viewer's right is along the road, on the right side against it.
      const y = p.y + 0.72;
      board(adverts, p.x, y, p.z, (f.tx * side * AD_W) / 2, (f.tz * side * AD_W) / 2, AD_H, adCell(n * 5 + i), 1, sun);
      solid.at(p.x, p.y, p.z, yawOf());
      for (const z of [-AD_W * 0.36, AD_W * 0.36]) solid.box(side * 0.12, -0.6, z, 0.12, 0.72 + AD_H + 0.55, 0.12, '#5a524e');
    }
  });

  extra?.({ solid, adverts });

  const frame = new Mesh(solid.build(), withBakedSun(new MeshLambertMaterial({ vertexColors: true })));
  const signMesh = new Mesh(signs.build(), withBakedSun(new MeshLambertMaterial({ map: signTexture(), vertexColors: true, alphaTest: 0.5, side: DoubleSide }), { plate: true }));
  const adMesh = new Mesh(adverts.build(), withBakedSun(new MeshLambertMaterial({ map: advertTexture(), vertexColors: true, side: DoubleSide }), { plate: true }));
  // Cameras of the replay keep away from these.
  signMesh.name = 'plates';
  for (const mesh of [frame, signMesh, adMesh]) {
    mesh.castShadow = true;
    mesh.receiveShadow = mesh !== signMesh;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}
