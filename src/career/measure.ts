import { brakingDistance, lateralGrip, rig, topSpeed } from '../sim/bench';
import type { CarSpec } from '../sim/spec';
import { SIM_DT } from '../sim/types';

/** Everything the garage shows about a car. Measured by the simulation, never typed in. */
export interface Figures {
  /** From the torque curve. */
  hp: number;
  hpRpm: number;
  nm: number;
  nmRpm: number;
  mass: number;
  /** 0-100 km/h, s. */
  t100: number;
  topKmh: number;
  /** 100-0 km/h, m. */
  brake100: number;
  /** Cornering at 80 and 140 km/h, g. The second one shows downforce. */
  grip80: number;
  grip140: number;
  /** Body roll in a steady 0.7 g corner, degrees. */
  roll: number;
}

export type Peaks = Pick<Figures, 'hp' | 'hpRpm' | 'nm' | 'nmRpm' | 'mass'>;

/** The part of the figures that needs no simulation. */
export function peaks(spec: CarSpec): Peaks {
  let hp = 0, hpRpm = 0, nm = 0, nmRpm = 0;
  for (const [rpm, t] of spec.engine.torque) {
    const p = (t * rpm * Math.PI) / 30 / 735.5;
    if (p > hp) [hp, hpRpm] = [p, rpm];
    if (t > nm) [nm, nmRpm] = [t, rpm];
  }
  return { hp, hpRpm, nm, nmRpm, mass: spec.mass };
}

/** Body roll in a steady corner, degrees. */
export function bodyRoll(spec: CarSpec, g = 0.7, kmh = 80): number {
  const { world, car } = rig(spec);
  const v = kmh / 3.6;
  const yaw = (g * 9.81) / v;
  car.launchAt(v);
  let steer = 0;
  for (let i = 0; i < 480; i++) {
    steer = Math.min(1, Math.max(-1, steer + (yaw * Math.min(1, i / 120) - car.angVel.y) * 0.004));
    car.controls.steer = steer;
    car.controls.throttle = Math.max(0, Math.min(1, (v - car.speed) * 0.6 + 0.15));
    world.step();
  }
  return (Math.abs(Math.asin(car.left.y)) * 180) / Math.PI;
}

/**
 * 0-100 km/h by a driver who has practised: tries a few throttle positions in first gear and
 * keeps the best run, so extra power never looks slower just because it spins the wheels.
 */
export function sprint(spec: CarSpec): number {
  let best = Infinity;
  for (const pedal of [1, 0.95, 0.9]) {
    const { world, car } = rig(spec);
    for (let t = 0; t < Math.min(best, 40); t += SIM_DT) {
      car.controls.throttle = car.gear === 1 ? pedal : 1;
      world.step();
      if (car.speed < 100 / 3.6) continue;
      best = t;
      break;
    }
  }
  return best;
}

/** The full road test: about half a second of work, so screens run it in a worker. */
export function measure(spec: CarSpec): Figures {
  return {
    ...peaks(spec),
    t100: sprint(spec),
    topKmh: topSpeed(spec),
    brake100: brakingDistance(spec),
    grip80: lateralGrip(spec, 80),
    grip140: lateralGrip(spec, 140),
    roll: bodyRoll(spec),
  };
}
