import type { CarSpec } from '../sim/spec';
import { AIR_DENSITY, GRAVITY } from '../sim/types';
import type { RacingLine } from '../track/line';

/** Target speed along a racing line for one car: corner limit, then braking and power limits. */
export class SpeedPlan {
  readonly speed: Float64Array;

  /** `skill` scales the grip the driver dares to use. */
  constructor(readonly line: RacingLine, spec: CarSpec, skill = 0.88) {
    const { track } = line;
    const N = track.count;
    const mu = Math.min(spec.tires.front.mu, spec.tires.rear.mu) * skill * 0.93;
    const v = new Float64Array(N);
    let power = 0;
    for (const [rpm, nm] of spec.engine.torque) power = Math.max(power, (nm * rpm * Math.PI) / 30);
    power *= spec.gearbox.efficiency * 0.92;
    const traction = spec.layout === 'AWD' ? 0.62 : 0.42;

    for (let i = 0; i < N; i++) {
      const k = Math.abs(line.curvature[i]);
      // Bank helps when the road leans into the corner.
      const lean = -track.bank[i] * Math.sign(line.curvature[i]);
      v[i] = Math.min(75, Math.sqrt(((mu + lean) * GRAVITY) / Math.max(k, 1e-5)));
    }
    const spare = (i: number, speed: number): number => {
      const lat = (speed * speed * Math.abs(line.curvature[i])) / (mu * GRAVITY);
      return Math.sqrt(Math.max(0, 1 - lat * lat));
    };
    for (let lap = 0; lap < 2; lap++) {
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const a = mu * GRAVITY * 0.86 * spare(j, v[j]) + GRAVITY * track.grade[i];
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * Math.max(a, 0.5) * track.ds * line.stretch[i]));
      }
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const drag = (0.5 * AIR_DENSITY * spec.aero.cdA * v[i] * v[i]) / spec.mass;
        const drive = Math.min(power / (spec.mass * Math.max(v[i], 4)), mu * GRAVITY * traction) * Math.max(0.25, spare(i, v[i]));
        const a = drive - drag - GRAVITY * track.grade[i];
        v[j] = Math.min(v[j], Math.sqrt(Math.max(16, v[i] * v[i] + 2 * a * track.ds * line.stretch[i])));
      }
    }
    this.speed = v;
  }

  at(s: number): number {
    const { track } = this.line;
    const u = track.wrap(s) / track.ds;
    const i = Math.floor(u);
    const a = this.speed[i % track.count], b = this.speed[(i + 1) % track.count];
    return a + (b - a) * (u - i);
  }
}
