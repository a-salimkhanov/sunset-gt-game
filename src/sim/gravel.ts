import type { AxleSpec, CarSpec, TireSpec } from './spec';

/** How much higher a car stands on gravel springs, m. */
const LIFT = 0.04;

const tyre = (t: TireSpec): TireSpec => ({ ...t, mu: t.mu * 0.9, gravel: 1.24, rollingResistance: t.rollingResistance * 1.25 });
const axle = (a: AxleSpec): AxleSpec => ({ ...a, springRate: a.springRate * 0.82, antiRoll: a.antiRoll * 0.6, bumpTravel: a.bumpTravel + 0.05 });

/**
 * The same car made ready for a dirt track: gravel tyres, long soft springs and more air under the floor.
 * Works on top of any tuning; a car that has the kit already comes back as it is.
 */
export function gravelKit(spec: CarSpec): CarSpec {
  if (spec.kit === 'gravel') return spec;
  return {
    ...spec,
    kit: 'gravel',
    lift: LIFT,
    cgHeight: spec.cgHeight + LIFT,
    body: { ...spec.body, clearance: spec.body.clearance + LIFT },
    suspension: { front: axle(spec.suspension.front), rear: axle(spec.suspension.rear) },
    tires: { front: tyre(spec.tires.front), rear: tyre(spec.tires.rear) },
  };
}
