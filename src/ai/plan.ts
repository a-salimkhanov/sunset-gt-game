import type { CarSpec } from '../sim/spec';
import { gripOn } from '../sim/tire';
import { AIR_DENSITY, GRAVITY, Surface } from '../sim/types';
import type { Path } from '../track/line';

const MAX_SPEED = 95;

/** Peak engine power at the wheels, W, less what is lost between the gears. */
export function wheelPower(spec: CarSpec): number {
  let power = 0;
  for (const [rpm, nm] of spec.engine.torque) power = Math.max(power, (nm * rpm * Math.PI) / 30);
  return power * spec.gearbox.efficiency * 0.92;
}

/** What the air adds to gravity on the tyres, m/s² per (m/s)²: positive for downforce, negative for lift. */
export const airPress = ({ aero, mass }: CarSpec): number => (-0.5 * AIR_DENSITY * (aero.clAFront + aero.clARear)) / mass;

/** Speed the share of grip is judged at, m/s. */
const TYPICAL = 30;

/**
 * Share of the friction a car can turn into cornering force, 0..1. In a bend the outer wheels carry most of the
 * weight, and an overloaded tyre grips less: a tall heavy car loses more than a low light one. The weaker axle decides.
 */
export function gripShare(spec: CarSpec): number {
  const { mass, tires, aero } = spec;
  const { front, rear } = spec.suspension;
  const mu = Math.min(tires.front.mu, tires.rear.mu);
  const wing = 0.5 * AIR_DENSITY * TYPICAL * TYPICAL;
  const best = mu * (GRAVITY + airPress(spec) * TYPICAL * TYPICAL);
  const stiff = [front, rear].map((a) => (a.springRate / 2 + a.antiRoll) * a.track ** 2);
  const axle = (i: 0 | 1): number => {
    const a = [front, rear][i], t = [tires.front, tires.rear][i];
    const share = i ? 1 - spec.frontWeight : spec.frontWeight;
    const wheel = (share * mass * GRAVITY - wing * (i ? aero.clARear : aero.clAFront)) / 2;
    let lat = best;
    for (let n = 0; n < 12; n++) {
      const shift = Math.min(1, (mass * lat * spec.cgHeight * stiff[i]) / (stiff[0] + stiff[1]) / a.track / wheel);
      const load = (wheel * (1 + shift * shift) * 4) / (mass * GRAVITY);
      lat += ((2 * wheel * t.mu * (1 - t.loadSensitivity * (load - 1))) / (share * mass) - lat) * 0.6;
    }
    return lat / best;
  };
  return Math.min(1, axle(0), axle(1));
}

/** Share of the weight the driven wheels can push with on dirt. Wheels spin in every gear there, so it decides which car gets away. */
function dirtPull({ layout, frontWeight, cgHeight, wheelbase }: CarSpec, mu: number): number {
  if (layout === 'AWD') return 0.85;
  // Pulling away loads the rear axle and lifts the front one.
  const shift = (0.45 * mu * cgHeight) / wheelbase;
  return layout === 'RWD' ? 1 - frontWeight + shift : frontWeight - shift;
}

/** Target speed along a path for one car: corner limit, then braking and power limits. */
export class SpeedPlan {
  readonly speed: Float64Array;

  /** `skill` scales the grip the driver dares to use. */
  constructor(readonly path: Path, spec: CarSpec, skill = 0.88) {
    const { track } = path;
    const N = track.count;
    const dry = Math.min(spec.tires.front.mu, spec.tires.rear.mu) * skill * 0.93;
    const gravel = dry * Math.min(gripOn(Surface.Gravel, spec.tires.front), gripOn(Surface.Gravel, spec.tires.rear));
    const mus = Float64Array.from(track.gravel, (g) => (g > 0.5 ? gravel : dry));
    const v = new Float64Array(N);
    const power = wheelPower(spec);
    const traction = spec.layout === 'AWD' ? 0.62 : 0.42;
    const dirt = dirtPull(spec, gravel);
    const pull = Float64Array.from(mus, (mu, i) => mu * GRAVITY * (track.gravel[i] > 0.5 ? dirt : traction));
    // Downforce adds grip with the square of the speed; lift takes some away.
    const press = airPress(spec);

    for (let i = 0; i < N; i++) {
      const k = Math.abs(path.curvature[i]);
      // Bank helps when the road leans into the corner.
      const lean = -track.bank[i] * Math.sign(path.curvature[i]);
      const hold = Math.max(k - mus[i] * press, 1e-5);
      v[i] = Math.min(MAX_SPEED, Math.sqrt(((mus[i] + lean) * GRAVITY) / hold));
    }
    const grip = (i: number, speed: number): number => mus[i] * (GRAVITY + press * speed * speed);
    const spare = (i: number, speed: number): number => {
      const lat = (speed * speed * Math.abs(path.curvature[i])) / grip(i, speed);
      return Math.sqrt(Math.max(0, 1 - lat * lat));
    };
    for (let lap = 0; lap < 2; lap++) {
      for (let i = N - 1; i >= 0; i--) {
        const j = (i + 1) % N;
        const a = grip(j, v[j]) * 0.86 * spare(j, v[j]) + GRAVITY * track.grade[i];
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * Math.max(a, 0.5) * track.ds * path.stretch[i]));
      }
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const drag = (0.5 * AIR_DENSITY * spec.aero.cdA * v[i] * v[i]) / spec.mass;
        const drive = Math.min(power / (spec.mass * Math.max(v[i], 4)), pull[i]) * Math.max(0.25, spare(i, v[i]));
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
