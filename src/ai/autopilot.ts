import { clamp } from '../core/math';
import type { Driver } from '../core/driver';
import type { CarSpec } from '../sim/spec';
import { GRAVITY } from '../sim/types';
import type { Vehicle } from '../sim/vehicle';
import type { RacingLine } from '../track/line';
import { SpeedPlan } from './plan';

/** Follows the racing line. Deterministic and stateless apart from pedal smoothing. */
export class Autopilot implements Driver {
  readonly plan: SpeedPlan;
  private pedal = 0;
  private readonly target = { x: 0, z: 0 };

  constructor(private readonly line: RacingLine, spec: CarSpec, skill = 0.88) {
    this.plan = new SpeedPlan(line, spec, skill);
  }

  drive(car: Vehicle, dt: number): void {
    const { line } = this;
    const c = car.controls;
    const s = car.ground.s;
    const v = Math.max(0, car.speed);

    // Pure pursuit from the rear axle towards a point ahead on the line.
    const ahead = 5 + v * 0.42;
    line.pointAt(s + ahead, this.target);
    const rear = car.wheels[2].z;
    const dx = this.target.x - (car.pos.x + car.fwd.x * rear);
    const dz = this.target.z - (car.pos.z + car.fwd.z * rear);
    const f = dx * car.fwd.x + dz * car.fwd.z;
    const l = dx * car.left.x + dz * car.left.z;
    const k = (2 * l) / Math.max(1, f * f + l * l);
    // Extra lock for the slip angle the front tyres need at this cornering force.
    const use = clamp((v * v * k) / (GRAVITY * car.spec.tires.front.mu), -1, 1);
    const slip = car.spec.tires.front.peakSlipAngle * 0.35 * use;
    const angle = Math.atan(car.spec.wheelbase * k) + slip - car.angVel.y * 0.02 + v * k * 0.02;
    c.steer = clamp(angle / car.spec.steering.maxAngle, -1, 1);

    const want = Math.min(this.plan.at(s + v * 0.12), this.plan.at(s + v * 0.3) + 1.5);
    const err = want - v;
    let p = err > 0 ? 0.25 + err * 0.55 : err * 0.32;
    // Ease off while the driven end is sliding.
    const slide = Math.max(...car.wheels.map((w) => (w.slipX > 0 ? w.rho : 0)));
    if (p > 0) p *= clamp(1.7 - slide * 0.7, 0.15, 1);
    if (p > 0 && Math.abs(car.bodySlip) > 0.12) p *= 0.5;
    p = clamp(p, -1, 1);
    this.pedal += clamp(p - this.pedal, -9 * dt, 5 * dt);
    c.throttle = Math.max(0, this.pedal);
    c.brake = Math.max(0, -this.pedal);
    c.handbrake = 0;
  }
}
