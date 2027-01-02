import { Group } from 'three';
import type { CarState } from '../../src/core/carstate';
import type { CarSpec } from '../../src/sim/spec';

/** What the picture was last told to show. */
export const seen: { car: string; paint: string; state: CarState | null } = { car: '', paint: '', state: null };

export const loadCarModel = async (): Promise<null> => null;
export const seed = (): Group => new Group();

/** Stands in for the picture of the ghost, which needs a graphics card. */
export class GhostView {
  readonly root = new Group();

  constructor(readonly spec: CarSpec, _model: unknown, paint: string) {
    Object.assign(seen, { car: spec.id, paint });
  }

  setPaint(paint: string): void {
    seen.paint = paint;
  }

  apply(state: CarState): void {
    seen.state = state;
  }

  show(): void {
    this.root.visible = true;
  }

  dispose(): void {}
}
