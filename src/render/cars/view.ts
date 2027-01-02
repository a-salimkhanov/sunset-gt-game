import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { S, W, wheelAt, type CarState } from '../../core/carstate';
import type { CarSpec } from '../../sim/spec';
import { WHEEL_NAMES } from '../../sim/vehicle';
import { ContactShadow } from './contact';
import { LampGlow } from './glow';
import { CarMaterials } from './materials';
import { carGeometry, type CarGeometry } from './merge';
import { isMetallic } from './paints';
import { streetOf, type CarAtNight, type Street, type StreetLight } from '../street';

/** A stand-in body with the right dimensions, used while a model loads or is missing. */
export function boxModel(spec: CarSpec): Group {
  const g = new Group();
  const b = spec.body;
  const paint = new MeshStandardMaterial({ color: spec.paint, roughness: 0.5, name: 'paint' });
  const dark = new MeshStandardMaterial({ color: '#15151a', roughness: 0.6, name: 'trim' });
  const lower = new Mesh(new BoxGeometry(b.width, (b.height - b.clearance) * 0.5, b.length), paint);
  lower.position.set(0, b.clearance + (b.height - b.clearance) * 0.25, b.centerZ);
  const cabin = new Mesh(new BoxGeometry(b.width * 0.8, (b.height - b.clearance) * 0.5, b.length * 0.45), dark);
  cabin.position.set(0, b.clearance + (b.height - b.clearance) * 0.75, b.centerZ - b.length * 0.06);
  g.add(lower, cabin);
  for (const name of WHEEL_NAMES) {
    const wheel = new Mesh(new CylinderGeometry(spec.wheel.radius, spec.wheel.radius, spec.wheel.width, 14), dark);
    wheel.geometry.rotateZ(Math.PI / 2);
    wheel.name = `wheel_${name}`;
    g.add(wheel);
  }
  return g;
}

/** Above this wheel speed, rad/s, spokes are drawn as a smear (about 40 km/h). */
const BLUR_FROM = 38;

/**
 * How far the body is drawn beyond what the springs really do, so that the lean can be seen from
 * behind: share of the real angle added, and the most that is ever added, rad.
 */
export const LEAN = { roll: 1.3, rollMost: 0.055, dive: 0.6, diveMost: 0.02 };
const soft = (v: number, most: number): number => most * Math.tanh(v / most);

/**
 * Places a car model from a CarState. Model contract: origin on the ground under
 * the middle of the wheelbase, +Z forward, +X left, children wheel_FL / FR / RL /
 * RR with their origin at the hub and the axle along X; optional caliper_FL... steer
 * and move with the wheel but do not spin.
 */
export class CarView {
  readonly root = new Group();
  private readonly inner = new Group();
  protected readonly body: Mesh;
  protected readonly panes: Mesh;
  protected readonly hubs: Group[];
  protected readonly wheels: Mesh[];
  private readonly shape: CarGeometry;
  private readonly radius: number;
  private readonly spots: [number, number][];
  /** Highest place of a wheel of each axle, m of travel, and what stands higher when one goes beyond it. */
  private readonly top: readonly [number, number];
  private readonly shell: Object3D[];
  private readonly lift: number;

  readonly materials: CarMaterials;
  protected readonly contact: ContactShadow;
  protected readonly glow: LampGlow;
  private travelled = 0;
  private dark = 0;
  /** At night every lamp of the street is asked how it lights this car. */
  private readonly street: Street | null;
  private readonly night: CarAtNight;
  private readonly lit: StreetLight = { around: [1, 1, 1], lamp: [1, 1, 1], row: [8, 6, 30, 0], phase: 0, rowColour: [1, 1, 1] };

  constructor(readonly spec: CarSpec, source: Object3D, environment: Texture | null, paint = spec.paint) {
    const id = spec.model.replace(/\.glb$/, '');
    this.street = streetOf(environment);
    this.night = { x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, brake: false, width: spec.body.width, length: spec.body.length, height: spec.body.height };
    // The gravel kit changes the look of the car, and only with it a car can get dirty.
    const rally = spec.kit === 'gravel', lift = rally ? (spec.lift ?? 0) : 0;
    const shape = (this.shape = carGeometry(source, id, rally ? spec : undefined));
    this.materials = new CarMaterials(paint, isMetallic(id, paint), environment, rally ? { halfBase: spec.wheelbase / 2, radius: spec.wheel.radius, screen: shape.screen } : undefined);
    const { solid, glass } = this.materials;
    const L = spec.wheelbase;
    // The simulation tracks the centre of mass; the model hangs from it.
    this.inner.position.set(0, -spec.cgHeight, L * (1 - spec.frontWeight) - L / 2);
    this.contact = new ContactShadow(spec);
    this.glow = new LampGlow(shape, rally);
    const body = (this.body = new Mesh(shape.body, solid));
    body.castShadow = body.receiveShadow = true;
    const panes = (this.panes = new Mesh(shape.glass, glass));
    panes.receiveShadow = true;
    panes.renderOrder = 4;
    // The body stands higher on its springs; the wheels stay on the road.
    this.lift = lift;
    this.shell = [body, panes, this.glow.mesh];
    this.inner.add(body, panes, this.contact.mesh, this.glow.mesh);
    this.root.add(this.inner);
    this.radius = spec.wheel.radius;
    const [atFront, atRear] = shape.room(spec);
    this.top = [atFront + lift, atRear + lift];
    const { front, rear } = spec.suspension;
    this.spots = [
      [front.track / 2, L / 2],
      [-front.track / 2, L / 2],
      [rear.track / 2, -L / 2],
      [-rear.track / 2, -L / 2],
    ];
    this.wheels = shape.wheels.map((w) => {
      const m = new Mesh(w.still, solid);
      m.castShadow = m.receiveShadow = true;
      return m;
    });
    this.hubs = this.wheels.map((w, i) => {
      const hub = new Group();
      hub.add(w);
      const c = shape.calipers[i];
      if (c) hub.add(new Mesh(c, solid));
      this.inner.add(hub);
      return hub;
    });
  }

