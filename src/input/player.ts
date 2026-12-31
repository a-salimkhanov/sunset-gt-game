import type { Driver } from '../core/driver';
import { moveToward } from '../core/math';
import type { Vehicle } from '../sim/vehicle';
import type { RawInput } from './devices';
import { SteeringShaper } from './steering';

/** The human: raw input to controls, with pedal ramps for keys and automatic reverse. */
export class PlayerDriver implements Driver {
  private readonly steering = new SteeringShaper();
  private gas = 0;
  private brake = 0;
  private stopped = 0;
  private up = false;
  private down = false;
  /** False while the menu is open or a replay runs. */
  enabled = true;

  constructor(private readonly raw: RawInput) {}

  shift(dir: 1 | -1): void {
    if (dir > 0) this.up = true;
    else this.down = true;
  }

  reset(): void {
    this.steering.reset();
    this.gas = this.brake = this.stopped = 0;
    this.up = this.down = false;
  }

  drive(car: Vehicle, dt: number): void {
    const { raw } = this;
    const c = car.controls;
    if (!this.enabled) {
      c.throttle = 0;
      c.brake = 0.3;
      c.handbrake = 0;
      return;
    }
    c.steer = this.steering.update(raw.steer, raw.digitalSteer, car, dt);

    const reversing = car.assists.automatic && car.gear < 0;
    const wantGas = reversing ? raw.brake : raw.throttle;
    const wantBrake = reversing ? raw.throttle : raw.brake;
    const ramp = raw.digitalPedals;
    this.gas = ramp ? moveToward(this.gas, wantGas, (wantGas > this.gas ? 5 : 9) * dt) : wantGas;
    this.brake = ramp ? moveToward(this.brake, wantBrake, (wantBrake > this.brake ? 6 : 12) * dt) : wantBrake;
    // A key knows no half throttle: on gravel the foot finds it when the tail runs away.
    c.throttle = ramp && !reversing ? this.gas * this.steering.foot : this.gas;
    c.pedal = reversing ? 0 : this.gas;
    c.brake = this.brake;
    c.handbrake = raw.handbrake;

    if (car.assists.automatic) {
      // Holding the brake at a standstill selects reverse, holding the gas selects first.
      this.stopped = Math.abs(car.speed) < 0.6 ? this.stopped + dt : 0;
      if (this.stopped > 0.25) {
        if (!reversing && raw.brake > 0.5 && raw.throttle < 0.1) c.shiftDown = true;
        if (reversing && raw.throttle > 0.1) c.shiftUp = true;
      }
    } else {
      c.shiftUp = this.up;
      c.shiftDown = this.down;
    }
    this.up = this.down = false;
  }
}
