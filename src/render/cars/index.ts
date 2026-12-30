import type { Object3D } from 'three';
import type { CarSpec } from '../../sim/spec';
import { boxModel } from './view';

export { CarView } from './view';

const cache = new Map<string, Promise<Object3D>>();

/** Loads a car model once. Clone the result before adding it to a scene. */
export function loadCarModel(spec: CarSpec): Promise<Object3D> {
  let p = cache.get(spec.id);
  if (!p) {
    p = Promise.resolve(boxModel(spec));
    cache.set(spec.id, p);
  }
  return p;
}
