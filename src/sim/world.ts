import { collideBarriers, collideShell } from './collision';
import { validateSpec, type CarSpec } from './spec';
import { SIM_DT, type Assists, type GroundQuery, type SimEvent } from './types';
import { Vehicle } from './vehicle';

export const DEFAULT_ASSISTS: Assists = { automatic: true, tractionControl: 0 };

/**
 * The whole simulation: a ground and any number of cars. Deterministic: the same
 * specs, spawns and controls give the same result bit for bit. No DOM, no three.
 *
 * Per step: write car.controls, call step(), read cars and events.
 */
export class World {
  readonly cars: Vehicle[] = [];
  /** Events of the last step only. */
  readonly events: SimEvent[] = [];
  tick = 0;

  constructor(readonly ground: GroundQuery) {}

  get time(): number {
    return this.tick * SIM_DT;
  }

  addCar(spec: CarSpec, assists: Partial<Assists> = {}): Vehicle {
    const car = new Vehicle(this.cars.length, validateSpec(spec), { ...DEFAULT_ASSISTS, ...assists }, this.emit);
    this.cars.push(car);
    return car;
  }

  step(): void {
    this.events.length = 0;
    for (const car of this.cars) car.step(this.ground, this.afterSubstep);
    // Car-to-car contacts belong here, after every car has moved.
    for (const car of this.cars) {
      car.controls.shiftUp = false;
      car.controls.shiftDown = false;
    }
    this.tick++;
  }

  private readonly emit = (e: SimEvent): void => {
    this.events.push(e);
  };

  private readonly afterSubstep = (car: Vehicle): void => {
    collideBarriers(car, this.ground, this.emit);
    collideShell(car, this.ground, this.emit);
  };
}
