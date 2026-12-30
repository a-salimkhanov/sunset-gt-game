import type { Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CarSpec } from '../../sim/spec';
import { boxModel } from './view';

export { PAINTS, isMetallic, type Paint } from './paints';
export { CarView } from './view';

const cache = new Map<string, Promise<Object3D>>();
const loader = new GLTFLoader();

/** Loads a car model once; CarView clones it. Falls back to a box so a missing file is never fatal. */
export function loadCarModel(spec: CarSpec): Promise<Object3D> {
  let p = cache.get(spec.model);
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}models/${spec.model}`).then(
      (gltf) => gltf.scene,
      (err: unknown) => {
        console.error(`Model ${spec.model} did not load`, err);
        return boxModel(spec);
      },
    );
    cache.set(spec.model, p);
  }
  return p;
}
