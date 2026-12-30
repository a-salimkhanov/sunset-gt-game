import { STATE_SIZE } from '../sim/vehicle';

/**
 * Flat per-car snapshot (Vehicle.writeState). The renderer, audio and replays
 * read cars only through it, so a replay looks exactly like a live race.
 */
export type CarState = Float32Array;

export const makeCarState = (): CarState => new Float32Array(STATE_SIZE);

export const S = {
  x: 0, y: 1, z: 2,
  qx: 3, qy: 4, qz: 5, qw: 6,
  vx: 7, vy: 8, vz: 9,
  rpm: 10, gear: 11, throttle: 12, brake: 13, speed: 14, engineTorque: 15,
  /** Per wheel i: wheel + i * wheelStride + one of the W offsets. */
  wheel: 16,
  wheelStride: 6,
  /** Share of the drag that a car ahead takes away, 0..0.42. */
  draft: 40,
  /** How dirty the car is, 0..1. */
  dirt: 41,
} as const;

export const W = { spin: 0, steer: 1, travel: 2, slide: 3, /** Surface or -1 in the air. */ surface: 4, omega: 5 } as const;

export const wheelAt = (state: CarState, wheel: number, field: number): number => state[S.wheel + wheel * S.wheelStride + field];

const SPIN_WRAP = 6283.185307179586;

/** Blends two snapshots of the same car; t in 0..1. */
export function lerpState(a: CarState, b: CarState, t: number, out: CarState): CarState {
  for (let i = 0; i < STATE_SIZE; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  // Shortest path for the quaternion, then renormalise.
  const d = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6];
  const sign = d < 0 ? -1 : 1;
  let l = 0;
  for (let i = 3; i < 7; i++) {
    out[i] = a[i] * (1 - t) + b[i] * t * sign;
    l += out[i] * out[i];
  }
  l = Math.sqrt(l) || 1;
  for (let i = 3; i < 7; i++) out[i] /= l;
  out[S.gear] = b[S.gear];
  for (let w = 0; w < 4; w++) {
    const k = S.wheel + w * S.wheelStride;
    out[k + W.surface] = b[k + W.surface];
    let ds = b[k] - a[k];
    if (ds > SPIN_WRAP / 2) ds -= SPIN_WRAP;
    if (ds < -SPIN_WRAP / 2) ds += SPIN_WRAP;
    out[k] = a[k] + ds * t;
  }
  return out;
}
