import { describe, expect, it } from 'vitest';
import { CARS, carById } from '../../src/data/cars';
import { bench } from '../../src/sim/bench';

/** Targets from the brief, with room for tuning. */
const TARGET: Record<string, { t100: [number, number]; top: [number, number]; brake: [number, number]; g: [number, number] }> = {
  piko: { t100: [8.3, 9.8], top: [185, 215], brake: [36, 43], g: [0.88, 1.0] },
  vela: { t100: [5.5, 6.6], top: [230, 255], brake: [34, 41], g: [0.88, 1.02] },
  fjell: { t100: [4.6, 5.5], top: [235, 265], brake: [34, 41], g: [0.9, 1.05] },
  nori: { t100: [10.8, 13.5], top: [145, 175], brake: [37, 45], g: [0.84, 0.97] },
  tarn: { t100: [7.4, 8.8], top: [190, 215], brake: [34, 41], g: [0.86, 1.0] },
  corvo: { t100: [4.9, 5.9], top: [250, 280], brake: [32, 38], g: [0.92, 1.05] },
  ostra: { t100: [5.3, 6.4], top: [255, 285], brake: [33, 40], g: [0.88, 1.0] },
  rook: { t100: [3.4, 4.4], top: [285, 315], brake: [24, 30], g: [1.12, 1.4] },
};

describe.each(CARS.map((c) => [c.id]))('%s', (id) => {
  const b = bench(carById(id));
  const t = TARGET[id];
  const within = (v: number, [lo, hi]: [number, number]): void => {
    expect(v).toBeGreaterThan(lo);
    expect(v).toBeLessThan(hi);
  };
  it('0-100 km/h', () => within(b.zeroTo100, t.t100));
  it('top speed', () => within(b.topSpeedKmh, t.top));
  it('braking from 100 km/h', () => within(b.brake100, t.brake));
  it('lateral grip on road tyres', () => within(b.lateralG, t.g));
});

it('the ranking is AWD, RWD, FWD off the line', () => {
  const [p, v, f] = ['piko', 'vela', 'fjell'].map((id) => bench(carById(id)).zeroTo100);
  expect(f).toBeLessThan(v);
  expect(v).toBeLessThan(p);
});
