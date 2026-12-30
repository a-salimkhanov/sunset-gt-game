import { S, W, type CarState } from '../core/carstate';
import { saturate } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { Surface } from '../sim/types';

/** Pure rules: how much of everything one wheel makes. Tested without a browser. */

/** Darkness of the mark a wheel leaves, 0..1. */
export const markOf = (slide: number, surface: number): number =>
  surface < 0 || surface === Surface.Gravel ? 0 : surface === Surface.Grass ? 0.25 + 0.5 * saturate(slide * 1.5) : saturate((slide - 0.22) / 0.6);

/** Puffs of tyre smoke per second. A short slip makes none, a burnout a cloud. */
export const smokeRate = (slide: number, surface: number): number => (surface === Surface.Asphalt || surface === Surface.Kerb ? 15 * saturate((slide - 0.3) / 0.6) : 0);

/** Puffs of dust per second behind a wheel on the verge. */
export const dustRate = (slide: number, surface: number, speed: number): number => (surface === Surface.Grass ? saturate((Math.abs(speed) - 3) / 18) * (9 + 14 * slide) : 0);

/**
 * Puffs per second behind one wheel on gravel. A rolling wheel makes them with speed, a sliding or spinning one at
 * any speed, and the damper the road the fewer: `damp` 0..1. Front wheels run ahead of the plume and add little to it.
 */
export const gravelDust = (slide: number, speed: number, damp: number, front: boolean): number => {
  const rolling = saturate((Math.abs(speed) - 2) / 20), torn = saturate((slide - 0.2) / 0.6);
  return ((front ? 2.5 : 13) * rolling + (front ? 10 : 22) * torn) * (1 - saturate(damp)) ** 1.6;
};

/** Stones per second off one wheel on gravel: few while it rolls, a fountain when it is driven and spins. `slip` is how fast the tread runs over the ground, m/s. */
export const stoneRate = (slide: number, speed: number, slip: number, driven: boolean): number =>
  6 * saturate((Math.abs(speed) - 6) / 25) + (driven ? 70 : 28) * saturate((slide - 0.18) / 0.6) * saturate(slip / 5);

/** Drops per second from one wheel where the road is wet, and the clouds of spray around them. */
export const splashRate = (speed: number, damp: number): number => 110 * saturate((damp - 0.25) / 0.5) * saturate((Math.abs(speed) - 2) / 16);
export const sprayRate = (speed: number, damp: number): number => 30 * saturate((damp - 0.35) / 0.5) * saturate((Math.abs(speed) - 4) / 18);

/** Depth of the rut a wheel leaves in gravel, 0..1: always a faint one. */
export const rutOf = (slide: number, surface: number): number => (surface === Surface.Gravel ? 0.34 + 0.66 * saturate((slide - 0.12) / 0.6) : 0);

/** How wide it is as a share of the tyre: a wheel that slides sideways ploughs. `skew` is the sine between the wheel and its path. */
export const rutWidth = (slide: number, skew: number): number => 1 + 1.6 * saturate((slide - 0.15) / 0.6) * Math.min(1, 0.25 + Math.abs(skew) * 1.8);

/** Sparks thrown by a contact with the rail: none from a gentle touch. */
export const sparksOf = (speed: number, along: number): number => Math.round(saturate((Math.abs(along) - 4) / 25) * Math.min(14, 2 + speed * 2.2));

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Where wheel `i` touches the ground, from the state alone. */
export function footOf(state: CarState, spec: CarSpec, i: number, out: Point): Point {
  const front = i < 2, axle = front ? spec.suspension.front : spec.suspension.rear;
  const lx = ((i % 2 === 0 ? 1 : -1) * axle.track) / 2;
  const ly = -spec.cgHeight;
  const lz = (front ? 0.5 : -0.5) * spec.wheelbase - spec.wheelbase * (spec.frontWeight - 0.5);
  const x = state[S.qx], y = state[S.qy], z = state[S.qz], w = state[S.qw];
  // v + 2w(q x v) + 2 q x (q x v)
  const cx = y * lz - z * ly, cy = z * lx - x * lz, cz = x * ly - y * lx;
  out.x = state[S.x] + lx + 2 * (w * cx + y * cz - z * cy);
  out.y = state[S.y] + ly + 2 * (w * cy + z * cx - x * cz);
  out.z = state[S.z] + lz + 2 * (w * cz + x * cy - y * cx);
  return out;
}

export const slideOf = (state: CarState, i: number): number => state[S.wheel + i * S.wheelStride + W.slide];
export const surfaceOf = (state: CarState, i: number): number => state[S.wheel + i * S.wheelStride + W.surface];

/** Turns a rate per second into whole pieces per frame without losing the rest. */
export class Tap {
  private rest = 0;
  take(rate: number, dt: number): number {
    if (rate <= 0) {
      this.rest = 0;
      return 0;
    }
    this.rest += rate * dt;
    const n = Math.floor(this.rest);
    this.rest -= n;
    return n;
  }
}
