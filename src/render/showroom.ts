import { CircleGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, RingGeometry, Scene, Vector3 } from 'three';
import { S, makeCarState } from '../core/carstate';
import { wrapAngle } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { CarView, loadCarModel } from './cars';
import type { WorldView } from './world';

/** Where the camera stands. Screens name what they want, the showroom glides there. */
export interface Pose {
  /** Direction the car is seen from, rad: 0 is the nose, + goes round its left side. Null lets the turntable spin. */
  angle: number | null;
  /** Metres from the car, and camera height. */
  dist: number;
  height: number;
  /** Height the camera looks at. */
  aim: number;
  /** Middle of the car in the picture: -1 left edge, 1 right edge; + is up for `y`. */
  x: number;
  y: number;
}

export const STAND: Pose = { angle: null, dist: 10, height: 1.35, aim: 0.75, x: 0.29, y: 0 };

/** The scene behind the menus: one car on a turntable in the evening light. */
export class Showroom {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(27, 16 / 9, 0.1, 200);
  private readonly table = new Group();
  private view: CarView | null = null;
  /** The car before it, until the new one has been drawn. */
  private old: CarView | null = null;
  private drawn = 0;
  private wanted = '';
  private angle = 0.65;
  private goal: Pose = STAND;
  private readonly at = { ...STAND, angle: 0 };
  /** Unit vector from the camera towards the car, horizontal. */
  private readonly dir = new Vector3();
  private readonly ring: MeshStandardMaterial;

  constructor(private readonly world: WorldView) {
    this.scene.userData.air = world.air;
    this.scene.add(world.sky.clone());
    const key = new DirectionalLight('#ffb27a', 5);
    key.position.copy(world.sunDir).multiplyScalar(30).add(new Vector3(0, 5, 0));
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 5, far: 60 });
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.03;
    this.scene.add(key, new HemisphereLight('#9aa0d8', '#6e4c3c', 2.2));

    const floor = new Mesh(new CircleGeometry(60, 48), new MeshStandardMaterial({ color: new Color('#3a3238'), roughness: 0.5, envMap: world.environment, envMapIntensity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.ring = new MeshStandardMaterial({ color: '#ffb03a', emissive: '#ff8a2a', emissiveIntensity: 0.7, roughness: 0.6 });
    const ring = new Mesh(new RingGeometry(2.95, 3.02, 64), this.ring);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    this.scene.add(floor, ring, this.table);

    // Look past the car towards the sunset, a little to the side of the sun.
    const { x, z } = world.sunDir;
    const l = Math.hypot(x, z), off = 0.62;
    this.dir.set((x * Math.cos(off) + z * Math.sin(off)) / l, 0, (z * Math.cos(off) - x * Math.sin(off)) / l);
    this.place(1);
  }

  /** Moves the camera; what is left out goes back to the usual stand. */
  pose(p: Partial<Pose> = {}): void {
    this.goal = { ...STAND, ...p };
  }

  /** Colour of the ring on the floor, e.g. a maker's. */
  setRing(color = '#ff8a2a'): void {
    this.ring.color.set(color);
    this.ring.emissive.set(color);
  }

  /** An empty turntable. */
  clear(): void {
    this.wanted = '';
    if (!this.view) return;
    this.table.remove(this.view.root);
    this.view.dispose();
    this.view = null;
  }

  /** Puts a car on the turntable. The same car in the same state stays as it is. */
  async show(spec: CarSpec): Promise<void> {
    const key = [spec.id, spec.paint, spec.cgHeight, spec.suspension.front.track].join();
    if (this.wanted === key) return;
    this.wanted = key;
    const model = await loadCarModel(spec);
    if (this.wanted !== key) return;
    if (this.view) {
      this.table.remove(this.view.root);
      // The one before is drawn already and the car after it is not: that one holds the shaders both need.
      if (this.old) this.view.dispose();
      else this.old = this.view;
      this.drawn = 0;
    }
    this.view = new CarView(spec, model, this.world.environment);
    const state = makeCarState();
    state[S.y] = spec.cgHeight;
    state[S.z] = spec.wheelbase * (spec.frontWeight - 0.5);
    state[S.qw] = 1;
    // Front wheels turned a little, as in a brochure.
    state[S.wheel + 1] = state[S.wheel + S.wheelStride + 1] = 0.3;
    this.view.apply(state);
    this.table.add(this.view.root);
  }

  update(dt: number): void {
    // By the second call the new car has been drawn once.
    if (this.old && ++this.drawn > 1) {
      this.old.dispose();
      this.old = null;
    }
    this.place(1 - Math.exp(-dt * 5));
    if (this.goal.angle === null) this.angle += dt * 0.28;
    else {
      // The turntable takes the short way round.
      const want = Math.atan2(-this.dir.x, -this.dir.z) - this.goal.angle;
      this.angle += wrapAngle(want - this.angle) * (1 - Math.exp(-dt * 4));
    }
    this.table.rotation.y = this.angle;
  }

  private place(k: number): void {
    const { at, goal, camera, dir } = this;
    for (const key of ['dist', 'height', 'aim', 'x', 'y'] as const) at[key] += (goal[key] - at[key]) * k;
    camera.position.set(-dir.x * at.dist, at.height, -dir.z * at.dist);
    camera.lookAt(0, at.aim, 0);
    // Slides the picture instead of turning the camera, so the car keeps its shape at the edge.
    camera.setViewOffset(camera.aspect * 1000, 1000, -at.x * camera.aspect * 500, at.y * 500, camera.aspect * 1000, 1000);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.place(1);
  }
}
