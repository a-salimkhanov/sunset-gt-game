import { CatmullRomCurve3, InstancedMesh, Matrix4, Mesh, Vector3, type Group, type Material, type Scene, type ShaderMaterial } from 'three';
import { smoothstep } from '../../../core/math';
import type { RGB } from '../materials';
import { Skin } from './atlas';
import { Fabric, Glows, mirrored, type Look, type P3 } from './fabric';
import { SEA_Y } from './layout';
import type { Site } from './site';

const NO_ROAD = -1000;
const WARM: RGB = [1.0, 0.74, 0.42], WHITE: RGB = [0.92, 0.96, 1.0], RED: RGB = [1, 0.05, 0.03], GREEN: RGB = [0.05, 1, 0.35];

/** The line leaves a hall behind downtown, flies over the embankment and crosses the bay on pillars. World x, z. */
const LINE: readonly (readonly [number, number])[] = [[560, -40], [598, 90], [627, 203], [655, 330], [690, 520], [735, 780], [800, 1262]];
/** Top of the deck, half its width, distance between pillars. */
const DECK = 12.4, HALF = 4.7, SPAN = 36, PIECE = 12;
/** Cars of a train, their length with the gap, speed in m/s, and how much of a round nobody sees. */
const CARS = 5, CAR = 19.6, SPEED = 24, AWAY = 520;
/** Both trains reach the embankment when the field comes along it for the first time. */
const STARTS = [1060, 1750];

/** Where a boat goes round, or lies: x, z, size of the round, yaw when it lies still. */
const BOATS = [{ x: 325, z: 322, rx: 82, rz: 42, yaw: 0 }, { x: 497, z: 283, rx: 0, rz: 0, yaw: 0.52 }, { x: 503, z: 295, rx: 0, rz: 0, yaw: 0.46 }] as const;

const wrap = (x: number, round: number): number => ((x % round) + round) % round;

interface Spot {
  x: number;
  z: number;
  yaw: number;
  /** What the line stands above: the road at the embankment, further out the sea. Reflections are mirrored there. */
  level: number;
}

/** What moves in the city by itself: trains on a viaduct, a launch in the bay, an airliner far above. */
export class Movers {
  private readonly length: number;
  private readonly line: Vector3[];
  /** Level of the mirror under each point of the line. */
  private readonly levels: number[];
  /** Distance along the line where the road passes below, and where its pillars stand. */
  private readonly crossing: number;
  private readonly pillars: readonly number[];
  private readonly m = new Matrix4();
  private readonly turn = new Matrix4();
  private readonly spot: Spot = { x: 0, z: 0, yaw: 0, level: 0 };
  private readonly trains: { cars: InstancedMesh; noses: InstancedMesh; below: boolean }[] = [];
  private readonly lamps: Mesh[][] = [[], []];
  private boats: InstancedMesh[] = [];
  private readonly boatLamps: Mesh[] = [];
  private foam: Mesh | null = null;
  private plane: Mesh | null = null;
  /** Light of its lamps, and how much of it is on. */
  private planeLight = new Float32Array();
  private planeOn = 1;

