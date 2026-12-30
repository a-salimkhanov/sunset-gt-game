import { clamp, moveToward, smoothstep } from '../core/math';
import type { Vehicle } from '../sim/vehicle';

/**
 * Turns a stick or a pair of keys into road-wheel angle the way a driver's hands
 * would: full lock is only available at parking speed, at speed the range is what
 * the tyres can use, and in a slide the wheels follow the direction of travel.
 */
export class SteeringShaper {
  /** Output, -1..1 of the car's maximum angle, + left. */
  value = 0;
  private hand = 0;

  reset(): void {
    this.value = this.hand = 0;
  }

  /** Largest useful road-wheel angle at this speed, rad. */
  static range(car: Vehicle): number {
    const { spec } = car;
    const v = Math.max(Math.abs(car.speed), 3);
    const t = spec.tires.front;
    const grip = t.mu * 9.81;
    return Math.min(spec.steering.maxAngle, Math.atan((spec.wheelbase * grip) / (v * v)) + t.peakSlipAngle * 1.05);
  }

  /** `input` is -1..1, + left. `digital` adds key smoothing. */
  update(input: number, digital: boolean, car: Vehicle, dt: number): number {
    const v = Math.abs(car.speed);
    if (digital) {
      const away = Math.abs(input) > 0.01 && Math.sign(input) === Math.sign(this.hand || input);
      // Quick to centre and to change direction, slower to wind on, slower still when fast.
      const rate = away ? 4.2 - 1.9 * smoothstep(8, 45, v) : 7.5;
      this.hand = moveToward(this.hand, input, rate * dt);
    } else {
      const shaped = Math.sign(input) * Math.abs(input) ** 1.5;
      this.hand = moveToward(this.hand, shaped, 12 * dt);
    }
    // Caster: the front wheels swing towards where the car is really going.
    const slip = car.speed > 4 ? car.bodySlip : 0;
    const dead = 0.05;
    const beyond = Math.sign(slip) * Math.max(0, Math.abs(slip) - dead);
    const caster = clamp(beyond * (digital ? 0.85 : 0.6), -0.55, 0.55);
    const angle = this.hand * SteeringShaper.range(car) + caster;
    this.value = clamp(angle / car.spec.steering.maxAngle, -1, 1);
    return this.value;
  }
}
