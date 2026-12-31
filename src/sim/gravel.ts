import { GRAVITY } from './types';
import type { AxleSpec, CarSpec, TireSpec } from './spec';

/** How much higher a car stands on gravel springs, m. */
const LIFT = 0.04;
/** Gravel tyres come from one shelf: what the road tyres were matters only this much. The shelf's grip along against across, and the metres it takes to bite sideways. */
const OWN = 0.25, ALONG = 1.03, BITE = 0.36;
/** Friction of a gravel tyre on dry asphalt, and how much of it stays on gravel compared with a road tyre. */
const MU = 0.96, HOLD = 1.32;
/** Springs give at least this much under the weight of the car, m, even if it came as a flat hard racer. */
const SAG = 0.1;

/** Grip of the rear tyres against the front ones. Where the rear wheels do not push, the tail has to be thrown out; where they do, the gas does it soon enough. */
const TAIL = { FWD: 0.94, AWD: 0.97, RWD: 1.08 } as const;

const tyre = (t: TireSpec, hold = 1): TireSpec => ({
  ...t,
  mu: (MU + (t.mu * (t.gravel ?? 1) - 1.06) * OWN) * hold,
  gravel: HOLD,
  longGrip: ALONG + (t.longGrip - ALONG) * OWN,
  relaxLat: BITE + (t.relaxLat - BITE) * OWN,
  peakSlipAngle: 0.135 + (t.peakSlipAngle - 0.135) * 0.5,
  rollingResistance: t.rollingResistance * 1.25,
});

/** Long soft springs with firm dampers. `load` is the weight on one wheel, N. */
const axle = (a: AxleSpec, load: number, bar: number): AxleSpec => {
  const springRate = Math.min(a.springRate * 0.82, load / SAG);
  const damp = Math.sqrt(springRate / a.springRate) * 1.15;
  return { ...a, springRate, bump: a.bump * damp, rebound: a.rebound * damp, antiRoll: Math.min(a.antiRoll, springRate) * bar, bumpTravel: Math.max(a.bumpTravel, 0.075) + 0.05 };
};

/**
 * The same car made ready for a dirt track: gravel tyres, long soft springs, a tail that comes round, more air under the floor.
 * Works on top of any tuning; a car that has the kit already comes back as it is.
 */
export function gravelKit(spec: CarSpec): CarSpec {
  if (spec.kit === 'gravel') return spec;
  const weight = (spec.mass * GRAVITY) / 2;
  const { front, rear } = spec.suspension;
  return {
    ...spec,
    kit: 'gravel',
    lift: LIFT,
    cgHeight: spec.cgHeight + LIFT,
    body: { ...spec.body, clearance: spec.body.clearance + LIFT },
    suspension: { front: axle(front, weight * spec.frontWeight, 0.5), rear: axle(rear, weight * (1 - spec.frontWeight), 0.8) },
    tires: { front: tyre(spec.tires.front), rear: tyre(spec.tires.rear, TAIL[spec.layout]) },
  };
}