  constructor(private readonly site: Site) {
    const curve = new CatmullRomCurve3(LINE.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
    this.length = curve.getLength();
    this.line = curve.getSpacedPoints(Math.round(this.length / 4));
    this.levels = this.line.map(({ x, z }) => 3.4 * Math.min(1, Math.max(0, (110 - site.nearest(x, z).d) / 80)));
    this.crossing = this.findRoad();
    this.pillars = this.placePillars();
    const { hulls, lamps, glows } = site;
    // Known before any house is planned: they keep clear of it.
    for (let d = 0; d < this.length; d += 24) {
      const { x, z, yaw } = this.at(Math.min(this.length, d + 12));
      hulls.push({ x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), w: HALF * 2 + 0.4, d: 24.6, y0: DECK - 2, y1: DECK + 6 });
    }
    for (const d of this.pillars) {
      const { x, z, yaw } = this.at(d);
      hulls.push({ x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), w: 2.4, d: 2.4, y0: -8, y1: DECK - 1, thin: true });
    }
    const hall = this.at(8);
    hulls.push({ x: hall.x, z: hall.z, cos: Math.cos(hall.yaw), sin: Math.sin(hall.yaw), w: 30, d: 54, y0: 0, y1: 30 });
    const over = this.at(this.crossing);
    for (const side of [1, -1]) {
      const x = over.x + Math.cos(over.yaw) * side * 3.4, z = over.z - Math.sin(over.yaw) * side * 3.4;
      lamps.add(x, DECK - 2.4, z, WARM, 60, 26);
      glows.add(x, DECK - 2.35, z, 1.6, WARM, 0.8, 3.4);
    }
  }

  /** Point of the line at a distance along it. The result is reused. */
  private at(d: number): Spot {
    const { line, spot } = this, u = Math.min(line.length - 1.001, Math.max(0, (d / this.length) * (line.length - 1))), i = Math.floor(u), a = line[i], b = line[i + 1];
    spot.x = a.x + (b.x - a.x) * (u - i);
    spot.z = a.z + (b.z - a.z) * (u - i);
    spot.yaw = Math.atan2(b.x - a.x, b.z - a.z);
    spot.level = this.levels ? this.levels[i] + (this.levels[i + 1] - this.levels[i]) * (u - i) : 0;
    return spot;
  }

  private findRoad(): number {
    let best = Infinity, at = 0;
    for (let d = 120; d < 420; d += 2) {
      const { x, z } = this.at(d), far = this.site.nearest(x, z).d;
      if (far < best) {
        best = far;
        at = d;
      }
    }
    return at;
  }

  /** Pillars stand on both sides of the road and go on from there in both directions. */
  private placePillars(): number[] {
    const c = this.crossing, out: number[] = [];
    for (let d = c - SPAN / 2; d > 30; d -= SPAN) out.push(d);
    for (let d = c + SPAN / 2; d < this.length - 10; d += SPAN) out.push(d);
    return out;
  }

  private viaduct(): void {
    const f = this.site.distant, stone: Look = { skin: Skin.Steel, tint: [0.34, 0.33, 0.40], uv: [0, 0, 1.5, 0.25] }, iron: Look = { tint: [0.13, 0.13, 0.17] };
    const n = Math.round(this.length / PIECE), pts = Array.from({ length: n + 1 }, (_, i) => ({ ...this.at((i / n) * this.length) }));
    const p = (i: number, lat: number, y: number): P3 => [pts[i].x + Math.cos(pts[i].yaw) * lat, y, pts[i].z - Math.sin(pts[i].yaw) * lat];
    for (let i = 0; i < n; i++) {
      f.ground = pts[i].level;
      for (const side of [1, -1]) {
        // Seen from its own side a wall runs from left to right: along the line on the right of it, against it on the left.
        const [a, b] = side > 0 ? [i + 1, i] : [i, i + 1], w = side * HALF, wall = (y0: number, y1: number, look: Look): void => void f.sheet(p(a, w, y0), p(b, w, y0), p(b, w, y1), p(a, w, y1), look);
        // The line of light is a part of the wall: from across the bay a strip in front of it would flicker.
        wall(DECK - 1.6, DECK - 1.4, stone);
        wall(DECK - 1.4, DECK - 1.05, { tint: WARM, flat: 1.15 });
        wall(DECK - 1.05, DECK + 0.9, stone);
        f.sheet(p(b, w - side * 0.2, DECK), p(a, w - side * 0.2, DECK), p(a, w - side * 0.2, DECK + 0.9), p(b, w - side * 0.2, DECK + 0.9), stone);
        f.sheet(p(a, w, DECK + 0.9), p(b, w, DECK + 0.9), p(b, w - side * 0.2, DECK + 0.9), p(a, w - side * 0.2, DECK + 0.9), stone);
      }
      f.sheet(p(i, -HALF, DECK), p(i + 1, -HALF, DECK), p(i + 1, HALF, DECK), p(i, HALF, DECK), { tint: [0.10, 0.10, 0.13] });
      f.sheet(p(i, HALF, DECK - 1.6), p(i + 1, HALF, DECK - 1.6), p(i + 1, -HALF, DECK - 1.6), p(i, -HALF, DECK - 1.6), stone);
    }
    for (const d of this.pillars) {
      const { x, z, yaw, level } = this.at(d), sea = this.site.coast.sea(x, z), foot = sea ? -6 : this.site.ground(x, z) - 3;
      f.at(x, 0, z, yaw, level);
      f.box(0, foot, 0, 2.1, DECK - 2.6 - foot, 2.1, stone, null).box(0, DECK - 2.7, 0, 8.2, 1.15, 2.3, stone);
      if (sea) f.post(0, -3, 0, 2.6, 2.4, 3.7, 8, stone);
      // Masts of the overhead line.
      for (const side of [1, -1]) f.box(side * 4.35, DECK, 0, 0.22, 6.4, 0.22, iron, null);
      f.box(0, DECK + 6.2, 0, 8.9, 0.22, 0.22, iron);
    }
    // The hall the trains come from, and the one on the far shore.
    for (const [d, wide, high, deep] of [[8, 28, 25, 50], [this.length - 6, 40, 32, 46]] as const) {
      const { x, z, yaw } = this.at(d), front = d < 100 ? 1 : -1;
      f.at(x, 0, z, yaw, 0);
      f.box(0, -4, 0, wide, high + 4, deep, { skin: Skin.Office, tint: [0.9, 0.9, 1.1], emit: 1.3, uv: [0, 0, 1, 0.75], cuts: [2, 2] }, { tint: [0.08, 0.08, 0.1] });
      const e = front * (deep / 2 + 0.8), face = (x0: number, x1: number, y0: number, y1: number, o: number, look: Look): void => void (front > 0 ? f.quad([x0, y0, e + o], [x1, y0, e + o], [x1, y1, e + o], [x0, y1, e + o], look) : f.quad([x1, y0, e - o], [x0, y0, e - o], [x0, y1, e - o], [x1, y1, e - o], look));
      face(-6.6, 6.6, DECK - 1, DECK + 7.6, 0, { tint: [1, 0.72, 0.4], flat: 1.2 });
      face(-6, 6, DECK - 1, DECK + 7, 0.8, { tint: [0.03, 0.03, 0.05], flat: 1 });
    }
  }

  private car(): Fabric {
    const f = new Fabric(this.site.lamps), l = CAR - 0.7, body: Look = { tint: [0.50, 0.55, 0.72], flat: 0.34 }, glass: Look = { tint: [1.0, 0.72, 0.40], flat: 1.1 };
    f.ground = NO_ROAD;
    f.box(0, 0.3, 0, 2.5, 0.7, l - 3, { tint: [0.05, 0.05, 0.06], flat: 1 }, null);
    f.box(0, 0.95, 0, 2.9, 0.95, l, body, null).box(0, 1.9, 0, 2.86, 0.95, l - 0.06, glass, null).box(0, 2.85, 0, 2.9, 0.5, l, body, null).box(0, 3.35, 0, 2.3, 0.3, l - 0.6, { tint: [0.3, 0.32, 0.4], flat: 0.4 });
    f.box(0, 1.55, 0, 2.94, 0.18, l - 0.1, { tint: [1, 0.1, 0.4], flat: 1.1 }, null);
    // Doors and the posts between the windows.
    for (let k = 0; k <= 8; k++) {
      const z = (k / 8 - 0.5) * (l - 0.3), door = k % 4 === 2;
      f.box(0, door ? 0.95 : 1.88, z, 2.95, door ? 2.0 : 0.99, door ? 0.16 : 0.42, body, null);
      if (door) f.box(0, 0.98, z + 0.7, 2.96, 1.9, 0.14, body, null);
    }
    return f;
  }

  /** Slanted end of a train, pointing along +z. */
  private nose(): Fabric {
    const f = new Fabric(this.site.lamps), body: Look = { tint: [0.50, 0.55, 0.72], flat: 0.36 }, dark: Look = { tint: [0.04, 0.05, 0.08], flat: 1 };
    f.ground = NO_ROAD;
    const w = 1.45, long = 3.2;
    f.quad([-w * 0.8, 0.5, long], [w * 0.8, 0.5, long], [w * 0.8, 1.7, long], [-w * 0.8, 1.7, long], body);
    f.quad([-w * 0.8, 1.7, long], [w * 0.8, 1.7, long], [w * 0.9, 3.3, 0.9], [-w * 0.9, 3.3, 0.9], dark);
    f.quad([-w * 0.9, 3.3, 0.9], [w * 0.9, 3.3, 0.9], [w, 3.35, 0], [-w, 3.35, 0], body);
    for (const s of [1, -1]) {
      const q = (a: P3, b: P3, c: P3, d: P3, look: Look): void => void (s > 0 ? f.quad(a, b, c, d, look) : f.quad(b, a, d, c, look));
      q([s * w * 0.8, 0.5, long], [s * w, 0.5, 0], [s * w, 1.9, 0], [s * w * 0.8, 1.7, long], body);
      q([s * w * 0.8, 1.7, long], [s * w, 1.9, 0], [s * w, 3.35, 0], [s * w * 0.9, 3.3, 0.9], body);
      f.box(s * 0.82, 1.0, long + 0.02, 0.4, 0.26, 0.05, { tint: WHITE, flat: 1.4 }, null);
    }
    return f;
  }

  /** A small launch, bow along +z. */
  private launch(): Fabric {
    const f = new Fabric(this.site.lamps), hull: Look = { tint: [0.80, 0.82, 0.90], flat: 0.42 }, wood: Look = { tint: [0.42, 0.22, 0.12], flat: 0.5 };
    f.ground = NO_ROAD;
    for (const s of [1, -1]) {
      const q = (a: P3, b: P3, c: P3, d: P3, look: Look): void => void (s > 0 ? f.quad(a, b, c, d, look) : f.quad(b, a, d, c, look));
      q([s * 1.3, -0.3, 1.5], [s * 1.3, -0.3, -4.2], [s * 1.6, 1.1, -4.2], [s * 1.6, 1.2, 1.5], hull);
      q([0, -0.3, 4.4], [s * 1.3, -0.3, 1.5], [s * 1.6, 1.2, 1.5], [0, 1.6, 5.4], hull);
      q([s * 1.62, 0.7, 1.5], [s * 1.62, 0.7, -4.2], [s * 1.65, 0.85, -4.2], [s * 1.65, 0.85, 1.5], { tint: [1, 0.1, 0.4], flat: 1.1 });
      q([0, 1.55, 5.3], [s * 1.6, 1.15, 1.5], [0, 1.2, 1.5], [0, 1.55, 5.3], wood);
    }
    f.quad([1.6, -0.3, -4.2], [-1.6, -0.3, -4.2], [-1.6, 1.1, -4.2], [1.6, 1.1, -4.2], hull);
    f.quad([-1.6, 1.1, -4.2], [-1.6, 1.1, 1.5], [1.6, 1.1, 1.5], [1.6, 1.1, -4.2], wood);
    f.box(0, 1.1, -0.6, 2.3, 0.55, 3.0, hull, null).box(0, 1.65, -0.6, 2.2, 0.75, 2.8, { tint: WARM, flat: 1.15 }, null).box(0, 2.4, -0.7, 2.6, 0.16, 3.6, hull);
    f.box(0, 2.5, -1.4, 0.1, 1.6, 0.1, hull, null);
    return f;
  }

  /** The water a boat throws aside: two pale lines that part behind it, and foam at the stern. */
  private wake(): Fabric {
    const f = new Fabric(this.site.lamps);
    f.ground = NO_ROAD;
    const strip = (x0: number, z0: number, x1: number, z1: number, w0: number, w1: number, tint: number): void => void f.quad([x1 - w1, 0, z1], [x1 + w1, 0, z1], [x0 + w0, 0, z0], [x0 - w0, 0, z0], { tint: [0.62 * tint, 0.60 * tint, 0.86 * tint], flat: 1 });
    for (const s of [1, -1])
      for (let k = 0; k < 5; k++) strip(s * (1.4 + (k + 1) * 1.5), -(k + 1) * 6, s * (1.4 + k * 1.5), 1 - k * 6, 0.32 - k * 0.05, 0.36 - k * 0.05, 0.62 - k * 0.1);
    strip(0, -9, 0, -4, 0.5, 1.2, 0.5);
    return f;
  }

  build(material: Material, glow: ShaderMaterial, glowMirror: ShaderMaterial, group: Group, below: Scene): void {
    this.viaduct();
    const car = this.car().build(), nose = this.nose().build(), launch = this.launch().build();
    const many = (geometry: typeof car, n: number, scene: Group | Scene): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, material, n);
      mesh.name = 'movers';
      mesh.matrixAutoUpdate = false;
      // Upside down in the picture of the reflections. three.js turns the winding round by itself.
      if (scene === below) mesh.matrix.makeScale(1, -1, 1);
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      scene.add(mesh);
      return mesh;
    };
    for (const scene of [group, below]) {
      this.trains.push({ cars: many(car, CARS * 2, scene), noses: many(nose, 4, scene), below: scene === below });
      this.boats.push(many(launch, BOATS.length, scene));
    }
    this.foam = new Mesh(this.wake().build(), material);
    this.foam.matrixAutoUpdate = false;
    this.foam.raycast = () => {};
    this.foam.name = 'movers';
    group.add(this.foam);
    const shine = (g: Glows, list: Mesh[], mirror: boolean): void => {
      const mesh = g.build(glow);
      group.add(mesh);
      list.push(mesh);
      if (!mirror) return;
      const twin = mirrored(mesh, glowMirror, 0);
      below.add(twin);
      list.push(twin);
    };
    for (const list of this.lamps) {
      const g = new Glows(), end = (CARS * CAR) / 2 + 3.3;
      for (const x of [-0.82, 0.82]) {
        g.add(x, DECK + 1.1, end, 2.4, WHITE, 1.3, 1.5);
        g.add(x, DECK + 1.1, -end, 1.5, RED, 0.7, 1.5);
      }
      shine(g, list, true);
    }
    const boat = new Glows();
    boat.add(0, 4.2, -1.4, 1.6, WHITE, 0.9, SEA_Y);
    // Red on the left, which is +X, green on the right, on the water as in the air.
    boat.add(1.2, 1.9, 1.4, 0.8, RED, 0.7, SEA_Y);
    boat.add(-1.2, 1.9, 1.4, 0.8, GREEN, 0.7, SEA_Y);
    shine(boat, this.boatLamps, true);
    // An airliner: two lamps on the wings that stay lit, and one below that flashes.
    const plane = new Glows(), high: Mesh[] = [];
    plane.add(17, 0, 0, 1.6, [1, 0.12, 0.05], 1.6, 0);
    plane.add(-17, 0, 0, 1.6, GREEN, 1.6, 0);
    plane.add(0, 0, 22, 2.4, WHITE, 2.2, 0);
    // Red enough for the shader to let it flash.
    plane.add(0, -3, -4, 3.2, [1, 0.03, 0.02], 2.6, 0);
    shine(plane, high, false);
    this.plane = high[0];
    this.planeLight = Float32Array.from(this.plane.geometry.getAttribute('light').array);
    this.move(0);
  }

  /** Where everything is at a time, s. Nothing is kept from one call to the next, so the clock may stop or run backwards. */
  move(time: number): void {
    const { m, turn, length } = this, round = length + AWAY;
    for (let k = 0; k < 2; k++) {
      // One train goes out to sea, the other one comes in on the other track.
      const run = wrap(STARTS[k] + time * SPEED, round) - (CARS * CAR) / 2, mid = k ? length - run : run, side = k ? -2.15 : 2.15, half = (CARS * CAR) / 2;
      const put = (d: number, back: boolean, mesh: 'cars' | 'noses', i: number): void => {
        const { x, z, yaw, level } = this.at(d);
        // Out of the round there is no train at all.
        if (d < 0 || d > length) turn.makeScale(0, 0, 0);
        else turn.makeRotationY(back ? yaw + Math.PI : yaw).setPosition(x + Math.cos(yaw) * side, DECK + 0.1, z - Math.sin(yaw) * side);
        for (const t of this.trains) {
          m.copy(turn);
          if (t.below) m.elements[13] -= 2 * level;
          t[mesh].setMatrixAt(i, m);
        }
      };
      for (let c = 0; c < CARS; c++) put(mid + (c - (CARS - 1) / 2) * CAR, false, 'cars', k * CARS + c);
      put(mid + half - 0.35, false, 'noses', k * 2);
      put(mid - half + 0.35, true, 'noses', k * 2 + 1);
      const { x, z, yaw } = this.at(mid), seen = mid > half && mid < length - half;
      turn.makeRotationY(k ? yaw + Math.PI : yaw).setPosition(x + Math.cos(yaw) * side, 0, z - Math.sin(yaw) * side);
      for (const lamp of this.lamps[k]) {
        lamp.visible = seen;
        lamp.matrix.copy(turn);
        lamp.matrixWorldNeedsUpdate = true;
      }
    }
    for (const t of this.trains) t.cars.instanceMatrix.needsUpdate = t.noses.instanceMatrix.needsUpdate = true;

    BOATS.forEach((b, i) => {
      const a = time * 0.075 + i, going = b.rx > 0, yaw = going ? Math.atan2(-b.rx * Math.sin(a), b.rz * Math.cos(a)) : b.yaw + 0.03 * Math.sin(time * 0.5 + i);
      // Bow up a little when it goes, rocking when it lies still.
      turn.makeRotationY(yaw).multiply(m.makeRotationX(going ? -0.05 + 0.012 * Math.sin(time * 2.1) : 0.012 * Math.sin(time * 0.9 + i * 2))).multiply(m.makeRotationZ(going ? 0.05 : 0.035 * Math.sin(time * 1.1 + i * 1.7)));
      turn.setPosition(b.x + b.rx * Math.cos(a), 0.12 + 0.07 * Math.sin(time * 1.3 + i), b.z + b.rz * Math.sin(a));
      for (const mesh of this.boats) mesh.setMatrixAt(i, turn);
      if (!going) return;
      for (const lamp of this.boatLamps) {
        lamp.matrix.copy(turn);
        lamp.matrixWorldNeedsUpdate = true;
      }
      this.foam!.matrix.makeRotationY(yaw).setPosition(turn.elements[12], 0.05, turn.elements[14]);
      this.foam!.matrixWorldNeedsUpdate = true;
    });
    for (const mesh of this.boats) mesh.instanceMatrix.needsUpdate = true;

    if (this.plane) {
      // Low over the far shore on its way down, then nothing for a while. It comes out of the haze and goes back into it.
      const d = wrap(time * 74 + 4700, 9000) - 2600, on = 1 - smoothstep(2000, 2600, Math.abs(d));
      this.plane.visible = on > 0;
      if (on !== this.planeOn) {
        this.planeOn = on;
        const light = this.plane.geometry.getAttribute('light');
        for (let i = 0; i < this.planeLight.length; i++) light.array[i] = this.planeLight[i] * on;
        light.needsUpdate = true;
      }
      this.plane.matrix.makeRotationY(-1.25).setPosition(300 - d * 0.95, 520 - d * 0.05, 620 + d * 0.31);
      this.plane.matrixWorldNeedsUpdate = true;
    }
  }
}
