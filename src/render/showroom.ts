import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import type { CarSpec } from '../sim/spec';
import { CarView, loadCarModel } from './cars';
import { makeCarState, S } from '../core/carstate';

/** The scene behind the car selection: one car on a turntable. */
export class Showroom {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(32, 16 / 9, 0.1, 200);
  private view: CarView | null = null;
  private angle = 0.7;

  constructor(_renderer: WebGLRenderer) {
    this.scene.background = new Color('#2a2430');
    const key = new DirectionalLight('#ffd9a8', 3);
    key.position.set(4, 5, 3);
    this.scene.add(key, new HemisphereLight('#cfd8ff', '#403030', 1.5));
    this.camera.position.set(0, 1.7, 9.5);
    this.camera.lookAt(-1.4, 0.55, 0);
  }

  async show(spec: CarSpec): Promise<void> {
    const model = await loadCarModel(spec);
    if (this.view) this.scene.remove(this.view.root);
    this.view = new CarView(spec, model.clone(true));
    const state = makeCarState();
    state[S.y] = spec.cgHeight;
    state[S.qw] = 1;
    this.view.apply(state, 0);
    this.scene.add(this.view.root);
  }

  update(dt: number): void {
    this.angle += dt * 0.35;
    if (this.view) this.view.root.rotation.y = this.angle;
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }
}
