import { InstancedMesh, Matrix4, Mesh, type Group, type Material, type Scene } from 'three';
import type { RGB } from '../materials';
import { Skin } from './atlas';
import { Fabric, type Look, type P3 } from './fabric';
import { SEA_Y } from './layout';
import type { Site } from './site';

/** Middle of the pier, and where the axle points: the wheel is seen at an angle by those who come along the bay. */
const PIER = { x: 462, z: 306, y: 3.4, yaw: 0.5 }, HUB = 38, RADIUS = 32, CABINS = 16;
/** One turn takes so many seconds. */
const TURN = 95;
const CYAN: RGB = [0.05, 0.80, 1.0], PINK: RGB = [1.0, 0.05, 0.36], VIOLET: RGB = [0.45, 0.12, 1.0], WARM: RGB = [1.0, 0.72, 0.40], WHITE: RGB = [0.9, 0.93, 1.0];
/** Everything above the level where car lamps end. */
const NO_ROAD = -1000;

/** Ferris wheel on a pier in the bay. It turns, and so does its reflection in the water. */
export class Wheel {
  private readonly turning: Mesh[] = [];
  private readonly cabins: InstancedMesh[] = [];
  private angle = 0.1;
  private readonly m = new Matrix4();
  private readonly base = new Matrix4();

  constructor(private readonly site: Site) {
    const { glows, lamps, hulls } = site, cos = Math.cos(PIER.yaw), sin = Math.sin(PIER.yaw);
    hulls.push({ x: PIER.x, z: PIER.z, cos, sin, w: RADIUS * 2 + 6, d: 8, y0: 0, y1: HUB + RADIUS + 3 });
    glows.add(PIER.x, PIER.y + HUB, PIER.z, 13, PINK, 0.34, SEA_Y);
    for (let k = -3; k <= 3; k++)
      for (const d of [-13, 13]) {
        const x = PIER.x + k * 9 * cos + d * sin, z = PIER.z - k * 9 * sin + d * cos;
        lamps.add(x, PIER.y + 3.6, z, WARM, 26, 20);
        glows.add(x, PIER.y + 3.6, z, 1.5, WARM, 0.8, SEA_Y);
      }
    lamps.add(PIER.x, PIER.y + 14, PIER.z, PINK, 200, 46);
  }

  /** Pier, legs, sign: what stands still. */
  private stand(): void {
    const f = this.site.at(905), pale: Look = { tint: [0.8, 0.82, 0.9], flat: 0.5 };
    f.at(PIER.x, PIER.y, PIER.z, PIER.yaw, SEA_Y);
    f.box(0, -0.9, 0, 66, 0.9, 32, { skin: Skin.Paving, uv: [0, 0, 8, 0.15], tint: [0.55, 0.5, 0.48] }, { skin: Skin.Paving, uv: [0, 0, 11, 5], tint: [0.7, 0.62, 0.56], cuts: [6, 3] });
    for (let x = -30; x <= 30; x += 10) for (const z of [-14, 0, 14]) f.box(x, -6, z, 0.9, 5.2, 0.9, { tint: [0.24, 0.22, 0.26] }, null);
    f.box(0, -0.65, 0, 66.3, 0.18, 32.3, { tint: PINK, flat: 1.1 }, null);
    for (const z of [-4.6, 4.6]) for (const x of [-15, 15]) f.beam([x, 0, z * 1.35], [0, HUB, z * 0.72], 1.1, pale);
    for (const z of [-4.6, 4.6]) f.beam([-9.8, 13, z * 1.14], [9.8, 13, z * 1.14], 0.7, pale);
    f.beam([0, HUB, -4.4], [0, HUB, 4.4], 1.8, { tint: WHITE, flat: 0.9 });
    // Kiosks with striped roofs and the name of the ride, turned to the shore.
    for (const [x, tint] of [[-24, [0.9, 0.2, 0.3]], [-12, [0.2, 0.5, 0.8]], [12, [0.9, 0.6, 0.15]], [24, [0.5, 0.25, 0.7]]] as const) {
      f.box(x, 0, -10, 5.6, 2.7, 4, { skin: Skin.Corners, emit: 1.4, uv: [0.501, 0.001, 0.999, 0.499] });
      f.post(x, 2.7, -10, 4.4, 0.1, 1.9, 4, { tint, flat: 0.8 });
    }
    f.box(0, 3.4, -12.4, 23, 3.1, 0.4, { tint: [0.04, 0.04, 0.06] });
    for (const x of [-10, 10]) f.box(x, 0, -12.2, 0.4, 3.5, 0.4, pale);
    f.quad([11, 3.6, -12.65], [-11, 3.6, -12.65], [-11, 6.35, -12.65], [11, 6.35, -12.65], { skin: Skin.Titles, emit: 1.9, flat: 0.12, uv: [0, 2 / 8 + 0.004, 1, 3 / 8 - 0.004] });
    // A walkway from the shore.
    const shore = this.site.beside(905, -1, 7), a: P3 = [shore.x, PIER.y, shore.z], cos = Math.cos(PIER.yaw), sin = Math.sin(PIER.yaw);
    const b: P3 = [PIER.x - sin * 16, PIER.y, PIER.z - cos * 16], dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
    f.at(a[0], PIER.y, a[2], Math.atan2(dx, dz), SEA_Y);
    f.box(0, -0.7, len / 2, 5, 0.7, len, { tint: [0.5, 0.46, 0.46], cuts: [6, 1] });
    for (const x of [-2.4, 2.4]) {
      f.box(x, 0, len / 2, 0.08, 1, len, { tint: [0.3, 0.3, 0.36] }).box(x, 1, len / 2, 0.1, 0.1, len, { tint: WARM, flat: 0.9 });
      for (let d = 4; d < len; d += 12) f.box(x, -6, d, 0.6, 5.4, 0.6, { tint: [0.24, 0.22, 0.26] }, null);
    }
  }

