import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, type Material, type Texture } from 'three';
import { S, W, wheelAt, type CarState } from '../../core/carstate';
import type { CarSpec } from '../../sim/spec';
import { WHEEL_NAMES } from '../../sim/vehicle';
import { ContactShadow } from './contact';
import { CarMaterials } from './materials';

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

/**
 * Places a car model from a CarState. Model contract: origin on the ground under
 * the middle of the wheelbase, +Z forward, +X left, children wheel_FL / FR / RL /
 * RR with their origin at the hub and the axle along X.
 */
export class CarView {
  readonly root = new Group();
  private readonly inner = new Group();
  private readonly wheels: Object3D[];
  private readonly radius: number;
  private readonly spots: [number, number][];

  readonly materials: CarMaterials;
  private readonly contact: ContactShadow;

  constructor(readonly spec: CarSpec, source: Object3D, environment: Texture | null, paint = spec.paint) {
    this.materials = new CarMaterials(paint, environment);
    const model = source.clone(true);
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const name = (m: Material): string => m.name.replace(/\.\d+$/, '');
      o.material = Array.isArray(o.material) ? o.material.map((m: Material) => this.materials.get(name(m))) : this.materials.get(name(o.material as Material));
      o.castShadow = o.receiveShadow = true;
    });
    const L = spec.wheelbase;
    // The simulation tracks the centre of mass; the model hangs from it.
    this.inner.position.set(0, -spec.cgHeight, L * (1 - spec.frontWeight) - L / 2);
    this.contact = new ContactShadow(spec);
    this.inner.add(model, this.contact.mesh);
    this.root.add(this.inner);
    this.radius = spec.wheel.radius;
    const { front, rear } = spec.suspension;
    this.spots = [
      [front.track / 2, L / 2],
      [-front.track / 2, L / 2],
      [rear.track / 2, -L / 2],
      [-rear.track / 2, -L / 2],
    ];
    this.wheels = WHEEL_NAMES.map((n) => {
      const w = model.getObjectByName(`wheel_${n}`);
      if (!w) throw new Error(`Model of "${spec.id}" has no wheel_${n}`);
      w.rotation.order = 'YXZ';
      return w;
    });
  }

  /** `ambient` 0..1 dims reflections in tunnels, `sun` 0..1 the direct light behind mountains. */
  setLight(ambient: number, sun: number): void {
    this.materials.setLight(ambient, sun);
  }

  dispose(): void {
    this.materials.dispose();
    this.contact.dispose();
  }

  apply(state: CarState): void {
    this.materials.setBrake(state[S.brake] > 0.02 ? 1 : 0);
    this.contact.apply(state);
    this.root.position.set(state[S.x], state[S.y], state[S.z]);
    this.root.quaternion.set(state[S.qx], state[S.qy], state[S.qz], state[S.qw]);
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const [x, z] = this.spots[i];
      w.position.set(x, this.radius + wheelAt(state, i, W.travel), z);
      w.rotation.set(wheelAt(state, i, W.spin), wheelAt(state, i, W.steer), 0);
    }
  }
}
