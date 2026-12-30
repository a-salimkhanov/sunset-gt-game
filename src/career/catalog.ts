import { PAINTS, type Paint } from '../render/cars/paints';
import type { CarSpec } from '../sim/spec';

/** What the dealers and the workshop know about a car beyond its physics. */
export interface CarOffer {
  /** Price of a new one, credits. */
  price: number;
  /** Multiplies the price of every part. */
  partsFactor: number;
  /** How much of a part's gain is still left in the engine and body: a racing car leaves the factory nearly at its limit. */
  headroom: number;
  /** A turbo engine from the factory. */
  turbo?: boolean;
}

export const OFFERS: Record<string, CarOffer> = {
  nori: { price: 11900, partsFactor: 0.7, headroom: 1.1 },
  piko: { price: 16900, partsFactor: 1, headroom: 1 },
  tarn: { price: 22500, partsFactor: 1.1, headroom: 1 },
  vela: { price: 36000, partsFactor: 1.5, headroom: 0.95 },
  fjell: { price: 42000, partsFactor: 1.6, headroom: 0.9, turbo: true },
  ostra: { price: 68000, partsFactor: 2.2, headroom: 0.8 },
  corvo: { price: 78000, partsFactor: 2.4, headroom: 0.75 },
  rook: { price: 500000, partsFactor: 6, headroom: 0.45, turbo: true },
};

export const offer = (id: string): CarOffer => OFFERS[id] ?? { price: 20000, partsFactor: 1, headroom: 1 };

export const MAKERS = ['Nomi', 'Tessaro', 'Halden'] as const;
export type Maker = (typeof MAKERS)[number];

/** Colours a car is sold in, the factory paint first. */
export function paintsOf(spec: CarSpec): readonly Paint[] {
  const list = PAINTS[spec.model.replace(/\.glb$/, '')] ?? [];
  return list.some((p) => p.color === spec.paint) ? list : [{ name: '', color: spec.paint, metallic: false }, ...list];
}
