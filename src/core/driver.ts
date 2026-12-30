import type { Vehicle } from '../sim/vehicle';

/** What a driver can see besides the car he sits in. */
export interface Surroundings {
  /** Every car in the world, his own included, in the order of `Vehicle.index`. */
  readonly cars: readonly Vehicle[];
  /** True until the green light: the brakes are on whatever the driver does. */
  readonly held: boolean;
}

/**
 * Anything that drives a car: player, autopilot, opponent, replay ghost.
 * `drive` is called once per simulation step before World.step and writes car.controls.
 */
export interface Driver {
  drive(car: Vehicle, dt: number, around?: Surroundings): void;
  /** The car was put somewhere else at rest: forget pedals, plans and grudges. */
  reset?(): void;
  /** The chequered flag. Called once per race. */
  finish?(): void;
  /** Set when the driver cannot get going again by himself: the session puts the car back on the road. */
  readonly stranded?: boolean;
}