  /** Repaints the car in place, e.g. while the player tries colours in the garage. */
  setPaint(color: string): void {
    this.materials.setPaint(color, isMetallic(this.spec.model.replace(/\.glb$/, ''), color));
  }

  /** `ambient` 0..1 dims reflections in tunnels, `sun` 0..1 the direct light behind mountains. */
  setLight(ambient: number, sun: number): void {
    if (this.street) {
      this.street.meet(this.night, this.lit);
      this.materials.setStreet(this.lit);
      this.dark = 1;
      return;
    }
    this.materials.setLight(ambient, sun);
    this.dark = Math.min(1, (1 - ambient) * 1.2 + (1 - sun) * 0.2);
  }

  dispose(): void {
    this.materials.dispose();
    this.contact.dispose();
    this.glow.dispose();
  }

  apply(state: CarState): void {
    const brake = state[S.brake] > 0.02;
    this.materials.setLamps(brake, state[S.gear] < 0);
    this.materials.setDirt(state[S.dirt]);
    this.glow.set(this.dark, brake);
    this.contact.apply(state);
    const { position: p, quaternion: q } = this.root;
    this.travelled = (this.travelled + Math.min(20, Math.hypot(state[S.x] - p.x, state[S.z] - p.z))) % 1200;
    p.set(state[S.x], state[S.y], state[S.z]);
    q.set(state[S.qx], state[S.qy], state[S.qz], state[S.qw]);
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), l = Math.hypot(fx, fz) || 1;
    this.materials.setPlace(p.x, p.y, p.z, fx / l, fz / l, this.travelled);
    Object.assign(this.night, { x: p.x, y: p.y - this.spec.cgHeight, z: p.z, dirX: fx / l, dirZ: fz / l, brake });
    this.settle(state);
    for (let i = 0; i < 4; i++) {
      const hub = this.hubs[i], w = this.wheels[i];
      const [x, z] = this.spots[i];
      hub.position.set(x, this.radius + wheelAt(state, i, W.travel), z);
      hub.rotation.y = wheelAt(state, i, W.steer);
      w.rotation.x = wheelAt(state, i, W.spin);
      const g = this.shape.wheels[i];
      w.geometry = Math.abs(wheelAt(state, i, W.omega)) > BLUR_FROM ? g.fast : g.still;
    }
  }

  /**
   * Leans the body on its springs, outwards in a bend and forwards under braking, further than they
   * really let it go. The wheels stay where the simulation has them. Where the springs go in further than
   * the arch has room for, the tyre stays on the road and the body is drawn that much higher, tilted
   * when only one end or side of the car is that low.
   */
  private settle(state: CarState): void {
    const { wheelbase, suspension: { front, rear } } = this.spec, wide = (front.track + rear.track) / 2;
    const [a, b, c, d] = [0, 1, 2, 3].map((i) => wheelAt(state, i, W.travel));
    const roll = soft((LEAN.roll * (b - a + d - c)) / 2 / wide, LEAN.rollMost);
    const dive = soft((LEAN.dive * (a + b - c - d)) / 2 / wheelbase, LEAN.diveMost);
    const over = (i: number, travel: number): number => {
      const [x, z] = this.spots[i];
      return Math.max(0, travel - (x * roll - z * dive) - this.top[i >> 1]);
    };
    const fl = over(0, a), fr = over(1, b), rl = over(2, c), rr = over(3, d);
    for (const m of this.shell) {
      m.position.y = this.lift + (fl + fr + rl + rr) / 4;
      m.rotation.set(dive - (fl + fr - rl - rr) / 2 / wheelbase, 0, roll + (fl - fr + rl - rr) / 2 / wide);
    }
  }
}
