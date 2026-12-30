import type { CarSpec } from '../sim/spec';
import { AIR_DENSITY, GRAVITY } from '../sim/types';
import type { Path } from '../track/line';

const MAX_SPEED = 95;

/** Peak engine power at the wheels, W, less what is lost between the gears. */
export function wheelPower(spec: CarSpec): number {
  let power = 0;
  for (const [rpm, nm] of spec.engine.torque) power = Math.max(power, (nm * rpm * Math.PI) / 30);
  return power * spec.gearbox.efficiency * 0.92;
}

/** Target speed along a path for one car: corner limit, then braking and power limits. */
export class SpeedPlan {
  readonly speed: Float64Array;

  /** `skill` scales the grip the driver dares to use. */
  constructor(readonly path: Path, spec: CarSpec, skill = 0.88) {
    const { track } = path;
    const N = track.count;
    const mu = Math.min(spec.tires.front.mu, spec.tires.rear.mu) * skill * 0.93;
    const v = new Float64Array(N);
    const power = wheelPower(spec);
    const traction = spec.layout === 'AWD' ? 0.62 : 0.42;
    // Downforce adds grip with the square of the speed; lift takes some away.
    const press = (-0.5 * AIR_DENSITY * (spec.aero.clAFront + spec.aero.clARear)) / spec.mass;

    for (let i = 0; i < N; i++) {
      const k = Math.abs(path.curvature[i]);
      // Bank helps when the road leans into the corner.
      const lean = -track.bank[i] * Math.sign(path.curvature[i]);
      const hold = Math.max(k - mu * press, 1e-5);
      v[i] = Math.min(MAX_SPEED, Math.sqrt(((mu + lean) * GRAVITY) / hold));
    }
    const grip = (speed: number): number => mu * (GRAVITY + press * speed * speed);
    const spare = (i: number, speed: number): number => {
      const lat = (speed * speed * Math.abs(path.curvature[i])) / grip(speed);
      return Math.sqrt(Math.max(0, 1 - lat * lat));
    };
    for (let lap = 0; lap < 2; lap++) {
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const a = grip(v[j]) * 0.86 * spare(j, v[j]) + GRAVITY * track.grade[i];
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * Math.max(a, 0.5) * track.ds * path.stretch[i]));
      }
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const drag = (0.5 * AIR_DENSITY * spec.aero.cdA * v[i] * v[i]) / spec.mass;
        const drive = Math.min(power / (spec.mass * Math.max(v[i], 4)), mu * GRAVITY * traction) * Math.max(0.25, spare(i, v[i]));
        const a = drive - drag - GRAVITY * track.grade[i];
        v[j] = Math.min(v[j], Math.sqrt(Math.max(16, v[i] * v[i] + 2 * a * track.ds * path.stretch[i])));
      }
    }
    this.speed = v;
  }

  at(s: number): number {
    const { track } = this.path;
    const u = track.wrap(s) / track.ds;
    const i = Math.floor(u);
    const a = this.speed[i % track.count], b = this.speed[(i + 1) % track.count];
    return a + (b - a) * (u - i);
  }

  /** Flying lap at exactly these speeds, s. */
  get lapTime(): number {
    const { track, stretch } = this.path;
    let t = 0;
    for (let i = 0; i < track.count; i++) t += (track.ds * stretch[i]) / this.speed[i];
    return t;
  }
}
