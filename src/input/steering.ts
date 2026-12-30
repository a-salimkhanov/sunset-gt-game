import { clamp, lerp, moveToward, smoothstep } from '../core/math';
import { SURFACES, gripOn } from '../sim/tire';
import { Surface } from '../sim/types';
import type { Vehicle } from '../sim/vehicle';

/** Gravel. Body slip the front wheels do not answer by themselves, rad; the reach of the wheels as a share of the tyre's peak; how fast a key winds the wheel on. */
const DRIFT = 0.16;
const REACH = 0.8;
const WIND = 2.4;

/**
 * Turns a stick or a pair of keys into road-wheel angle the way a driver's hands
 * would: full lock is only available at parking speed, at speed the range is what
 * the tyres can use, and in a slide the wheels follow the direction of travel.
 */
export class SteeringShaper {
  /** Output, -1..1 of the car's maximum angle, + left. */
  value = 0;
  private hand = 0;
  /** 0 on asphalt, 1 on gravel: how far the hands have got used to the road under the front wheels. NaN before the first look. */
  private loose = NaN;

  reset(): void {
    this.value = this.hand = 0;
    this.loose = NaN;
  }

  /** Largest useful road-wheel angle at this speed, rad. `loose` is 1 on gravel, where a tyre holds less but bites at far larger angles. */
  static range(car: Vehicle, loose = 0): number {
    const { spec } = car;
    const v = Math.max(Math.abs(car.speed), 3);
    const t = spec.tires.front;
    const grip = t.mu * 9.81 * lerp(1, gripOn(Surface.Gravel, t), loose);
    return Math.min(spec.steering.maxAngle, Math.atan((spec.wheelbase * grip) / (v * v)) + t.peakSlipAngle * lerp(1.05, SURFACES[Surface.Gravel].slipScale * REACH, loose));
  }

  /** The verge counts as the road beside it. */
  private feel(car: Vehicle, dt: number): number {
    const { surface } = car.wheels[0];
    if (surface === Surface.Grass) return (this.loose ||= 0);
    const now = surface === Surface.Gravel ? 1 : 0;
    return (this.loose = this.loose === this.loose ? moveToward(this.loose, now, 4 * dt) : now);
  }

  /** `input` is -1..1, + left. `digital` adds key smoothing. */
  update(input: number, digital: boolean, car: Vehicle, dt: number): number {
    const v = Math.abs(car.speed);
    const loose = this.feel(car, dt);
    if (digital) {
      const away = Math.abs(input) > 0.01 && Math.sign(input) === Math.sign(this.hand || input);
      // Quick to centre and to change direction, slower to wind on, slower still when fast.
      const rate = away ? lerp(4.2, WIND, loose) - 1.9 * smoothstep(8, 45, v) : 7.5;
      this.hand = moveToward(this.hand, input, rate * dt);
    } else {
      const shaped = Math.sign(input) * Math.abs(input) ** 1.5;
      this.hand = moveToward(this.hand, shaped, 12 * dt);
    }
    // Caster: the front wheels swing towards where the car is really going.
    const slip = car.speed > 4 ? car.bodySlip : 0;
    // On gravel a slide is part of the corner: the wheels stay turned in a little, so that it lasts.
    const dead = lerp(0.05, DRIFT, loose);
    const beyond = Math.sign(slip) * Math.max(0, Math.abs(slip) - dead);
    const caster = clamp(beyond * (digital ? 0.85 : 0.6), -0.55, 0.55);
    const angle = this.hand * SteeringShaper.range(car, loose) + caster;
    this.value = clamp(angle / car.spec.steering.maxAngle, -1, 1);
    return this.value;
  }
}
