import type { CarSpec } from '../../sim/spec';
import fjell from './fjell.json';
import piko from './piko.json';
import vela from './vela.json';

/** Showroom order. JSON modules widen literals, hence the cast; validateSpec checks the numbers. */
export const CARS: readonly CarSpec[] = [piko, vela, fjell] as unknown as CarSpec[];

export const carById = (id: string): CarSpec => {
  const car = CARS.find((c) => c.id === id);
  if (!car) throw new Error(`Unknown car "${id}"`);
  return car;
};
