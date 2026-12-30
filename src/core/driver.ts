import type { Vehicle } from '../sim/vehicle';

/**
 * Anything that drives a car: player, autopilot, opponent, replay ghost.
 * Called once per simulation step before World.step; writes car.controls.
 */
export interface Driver {
  drive(car: Vehicle, dt: number): void;
}