  private rim(): Fabric {
    const f = new Fabric(this.site.lamps), n = CABINS * 2;
    f.ground = NO_ROAD;
    const at = (k: number, r: number, z: number): P3 => [Math.cos((k / n) * Math.PI * 2) * r, Math.sin((k / n) * Math.PI * 2) * r, z];
    for (let k = 0; k < n; k++) {
      const colour = k % 8 < 4 ? CYAN : PINK;
      for (const z of [-2.1, 2.1]) {
        f.beam(at(k, RADIUS, z), at(k + 1, RADIUS, z), 0.42, { tint: colour, flat: 1.35 });
        f.beam(at(k, RADIUS * 0.84, z * 0.9), at(k + 1, RADIUS * 0.84, z * 0.9), 0.22, { tint: VIOLET, flat: 1.2 });
        f.beam(at(k, RADIUS * 0.84, z * 0.9), at(k + 1, RADIUS, z), 0.14, { tint: WHITE, flat: 0.5 });
        // Spokes glow from the hub outwards.
        if (k % 2 === 0) f.beam(at(k, 2, z * 0.4), at(k, RADIUS * 0.45, z * 0.6), 0.2, { tint: PINK, flat: 1.3 }).beam(at(k, RADIUS * 0.45, z * 0.6), at(k, RADIUS * 0.84, z * 0.9), 0.17, { tint: VIOLET, flat: 1.2 });
      }
      if (k % 2 === 0) f.beam(at(k, RADIUS, -2.1), at(k, RADIUS, 2.1), 0.3, { tint: WHITE, flat: 0.8 });
    }
    for (const z of [-2.9, 2.9]) for (let k = 0; k < 16; k++) {
      const p = (j: number, r: number): P3 => [Math.cos((j / 16) * Math.PI * 2) * r, Math.sin((j / 16) * Math.PI * 2) * r, z];
      const q: [P3, P3, P3, P3] = [p(k, 0), p(k, 3.2), p(k + 1, 3.2), p(k + 1, 0)], look: Look = { tint: k % 4 < 2 ? PINK : WHITE, flat: 1.1 };
      if (z > 0) f.quad(...q, look);
      else f.quad(q[1], q[0], q[3], q[2], look);
    }
    return f;
  }

  private cabin(): Fabric {
    const f = new Fabric(this.site.lamps);
    f.ground = NO_ROAD;
    const glass: Look = { tint: WARM, flat: 1.0 }, frame: Look = { tint: [0.85, 0.87, 0.95], flat: 0.42 };
    f.box(0, -3.0, 0, 2.2, 0.8, 2.4, frame).box(0, -2.2, 0, 2.0, 1.1, 2.2, glass, null).box(0, -1.1, 0, 2.3, 0.4, 2.5, frame);
    for (const x of [-1, 0, 1]) for (const z of [-1.1, 1.1]) f.box(x, -2.2, z, 0.12, 1.1, 0.12, frame, null);
    f.beam([0, -0.8, 0], [0, 0, 0], 0.2, frame);
    return f;
  }

  build(material: Material, group: Group, below: Scene): void {
    this.stand();
    const rim = this.rim().build(), cabin = this.cabin().build();
    for (const scene of [group, below]) {
      const wheel = new Mesh(rim, material), seats = new InstancedMesh(cabin, material, CABINS);
      wheel.matrixAutoUpdate = seats.matrixAutoUpdate = false;
      // Upside down in the picture of the reflections. three.js turns the winding round by itself.
      if (scene === below) seats.matrix.makeScale(1, -1, 1).setPosition(0, 2 * SEA_Y, 0);
      wheel.name = seats.name = 'wheel';
      wheel.raycast = seats.raycast = () => {};
      seats.frustumCulled = false;
      scene.add(wheel, seats);
      this.turning.push(wheel);
      this.cabins.push(seats);
    }
    this.cabins[1].instanceMatrix = this.cabins[0].instanceMatrix;
    this.base.makeRotationY(PIER.yaw).setPosition(PIER.x, PIER.y + HUB, PIER.z);
    this.update(0);
  }

  update(dt: number): void {
    this.angle = (this.angle + (dt * Math.PI * 2) / TURN) % (Math.PI * 2);
    const { m, base, angle } = this, [wheel, below] = this.turning, [seats] = this.cabins;
    wheel.matrix.copy(base).multiply(m.makeRotationZ(angle));
    below.matrix.copy(this.cabins[1].matrix).multiply(wheel.matrix);
    wheel.matrixWorldNeedsUpdate = below.matrixWorldNeedsUpdate = true;
    for (let k = 0; k < CABINS; k++) {
      const a = angle + (k / CABINS) * Math.PI * 2;
      m.makeTranslation(Math.cos(a) * RADIUS, Math.sin(a) * RADIUS, 0).premultiply(base);
      seats.setMatrixAt(k, m);
    }
    seats.instanceMatrix.needsUpdate = true;
  }
}
