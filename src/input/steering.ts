import { clamp, lerp, moveToward, smoothstep } from '../core/math';
import { SURFACES, gripOn } from '../sim/tire';
import { Surface, isDirt } from '../sim/types';
import type { Vehicle } from '../sim/vehicle';

/** Gravel. Body slip the front wheels do not answer by themselves, rad; the reach of the wheels as a share of the tyre's peak. */
const DRIFT = 0.16;
const REACH = 0.8;

/**
 * Keys on gravel. A tyre bites three times softer there, so the car answers a key half a second late, and whoever steers with
 * nothing but on and off starts to swing from edge to edge. So the key asks for a bend and a slide, and the hands make them.
 */
const KEYS = {
  /** How fast a key winds the wheel on, and off again: as fast both ways, or a row of taps would add up to less than was meant. */
  wind: 2,
  /** Turn a key asks for, share of what the tyres hold, and the lock against any turning beyond it, rad per rad/s. A long heavy car turns away slower and gets more of it, see `inert`. Where the front wheels pull it stays small, for there only a lifted foot brings the tail round. */
  ask: 0.65, damp: 0.3, dampFront: 0.15,
  /** How early the hands see the tail coming, s. The slide a held key leaves alone, and how much further out the front wheels have given up pushing it on, rad. */
  look: 0.15, hold: 0.45, width: 0.4,
  /** The foot lets the driven rear wheels bite again: from this much slide with the key let go, from this much with the key held into the corner, all of it `soft` further on, rad. The share of the gas it takes. */
  calm: 0.08, free: 0.42, soft: 0.12, ease: 0.8,
  /** What the handbrake adds to the slides above, rad, and the share of the damping it takes away. */
  throwOut: 0.2, letGo: 0.8,
  /** After this long with no key down, s, not even a small slide is meant any more. */
  idle: 1,
} as const;

/**
 * Turns a stick or a pair of keys into road-wheel angle the way a driver's hands
 * would: full lock is only available at parking speed, at speed the range is what
 * the tyres can use, and in a slide the wheels follow the direction of travel.
 * On gravel keys steer the car rather than its wheels, see `KEYS`.
 */
export class SteeringShaper {
  /** Output, -1..1 of the car's maximum angle, + left. */
  value = 0;
  private hand = 0;
  /** 0 on asphalt, 1 on gravel: how far the hands have got used to the road under the front wheels. NaN before the first look. */
  private loose = NaN;
  /** On gravel with keys: share of the gas the right foot really gives. 1 everywhere else. */
  foot = 1;
  /** Body slip at the last step and how fast it grows, rad and rad/s. */
  private slip = 0;
  private swing = 0;
  /** How long no key has been down on gravel, s. */
  private idle = 0;

  reset(): void {
    this.value = this.hand = this.slip = this.swing = this.idle = 0;
    this.loose = NaN;
    this.foot = 1;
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
    const now = isDirt(surface) ? 1 : 0;
    return (this.loose = this.loose === this.loose ? moveToward(this.loose, now, 4 * dt) : now);
  }

  /** `input` is -1..1, + left. `digital` adds key smoothing. */
  update(input: number, digital: boolean, car: Vehicle, dt: number): number {
    const v = Math.abs(car.speed);
    const loose = this.feel(car, dt);
    if (digital) {
      const away = Math.abs(input) > 0.01 && Math.sign(input) === Math.sign(this.hand || input);
      // Quick to centre and to change direction, slower to wind on, slower still when fast.
      const rate = away ? 4.2 - 1.9 * smoothstep(8, 45, v) : 7.5;
      this.hand = moveToward(this.hand, input, lerp(rate, KEYS.wind, loose) * dt);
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
    let angle = this.hand * SteeringShaper.range(car, loose) + caster;
    if (digital && loose > 0) angle = lerp(angle, this.sideways(car, loose, dt), loose);
    else {
      this.foot = 1;
      this.slip = slip;
      this.swing = 0;
    }
    this.value = clamp(angle / car.spec.steering.maxAngle, -1, 1);
    return this.value;
  }

  /** Road-wheel angle for keys on gravel, rad: turns the car as far as the key asks and catches the rest. Sets the foot as well. */
  private sideways(car: Vehicle, loose: number, dt: number): number {
    const { spec } = car, { hand } = this, tyre = spec.tires.front;
    const v = Math.max(3, Math.abs(car.speed)), front = spec.layout === 'FWD', pull = car.controls.handbrake;
    const slip = car.bodySlip * smoothstep(2, 6, car.speed);
    this.swing += (clamp((slip - this.slip) / dt, -6, 6) - this.swing) * Math.min(1, dt * 20);
    this.slip = slip;
    const soon = slip + this.swing * KEYS.look;

    // With the key held into the corner the slide may live, without it the car tidies itself up.
    const free = lerp(KEYS.calm, KEYS.free, Math.max(0, -hand * Math.sign(soon)));
    this.foot = front ? 1 : 1 - loose * KEYS.ease * clamp((Math.abs(soon) - free) / KEYS.soft, 0, 1);

    const range = SteeringShaper.range(car, loose);
    const beyond = Math.max(0, -soon * Math.sign(hand) - KEYS.hold - pull * KEYS.throwOut);
    const want = hand * range * clamp(1 - beyond / KEYS.width, -1, 1);
    // Full gas alone would lead a strong car into a long bend, a few degrees sideways.
    this.idle = Math.abs(hand) > 0.01 ? 0 : this.idle + dt;
    const caster = Math.sign(slip) * clamp((Math.abs(slip) - DRIFT * (1 - smoothstep(0.3, 1, this.idle / KEYS.idle)) - pull * KEYS.throwOut) * 0.85, 0, 0.62);
    // Backwards the same lock turns the car the other way round.
    const way = clamp(car.speed / 2, -1, 1);
    const turn = hand * Math.min((KEYS.ask * tyre.mu * 9.81 * gripOn(Surface.Gravel, tyre)) / v, (v * Math.tan(range)) / spec.wheelbase) * (way < 0 ? way : 1);
    // How unwilling the car is to turn against the leverage of its front wheels, about 1.
    const inert = spec.inertia.yaw / (spec.mass * spec.wheelbase * (1 - spec.frontWeight));
    return want + caster - (car.angVel.y - turn) * way * inert * (front ? KEYS.dampFront : KEYS.damp) * (1 - KEYS.letGo * pull);
  }
}
