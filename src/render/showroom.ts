import { CircleGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, RingGeometry, Scene, Vector3 } from 'three';
import { S, makeCarState } from '../core/carstate';
import type { CarSpec } from '../sim/spec';
import { CarView, loadCarModel } from './cars';
import type { WorldView } from './world';
import { makeSky } from './world/sky';

/** The scene behind the car selection: one car on a turntable in the evening light. */
export class Showroom {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(27, 16 / 9, 0.1, 200);
  private readonly table = new Group();
  private view: CarView | null = null;
  private wanted = '';
  private angle = 0.65;

  constructor(private readonly world: WorldView) {
    // The same sunset, turned so that it lights the car from behind the camera's right shoulder.
    this.scene.add(makeSky(world.sunDir));
    const key = new DirectionalLight('#ffb27a', 5);
    key.position.copy(world.sunDir).multiplyScalar(30).add(new Vector3(0, 6, 0));
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 5, far: 60 });
    key.shadow.bias = -0.0008;
    key.shadow.normalBias = 0.03;
    this.scene.add(key, new HemisphereLight('#9aa0d8', '#6e4c3c', 2.2));

    const floor = new Mesh(new CircleGeometry(60, 48), new MeshStandardMaterial({ color: new Color('#3a3238'), roughness: 0.5, envMap: world.environment, envMapIntensity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    const ring = new Mesh(new RingGeometry(2.95, 3.02, 64), new MeshStandardMaterial({ color: '#ffb03a', emissive: '#ff8a2a', emissiveIntensity: 0.7, roughness: 0.6 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    this.scene.add(floor, ring, this.table);

    // Camera looks across the car roughly towards the sun, slightly off axis.
    const d = world.sunDir;
    const side = new Vector3(d.z, 0, -d.x);
    this.camera.position.copy(side).multiplyScalar(8.6).addScaledVector(new Vector3(d.x, 0, d.z), 5.6);
    this.camera.position.y = 1.55;
    const aim = new Vector3().addScaledVector(side.clone().cross(new Vector3(0, 1, 0)), 0);
    const right = new Vector3().subVectors(aim, this.camera.position).cross(new Vector3(0, 1, 0)).normalize();
    this.camera.lookAt(aim.addScaledVector(right, -1.15).setY(0.62));
  }

  async show(spec: CarSpec): Promise<void> {
    this.wanted = spec.id;
    const model = await loadCarModel(spec);
    if (this.wanted !== spec.id) return;
    if (this.view) {
      this.table.remove(this.view.root);
      this.view.dispose();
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
    this.angle += dt * 0.28;
    this.table.rotation.y = this.angle;
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }
}
