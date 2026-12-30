import type { CarSpec } from '../../sim/spec';
import corvo from './corvo.json';
import fjell from './fjell.json';
import nori from './nori.json';
import ostra from './ostra.json';
import piko from './piko.json';
import rook from './rook.json';
import tarn from './tarn.json';
import vela from './vela.json';

/** Showroom order. JSON modules widen literals, hence the cast; validateSpec checks the numbers. */
export const CARS: readonly CarSpec[] = [nori, piko, tarn, vela, fjell, corvo, ostra, rook] as unknown as CarSpec[];

export const carById = (id: string): CarSpec => {
  const car = CARS.find((c) => c.id === id);
  if (!car) throw new Error(`Unknown car "${id}"`);
  return car;
};
